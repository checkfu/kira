import { spawn } from "node:child_process"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { createInterface } from "node:readline"
import { Schema } from "effect"

// A coding agent with no model, for the walk of a person's own computer (pathsMachine.ts): it speaks
// the agent protocol over its stdio, one message a line, and does only what its words say.
//   "Change note.txt to blue"                  asks, and on a yes writes the file; two such are asked at once
//   "Change list.txt: tea to milk, then a to b"    one call that says a second edit after the first
//   "Change list.txt: tea to milk, rather tea to b"  one call that says another edit in place of the first
//   "Change many.txt in 60 places"             one call with an edit of each of its first 60 lines
//   "Open http://localhost:3000 in the browser"      with the browser it was given: says what came of it
//   "Read the page in the browser"
//   "Use up your plan for 20 seconds"          refuses the turn as a plan with nothing left is, until then
// To anything else it answers with what note.txt says where it works.

/** Where it says what it was told, one JSON line each: the walk reads where it works and who it is. */
const LOG = process.env["SCRIPTED_AGENT_LOG"]

const note = (what: Readonly<Record<string, Schema.Json>>) => {
	if (LOG !== undefined) {
		appendFileSync(LOG, `${JSON.stringify({ pid: process.pid, cwd: process.cwd(), ...what })}\n`)
	}
}

const Id = Schema.Union([Schema.Finite, Schema.String])
/** A tool server it is given: one it starts has a command, one it only asks has none. */
const ToolServer = Schema.Struct({
	name: Schema.String,
	command: Schema.optionalKey(Schema.String),
	args: Schema.optionalKey(Schema.Array(Schema.String)),
	env: Schema.optionalKey(
		Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String })),
	),
})
const Heard = Schema.fromJsonString(
	Schema.Struct({
		id: Schema.optionalKey(Id),
		method: Schema.optionalKey(Schema.String),
		params: Schema.optionalKey(
			Schema.Struct({
				prompt: Schema.optionalKey(
					Schema.Array(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
				),
				mcpServers: Schema.optionalKey(Schema.Array(ToolServer)),
			}),
		),
		result: Schema.optionalKey(
			Schema.Struct({
				outcome: Schema.optionalKey(Schema.Struct({ optionId: Schema.optionalKey(Schema.String) })),
			}),
		),
	}),
)
type Heard = typeof Heard.Type
const read = Schema.decodeUnknownSync(Heard)

const SESSION = "scripted"

const send = (message: Readonly<Record<string, Schema.Json>>) => {
	process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)
}
const update = (said: Readonly<Record<string, Schema.Json>>) => {
	send({ method: "session/update", params: { sessionId: SESSION, update: said } })
}
const say = (text: string) => {
	update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: `${text}\n\n` } })
}

/** A change it asked about: the call it is, and what a yes writes. */
interface Wanted {
	readonly call: string
	readonly file: string
	readonly after: string
}
const wanted = new Map<typeof Id.Type, Wanted>()
/** The turn under way, which ends once all it asked is answered. */
let turn: typeof Id.Type | undefined
/** Whether this conversation was begun by a run of it before this one. */
let again = false
let asked = 0

const endTurn = () => {
	if (turn !== undefined && wanted.size === 0) {
		send({ id: turn, result: { stopReason: "end_turn" } })
		turn = undefined
	}
}

interface Edit {
	readonly before: string
	readonly after: string
}

/** Says a call that changes a file, once for each telling of its edits, and asks about it by its name alone. */
const ask = (file: string, tellings: ReadonlyArray<ReadonlyArray<Edit>>) => {
	asked += 1
	const id = `ask-${asked}`
	// a call's name is its own, also where its session was begun by another run of this program
	const call = `call-${process.pid}-${asked}`
	const about = {
		toolCallId: call,
		title: `Edit ${file}`,
		kind: "edit",
		status: "pending",
		rawInput: { file_path: file },
	}
	for (const [at, edits] of tellings.entries()) {
		update({
			sessionUpdate: at === 0 ? "tool_call" : "tool_call_update",
			...about,
			content: edits.map(({ before, after }) => ({
				type: "diff",
				path: file,
				oldText: before,
				newText: after,
			})),
		})
	}
	// the last telling is all it does
	const after = (tellings.at(-1) ?? []).reduce(
		(text, edit) => text.replace(edit.before, edit.after),
		readFileSync(file, "utf8"),
	)
	wanted.set(id, { call, file, after })
	send({
		id,
		method: "session/request_permission",
		params: {
			sessionId: SESSION,
			toolCall: about,
			options: [
				{ optionId: "yes", name: "Allow once", kind: "allow_once" },
				{ optionId: "always", name: "Allow always", kind: "allow_always" },
				{ optionId: "no", name: "Deny", kind: "reject_once" },
			],
		},
	})
}

/** How long these words say its plan has nothing left, in seconds. */
const USED_UP = /Use up your plan for (\d+) seconds/u

const IN_PLACES = /(\w+\.txt) in (\d+) places/u
const TWO_EDITS = /(\w+\.txt): (\w+) to (\w+), (then|rather) (\w+) to (\w+)/u

/** Asks for every change these words name. */
const askFor = (words: string) => {
	const [, file, before = "", after = "", how, before2 = "", after2 = ""] =
		TWO_EDITS.exec(words) ?? []
	if (file !== undefined) {
		const first = { before, after }
		const second = { before: before2, after: after2 }
		ask(file, [[first], how === "then" ? [first, second] : [second]])
	}
	const [, many, places = "0"] = IN_PLACES.exec(words) ?? []
	if (many !== undefined) {
		const lines = readFileSync(many, "utf8").split("\n").slice(0, Number(places))
		ask(many, [lines.map((line) => ({ before: line, after: `new ${line}` }))])
	}
	for (const [, whole = "", word = ""] of words.matchAll(/(\w+\.txt) to (\w+)/gu)) {
		ask(whole, [[{ before: readFileSync(whole, "utf8"), after: `${word}\n` }]])
	}
}

const answered = (id: typeof Id.Type, option: string | undefined) => {
	const one = wanted.get(id)
	if (one === undefined) {
		return
	}
	wanted.delete(id)
	const isAllowed = option === "yes" || option === "always"
	if (isAllowed) {
		writeFileSync(one.file, one.after)
	}
	// once the file is as it will be: the walk reads it then
	note({ answered: one.file, option: option ?? null })
	update({
		sessionUpdate: "tool_call_update",
		toolCallId: one.call,
		status: isAllowed ? "completed" : "failed",
	})
	say(isAllowed ? `I changed ${one.file}.` : `I left ${one.file} as it was.`)
	endTurn()
}

const readTool = Schema.decodeUnknownSync(
	Schema.fromJsonString(
		Schema.Struct({
			id: Schema.optionalKey(Id),
			result: Schema.optionalKey(
				Schema.Struct({
					content: Schema.optionalKey(
						Schema.Array(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
					),
				}),
			),
		}),
	),
)

/** Starts the tool server of its browser, as any agent does, and asks it by a line each. */
const startTools = ({ command = "", args = [], env = [] }: typeof ToolServer.Type) => {
	const child = spawn(command, args, {
		stdio: ["pipe", "pipe", "inherit"],
		env: { ...process.env, ...Object.fromEntries(env.map(({ name, value }) => [name, value])) },
	})
	const waiting = new Map<typeof Id.Type, (said: string) => void>()
	createInterface({ input: child.stdout }).on("line", (line) => {
		const { id, result } = readTool(line)
		if (id !== undefined) {
			waiting.get(id)?.((result?.content ?? []).map(({ text = "" }) => text).join("\n"))
			waiting.delete(id)
		}
	})
	const tell = (message: Readonly<Record<string, Schema.Json>>) => {
		child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`)
	}
	let last = 0
	const call = (method: string, params: Schema.Json) =>
		new Promise<string>((resolve) => {
			last += 1
			waiting.set(last, resolve)
			tell({ id: last, method, params })
		})
	const ready = call("initialize", {
		protocolVersion: "2025-06-18",
		capabilities: {},
		clientInfo: { name: "Scripted agent", version: "1.0.0" },
	}).then(() => tell({ method: "notifications/initialized" }))
	return {
		use: async (name: string, given: Readonly<Record<string, string>>) => {
			await ready
			return call("tools/call", { name, arguments: given })
		},
		stop: () => void child.kill(),
	}
}
let browser: ReturnType<typeof startTools> | undefined

/** What these words ask of its browser; undefined where they ask nothing of it. */
const browsed = (words: string): Promise<string> | undefined => {
	const address = /Open (http\S+) in the browser/u.exec(words)?.[1]
	return address !== undefined
		? browser?.use("open", { address })
		: words.includes("Read the page in the browser")
			? browser?.use("read", {})
			: undefined
}

const hear = ({ id, method, params, result }: Heard) => {
	if (id === undefined) {
		return
	}
	switch (method) {
		case undefined: {
			answered(id, result?.outcome?.optionId)
			return
		}
		case "initialize": {
			send({
				id,
				result: {
					protocolVersion: 1,
					agentInfo: { name: "Scripted agent", version: "1.0.0" },
					authMethods: [],
					agentCapabilities: { loadSession: true },
				},
			})
			return
		}
		case "session/new":
		case "session/load": {
			again = method === "session/load"
			note({ began: method })
			const given = params?.mcpServers?.find(({ name }) => name === "browser")
			browser = given === undefined ? undefined : startTools(given)
			send({ id, result: { sessionId: SESSION } })
			return
		}
		case "session/prompt": {
			turn = id
			const words = (params?.prompt ?? []).map(({ text = "" }) => text).join("\n")
			const seconds = USED_UP.exec(words)?.[1]
			if (seconds !== undefined) {
				const resetsAt = new Date(Date.now() + Number(seconds) * 1000).toISOString()
				const message = "You have reached your limit."
				send({ id, error: { code: -32_003, message, data: { resetsAt } } })
				turn = undefined
				return
			}
			const browsing = browsed(words)
			if (browsing !== undefined) {
				void browsing.then((said) => {
					say(said)
					endTurn()
				})
				return
			}
			askFor(words)
			if (wanted.size === 0) {
				const says = readFileSync("note.txt", "utf8").trim()
				say(`${again ? "Here again" : "Hello"}: note.txt says ${says}.`)
				endTurn()
			}
			return
		}
		default: {
			send({ id, error: { code: -32_601, message: `Method not found: ${method}` } })
		}
	}
}

createInterface({ input: process.stdin })
	.on("line", (line) => {
		if (line.trim() !== "") {
			hear(read(line))
		}
	})
	.on("close", () => browser?.stop())
