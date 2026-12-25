import { NodeServices } from "@effect/platform-node"
import type { MachineServer } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import { createServer } from "node:http"
import { assert, describe, it } from "vitest"
import { allowing } from "../src/Allowing.ts"
import { tryServer, withOneMore } from "../src/ToolServers.ts"

// A project's tool server on this machine: read by its owner before a yes, and tried as an agent would
// use it. The servers here are real ones, over HTTP and as a program.

const SECRET = "s3cret-value"
const variables = (name: string) => (name === "KEY" ? SECRET : undefined)
const trying = (server: MachineServer) =>
	tryServer(server, variables).pipe(
		Effect.provide([NodeServices.layer, FetchHttpClient.layer]),
		Effect.runPromise,
	)

const STDIO = new URL("./toolServer.ts", import.meta.url).pathname
const program = (args: ReadonlyArray<string>, from = "KEY"): MachineServer => ({
	_tag: "Program",
	name: "notes",
	command: "bun",
	args: [STDIO, ...args],
	values: [{ name: "NOTES_KEY", from }],
})

describe("a tool server, tried", () => {
	it("lists what a program offers, given its secret", async () => {
		assert.deepStrictEqual(await trying(program([])), {
			_tag: "Lists",
			tools: [
				{ name: "read_notes", description: "Reads notes" },
				{ name: "key_is_12_long", description: "" },
			],
		})
	}, 30_000)

	it("takes a server of an older revision", async () => {
		assert.strictEqual((await trying(program(["2025-03-26"])))._tag, "Lists")
	}, 30_000)

	it("names a variable that isn't set, and runs nothing", async () => {
		assert.deepStrictEqual(await trying(program(["fail"], "MISSING")), {
			_tag: "Unset",
			variables: ["MISSING"],
		})
	})

	it("says why one failed, without the secret it was sent", async () => {
		const web = createServer((request, response) => {
			response.writeHead(401, { "content-type": "text/plain" })
			response.end(`no such key: ${request.headers["x-key"]}`)
		})
		await new Promise<void>((resolve) => {
			web.listen(0, "127.0.0.1", resolve)
		})
		const at = web.address()
		const port = typeof at === "object" && at !== null ? at.port : 0
		const tried = await trying({
			_tag: "Http",
			name: "web",
			url: `http://127.0.0.1:${port}/mcp`,
			values: [{ header: "X-Key", from: "KEY" }],
		})
		web.close()
		assert.strictEqual(tried._tag, "Failed")
		assert.notInclude(JSON.stringify(tried), SECRET)
	}, 30_000)
})

describe("a tool server, before it is allowed", () => {
	it("is read whole by this machine's owner: where it goes, what runs, and which variables it is given", async () => {
		const said: Array<string> = []
		const kept: Array<unknown> = []
		await Effect.runPromise(
			allowing({
				sessions: [],
				is: () => Effect.succeed(false),
				keep: (project, text) => Effect.sync(() => void kept.push([project, text])),
				servers: [
					{
						project: { id: "p1", title: "Shop" },
						servers: [
							{
								_tag: "Http",
								name: "errors",
								url: "https://errors.example/mcp",
								values: [{ header: "X-Key", from: "ERRORS_KEY" }],
							},
							program(["--write"]),
						],
					},
				],
				say: (line) => Effect.sync(() => void said.push(line)),
				ask: () => Effect.succeed("yes"),
			}),
		)
		const all = said.join("\n")
		for (const shown of [
			"Project: Shop",
			"  | https://errors.example/mcp",
			"  | X-Key: the value of ERRORS_KEY",
			"  | bun",
			"  | --write",
			"  | NOTES_KEY: the value of KEY",
		]) {
			assert.include(all, shown)
		}
		assert.lengthOf(kept, 2)
	})
})

describe("a browser for agents here, before it is allowed", () => {
	it("is asked about by its program, of no project, and not again once it was", async () => {
		const said: Array<string> = []
		const kept: Array<unknown> = []
		const setup = (is: boolean) =>
			allowing({
				sessions: [],
				is: () => Effect.succeed(is),
				keep: (project, text) => Effect.sync(() => void kept.push([project, text])),
				browser: "/opt/browser",
				say: (line) => Effect.sync(() => void said.push(line)),
				ask: () => Effect.succeed("yes"),
			})
		await Effect.runPromise(setup(false))
		assert.include(said.join("\n"), "  | /opt/browser")
		assert.notInclude(said.join("\n"), "Project:")
		assert.deepStrictEqual(kept, [["", { _tag: "Browser", program: "/opt/browser" }]])
		await Effect.runPromise(setup(true))
		assert.lengthOf(kept, 1)
	})
})

describe("the browser beside a project's tool servers", () => {
	it("keeps its own name, or takes the next where a project has a server of that name", () => {
		const named = (name: string) => ({ name, command: "bun", args: [], env: [] })
		const names = (given: ReadonlyArray<string>) =>
			withOneMore(given.map(named), named("browser")).map(({ name }) => name)
		assert.deepStrictEqual(names(["notes"]), ["notes", "browser"])
		assert.deepStrictEqual(names(["browser", "browser_2"]), ["browser", "browser_2", "browser_3"])
	})
})
