import * as Schema from "effect/Schema"
import { createInterface } from "node:readline"

// A tool server as a program, for tests: it speaks one revision only, the one named first.

const revision = process.argv[2] ?? "2025-11-25"
const length = (process.env["NOTES_KEY"] ?? "").length
const readCall = Schema.decodeUnknownSync(
	Schema.fromJsonString(
		Schema.Struct({ id: Schema.optionalKey(Schema.Finite), method: Schema.String }),
	),
)

for await (const line of createInterface({ input: process.stdin })) {
	const { id, method } = readCall(line)
	const answer = (result: unknown) =>
		process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`)
	if (method === "initialize") {
		answer({
			protocolVersion: revision,
			capabilities: { tools: {} },
			serverInfo: { name: "notes", version: "1" },
		})
	} else if (method === "tools/list") {
		answer({
			tools: [
				{ name: "read_notes", description: "Reads notes", inputSchema: { type: "object" } },
				{ name: `key_is_${length}_long`, inputSchema: { type: "object" } },
			],
		})
	}
}
