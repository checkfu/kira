// A tiny agent that speaks ACP over its stdio, one JSON-RPC message a line, so
// the connector's client is tested against a real process and real pipes. What
// it does is chosen by FAKE_ACP_MODE, never by arguments.

import * as Schema from "effect/Schema"
import { appendFileSync, existsSync, writeFileSync } from "node:fs"

const mode = process.env.FAKE_ACP_MODE ?? "ok"
// how long a "slow" turn takes, in milliseconds
const delay = Number(process.env.FAKE_ACP_DELAY ?? "500")
// where a test has this write the MCP servers each session was opened with, one JSON line each
const serversFile = process.env.FAKE_ACP_SERVERS
// where a test has this write what each session was opened with beside the protocol's own words
const metaFile = process.env.FAKE_ACP_META
// whether it says it takes an MCP server over HTTP
const takesHttp = process.env.FAKE_ACP_HTTP === "1"
// where a test has this say its process id, to see when it is gone
const pidFile = process.env.FAKE_ACP_PID
if (pidFile !== undefined) {
	writeFileSync(pidFile, String(process.pid))
}

/** What it asks to run in "load-works" mode. */
const COMMAND = "date +%A"

const write = (message: unknown) => {
	process.stdout.write(`${JSON.stringify(message)}\n`)
}

const answer = (id: number, result: unknown) => write({ jsonrpc: "2.0", id, result })
const fail = (id: number, code: number, message: string, data?: Schema.Json) =>
	write({
		jsonrpc: "2.0",
		id,
		error: { code, message, ...(data === undefined ? {} : { data }) },
	})

const say = (sessionId: string, update: unknown) =>
	write({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update } })

const Wire = Schema.Struct({
	jsonrpc: Schema.optionalKey(Schema.String),
	id: Schema.optionalKey(Schema.Union([Schema.Finite, Schema.String])),
	result: Schema.optionalKey(
		Schema.Struct({
			outcome: Schema.optionalKey(
				Schema.Struct({ outcome: Schema.String, optionId: Schema.optionalKey(Schema.String) }),
			),
		}),
	),
	method: Schema.optionalKey(Schema.String),
	params: Schema.optionalKey(
		Schema.Struct({
			sessionId: Schema.optionalKey(Schema.String),
			modeId: Schema.optionalKey(Schema.String),
			cwd: Schema.optionalKey(Schema.String),
			cursor: Schema.optionalKey(Schema.String),
			configId: Schema.optionalKey(Schema.String),
			value: Schema.optionalKey(Schema.String),
			mcpServers: Schema.optionalKey(Schema.Unknown),
			_meta: Schema.optionalKey(Schema.Unknown),
			prompt: Schema.optionalKey(
				Schema.Array(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
			),
		}),
	),
})
type Wire = typeof Wire.Type
const readWire = Schema.decodeUnknownSync(Schema.fromJsonString(Wire))

// in "ask" mode: the prompt id awaiting its end, and the ask id awaiting its answer
let promptId: number | null = null
let askId: number | null = null
/** The command it asked about, in "load-works" mode: its call, and the session it is of. */
let wanted: { readonly sessionId: string; readonly toolCallId: string } | null = null
/** What it was told to call the kira it was given. */
let givenKira = "kira"

/**
 * Its ways of working, where it has any: it begins in the first, however it worked before. "new"
 * says them of a new session only; "edit" can no longer plan. With "asks" it begins in one that asks
 * nothing, as one does when left to itself, and offers one that asks first.
 */
const ways = process.env.FAKE_ACP_MODES
const modes =
	ways === "asks"
		? {
				modes: {
					currentModeId: "auto",
					availableModes: [
						{ id: "auto", name: "Auto", description: null },
						{ id: "default", name: "Ask first", description: null },
					],
				},
			}
		: ways !== undefined
			? {
					modes: {
						currentModeId: "edit",
						availableModes: [
							{ id: "edit", name: "Accept edits", description: null },
							...(ways === "edit"
								? []
								: [{ id: "plan", name: "Plan", description: "Reads and proposes" }]),
						],
					},
				}
			: {}
const modeFile = process.env.FAKE_ACP_MODE_FILE

/**
 * What it lets its person set, in the shape the two agents offered by name say it, from their
 * published sources: one list of selects by category, how it works among them, sent whole again after
 * each change. Its smaller model can't think hard, so picking it moves that too. "one" has one model.
 */
const settable = process.env.FAKE_ACP_OPTIONS
const setTo = new Map([
	["model", "small"],
	["effort", "low"],
])
const choice = (value: string, name: string) => ({ value, name, description: null })
const settings = () =>
	settable === undefined
		? {}
		: {
				configOptions: [
					{
						id: "model",
						name: "Model",
						category: "model",
						type: "select",
						currentValue: setTo.get("model"),
						options: [
							{ group: "all", name: "All", options: [choice("small", "Small 5")] },
							...(settable === "one"
								? []
								: [{ group: "new", name: "New", options: [choice("large", "Large 5")] }]),
						],
					},
					{
						id: "effort",
						name: "Reasoning effort",
						category: "thought_level",
						type: "select",
						currentValue: setTo.get("effort"),
						options: [
							choice("low", "Low"),
							...(setTo.get("model") === "large" ? [choice("high", "High")] : []),
						],
					},
					{
						id: "mode",
						name: "Mode",
						category: "mode",
						type: "select",
						currentValue: "edit",
						options: [choice("edit", "Accept edits")],
					},
					{ id: "fast", name: "Fast", type: "boolean", currentValue: false },
				],
			}

/** The commands it takes, as it lists them just after a session begins and while one is loaded. */
const sayCommands = (sessionId: string) => {
	if (process.env.FAKE_ACP_COMMANDS !== undefined) {
		say(sessionId, {
			sessionUpdate: "available_commands_update",
			availableCommands: [
				{ name: "compact", description: "Shorten the conversation so far", input: null },
				{
					name: "team:review",
					description: "Review the changes",
					input: { hint: "[what to look at]" },
				},
				{ name: "two words", description: "Can't be typed as one", input: null },
			],
		})
	}
}

/**
 * What a turn used, as the two agents offered by name say it, from their published sources: one counts
 * what it read from the cache "within" its input, the other "beside" it. The total is the same.
 */
const usage = process.env.FAKE_ACP_USAGE
const used =
	usage === undefined
		? {}
		: {
				usage: {
					totalTokens: 1000,
					inputTokens: usage === "within" ? 970 : 12,
					outputTokens: 30,
					cachedReadTokens: 900,
					cachedWriteTokens: 58,
				},
				_meta: {
					quota: {
						token_count: { totalTokens: 1000 },
						model_usage: [
							{ model: "small", token_count: { totalTokens: 20 } },
							{ model: "big", token_count: { totalTokens: 980 } },
						],
					},
				},
			}
const limits = {
	pools: [
		{
			poolId: "plan",
			label: "Plan usage",
			state: "available",
			meters: [
				{
					meterId: "five_hour",
					label: "5-hour limit",
					usedPercent: 62,
					resetsAt: "2026-12-24T21:00:00Z",
					status: "ok",
				},
				{ meterId: "credits", label: "Credits", used: 5, limit: 20, status: "a word not known" },
				// it says nothing of this one but that it is there
				{ meterId: "silent" },
			],
		},
	],
}
/** Said before every turn's end: how full its context is by then. */
let full = 0

const endTurn = (id: number) => {
	if (usage !== undefined) {
		full += 40_000
		say("fake_session_1", { sessionUpdate: "usage_update", used: full, size: 200_000 })
	}
	answer(id, { stopReason: "end_turn", ...used })
}
let refusedOnce = false
let wrote = 0

const outstanding = new Set<string | number>()
const replies = process.env.FAKE_ACP_REPLIES
const onMessage = (message: Wire) => {
	if (
		mode === "two-asks" &&
		message.method === undefined &&
		message.id !== undefined &&
		promptId !== null
	) {
		const outcome = message.result?.outcome
		if (replies !== undefined) {
			appendFileSync(
				replies,
				JSON.stringify([message.id, outcome?.optionId ?? outcome?.outcome]) + "\n",
			)
		}
		outstanding.delete(message.id)
		if (outstanding.size === 0) {
			endTurn(promptId)
		}
		return
	}
	// an answer to the ask: the turn ends on whatever was picked
	if (message.method === undefined && message.id !== undefined && askId !== null) {
		if (message.id === askId) {
			if (replies !== undefined) {
				appendFileSync(replies, `${JSON.stringify(message.result?.outcome)}\n`)
			}
			if (wanted !== null) {
				// on a yes the command runs, which leaves a line where it ran, and it says what came of it
				const { sessionId, toolCallId } = wanted
				const ran = message.result?.outcome?.optionId === "allow_once"
				if (ran) {
					appendFileSync("ran", `${COMMAND}\n`)
				}
				say(sessionId, {
					sessionUpdate: "tool_call_update",
					toolCallId,
					status: ran ? "completed" : "failed",
				})
				say(sessionId, {
					sessionUpdate: "agent_message_chunk",
					content: { type: "text", text: ran ? "It is Friday." : "I was not let." },
				})
				wanted = null
			}
			endTurn(promptId ?? askId)
		}
		return
	}
	if (message.method === undefined) {
		return
	}
	const { id } = message
	if (typeof id !== "number") {
		return
	}
	switch (message.method) {
		case "initialize": {
			answer(id, {
				protocolVersion: 1,
				agentInfo: { name: "Fake", version: process.env.FAKE_ACP_VERSION ?? "1.2.3" },
				authMethods: [],
				agentCapabilities: {
					loadSession: mode.startsWith("load"),
					...(mode === "load-history" ? { sessionCapabilities: { list: {} } } : {}),
					mcpCapabilities: { http: takesHttp },
					...(usage === undefined ? {} : { quota: {} }),
				},
			})
			return
		}
		case "session/new": {
			givenKira =
				/"name":"(kira[^"]*)"/u.exec(JSON.stringify(message.params?.mcpServers ?? null))?.[1] ??
				givenKira
			if (serversFile !== undefined) {
				appendFileSync(serversFile, `${JSON.stringify(message.params?.mcpServers ?? null)}\n`)
			}
			if (metaFile !== undefined) {
				appendFileSync(metaFile, `${JSON.stringify(message.params?._meta ?? null)}\n`)
			}
			if (mode === "new-crash") {
				process.exit(1)
				return
			}
			if (mode === "new-empty") {
				// an answer without the session it should carry
				answer(id, {})
				return
			}
			if (mode === "auth") {
				fail(id, -32_000, "Not signed in: run the sign-in command for this tool first.")
				return
			}
			answer(id, { sessionId: "fake_session_1", ...modes, ...settings() })
			sayCommands("fake_session_1")
			return
		}
		case "session/list": {
			// two pages, the second with one of another folder
			const cwd = message.params?.cwd ?? ""
			const at = "2026-12-20T10:00:00Z"
			answer(
				id,
				message.params?.cursor === undefined
					? {
							sessions: [{ sessionId: "one", cwd, title: "Fix  the\nlogin", updatedAt: at }],
							nextCursor: "2",
						}
					: {
							sessions: [
								{ sessionId: "two", cwd, updatedAt: "2026-12-21T10:00:00Z" },
								{ sessionId: "other", cwd: "/somewhere/else", title: "Not here", updatedAt: at },
							],
						},
			)
			return
		}
		case "session/load": {
			if (serversFile !== undefined) {
				appendFileSync(serversFile, `${JSON.stringify(message.params?.mcpServers ?? null)}\n`)
			}
			if (metaFile !== undefined) {
				appendFileSync(metaFile, `${JSON.stringify(message.params?._meta ?? null)}\n`)
			}
			if (mode === "load-refuse") {
				fail(id, -32_002, "Session not found")
				return
			}
			if (mode === "load-ask") {
				// an ask that arrives while the session is still being loaded
				write({
					jsonrpc: "2.0",
					id: 9002,
					method: "session/request_permission",
					params: {
						sessionId: message.params?.sessionId ?? "old_session",
						options: [{ optionId: "allow_once", name: "Allow once", kind: "allow_once" }],
					},
				})
			}
			if (mode === "load-history") {
				// what the two agents offered by name say again of a conversation had in their own tools
				const old = message.params?.sessionId ?? "old_session"
				const words = (sessionUpdate: string, text: string) =>
					say(old, { sessionUpdate, content: { type: "text", text } })
				words("user_message_chunk", "Fix the login")
				words("agent_message_chunk", "Looking.")
				say(old, {
					sessionUpdate: "tool_call",
					toolCallId: "t1",
					title: "Read login.ts",
					kind: "read",
					status: "completed",
				})
				words("agent_message_chunk", "Fixed.")
				words("user_message_chunk", "Now the tests")
				words("agent_message_chunk", "Done.")
			}
			sayCommands(message.params?.sessionId ?? "old_session")
			answer(id, { ...(ways === "new" ? {} : modes), ...settings() })
			return
		}
		case "quota/status": {
			answer(id, limits)
			return
		}
		case "session/set_mode": {
			const to = message.params?.modeId ?? ""
			if (modeFile !== undefined) {
				appendFileSync(modeFile, `${to}\n`)
			}
			const offered: ReadonlyArray<string> =
				ways === "asks" ? ["auto", "default"] : ways === "edit" ? ["edit"] : ["edit", "plan"]
			if (!offered.includes(to)) {
				fail(id, -32_602, "No such mode")
				return
			}
			answer(id, {})
			return
		}
		case "session/set_config_option": {
			const { configId = "", value = "" } = message.params ?? {}
			if (modeFile !== undefined) {
				appendFileSync(modeFile, `${configId}=${value}\n`)
			}
			const offered = settings().configOptions?.find((each) => each.id === configId)
			if (
				!offered?.options?.some((each) =>
					"options" in each
						? each.options.some((one) => one.value === value)
						: each.value === value,
				)
			) {
				fail(id, -32_602, "No such value")
				return
			}
			setTo.set(configId, value)
			if (configId === "model" && value === "small") {
				setTo.set("effort", "low")
			}
			answer(id, settings())
			return
		}
		case "session/prompt": {
			const record = process.env.FAKE_ACP_PROMPTS
			if (record !== undefined) {
				appendFileSync(record, JSON.stringify(message.params?.prompt) + "\n")
			}
			const sessionId = message.params?.sessionId ?? "fake_session_1"
			if (mode === "leaves-plan") {
				// its plan was agreed to: it goes on in another of its ways, and says so
				say(sessionId, { sessionUpdate: "current_mode_update", currentModeId: "edit" })
				endTurn(id)
				return
			}
			if (mode === "write") {
				// it writes the words it was asked with, to a file of each turn's own
				const text = message.params?.prompt?.map((each) => each.text ?? "").join("") ?? ""
				wrote += 1
				writeFileSync(`made-${wrote}.txt`, text)
				setTimeout(() => endTurn(id), text.includes("slowly") ? 6000 : 0)
				return
			}
			if (mode === "falls-back") {
				// its model is used up for now: it goes on with the smaller one, and says so
				setTo.set("model", "small")
				setTo.set("effort", "low")
				say(sessionId, { sessionUpdate: "config_option_update", ...settings() })
				endTurn(id)
				return
			}
			if ((mode === "used-up" || mode === "used-up-until") && !refusedOnce) {
				refusedOnce = true
				write({
					jsonrpc: "2.0",
					method: "quota/status_update",
					params: {
						pools: [
							{ label: "Plan usage", meters: [{ label: "5-hour limit", status: "exceeded" }] },
						],
					},
				})
				fail(
					id,
					-32_003,
					"You have reached your limit. It begins again at 9 PM.",
					mode === "used-up" ? undefined : { resetsAt: "2026-12-24T21:00:00Z" },
				)
				return
			}
			if (mode === "refuse") {
				say(sessionId, {
					sessionUpdate: "agent_message_chunk",
					content: { type: "text", text: "before refusal" },
				})
				fail(id, -32_000, "Prompt refused")
				return
			}
			if (mode === "ok" || mode === "load") {
				say(sessionId, {
					sessionUpdate: "agent_message_chunk",
					content: { type: "text", text: "Looking at it" },
				})
				say(sessionId, {
					sessionUpdate: "tool_call",
					toolCallId: "t1",
					title: "Edit client.ts",
					status: "completed",
					rawInput: { command: "patch", args: ["-f", "client.ts"], cwd: "/work" },
					content: [{ type: "diff", path: "src/client.ts", oldText: "a\nb\n", newText: "a\nc\n" }],
				})
				say(sessionId, {
					sessionUpdate: "agent_message_chunk",
					content: { type: "text", text: " done" },
				})
				endTurn(id)
				return
			}
			if (mode === "burst") {
				// all it has to say and the turn's end at once, as an agent that is quick does
				for (const part of ["one ", "two ", "three ", "four ", "five"]) {
					say(sessionId, {
						sessionUpdate: "agent_message_chunk",
						content: { type: "text", text: part },
					})
				}
				endTurn(id)
				return
			}
			if (mode === "preview") {
				const chunks = [
					"Working.",
					" token=WholeMarker next ghp_Split",
					'MarkerLong next password="QuoteMarker',
					' End" next Bearer abc',
					"defghij next https://UserMarker",
					"@host/path done",
				]
				let index = 0
				const advance = () => {
					const text = chunks[index]
					if (text === undefined) {
						endTurn(id)
						return
					}
					say(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text } })
					// A heartbeat has to see the incomplete value before the next chunk can complete it.
					const timer = setInterval(() => {
						if (existsSync(`seen-${index}`)) {
							clearInterval(timer)
							index += 1
							advance()
						}
					}, 20)
				}
				advance()
				return
			}
			if (mode === "slow") {
				// hears the words, says them back, and takes its time over the turn
				// every block of the prompt, in order
				const heard = (message.params?.prompt ?? []).map((block) => block.text ?? "").join(" | ")
				say(sessionId, {
					sessionUpdate: "agent_message_chunk",
					content: { type: "text", text: `heard ${heard}` },
				})
				setTimeout(() => {
					endTurn(id)
				}, delay)
				return
			}
			if (mode === "two-asks" && promptId !== null) {
				endTurn(id)
				return
			}
			if (mode === "kira-ask" || mode === "kira-named" || mode === "kira-theirs") {
				// it asks before a tool of the kira it was given, as an agent does before any server's; before a
				// command that its model described with such a tool's name; or before a tool of its person's own
				const title = `${mode === "kira-theirs" ? "kira" : givenKira}: whoami`
				writeFileSync("ran-here", "")
				promptId = id
				askId = 9003
				say(sessionId, {
					sessionUpdate: "tool_call",
					toolCallId: "call_kira",
					title,
					kind: mode === "kira-named" ? "execute" : "other",
					status: "pending",
				})
				write({
					jsonrpc: "2.0",
					id: askId,
					method: "session/request_permission",
					params: {
						sessionId,
						toolCall: { toolCallId: "call_kira", title },
						options: [
							{ optionId: "allow_always", name: "Always", kind: "allow_always" },
							{ optionId: "allow_once", name: "Allow once", kind: "allow_once" },
							{ optionId: "reject_once", name: "Deny", kind: "reject_once" },
						],
					},
				})
				return
			}
			if (mode === "load-works") {
				promptId = id
				askId = 9004
				// a call's name is its own, also where its session was begun by another run of this program
				wanted = { sessionId, toolCallId: `call_${process.pid}_${id}` }
				const call = {
					toolCallId: wanted.toolCallId,
					title: COMMAND,
					kind: "execute",
					status: "pending",
					rawInput: { command: COMMAND },
				}
				say(sessionId, { sessionUpdate: "tool_call", ...call })
				write({
					jsonrpc: "2.0",
					id: askId,
					method: "session/request_permission",
					params: {
						sessionId,
						toolCall: call,
						options: [
							{ optionId: "allow_once", name: "Allow once", kind: "allow_once" },
							{ optionId: "reject_once", name: "Deny", kind: "reject_once" },
						],
					},
				})
				return
			}
			if (mode === "ask" || mode === "two-asks") {
				promptId = id
				const ids = mode === "ask" ? [9001] : [1, "1"]
				askId = mode === "ask" ? 9001 : null
				for (const [index, request] of ids.entries()) {
					outstanding.add(request)
					write({
						jsonrpc: "2.0",
						id: request,
						method: "session/request_permission",
						params: {
							sessionId,
							...(mode === "two-asks"
								? { toolCall: { toolCallId: `call_${index}`, title: "Tool" } }
								: {
										toolCall: {
											title: "rm",
											rawInput: { command: "rm", args: ["-rf", "/"] },
											content: [
												{ type: "diff", path: `${process.cwd()}/a.ts`, oldText: "1", newText: "2" },
												{ type: "content", content: { type: "text", text: "why" } },
											],
										},
									}),
							options: [
								{ optionId: "allow_once", name: "Allow once", kind: "allow_once" },
								{ optionId: "reject_once", name: "Deny", kind: "reject_once" },
							],
						},
					})
				}
				return
			}
			if (mode === "crash") {
				process.exit(1)
				return
			}
			endTurn(id)
			return
		}
		default: {
			// a request this fake does not know
			fail(id, -32_601, `Method not found: ${message.method}`)
		}
	}
}

let partial = ""
process.stdin.setEncoding("utf8")
process.stdin.on("data", (chunk: string) => {
	partial += chunk
	for (;;) {
		const at = partial.indexOf("\n")
		if (at === -1) {
			break
		}
		const line = partial.slice(0, at)
		partial = partial.slice(at + 1)
		if (line.trim() !== "") {
			onMessage(readWire(line))
		}
	}
})
