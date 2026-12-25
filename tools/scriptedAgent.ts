import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { createInterface } from "node:readline"
import { Schema } from "effect"

// A coding agent with no model, for the walk of a person's own computer (pathsMachine.ts): it speaks
// the agent protocol over its stdio, one message a line, and does only what its words say. "Change
// note.txt to blue" asks first, and on a yes writes the file; two such in one message are asked about
// at once. To anything else it answers with what note.txt says where it works.

/** Where it says what it was told, one JSON line each: the walk reads where it works and who it is. */
const LOG = process.env["SCRIPTED_AGENT_LOG"]

const note = (what: Readonly<Record<string, Schema.Json>>) => {
	if (LOG !== undefined) {
		appendFileSync(LOG, `${JSON.stringify({ pid: process.pid, cwd: process.cwd(), ...what })}\n`)
	}
}

const Id = Schema.Union([Schema.Finite, Schema.String])
const Heard = Schema.fromJsonString(
	Schema.Struct({
		id: Schema.optionalKey(Id),
		method: Schema.optionalKey(Schema.String),
		params: Schema.optionalKey(
			Schema.Struct({
				prompt: Schema.optionalKey(
					Schema.Array(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
				),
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

const ask = (file: string, word: string) => {
	asked += 1
	const id = `ask-${asked}`
	const after = `${word}\n`
	// a call's name is its own, also where its session was begun by another run of this program
	const call = `call-${process.pid}-${asked}`
	const about = {
		toolCallId: call,
		title: `Edit ${file}`,
		kind: "edit",
		status: "pending",
		rawInput: { file_path: file, content: after },
		content: [{ type: "diff", path: file, oldText: readFileSync(file, "utf8"), newText: after }],
	}
	wanted.set(id, { call, file, after })
	update({ sessionUpdate: "tool_call", ...about })
	send({
		id,
		method: "session/request_permission",
		params: {
			sessionId: SESSION,
			toolCall: about,
			options: [
				{ optionId: "yes", name: "Allow once", kind: "allow_once" },
				{ optionId: "no", name: "Deny", kind: "reject_once" },
			],
		},
	})
}

const answered = (id: typeof Id.Type, option: string | undefined) => {
	const one = wanted.get(id)
	if (one === undefined) {
		return
	}
	wanted.delete(id)
	note({ answered: one.file, option: option ?? null })
	const isAllowed = option === "yes"
	if (isAllowed) {
		writeFileSync(one.file, one.after)
	}
	update({
		sessionUpdate: "tool_call_update",
		toolCallId: one.call,
		status: isAllowed ? "completed" : "failed",
	})
	say(isAllowed ? `I changed ${one.file}.` : `I left ${one.file} as it was.`)
	endTurn()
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
			send({ id, result: { sessionId: SESSION } })
			return
		}
		case "session/prompt": {
			turn = id
			const words = (params?.prompt ?? []).map(({ text = "" }) => text).join("\n")
			for (const [, file = "", word = ""] of words.matchAll(/(\w+\.txt) to (\w+)/gu)) {
				ask(file, word)
			}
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

createInterface({ input: process.stdin }).on("line", (line) => {
	if (line.trim() !== "") {
		hear(read(line))
	}
})
