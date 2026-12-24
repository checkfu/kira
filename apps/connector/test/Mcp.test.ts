import { spawn } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { IncomingHttpHeaders } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, assert, beforeEach, describe, it } from "vitest"

// The connector as an agent starts it: a program with nothing but its standard input and output,
// against a door that is a real server.

interface Asked {
	readonly path: string
	readonly headers: IncomingHttpHeaders
	readonly body: string
}

let root = ""
let ends: Array<() => void> = []
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "kira-mcp-"))
})
afterEach(() => {
	for (const end of ends) {
		end()
	}
	ends = []
	rmSync(root, { recursive: true, force: true })
})

/** A door that answers as `says` does, and what it was asked. */
const doorSaying = async (says: (asked: Asked) => { status: number; body: string }) => {
	const asked: Array<Asked> = []
	const server = createServer((request, response) => {
		let body = ""
		request.on("data", (chunk: Buffer) => {
			body += chunk.toString()
		})
		request.on("end", () => {
			const one = { path: request.url ?? "", headers: request.headers, body }
			asked.push(one)
			const answer = says(one)
			response.writeHead(answer.status, { "content-type": "application/json" }).end(answer.body)
		})
	})
	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve)
	})
	ends.push(() => server.close())
	const at = server.address()
	if (at === null || typeof at === "string") {
		throw new Error("Missing port")
	}
	return { asked, door: `http://127.0.0.1:${at.port}` }
}

const signedIn = (file: string, door: string) => {
	const kept = { door, client: "c", access: "their-token", refresh: null }
	writeFileSync(join(root, file), JSON.stringify({ ...kept, expires: Date.now() + 3_600_000 }))
}

/** Runs the connector with these words, writes it `lines`, closes its input, and waits for its end. */
const run = (words: ReadonlyArray<string>, lines: ReadonlyArray<string> = []) =>
	new Promise<{ code: number | null; out: Array<string>; errors: string }>((resolve) => {
		const child = spawn("bun", ["src/main.ts", ...words], {
			env: { ...process.env, KIRA_CONFIG_DIR: root },
		})
		ends.push(() => child.kill())
		let out = ""
		let errors = ""
		child.stdout.on("data", (chunk: Buffer) => {
			out += chunk.toString()
		})
		child.stderr.on("data", (chunk: Buffer) => {
			errors += chunk.toString()
		})
		child.on("close", (code) => {
			resolve({ code, out: out.split("\n").filter((line) => line !== ""), errors })
		})
		child.stdin.end(lines.map((line) => `${line}\n`).join(""))
	})

describe("kira's door for an agent that only starts local programs", () => {
	it("passes a call to the door as its person's app, and the answer back as one line", async () => {
		const { asked, door } = await doorSaying(({ body }) =>
			body.includes("notifications/")
				? { status: 202, body: "" }
				: {
						status: 200,
						body: JSON.stringify({ jsonrpc: "2.0", id: 1, result: { said: "ü\n" } }, null, 2),
					},
		)
		signedIn("mcp.json", door)
		const call = {
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: {
				name: "read_design",
				_meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" },
			},
		}
		const { code, out } = await run(
			["mcp", door],
			[
				JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
				JSON.stringify(call),
			],
		)
		assert.strictEqual(code, 0)
		assert.deepStrictEqual(
			out.map((line): unknown => JSON.parse(line)),
			[{ jsonrpc: "2.0", id: 1, result: { said: "ü\n" } }],
		)
		assert.lengthOf(asked, 2)
		const sent = asked.find(({ body }) => body.includes("tools/call"))
		assert(sent !== undefined)
		assert.strictEqual(sent.path, "/mcp")
		assert.deepStrictEqual(JSON.parse(sent.body), call)
		assert.deepInclude(sent.headers, {
			authorization: "Bearer their-token",
			"mcp-protocol-version": "2026-07-28",
			"mcp-method": "tools/call",
			"mcp-name": "read_design",
		})
	}, 60_000)

	it("answers every call it can't pass, in words the agent can show, and stays up", async () => {
		const { door } = await doorSaying(({ body }) =>
			body.includes("tools/list")
				? { status: 401, body: "" }
				: { status: 502, body: "<html>their-token</html>" },
		)
		signedIn("mcp.json", door)
		const { code, out } = await run(
			["mcp", door],
			["{not json", '{"id":2,"method":"tools/list"}', '{"id":"3","method":"ping"}'],
		)
		assert.strictEqual(code, 0)
		assert.lengthOf(out, 3)
		const said = out.join("\n")
		assert.include(said, "This sign-in to kira has ended. In a terminal, run:")
		assert.include(said, "kira answered 502")
		assert.include(said, "not one JSON-RPC message")
		assert.notInclude(said, "their-token")
	}, 60_000)

	it("sends nothing on a machine's sign-in, or on one made at another door", async () => {
		const { asked, door } = await doorSaying(() => ({ status: 200, body: "{}" }))
		signedIn("machine.json", door)
		const none = await run(["mcp", door], ['{"id":1,"method":"ping"}'])
		signedIn("mcp.json", "https://elsewhere.example")
		const other = await run(["mcp", door], ['{"id":1,"method":"ping"}'])
		for (const { code, out, errors } of [none, other]) {
			assert.strictEqual(code, 1)
			assert.deepStrictEqual(out, [])
			assert.include(errors, "Nobody signed in to kira for this agent.")
		}
		assert.lengthOf(asked, 0)
	}, 60_000)
})

describe("a connector older than kira takes", () => {
	it("says which it is on its first call, prints how to update, and stops", async () => {
		const { asked, door } = await doorSaying(() => ({
			status: 426,
			body: JSON.stringify({ _tag: "MachineTooOld", error: "Too old. Run git pull." }),
		}))
		signedIn("machine.json", door)
		const { code, out, errors } = await run(["run"])
		assert.strictEqual(code, 1)
		assert.include(out.join("\n") + errors, "Too old. Run git pull.")
		assert.lengthOf(asked, 1)
		assert.match(String(asked[0]?.headers["x-kira-machine-can"]), /(^|,)connector=\d+\.\d+\.\d+$/u)
	}, 60_000)
})
