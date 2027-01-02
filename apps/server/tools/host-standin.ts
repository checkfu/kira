// A stand-in for the agent service, for LOOKING AT PAGES on a `bun run dev` stage. Never deployed: no
// binding in alchemy.run.ts mentions it, and nothing imports it. It answers the calls kira makes at the
// contract of fc9c5a06 (models, environments, vaults, agents, sessions, events, a held tool call, its
// answer, idle) with scripted replies, so a bot can be made, spoken to, and asked a question of.
//
//   bun apps/server/tools/host-standin.ts [port] [doorPort] (default 4390; STANDIN_RELEASE=newest also offers a session's saved files)
//   CHECKFU_URL=http://localhost:4390 CHECKFU_API_KEY=any KIRA_DOOR_URL=https://door.standin.example bun run dev
//
// What a message to a bot does, by its words:
//   ask:  it calls a tool that wants a yes (the session rests, "requires_action"), then goes on when answered
//   send:  the same with an email of a connected app, whose words may be changed with the yes
//   ask twice:  the same with two calls at once, each answered by itself; "ask long:" asks for a long command
//   In newest mode, fork with title "Retry fork" to receive a 409 once.
//   keep: <name> <text> it keeps a file of that name between its conversations
//   question: it asks its person a question with choices, and says what they answered
//   limit: the service ends its turn at the most tool calls, and each turn after it, until it is told "enough"
//   down: its model gives out, while it is the first model; "down: all" and every model does
//   deaf: it works on and on, and the service fails the first stop it is asked for (503)
//   long: it writes a long reply, streamed in pieces over a few seconds
//   door: <tool> <json> it calls that tool of kira's door: for real, with the bot's own key, once it was
//         told where the door is (POST /standin/door {"url": "http://localhost:1337/bot/mcp"}); else as a held custom tool
//   else  it answers in a line
// Every reply it makes is read against `@checkfu/sdk`'s contract before it is sent (see `check`): one that
// the contract would refuse is said in this process's log, and kept out of what kira is given as a fault.
import { CheckfuApi } from "@checkfu/sdk/Api"
import * as HttpApi from "effect/http-api/HttpApi"
import * as Schema from "effect/Schema"
import { Buffer } from "node:buffer"
import { createHash } from "node:crypto"
import http from "node:http"
import process from "node:process"
import { doorCall } from "./DoorCall.ts"
import type { Fields } from "./RehearseRewind.ts"
import { APP_PATH, standinApp } from "./standin-app.ts"
import { play, resolve } from "./standin-runs.ts"
import type { Run } from "./standin-runs.ts"
import newest from "../test/fixtures/openapi-bce2a9f6.json" with { type: "json" }
import release from "../test/fixtures/openapi-fc9c5a06.json" with { type: "json" }

/** Where this stage's door is, once told, and the key each vault was given first: its bot's, for the door. */
let doorAt: string | null = null
const doorKeys = new Map<string, string>()

const PORT = Number(process.argv[2] ?? process.env["STANDIN_PORT"] ?? 4390)

type Json =
	| null
	| boolean
	| number
	| string
	| ReadonlyArray<Json>
	| { readonly [key: string]: Json }
interface Event {
	readonly [key: string]: Json
	readonly id: string
	readonly seq: number
	readonly type: string
}
interface Session {
	readonly files: Array<Json>
	readonly from?: number
	forkRefused?: boolean
	/** the model its next turn runs on, and the one each turn that is over ran on */
	model: string
	readonly ranOn: Array<string>
	readonly id: string
	/** the vaults it was started with */
	readonly vaults: ReadonlyArray<string>
	/** the memory store it was given, when it was */
	readonly store?: string | undefined
	/** its turns end at the service's limit, until a message says "enough" */
	atLimit?: boolean
	agent: string
	title: string | null
	metadata: { [key: string]: string }
	events: Array<Event>
	watchers: Set<(event: Event) => void>
	/** the calls it holds for a person's answer */
	waiting: ReadonlyArray<string>
	/** at work without end: `deaf` until its first stop has failed */
	endless?: "deaf" | "hears" | undefined
}
interface Agent {
	readonly id: string
	version: number
	name: string
	model: { readonly id: string }
	system: string
	tools: ReadonlyArray<Json>
	mcp_servers: ReadonlyArray<Json>
	skills: ReadonlyArray<Json>
	metadata: { [key: string]: string }
	archived_at: string | null
}

/** Ids that no other start of the stand-in makes: kira keeps them, and a restart must not make one it holds. */
export const idsOf = (boot: string) => {
	let counter = 0
	return (kind: string) => `${kind}_${(++counter).toString(36).padStart(6, "0")}${boot}`
}
/** Eight letters or digits, new at each start. */
export const BOOT = Array.from(
	crypto.getRandomValues(new Uint8Array(8)),
	(byte) => "0123456789abcdefghijklmnopqrstuvwxyz"[byte % 36],
).join("")
const idOf = idsOf(BOOT)
const now = () => new Date().toISOString()
const wait = (ms: number) =>
	new Promise<void>((done) => {
		setTimeout(done, ms)
	})

/** The files a stand-in session's workspace holds, by path. */
const LAUNCH = `import { readFile } from "node:fs/promises"

/* The launch, by its day.
   Each step says who does it,
   and none begins before the one it needs. */
interface Step {
	readonly name: string
	readonly day: number
}

/** Every step of a plan, the first one first. */
export const stepsOf = async (path: string): Promise<ReadonlyArray<Step>> => {
	const text = await readFile(path, "utf8")
	return text
		.split("\\n")
		.filter((line) => /^- \\[[ x]\\]/u.test(line))
		.map((line, index) => ({ name: line.slice(6), day: index + 1 }))
}

export const said = (step: Step) => \`Day \${step.day}: \${step.name}\`
`

const WORKSPACE = new Map<string, string>([
	["/workspace/README.md", "# Notes\n\nThe launch checklist lives in docs/checklist.md.\n"],
	["/workspace/docs/checklist.md", "- [x] pricing page\n- [ ] welcome mail\n"],
	["/workspace/src/a.ts", "export const launch = 1\n"],
	["/workspace/src/launch.ts", LAUNCH],
])

const automations = new Map<
	string,
	{ id: string; revision: number; body: { readonly [key: string]: Json }; archived: boolean }
>()
const runs = new Map<string, Run>()
const agents = new Map<string, Agent>()
const sessions = new Map<string, Session>()
const environments = new Map<string, { id: string; name: string; config: Json }>()
const vaults = new Map<
	string,
	{ id: string; display_name: string; metadata: Json; credentials: Array<Json> }
>()
const artifacts = new Map<string, Artifact>()
/** the files kept in each memory store, by id */
const stores = new Map<string, Map<string, { readonly [field: string]: Json }>>()
const providerCredentials = new Map<string, { id: string; body: { [key: string]: Json } }>()

// ---- what the contract says of a reply -------------------------------------------------------------

/** The contract's endpoints, each with its path as a pattern. */
const endpoints: Array<{
	readonly method: string
	readonly path: RegExp
	readonly success: ReadonlyArray<Schema.Top>
}> = []
HttpApi.reflect(CheckfuApi, {
	onGroup: () => undefined,
	onEndpoint: ({ endpoint }) => {
		const pattern = endpoint.path.replaceAll(/:[A-Za-z_]+/gu, "[^/]+")
		const schemas = [...endpoint.success.values()].flatMap((each: object) =>
			"schema" in each && Schema.isSchema(each.schema) ? [each.schema] : [],
		)
		endpoints.push({
			method: endpoint.method,
			path: new RegExp(`^${pattern}$`, "u"),
			success: schemas,
		})
	},
})

/** Replies the contract did not read, and the routes it did read: what a test of the stand-in looks at. */
export const drifted: Array<string> = []
export const matched = new Set<string>()

/** Says in the log when a reply is one the contract would not decode: the stand-in has drifted. */
const check = (method: string, path: string, body: Json): void => {
	const found = endpoints.find(
		(each) => each.method === method.toUpperCase() && each.path.test(path),
	)
	matched.add(`${method.toUpperCase()} ${found?.path.source ?? path}`)
	if (found === undefined || found.success.length === 0) {
		return
	}
	const reads = found.success.map((schema) =>
		Schema.decodeUnknownResult(
			Schema.toCodecJson(schema) as unknown as Schema.Codec<unknown, unknown>,
		)(body),
	)
	const decoded = reads.some((read) => read._tag === "Success")
	const why =
		reads.flatMap((read) =>
			read._tag === "Failure" ? [String(read.failure).replaceAll(/\s+/gu, " ").slice(0, 700)] : [],
		)[0] ?? ""
	if (!decoded) {
		drifted.push(`${method.toUpperCase()} ${path}`)
		process.stdout.write(
			`DRIFT ${method.toUpperCase()} ${path}: the contract does not read this reply: ${why}\n`,
		)
	}
}

// ---- the replies -----------------------------------------------------------------------------------

const FIRST_MODEL = "standin/model-1"
/** The model a turn that is over ran on, as a receipt names it. */
const ranOn = (session: Session, turn: number) => {
	const [provider = "", ...model] = (session.ranOn[turn] ?? session.model).split("/")
	return { provider, model: model.join("/") }
}

const page = (data: ReadonlyArray<Json>) => ({ data, next_page: null })
/** `what`: in the service's own words, since kira reads from them which thing it no longer knows. */
const missing = (what: string) => ({
	status: 404,
	body: { type: "error", error: { type: "not_found_error", message: what } },
})

const log = (
	session: Session,
	event: { readonly type: string; readonly [key: string]: Json },
	id: string = idOf("evt"),
): Event => {
	const stamp = now()
	const turn =
		session.events.filter((each) => each.type === "session.status_running").length +
		(event.type === "session.status_running" ? 1 : 0)
	const stored: Event = {
		...(event.type === "session.status_running" || event.type === "session.status_idle"
			? { turn }
			: {}),
		...event,
		id,
		seq: session.events.length + 1,
		created_at: stamp,
		processed_at: stamp,
	}
	session.events.push(stored)
	if (event.type === "session.status_idle") {
		session.ranOn.push(session.model)
	}
	for (const watcher of session.watchers) {
		watcher(stored)
	}
	return stored
}

const message = (text: string): Array<Json> => [{ type: "text", text }]

const resting = (session: Session, stop: Json) =>
	log(session, { type: "session.status_idle", stop_reason: stop })

const LONG_COMMAND = Array.from({ length: 40 }, (_, at) => `echo "line ${at + 1} of 40"`).join("\n")

/** What the stand-in's agent does with a person's message, by its words. */
const answer = async (session: Session, text: string): Promise<void> => {
	await wait(250)
	log(session, { type: "session.status_running" })
	await wait(250)
	if (/deaf:/iu.test(text)) {
		session.endless = "deaf"
		for (let line = 1; session.endless !== undefined; line += 1) {
			log(session, { type: "agent.message", content: message(`Still at it, ${line}.`) })
			await wait(3000)
		}
		return
	}
	const asked = /ask( twice)?( long)?:/iu.exec(text)
	if (asked !== null) {
		log(session, { type: "agent.message", content: message("I need to run something. May I?") })
		const commands = [asked[2] === undefined ? "ls -la /workspace" : LONG_COMMAND]
		if (asked[1] !== undefined) {
			commands.push("cat /workspace/README.md")
		}
		const calls = commands.map((command) => {
			const id = idOf("evt")
			log(
				session,
				{
					type: "agent.tool_use",
					tool_use_id: id,
					name: "bash",
					tool_kind: "execute",
					input: { command },
					evaluated_permission: "ask",
				},
				id,
			)
			return id
		})
		session.waiting = calls
		resting(session, { type: "requires_action", event_ids: calls })
		return
	}
	if (/send:/iu.test(text)) {
		const id = idOf("evt")
		log(
			session,
			{
				type: "agent.mcp_tool_use",
				tool_use_id: id,
				mcp_server_name: "app_0123456789ab",
				name: "send_email",
				input: {
					to: "ben@example.com",
					subject: "Launch on Thursday",
					body: "Hi Ben,\n\nThe launch is on Thursday at ten.\n\nMax",
					attachments: [],
				},
				evaluated_permission: "ask",
			},
			id,
		)
		session.waiting = [id]
		resting(session, { type: "requires_action", event_ids: [id] })
		return
	}
	session.atLimit = /limit:/iu.test(text) || (session.atLimit === true && !/enough/iu.test(text))
	if (session.atLimit) {
		log(session, { type: "agent.message", content: message("Still at it.") })
		log(session, {
			type: "session.error",
			error: {
				type: "tool_limit",
				message: "The harness reached its tool call limit.",
				retry_status: { type: "exhausted" },
			},
		})
		resting(session, { type: "retries_exhausted" })
		return
	}
	if (/down: all/iu.test(text) || (/down:/iu.test(text) && session.model === FIRST_MODEL)) {
		log(session, {
			type: "session.error",
			error: {
				type: "model_overloaded_error",
				message: "Standin returned 529: Overloaded",
				retry_status: { type: "exhausted" },
			},
		})
		resting(session, { type: "retries_exhausted" })
		return
	}
	const [, name, content] = /keep: (\S+) (.+)/su.exec(text) ?? []
	const kept = session.store === undefined ? undefined : stores.get(session.store)
	if (name !== undefined && content !== undefined && kept !== undefined) {
		const id = idOf("mem")
		kept.set(id, {
			id,
			type: "memory",
			memory_store_id: session.store ?? "",
			path: `/${name}`,
			content,
			content_sha256: createHash("sha256").update(content).digest("hex"),
			content_size_bytes: Buffer.byteLength(content),
			version: 1,
			created_at: now(),
			updated_at: now(),
		})
		log(session, { type: "agent.message", content: message(`Kept ${name}.`) })
		resting(session, { type: "end_turn" })
		return
	}
	if (/question:/iu.test(text)) {
		const call = log(session, {
			type: "agent.custom_tool_use",
			tool_use_id: idOf("toolu"),
			name: "ask",
			input: {
				question: "Which day should the launch review be?",
				choices: ["Monday", "Tuesday", "Later in the week"],
			},
		})
		session.waiting = [call.id]
		resting(session, { type: "requires_action", event_ids: [call.id] })
		return
	}
	const [, skill] = /use the skill ([a-z0-9-]+)/iu.exec(text) ?? []
	if (skill !== undefined) {
		const id = idOf("toolu")
		log(session, {
			type: "agent.tool_use",
			tool_use_id: id,
			name: "read_file",
			tool_kind: "read",
			input: { path: `/mnt/skills/${skill}/SKILL.md` },
		})
		await wait(300)
		log(session, {
			type: "agent.tool_result",
			tool_use_id: id,
			is_error: false,
			content: message("How the job is done."),
		})
	}
	const [, tool, input] = /door: (\w+) (\{.*\})/u.exec(text) ?? []
	const key = session.vaults.map((vault) => doorKeys.get(vault)).find((held) => held !== undefined)
	if (tool !== undefined && input !== undefined && doorAt !== null && key !== undefined) {
		const callId = idOf("toolu")
		log(session, {
			type: "agent.mcp_tool_use",
			tool_use_id: callId,
			mcp_server_name: "kira",
			name: tool,
			input: JSON.parse(input) as Json,
		})
		const answered = await doorCall(doorAt, key)(tool, JSON.parse(input) as Fields)
		log(session, {
			type: "agent.mcp_tool_result",
			tool_use_id: callId,
			is_error: !answered.ok,
			content: message(answered.text),
		})
		log(session, {
			type: "agent.message",
			content: message(answered.ok ? "Done." : "I couldn't do that."),
		})
		resting(session, { type: "end_turn" })
		return
	}
	if (tool !== undefined && input !== undefined) {
		const callId = idOf("evt")
		const call = log(
			session,
			{
				type: "agent.custom_tool_use",
				tool_use_id: callId,
				name: `mcp__kira__${tool}`,
				input: JSON.parse(input) as Json,
			},
			callId,
		)
		session.waiting = [call.id]
		resting(session, { type: "requires_action", event_ids: [call.id] })
		return
	}
	if (/ponder:/iu.test(text)) {
		// thoughts, said as they come and stored without their words
		const thinking = idOf("evt")
		const tell = (said: { readonly type: string; readonly [field: string]: Json }) => {
			for (const watcher of session.watchers) {
				watcher({ ...said, id: thinking, seq: 0 })
			}
		}
		tell({ type: "event_start", event: { id: thinking, type: "agent.thinking" } })
		for (const piece of ["They ask which day is best. ", "Monday is full, ", "so Tuesday it is."]) {
			tell({ type: "event_delta", event_id: thinking, delta: { content: { text: piece } } })
			await wait(600)
		}
		log(session, { type: "agent.thinking" }, thinking)
	}
	if (/code:/iu.test(text)) {
		const callId = idOf("evt")
		log(
			session,
			{
				type: "agent.tool_use",
				tool_use_id: callId,
				name: "edit",
				tool_kind: "edit",
				input: {
					path: "/workspace/src/launch.ts",
					edits: [
						{
							oldText: LAUNCH,
							newText: LAUNCH.replace("who does it", "who does it and when")
								.replace("index + 1", "index * 2")
								.replace("Day ", "On day "),
						},
					],
				},
			},
			callId,
		)
		log(session, {
			type: "agent.tool_result",
			tool_use_id: callId,
			content: message("Edited."),
			is_error: false,
		})
		log(session, {
			type: "agent.message",
			content: message(
				[
					"Each step now takes two days:",
					"```ts",
					LAUNCH.split("\n").slice(9, 17).join("\n"),
					"```",
					"Check it with:",
					"```sh",
					'for day in 1 2; do bun run launch --day "$day"; done # both days',
					"```",
				].join("\n"),
			),
		})
		resting(session, { type: "end_turn" })
		return
	}
	if (/long:/iu.test(text)) {
		const whole = Array.from(
			{ length: 40 },
			(_, index) =>
				`Paragraph ${index + 1}: this is a longer answer, written a piece at a time so that a page can be seen while it grows. `,
		).join("\n\n")
		const writing = idOf("evt")
		// the preview of a reply being written: the start, its deltas, then the stored message under the same id
		for (const watcher of session.watchers) {
			watcher({
				id: writing,
				seq: 0,
				type: "event_start",
				event: { id: writing, type: "agent.message" },
			})
		}
		const pieces = whole.match(/[\s\S]{1,120}/gu) ?? []
		for (const piece of pieces) {
			for (const watcher of session.watchers) {
				watcher({
					id: writing,
					seq: 0,
					type: "event_delta",
					event_id: writing,
					delta: { content: { text: piece } },
				})
			}
			await wait(120)
		}
		log(session, { type: "agent.message", content: message(whole) }, writing)
		resting(session, { type: "end_turn" })
		return
	}
	const prefix = session.from === undefined ? "" : `Forked at event ${session.from}. `
	log(session, {
		type: "agent.message",
		content: message(`${prefix}You said: ${text.slice(0, 200)}`),
	})
	log(session, {
		type: "span.model_request_end",
		model_request_start_id: idOf("evt"),
		is_error: false,
		model_usage: {
			input_tokens: 120,
			output_tokens: 40,
			cache_read_input_tokens: 0,
			cache_creation_input_tokens: 0,
		},
	})
	resting(session, { type: "end_turn" })
}

/** A person's yes or no to a held call: it runs (or is refused), the agent says so, and rests. */
const confirmed = async (
	session: Session,
	call: string,
	allow: boolean,
	why: string | null,
	edited: Json | undefined,
) => {
	const asked = session.events.find((each) => each.id === call)
	const sends = asked?.type === "agent.mcp_tool_use"
	log(session, {
		type: "user.tool_confirmation",
		tool_use_id: call,
		result: allow ? "allow" : "deny",
		...(why === null ? {} : { deny_message: why }),
		...(edited === undefined
			? {}
			: { edited_input: edited, original_input: asked?.["input"] ?? {} }),
	})
	session.waiting = session.waiting.filter((each) => each !== call)
	await wait(300)
	log(session, { type: "session.status_running" })
	await wait(300)
	log(session, {
		type: sends ? "agent.mcp_tool_result" : "agent.tool_result",
		tool_use_id: call,
		content: message(
			allow && sends
				? `Sent: ${JSON.stringify(edited ?? asked["input"])}`
				: allow
					? "total 0\n-rw-r--r-- 1 agent agent 0 notes.txt"
					: "The call was not allowed.",
		),
		...(allow ? {} : { rejected: "blocked" }),
		is_error: !allow,
	})
	if (session.waiting.length > 0) {
		resting(session, { type: "requires_action", event_ids: session.waiting })
		return
	}
	log(session, {
		type: "agent.message",
		content: message(
			allow && sends
				? `Sent${edited === undefined ? "" : " with your changes"}.`
				: allow
					? "Done: the folder holds notes.txt."
					: `Understood, I will not run it.${why === null ? "" : ` (${why})`}`,
		),
	})
	resting(session, { type: "end_turn" })
}

/** The person's answer to the agent's question: it says it back, and rests. */
const answered = async (session: Session, event: { readonly [key: string]: Json }) => {
	log(session, {
		type: "user.custom_tool_result",
		custom_tool_use_id: event["custom_tool_use_id"] ?? "",
		content: event["content"] ?? [],
	})
	session.waiting = []
	await wait(300)
	log(session, { type: "session.status_running" })
	await wait(300)
	log(session, { type: "agent.message", content: message(`You answered: ${userText(event)}`) })
	resting(session, { type: "end_turn" })
}

const userText = (event: { readonly [key: string]: Json }): string => {
	const content = event["content"]
	return typeof content === "string"
		? content
		: Array.isArray(content)
			? content
					.map((block) =>
						typeof block === "object" && block !== null && "text" in block
							? String(block["text"])
							: "",
					)
					.join("\n")
			: ""
}

const completedRun = () => ({
	type: "session_run",
	status: "completed",
	usage: null,
	tool_calls: [],
	tool_call_count: 0,
	error: null,
	output: null,
	output_grade: null,
})

const completed = (held: Session) =>
	held.events
		.filter(
			(event) =>
				event.type === "session.status_idle" &&
				typeof event["stop_reason"] === "object" &&
				event["stop_reason"] !== null &&
				"type" in event["stop_reason"] &&
				event["stop_reason"]["type"] === "end_turn",
		)
		.map((event, index, ends) => ({
			...completedRun(),
			id: `run_${held.id}_${event.seq}`,
			session_id: held.id,
			turn: index + 1,
			stop_reason: event["stop_reason"] ?? null,
			text: null,
			first_event_seq: (ends[index - 1]?.seq ?? 0) + 1,
			last_event_seq: event.seq,
			started_at: held.events[ends[index - 1]?.seq ?? 0]?.["created_at"] ?? null,
			completed_at: event["created_at"] ?? null,
		}))

const savedDiff = (run: ReturnType<typeof completed>[number]): Json => {
	const path = "/workspace/README.md"
	const before = "# Notes\n"
	const size = Buffer.byteLength(WORKSPACE.get(path) ?? "")
	const changed = run.turn === 1
	return {
		type: "session_run_diff",
		run_id: run.id,
		session_id: run.session_id,
		base_commit_id: changed ? "notes-before" : "notes-after",
		commit_id: "notes-after",
		files: changed
			? [{ path, status: "modified", size, previous_size: Buffer.byteLength(before) }]
			: [],
		file_count: changed ? 1 : 0,
		patch_truncated: false,
		patch: changed
			? `--- a${path}\n+++ b${path}\n@@ -1 +1,3 @@\n # Notes\n+\n+The launch checklist lives in docs/checklist.md.\n`
			: "",
	}
}

const take = (session: Session, incoming: ReadonlyArray<{ readonly [key: string]: Json }>) => {
	for (const each of incoming) {
		if (each["type"] === "user.message") {
			const stored = log(session, { type: "user.message", content: each["content"] ?? [] })
			void answer(session, userText(each))
			void stored
		} else if (each["type"] === "user.tool_confirmation") {
			const call = String(each["tool_use_id"])
			const message = typeof each["deny_message"] === "string" ? each["deny_message"] : null
			void confirmed(session, call, each["result"] !== "deny", message, each["edited_input"])
		} else if (each["type"] === "user.custom_tool_result") {
			void answered(session, each)
		} else if (each["type"] === "user.interrupt") {
			session.endless = undefined
			log(session, { type: "user.interrupt" })
			resting(session, { type: "end_turn" })
		}
	}
}

/** A release's document with the changed input a yes may carry, which no release it was kept from says yet. */
const takingEdits = (document: unknown): Json =>
	JSON.parse(JSON.stringify(document), (key, value: Json) =>
		key === "properties" && typeof value === "object" && value !== null && "deny_message" in value
			? { ...value, edited_input: { type: "object" } }
			: value,
	) as Json

// ---- the routes ------------------------------------------------------------------------------------

type Reply = { readonly status: number; readonly body: Json }
const ok = (body: Json): Reply => ({ status: 200, body })

const uploads = new Map<string, { readonly bytes: Buffer; readonly sha256: string }>()

const mounted = (resource: { readonly [key: string]: Json }) => {
	const file = String(resource["file_id"])
	const upload = uploads.get(file)
	if (upload === undefined) {
		return undefined
	}
	const path = String(resource["mount_path"])
	return {
		id: idOf("res"),
		type: "file",
		file_id: file,
		size: upload.bytes.length,
		sha256: upload.sha256,
		mount_path: path.startsWith("/") ? path : `/mnt/session/uploads/${path}`,
		created_at: now(),
		updated_at: now(),
	}
}

const route = async (
	method: string,
	url: URL,
	body: { readonly [key: string]: Json },
	bytes: Buffer,
	res: http.ServerResponse,
): Promise<Reply | "streamed"> => {
	const path = url.pathname
	const at = (pattern: RegExp) => pattern.exec(path)
	if (method === "POST" && path === "/v1/files") {
		const id = idOf("file")
		const sha256 = createHash("sha256").update(bytes).digest("hex")
		uploads.set(id, { bytes, sha256 })
		return {
			status: 201,
			body: {
				id,
				type: "file",
				filename: url.searchParams.get("filename") ?? "upload",
				content_type: url.searchParams.get("content_type") ?? "application/octet-stream",
				size: bytes.length,
				sha256,
				origin: { type: "upload" },
				created_at: now(),
			},
		}
	}
	const uploadPath = at(/^\/v1\/files\/([^/]+)(\/content)?$/u)
	if (uploadPath !== null) {
		const id = uploadPath[1] ?? ""
		const upload = uploads.get(id)
		if (upload === undefined) {
			return missing(`File ${id} not found.`)
		}
		if (method === "GET" && uploadPath[2] !== undefined) {
			res.writeHead(200, { "content-type": "application/octet-stream" })
			res.end(upload.bytes)
			return "streamed"
		}
		if (method === "DELETE" && uploadPath[2] === undefined) {
			uploads.delete(id)
			return ok({ id, type: "file_deleted" })
		}
	}
	if (method === "GET" && path === "/openapi.json") {
		// STANDIN_RELEASE=newest: the release that can browse a session's saved files (the live host's cannot yet)
		return ok(takingEdits(process.env["STANDIN_RELEASE"] === "newest" ? newest : release))
	}
	if (method === "GET" && path === "/v1/auth/verify") {
		return ok({ type: "authentication_verified", workspace_id: "standin", key_id: "standin" })
	}
	if (method === "GET" && path === "/v1/models") {
		// two models of the stand-in's own, and one for each provider a key is saved for, so the
		// pickers show what a saved key pays for with no real keys anywhere
		const saved = [
			...new Set([...providerCredentials.values()].map(({ body }) => String(body["provider"]))),
		]
		return ok(
			page([
				...["standin/model-1", "standin/model-2"].map((id, i) => ({
					type: "model",
					id,
					provider: "standin",
					display_name: id,
					context_window: 100_000,
					// the second costs more, so a bot changing to it has to ask
					pricing: {
						type: "catalog",
						currency: "USD",
						source: "standin",
						per_million_tokens: {
							input: 1 + i,
							output: 5 + 5 * i,
							cache_read: 0.1,
							cache_write: 1.25,
						},
						tiers: [],
						image_output_per_million_tokens: null,
						long_cache_write_input_multiplier: 2,
					},
				})),
				...saved.map((provider) => ({
					type: "model",
					id: `${provider}/model-1`,
					provider,
					display_name: `${provider} model 1`,
				})),
			]),
		)
	}
	if (method === "POST" && path === "/v1/runs") {
		// one question, answered at once: the first words of what was asked, as a name would be
		const asked = String(body["prompt"] ?? "")
		const [, talk] = /<conversation>\n([^]*)\n<\/conversation>/u.exec(asked) ?? []
		const at = now()
		const answer = (text: string) =>
			ok({
				...completedRun(),
				id: idOf("run"),
				session_id: idOf("ses"),
				turn: 1,
				stop_reason: { type: "end_turn" },
				text,
				first_event_seq: null,
				last_event_seq: null,
				started_at: at,
				completed_at: at,
			})
		if (talk !== undefined) {
			const [, first = ""] = /Person: (.*)/u.exec(talk) ?? []
			return answer(JSON.stringify({ notes: [{ path: "learned.md", text: first }] }))
		}
		const words = asked
			.replaceAll(/<[^>]*>/gu, " ")
			.trim()
			.split(/\s+/u)
			.slice(0, 5)
			.join(" ")
		return answer(`About: ${words}`)
	}
	if (method === "GET" && path === "/v1/usage") {
		const usage = { input_tokens: 120, output_tokens: 40, total_tokens: 160, cost_micro_usd: 900 }
		return ok({
			workspace_id: "standin",
			totals: { requests: 1, ...usage },
			...page([
				{
					id: "usage_one",
					type: "usage_entry",
					workspace_id: "standin",
					session_id: url.searchParams.get("session_id"),
					agent_id: null,
					automation_id: null,
					automation_run_id: null,
					model: FIRST_MODEL,
					...usage,
					occurred_at: now(),
				},
			]),
		})
	}
	if (path === "/v1/environments" && method === "GET") {
		return ok(page([...environments.values()].map(environmentJson)))
	}
	if (path === "/v1/environments" && method === "POST") {
		const made = {
			id: idOf("env"),
			name: String(body["name"] ?? "kira bots"),
			config: (body["config"] ?? {}) as Json,
		}
		environments.set(made.id, made)
		return ok(environmentJson(made))
	}
	const environment = at(/^\/v1\/environments\/([^/]+)$/u)
	if (environment !== null && method === "POST") {
		const held = environments.get(environment[1] ?? "")
		if (held === undefined) {
			return missing(`Environment ${environment[1]} not found.`)
		}
		const next = { ...held, config: (body["config"] ?? held.config) as Json }
		environments.set(held.id, next)
		return ok(environmentJson(next))
	}
	if (path === "/v1/memory_stores" && method === "POST") {
		const id = idOf("memstore")
		stores.set(id, new Map())
		return ok({
			id,
			type: "memory_store",
			name: String(body["name"] ?? ""),
			description: String(body["description"] ?? ""),
			metadata: body["metadata"] ?? {},
			created_at: now(),
			updated_at: now(),
			archived_at: null,
		})
	}
	const store = at(/^\/v1\/memory_stores\/([^/]+)(?:\/memories(?:\/([^/]+))?)?$/u)
	if (store !== null) {
		const [, id = "", memory] = store
		const held = stores.get(id)
		if (held === undefined) {
			return missing(`Memory store ${id} not found.`)
		}
		if (memory === undefined && method === "GET") {
			return ok(page([...held.values()].map(({ content: _content, ...file }) => file)))
		}
		if (memory === undefined) {
			stores.delete(id)
			return ok({ id, type: "memory_store_deleted" })
		}
		const file = held.get(memory)
		if (file === undefined) {
			return missing(`Memory ${memory} not found.`)
		}
		if (method === "DELETE") {
			held.delete(memory)
			return ok({ id: memory, type: "memory_deleted" })
		}
		return ok(file)
	}
	if (path === "/v1/vaults" && method === "GET") {
		return ok(
			page([...vaults.values()].map(({ credentials: _credentials, ...vault }) => vault as Json)),
		)
	}
	if (path === "/v1/vaults" && method === "POST") {
		const made = {
			id: idOf("vlt"),
			display_name: String(body["display_name"] ?? "vault"),
			metadata: (body["metadata"] ?? null) as Json,
			credentials: [] as Array<Json>,
		}
		vaults.set(made.id, made)
		return ok(vaultJson(made))
	}
	const vault = at(
		/^\/v1\/vaults\/([^/]+)(?:\/(credentials|catalog_credentials)(?:\/([^/]+)(\/archive)?)?)?$/u,
	)
	if (vault !== null) {
		// a vault kira made before this was last started: kept as an empty one, so a restart does not orphan it
		const known = vaults.get(vault[1] ?? "")
		if (known === undefined && vault[2] === "credentials" && vault[1] !== undefined) {
			vaults.set(vault[1], {
				id: vault[1],
				display_name: "Restored",
				metadata: {},
				credentials: [],
			})
		}
		const held = vaults.get(vault[1] ?? "")
		if (held === undefined) {
			return missing(`Vault ${vault[1]} not found.`)
		}
		if (vault[2] === undefined && method === "DELETE") {
			vaults.delete(held.id)
			return ok({ id: held.id })
		}
		if (vault[2] === "credentials" && vault[3] === undefined && method === "GET") {
			return ok(page(held.credentials))
		}
		if (vault[2] === "credentials" && vault[3] === undefined && method === "POST") {
			// what the host keeps of a credential is where it applies, never its secret
			const { token, secret: _secret, ...auth } = (body["auth"] ?? {}) as { [key: string]: Json }
			const made: Json = {
				type: "vault_credential",
				id: idOf("cred"),
				vault_id: held.id,
				auth: auth as Json,
				display_name: (body["display_name"] ?? null) as Json,
				metadata: (body["metadata"] ?? {}) as Json,
				custody: "held",
				...stamps,
				archived_at: null,
			}
			held.credentials.push(made)
			if (typeof token === "string" && !doorKeys.has(held.id)) {
				doorKeys.set(held.id, token)
			}
			return ok(made)
		}
		if (vault[2] === "credentials" && vault[3] !== undefined) {
			const found = held.credentials.find((each) => (each as { id?: string }).id === vault[3])
			if (found !== undefined && vault[4] !== undefined && method === "POST") {
				held.credentials = held.credentials.filter((each) => each !== found)
			}
			return found === undefined ? missing("Credential not found.") : ok(found)
		}
	}
	if (path === "/standin/door" && method === "POST") {
		doorAt = String(body["url"])
		return ok({ url: doorAt })
	}
	if (path === "/v1/artifacts" && method === "POST") {
		const made = { id: idOf("artifact"), name: String(body["name"] ?? ""), version: 1 }
		artifacts.set(made.id, made)
		return ok(artifactJson(made))
	}
	{
		const [, id, versions] = /^\/v1\/artifacts\/([^/]+)(\/versions)?$/u.exec(path) ?? []
		if (id !== undefined) {
			const held = artifacts.get(id)
			if (held === undefined) {
				return missing("Artifact not found.")
			}
			if (versions !== undefined && method === "POST") {
				held.version += 1
			}
			return ok(versions === undefined ? artifactJson(held) : versionJson(held))
		}
	}
	if (path === "/v1/agents" && method === "GET") {
		return ok(page([...agents.values()].map(agentJson)))
	}
	if (path === "/v1/agents" && method === "POST") {
		const made: Agent = {
			id: idOf("agent"),
			version: 1,
			name: String(body["name"] ?? "bot"),
			model: {
				id: String((body["model"] as { id?: string } | undefined)?.id ?? FIRST_MODEL),
			},
			system: String(body["system"] ?? ""),
			tools: (body["tools"] ?? []) as ReadonlyArray<Json>,
			mcp_servers: (body["mcp_servers"] ?? []) as ReadonlyArray<Json>,
			skills: (body["skills"] ?? []) as ReadonlyArray<Json>,
			metadata: (body["metadata"] ?? {}) as { [key: string]: string },
			archived_at: null,
		}
		agents.set(made.id, made)
		return ok(agentJson(made))
	}
	const agent = at(/^\/v1\/agents\/([^/]+)(\/archive)?$/u)
	if (agent !== null) {
		const held = agents.get(agent[1] ?? "")
		if (held === undefined) {
			return missing(`Agent ${agent[1]} not found.`)
		}
		if (agent[2] !== undefined) {
			held.archived_at = now()
			return ok(agentJson(held))
		}
		if (method === "POST") {
			held.version += 1
			if (typeof body["name"] === "string") {
				held.name = body["name"]
			}
			if (typeof body["system"] === "string") {
				held.system = body["system"]
			}
			if (Array.isArray(body["tools"])) {
				held.tools = body["tools"]
			}
			if (Array.isArray(body["mcp_servers"])) {
				held.mcp_servers = body["mcp_servers"]
			}
			if (Array.isArray(body["skills"])) {
				held.skills = body["skills"]
			}
			if (typeof body["model"] === "object" && body["model"] !== null) {
				held.model = { id: String((body["model"] as { id?: string }).id ?? held.model.id) }
			}
		}
		return ok(agentJson(held))
	}
	const entry = at(/^\/v1\/catalog_entries(?:\/([^/]+))?$/u)
	if (entry !== null && method === "GET") {
		if (entry[1] === undefined) {
			const wanted = (url.searchParams.get("query") ?? "").toLowerCase()
			const kind = url.searchParams.get("kind") ?? "mcp"
			return ok(
				page(
					CATALOG.flatMap(({ mcp: _mcp, ...summary }) =>
						(summary["kinds"] as ReadonlyArray<string>).includes(kind) &&
						String(summary["name"]).toLowerCase().includes(wanted)
							? [summary]
							: [],
					),
				),
			)
		}
		const found = CATALOG.find((each) => each["id"] === entry[1])
		return found === undefined ? missing("Entry not found.") : ok(found)
	}
	if (path === "/v1/automations/test_tools" && method === "POST") {
		return ok({ checked: 0, problems: [] })
	}
	if (path === "/v1/automations" && method === "POST") {
		const made = { id: idOf("auto"), revision: 1, body, archived: false }
		automations.set(made.id, made)
		return ok(automationJson(made))
	}
	const automation = at(/^\/v1\/automations\/([^/]+)(\/archive|\/run_with_input)?$/u)
	if (automation !== null) {
		const held = automations.get(automation[1] ?? "")
		if (held === undefined) {
			return missing(`Automation ${automation[1]} not found.`)
		}
		if (automation[2] === "/archive") {
			held.archived = true
			return ok(automationJson(held))
		}
		if (automation[2] === "/run_with_input" && method === "POST") {
			// a run that is over at once: its steps are not played (a step that calls kira's door is not made here)
			const run: Run = {
				id: idOf("arun"),
				automation: held.id,
				at: now(),
				input: (body["input"] ?? null) as Json,
				status: "queued",
				steps: [],
				wait: null,
				error: null,
				result: null,
			}
			runs.set(run.id, run)
			// its steps are played after the answer is sent: the run is queued as kira is told of it
			const start = held.body["start"]
			const written = held.body["nodes"]
			setTimeout(() => {
				void play(run, (written ?? {}) as never, typeof start === "string" ? start : null).catch(
					(error: unknown) => {
						process.stdout.write(`RUN ${run.id} failed to play: ${String(error)}\n`)
						run.status = "failed"
						run.error = String(error)
					},
				)
			}, 20)
			// a run has a session of its own
			const named = held.body["agent"]
			const agent =
				typeof named === "string" ? named : String((named as { id?: string } | null)?.id ?? "")
			const opened: Session = {
				files: [],
				id: idOf("sess"),
				model: agents.get(agent)?.model.id ?? FIRST_MODEL,
				ranOn: [],
				vaults: [],
				agent,
				title: String(held.body["name"] ?? "Run"),
				metadata: {},
				events: [],
				watchers: new Set(),
				waiting: [],
			}
			sessions.set(opened.id, opened)
			return ok({
				type: "automation_run",
				id: run.id,
				automation_id: held.id,
				run: runs.size,
				status: "queued",
				trigger: { type: "manual" },
				session_id: opened.id,
			})
		}
		if (method === "POST") {
			held.revision += 1
			held.body = { ...held.body, ...body }
		}
		return ok(automationJson(held))
	}
	const automationRun = at(/^\/v1\/automation_runs\/([^/]+)(\/.*)?$/u)
	if (automationRun !== null) {
		const held = runs.get(automationRun[1] ?? "")
		if (held === undefined) {
			return missing("Run not found.")
		}
		const nodesOf = (): Record<string, never> => {
			const owner = automations.get(held.automation)
			return (owner?.body["nodes"] ?? {}) as Record<string, never>
		}
		if (automationRun[2] === "/approval" && method === "POST") {
			const node = String(body["node"] ?? "")
			const resolution = body["resolution"] === "declined" ? "declined" : "approved"
			if (!(await resolve(held, nodesOf(), node, resolution))) {
				return {
					status: 409,
					body: {
						type: "error",
						error: { type: "conflict_error", message: "It does not wait there." },
					},
				}
			}
		}
		if (automationRun[2] === "/approval" && method === "POST") {
			return ok({
				run_id: held.id,
				resolution: body["resolution"] === "declined" ? "declined" : "approved",
			})
		}
		if (automationRun[2] === "/cancel" && method === "POST") {
			held.status = "cancelled"
			held.wait = null
		}
		// its steps as the wire carries them: plain data
		const steps: Json = structuredClone(held.steps)
		return ok({
			type: "automation_run",
			id: held.id,
			automation_id: held.automation,
			run: 1,
			status: held.status,
			trigger: { type: "manual" },
			agent: null,
			session_id: null,
			error: held.error === null ? null : { message: held.error },
			created_at: held.at,
			steps,
			...(held.wait === null
				? {}
				: {
						wait: {
							...held.wait,
							kind: "approval",
							expires_at: new Date(Date.now() + 86_400_000).toISOString(),
						},
					}),
		})
	}
	if (path === "/v1/sessions" && method === "POST") {
		const named = body["agent"]
		const id = typeof named === "string" ? named : (named as { readonly id?: string }).id
		if (id !== undefined && !agents.has(id)) {
			return missing(`Agent ${id} not found.`)
		}
		const agentId = String(id)
		const { model } = ((body["agent"] as { overrides?: Json } | null)?.overrides ?? {}) as {
			model?: Json
		}
		const files: Array<Json> = []
		for (const item of (body["resources"] ?? []) as ReadonlyArray<{
			readonly [key: string]: Json
		}>) {
			if (item["type"] === "file") {
				const resource = mounted(item)
				if (resource === undefined) {
					return missing("File not found.")
				}
				files.push(resource)
			}
		}
		const made: Session = {
			files,
			id: idOf("sess"),
			model: typeof model === "string" ? model : (agents.get(agentId)?.model.id ?? FIRST_MODEL),
			ranOn: [],
			vaults: (body["vault_ids"] ?? []) as ReadonlyArray<string>,
			store: (
				(body["resources"] ?? []) as ReadonlyArray<{ readonly memory_store_id?: string }>
			).find((each) => each.memory_store_id !== undefined)?.memory_store_id,
			agent: agentId,
			title: typeof body["title"] === "string" ? body["title"] : null,
			metadata: (body["metadata"] ?? {}) as { [key: string]: string },
			events: [],
			watchers: new Set(),
			waiting: [],
		}
		sessions.set(made.id, made)
		take(made, (body["initial_events"] ?? []) as ReadonlyArray<{ readonly [key: string]: Json }>)
		return ok(sessionJson(made))
	}
	const session = at(/^\/v1\/sessions\/([^/]+)(?:\/(.+))?$/u)
	if (session !== null) {
		const held = sessions.get(decodeURIComponent(session[1] ?? ""))
		if (held === undefined) {
			return missing(`Session ${session[1]} not found.`)
		}
		const sub = session[2]
		if (process.env["STANDIN_RELEASE"] === "newest") {
			if (sub === "runs" && method === "GET") {
				const turns = completed(held)
				if (url.searchParams.get("order") === "desc") {
					turns.reverse()
				}
				// One run per page exercises the client's cursor even on a two-turn session.
				const start = Number(url.searchParams.get("page") ?? 0)
				return ok({
					data: turns.slice(start, start + 1),
					next_page: start + 1 < turns.length ? String(start + 1) : null,
				})
			}
			const diff = sub?.match(/^runs\/([^/]+)\/diff$/u)
			if (diff !== undefined && diff !== null && method === "GET") {
				const run = completed(held).find((each) => each.id === diff[1])
				return run === undefined ? missing("Run not found.") : ok(savedDiff(run))
			}
			if (sub === "fork" && method === "POST") {
				// none named: from where its last whole turn ended, as the service does
				const at = body["at_seq"] ?? completed(held).at(-1)?.last_event_seq
				if (typeof at !== "number" || !completed(held).some((each) => each.last_event_seq === at)) {
					return {
						status: 400,
						body: {
							type: "error",
							error: {
								type: "invalid_request_error",
								message: "Choose the end of a completed turn.",
							},
						},
					}
				}
				if (body["title"] === "Retry fork" && !held.forkRefused) {
					held.forkRefused = true
					return {
						status: 409,
						body: {
							type: "error",
							error: { type: "api_error", message: "The first fork attempt failed. Try again." },
						},
					}
				}
				const kept = held.events.slice(0, at)
				const fork: Session = {
					files: [...held.files],
					agent: held.agent,
					model: held.model,
					ranOn: held.ranOn.slice(
						0,
						kept.filter((each) => each.type === "session.status_idle").length,
					),
					vaults: held.vaults,
					id: idOf("sess"),
					title: typeof body["title"] === "string" ? body["title"] : held.title,
					metadata: { ...held.metadata },
					events: kept,
					watchers: new Set(),
					waiting: [],
					from: at,
				}
				sessions.set(fork.id, fork)
				return { status: 201, body: sessionJson(fork) }
			}
		}

		if (sub === undefined && method === "GET") {
			return ok(sessionJson(held))
		}
		if (sub === undefined && method === "POST") {
			if (typeof body["title"] === "string") {
				held.title = body["title"]
			}
			return ok(sessionJson(held))
		}
		if ((sub === "runtime" || sub === "compact") && method === "POST") {
			const started = held.events.filter((each) => each.type === "session.status_running").length
			if (started > held.ranOn.length) {
				return {
					status: 409,
					body: {
						type: "error",
						error: {
							type: "invalid_request_error",
							message: `Session ${held.id} is running a turn. Try again when it is idle.`,
						},
					},
				}
			}
			if (sub === "compact") {
				return ok({
					type: "session_context_changed",
					session_id: held.id,
					change: "compact",
					// one turn is too little to shorten
					changed: held.ranOn.length > 1,
				})
			}
			held.model = String(body["model"])
			return ok(sessionJson(held))
		}
		if (sub === "events" && method === "POST") {
			if (
				held.endless === "deaf" &&
				JSON.stringify(body["events"] ?? []).includes('"user.interrupt"')
			) {
				held.endless = "hears"
				return { status: 503, body: { error: { message: "Not now." } } }
			}
			take(held, (body["events"] ?? []) as ReadonlyArray<{ readonly [key: string]: Json }>)
			return ok({ data: [] })
		}
		if (sub === "events" && method === "GET") {
			const types = url.searchParams.getAll("types[]")
			const desc = url.searchParams.get("order") === "desc"
			const limit = Number(url.searchParams.get("limit") ?? 100)
			const after = Number(url.searchParams.get("after") ?? 0)
			const wanted = held.events.filter(
				(event) => event.seq > after && (types.length === 0 || types.includes(event.type)),
			)
			return ok(page((desc ? wanted.toReversed() : wanted).slice(0, limit)))
		}
		if (sub === "events/stream" && method === "GET") {
			const after = Number(url.searchParams.get("after") ?? 0)
			res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
			// told at once that it is open, though there may be nothing new to say
			res.flushHeaders()
			const send = (event: Json) => res.write(`data: ${JSON.stringify(event)}\n\n`)
			for (const event of held.events.filter((each) => each.seq > after)) {
				send(event)
			}
			const watcher = (event: Event) => send(event)
			held.watchers.add(watcher)
			res.on("close", () => held.watchers.delete(watcher))
			// the host ends each stream after a few minutes: the screen asks again from where it was
			setTimeout(() => res.end(), 120_000)
			return "streamed"
		}
		if (sub === "workspace/files" && method === "GET") {
			const folder =
				(url.searchParams.get("path") ?? "/workspace").replace(/\/+$/u, "") || "/workspace"
			const names = new Map<string, "file" | "directory">()
			for (const file of [...WORKSPACE.keys()].filter((each) => each.startsWith(`${folder}/`))) {
				const rest = file.slice(folder.length + 1)
				names.set(rest.split("/")[0] ?? "", rest.includes("/") ? "directory" : "file")
			}
			if (names.size === 0) {
				return missing(`No saved directory at ${folder}.`)
			}
			return ok({
				data: [...names.entries()]
					.toSorted(([a], [b]) => a.localeCompare(b))
					.map(([name, type]) => ({
						type,
						name,
						path: `${folder}/${name}`,
						size: type === "file" ? (WORKSPACE.get(`${folder}/${name}`)?.length ?? 0) : null,
					})),
				next_page: null,
			})
		}
		if (sub === "workspace/files/content" && method === "GET") {
			const path = url.searchParams.get("path") ?? ""
			const content = WORKSPACE.get(path)
			return content === undefined
				? missing(`No saved file at ${path}.`)
				: ok({
						...(process.env["STANDIN_RELEASE"] === "newest"
							? {
									type: "session_workspace_file",
									path,
									size: Buffer.byteLength(content),
									sha256: createHash("sha256").update(content).digest("hex"),
								}
							: {}),
						encoding: "utf8",
						content,
					})
		}
		if (sub === "workspace/search" && method === "GET") {
			const query = url.searchParams.get("query") ?? ""
			const matches = [...WORKSPACE].flatMap(([path, text]) =>
				text
					.split("\n")
					.flatMap((line, index) =>
						query !== "" && line.includes(query) ? [{ path, line: index + 1, text: line }] : [],
					),
			)
			return ok({ matches, truncated: false })
		}
		if (sub === "usage") {
			return ok({
				type: "session_usage",
				scope: "session",
				session_id: held.id,
				requests_started: held.events.length,
				requests_settled: held.events.length,
				unpriced_requests: 0,
				unreported_usage_requests: 0,
				known_cost_micro_usd: 1200 * held.events.length,
				recorded_usage: {
					input_tokens: 120 * held.events.length,
					output_tokens: 40 * held.events.length,
				},
				recorded_since: null,
			})
		}
		if (sub === "usage/requests") {
			// one request a turn that is over, the newest first: each reads a little more than the last
			const ended = held.events.filter((each) => each.type === "session.status_idle")
			return ok(
				page(
					ended
						.map((each, index) => ({
							...ranOn(held, index),
							type: "model_request_usage",
							id: `request_${index + 1}`,
							session_id: held.id,
							turn: index + 1,
							sequence: index + 1,
							status: "settled",
							started_at: each["created_at"] ?? null,
							settled_at: each["created_at"] ?? null,
							usage: {
								input_tokens: 400,
								output_tokens: 600,
								cache_read_input_tokens: 24_000 * (index + 1),
							},
							pricing: { type: "unknown", reason: "unlisted_model" },
							cost: { type: "provider_reported", micro_usd: 12_000 },
						}))
						.toReversed(),
				),
			)
		}
		if (sub === "outputs/history") {
			return ok(page([]))
		}
		if (sub === "outputs") {
			// nothing saved: the files a turn left, none
			return ok({
				type: "session_outputs",
				session_id: held.id,
				turn: held.events.filter((each) => each.type === "session.status_running").length,
				status: "none",
				reason: null,
				files: [],
				skipped: [],
				recorded_at: now(),
			})
		}
		if (sub === "archive") {
			return ok({ id: held.id })
		}
		if (sub === "resources" && method === "GET") {
			return ok(page(held.files))
		}
		if (sub === "resources" && method === "POST") {
			if (body["type"] === "file") {
				const resource = mounted(body)
				if (resource === undefined) {
					return missing("File not found.")
				}
				held.files.push(resource)
				return { status: 201, body: resource }
			}
			return ok({ id: idOf("res") })
		}
	}
	if (path === "/v1/provider_credentials" && method === "GET") {
		return ok(page([...providerCredentials.values()].map(({ body }) => body)))
	}
	if (path === "/v1/provider_credentials" && method === "POST") {
		const provider = String(body["provider"] ?? "unknown")
		const key = String(body["key"] ?? "")
		if (key === "bad") {
			// what the provider answers a key it doesn't take, as the service says it: a 400 whose
			// words name the key's owner, so kira can say "<Provider> refused that key"
			return {
				status: 400,
				body: {
					type: "error",
					error: { type: "invalid_request_error", message: `${provider} refused that key.` },
					request_id: "standin",
				},
			}
		}
		const definition = body["definition"]
		const described =
			definition !== null && typeof definition === "object" && !Array.isArray(definition)
				? definition
				: null
		const bodyOf = {
			type: "provider_credential",
			id: "",
			provider,
			display_name: String(body["display_name"] ?? provider),
			source: described === null ? "curated" : "custom",
			base_url:
				described === null || !("base_url" in described) ? null : String(described["base_url"]),
			format: null,
			metadata: body["metadata"] ?? {},
			...stamps,
		}
		const id = `pcrd_${Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
			byte.toString(16).padStart(2, "0"),
		).join("")}`
		bodyOf["id"] = id
		providerCredentials.set(id, { id, body: bodyOf })
		return { status: 201, body: bodyOf }
	}
	const credential = at(/^\/v1\/provider_credentials\/([^/]+)$/u)
	if (credential !== null) {
		const held = providerCredentials.get(credential[1] ?? "")
		if (held === undefined) {
			return missing("Credential not found.")
		}
		if (method === "GET") {
			return ok(held.body)
		}
		if (method === "POST") {
			const merged: Record<string, Json> = {}
			for (const source of [held.body["metadata"], body["metadata"]]) {
				if (typeof source !== "object" || source === null || Array.isArray(source)) {
					continue
				}
				for (const [name, value] of Object.entries(source)) {
					merged[name] = value
				}
			}
			held.body["metadata"] = merged
			return { status: 200, body: held.body }
		}
		if (method === "DELETE") {
			providerCredentials.delete(held.id)
			return ok({ id: held.id, type: "provider_credential_deleted" })
		}
	}
	if (method === "GET" && path.startsWith("/v1/") && path.split("/").length === 3) {
		return ok(page([]))
	}
	return {
		status: 404,
		body: {
			type: "error",
			error: {
				type: "not_found_error",
				message: `${method} ${path} is not scripted by the stand-in.`,
			},
		},
	}
}

const stamps = { created_at: "2026-12-15T00:00:00.000Z", updated_at: "2026-12-15T00:00:00.000Z" }

interface Artifact {
	readonly id: string
	readonly name: string
	version: number
}

const artifactJson = (held: Artifact): Json => ({
	type: "artifact",
	id: held.id,
	name: held.name,
	version: held.version,
	made_from: null,
	file_count: 0,
	total_bytes: 0,
	files: [],
	...stamps,
})

const versionJson = (held: Artifact): Json => ({
	type: "artifact_version",
	artifact_id: held.id,
	version: held.version,
	made_from: null,
	file_count: 0,
	total_bytes: 0,
	files: [],
	created_at: stamps.created_at,
})

const agentJson = (held: Agent): Json => ({
	type: "agent",
	id: held.id,
	version: held.version,
	name: held.name,
	harness: "pi",
	model: held.model,
	system: held.system,
	description: "",
	tools: held.tools,
	mcp_servers: held.mcp_servers,
	skills: held.skills,
	metadata: held.metadata,
	...stamps,
	archived_at: held.archived_at,
})

const environmentJson = (held: { id: string; name: string; config: Json }): Json => ({
	type: "environment",
	id: held.id,
	version: 1,
	name: held.name,
	description: "",
	config: {
		type: "cloud",
		networking: { type: "unrestricted" },
		...(held.config as { [key: string]: Json }),
	},
	metadata: {},
	...stamps,
	archived_at: null,
})

const vaultJson = (held: { id: string; display_name: string; metadata: Json }): Json => ({
	type: "vault",
	id: held.id,
	display_name: held.display_name,
	metadata: held.metadata ?? {},
	custody: { storing: 0, held: 1, erasing: 0 },
	...stamps,
	archived_at: null,
})

const sessionJson = (held: Session): Json => ({
	type: "session",
	id: held.id,
	status: "idle",
	environment_id: [...environments.keys()][0] ?? "env_standin",
	title: held.title ?? "",
	turn: held.events.filter((each) => each.type === "session.status_running").length,
	usage: { input_tokens: 120 * held.events.length, output_tokens: 40 * held.events.length },
	mcp_server_credentials: [],
	machine_credentials: [],
	metadata: held.metadata,
	...stamps,
	archived_at: null,
	agent: agentOf(held.agent),
	overrides: { model: { id: held.model } },
	resources: [],
})

const automationJson = (held: {
	id: string
	revision: number
	body: { readonly [key: string]: Json }
	archived: boolean
}): Json => ({
	type: "automation",
	id: held.id,
	name: String(held.body["name"] ?? "automation"),
	description: "",
	environment_id: String(held.body["environment_id"] ?? "env_standin"),
	schedule: null,
	status: held.archived ? "archived" : "active",
	pause_reason: null,
	revision: held.revision,
	last_run_at: null,
	metadata: (held.body["metadata"] ?? {}) as Json,
	...stamps,
	archived_at: held.archived ? now() : null,
	agent: (held.body["agent"] ?? null) as Json,
	initial_events:
		Array.isArray(held.body["initial_events"]) && held.body["initial_events"].length > 0
			? (held.body["initial_events"] as Json)
			: [
					{
						type: "user.message",
						content: [{ type: "text", text: String(held.body["name"] ?? "Run") }],
					},
				],
	resources: [],
	vault_ids: [],
	mcp_server_credentials: [],
	machine_credentials: [],
	custom_tools: "refuse",
	approvals: "refuse",
	run_count: 0,
	upcoming_runs_at: [],
})

/**
 * Three apps a server may be connected to: two sign in with an account (the third, "standin", at the
 * stand-in app's own pages: see standin-app.ts), one takes a key.
 */
const CATALOG: ReadonlyArray<{ readonly [key: string]: Json }> = [
	{
		id: "notes",
		type: "catalog_entry",
		name: "Notes",
		domain: "notes.example",
		kinds: ["mcp"],
		tier: "curated",
		categories: ["productivity"],
		mcp: {
			url: "https://mcp.notes.example/mcp",
			authentication: [
				{ kind: "oauth", label: "Sign in with Notes", permissions: "Read and write your notes" },
			],
			registration: "dynamic",
			status: "active",
		},
	},
	{
		id: "standin",
		type: "catalog_entry",
		name: "Stand-in app",
		domain: "localhost",
		kinds: ["mcp"],
		tier: "curated",
		categories: ["testing"],
		mcp: {
			url: `http://localhost:${PORT}${APP_PATH}/mcp`,
			authentication: [
				{
					kind: "oauth",
					label: "Sign in with the stand-in",
					permissions: "Read and write its notes",
				},
			],
			registration: "dynamic",
			status: "active",
		},
	},
	{
		id: "tracker",
		type: "catalog_entry",
		name: "Tracker",
		domain: "tracker.example",
		kinds: ["mcp"],
		tier: "curated",
		categories: ["engineering"],
		mcp: {
			url: "https://mcp.tracker.example/mcp",
			authentication: [
				{ kind: "header", label: "API key", header: "Authorization", format: "bearer" },
			],
			registration: "key",
			status: "active",
		},
	},
]

const agentOf = (id: string): Json => {
	const held = agents.get(id)
	if (held !== undefined && process.env["STANDIN_RELEASE"] !== "newest") {
		return agentJson(held)
	}
	return {
		id,
		type: "agent",
		version: held?.version ?? 1,
		name: held?.name ?? "",
		harness: "pi",
		model: held?.model ?? { id: FIRST_MODEL },
		system: held?.system ?? "",
		description: "",
		mcp_servers: held?.mcp_servers ?? [],
		tools: held?.tools ?? [],
	}
}

/** One request the stand-in answers: what of the body it reads, and what it notes of its reply. */
const serve = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
	const url = new URL(req.url ?? "/", "http://standin")
	const chunks: Array<Buffer> = []
	for await (const chunk of req) {
		chunks.push(chunk as Buffer)
	}
	const bytes = Buffer.concat(chunks)
	const text = url.pathname === "/v1/files" ? "" : bytes.toString("utf8")
	let body: { readonly [key: string]: Json } = {}
	try {
		body = text === "" ? {} : (JSON.parse(text) as { readonly [key: string]: Json })
	} catch {
		// Only JSON requests have fields to read.
	}
	const method = req.method ?? "GET"
	// the stand-in app that signs people in, beside the agent service's own calls
	if (standinApp(method, url, `http://${req.headers.host ?? "localhost"}`, res)) {
		return
	}
	let reply: Reply | "streamed"
	try {
		reply = await route(method, url, body, bytes, res)
	} catch (error) {
		process.stdout.write(`FAILED ${method} ${url.pathname}: ${String(error)}\n`)
		res.writeHead(500, { "content-type": "application/json" })
		res.end(
			JSON.stringify({
				type: "error",
				error: { type: "api_error", message: "The stand-in failed on this call." },
			}),
		)
		return
	}
	if (reply === "streamed") {
		return
	}
	if (reply.status === 404 && !/not found|No saved/iu.test(JSON.stringify(reply.body))) {
		process.stdout.write(`UNSCRIPTED ${method} ${url.pathname}\n`)
	}
	if (reply.status < 300) {
		check(method.toLowerCase(), url.pathname, reply.body)
	}
	res.writeHead(reply.status, { "content-type": "application/json" })
	res.end(JSON.stringify(reply.body))
}

export const startStandin = (port: number): Promise<http.Server> => {
	const { promise, resolve } = Promise.withResolvers<http.Server>()
	const server = http
		.createServer((req, res) => {
			void serve(req, res)
		})
		// this machine's own alone: it answers anybody, with whatever a stage told it
		.listen(port, "127.0.0.1", () => {
			resolve(server)
		})
	return promise
}

process.on("uncaughtException", (error) => {
	process.stdout.write(`STAYING UP after an uncaught error: ${String(error)}\n`)
})
process.on("unhandledRejection", (error) => {
	process.stdout.write(`STAYING UP after an unhandled rejection: ${String(error)}\n`)
})

if (import.meta.main) {
	if (process.argv[3] !== undefined) {
		doorAt = `http://localhost:${Number(process.argv[3])}/bot/mcp`
	}
	await startStandin(PORT)
	process.stdout.write(`agent-service stand-in on http://localhost:${PORT}\n`)
}
