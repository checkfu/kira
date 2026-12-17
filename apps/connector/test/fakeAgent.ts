// A tiny agent that speaks ACP over its stdio, one JSON-RPC message a line, so
// the connector's client is tested against a real process and real pipes. What
// it does is chosen by FAKE_ACP_MODE, never by arguments.

import * as Schema from "effect/Schema"

const mode = process.env.FAKE_ACP_MODE ?? "ok"

const write = (message: unknown) => {
	process.stdout.write(`${JSON.stringify(message)}\n`)
}

const answer = (id: number, result: unknown) => write({ jsonrpc: "2.0", id, result })
const fail = (id: number, code: number, message: string) =>
	write({ jsonrpc: "2.0", id, error: { code, message } })

const say = (sessionId: string, update: unknown) =>
	write({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update } })

const Wire = Schema.Struct({
	jsonrpc: Schema.optionalKey(Schema.String),
	id: Schema.optionalKey(Schema.Finite),
	method: Schema.optionalKey(Schema.String),
	params: Schema.optionalKey(Schema.Struct({ sessionId: Schema.optionalKey(Schema.String) })),
})
type Wire = typeof Wire.Type
const readWire = Schema.decodeUnknownSync(Schema.fromJsonString(Wire))

// in "ask" mode: the prompt id awaiting its end, and the ask id awaiting its answer
let promptId: number | null = null
let askId: number | null = null

const endTurn = (id: number) => answer(id, { stopReason: "end_turn" })

const onMessage = (message: Wire) => {
	// an answer to the ask: the turn ends on whatever was picked
	if (message.method === undefined && message.id !== undefined && askId !== null) {
		if (message.id === askId) {
			endTurn(promptId ?? askId)
		}
		return
	}
	if (message.method === undefined) {
		return
	}
	const { id } = message
	if (id === undefined) {
		return
	}
	switch (message.method) {
		case "initialize": {
			answer(id, {
				protocolVersion: 1,
				agentInfo: { name: "Fake", version: "1.2.3" },
				authMethods: [],
				agentCapabilities: { loadSession: mode === "load" },
			})
			return
		}
		case "session/new": {
			if (mode === "auth") {
				fail(id, -32_000, "Not signed in: run the sign-in command for this tool first.")
				return
			}
			answer(id, { sessionId: "fake_session_1" })
			return
		}
		case "session/load": {
			answer(id, {})
			return
		}
		case "session/prompt": {
			const sessionId = message.params?.sessionId ?? "fake_session_1"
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
					content: [{ type: "diff", path: "src/client.ts", oldText: "a\nb\n", newText: "a\nc\n" }],
				})
				say(sessionId, {
					sessionUpdate: "agent_message_chunk",
					content: { type: "text", text: " done" },
				})
				endTurn(id)
				return
			}
			if (mode === "ask") {
				promptId = id
				askId = 9_001
				write({
					jsonrpc: "2.0",
					id: askId,
					method: "session/request_permission",
					params: {
						sessionId,
						options: [
							{ optionId: "allow_once", name: "Allow once", kind: "allow_once" },
							{ optionId: "reject_once", name: "Deny", kind: "reject_once" },
						],
					},
				})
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
