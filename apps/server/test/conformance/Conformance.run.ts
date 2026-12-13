import { makeBoard } from "@kira/board/Board"
import { PLAIN_HEADERS } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import * as HttpRouter from "effect/http/HttpRouter"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as ServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import { createServer } from "node:http"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import { assert, it } from "vitest"
import { withOlderRevisions } from "../../src/McpRevisions.ts"
import { conformanceDoor } from "./ConformanceDoor.ts"

// The official MCP conformance suite, run against the door as a workspace serves it, on a local
// address: every server scenario passes but the reviewed ones the door does not offer
// (baseline.yml). Each request is stamped as a signed-in agent, as the door worker does.

const ADA = "ada@example.com"
const AGENT = `agent_${"c".repeat(32)}`

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

/** The suite's command line, as the installed package names it. */
const SUITE = createRequire(import.meta.url).resolve(
	"@modelcontextprotocol/conformance/dist/index.js",
)
const BASELINE = fileURLToPath(new URL("baseline.yml", import.meta.url))

/** The suite run to its end: its exit code and what it printed. */
const suite = (url: string) =>
	new Promise<{ readonly code: number | null; readonly said: string }>((done) => {
		const run = spawn(
			process.execPath.includes("bun") ? "node" : process.execPath,
			// one scenario, told in full, with CONFORMANCE_SCENARIO=<name>
			process.env["CONFORMANCE_SCENARIO"] === undefined
				? [SUITE, "server", "--url", url, "--expected-failures", BASELINE]
				: [
						SUITE,
						"server",
						"--url",
						url,
						"--scenario",
						process.env["CONFORMANCE_SCENARIO"],
						"--verbose",
					],
			{ cwd: import.meta.dirname },
		)
		let said = ""
		run.stdout.on("data", (chunk: Buffer) => {
			said += chunk.toString()
		})
		run.stderr.on("data", (chunk: Buffer) => {
			said += chunk.toString()
		})
		run.on("close", (code) => done({ code, said }))
	})

it("passes the MCP conformance suite, but for what the door does not offer", async () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(AGENT, "Claude", person(ADA, 2))
	const served = await Effect.runPromise(
		Effect.scoped(HttpRouter.toHttpEffect(conformanceDoor(board))),
	)
	const server = createServer((incoming, outgoing) => {
		const chunks: Array<Buffer> = []
		incoming.on("data", (chunk: Buffer) => chunks.push(chunk))
		incoming.on("end", () => {
			const headers = new Headers()
			for (const [name, value] of Object.entries(incoming.headers)) {
				if (typeof value === "string") {
					headers.set(name, value)
				}
			}
			headers.set(PLAIN_HEADERS.actor, ADA)
			headers.set(PLAIN_HEADERS.bot, AGENT)
			const body =
				incoming.method === "GET" || incoming.method === "HEAD" ? null : Buffer.concat(chunks)
			const request = ServerRequest.fromWeb(
				new Request(`http://${incoming.headers.host ?? "localhost"}${incoming.url ?? "/"}`, {
					method: incoming.method ?? "GET",
					headers,
					body,
				}),
			)
			void Effect.runPromise(
				withOlderRevisions(Effect.scoped(served)).pipe(
					Effect.provideService(HttpServerRequest, request),
				),
			).then(async (response) => {
				const web = HttpServerResponse.toWeb(response)
				outgoing.writeHead(web.status, Object.fromEntries(web.headers))
				outgoing.end(Buffer.from(await web.arrayBuffer()))
			})
		})
	})
	await new Promise<void>((listening) => {
		server.listen(0, "127.0.0.1", listening)
	})
	const address = server.address()
	assert.isTrue(typeof address === "object" && address !== null)
	const port = typeof address === "object" && address !== null ? address.port : 0
	const { code, said } = await suite(`http://127.0.0.1:${port}/mcp`)
	server.close()
	// what passed and what the baseline let fail, in the test's own output
	process.stdout.write(`${said.slice(said.indexOf("=== SUMMARY ==="))}\n`)
	assert.strictEqual(code, 0, said.slice(-4000))
})
