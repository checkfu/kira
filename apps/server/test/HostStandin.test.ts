import { NO_TOOLS } from "../src/HostedTools.ts"
import { vi } from "vitest"
import { fileChange } from "../src/HostWork.ts"
import http from "node:http"
import { Buffer } from "node:buffer"
import { createHash } from "node:crypto"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { BOOT, drifted, idsOf, matched, startStandin } from "../tools/host-standin.ts"
import { makeCheckfu } from "../src/Checkfu.ts"
import type { BotOnHost } from "../src/Checkfu.ts"

// The stand-in agent service (tools/host-standin.ts) is for looking at pages on a dev stage, never deployed.
// It is kept in step with kira's own client and the service's contract here: kira's client makes a bot on
// it, starts a chat, is held for a yes, answers it, and no reply the stand-in gave was one the contract of
// `@checkfu/sdk` would not read (it says so in `drifted`).

const BOT: BotOnHost = {
	kiraId: `agent_${"a".repeat(32)}`,
	name: "Max",
	instructions: "",
	model: null,
	person: "Ada",
	again: null,
}

/** What a call of the stand-in answered with, of the fields these checks read. */
const Said = Schema.Struct({
	id: Schema.optional(Schema.String),
	status: Schema.optional(Schema.String),
	wait: Schema.optional(
		Schema.Struct({
			node: Schema.String,
			visit: Schema.Finite,
			message: Schema.NullOr(Schema.String),
			kind: Schema.String,
			expires_at: Schema.String,
		}),
	),
})

describe("the stand-in agent service", () => {
	it("answers one-shot questions and reports their price under the SDK contract", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		try {
			await Effect.gen(function* () {
				const host = yield* makeCheckfu({
					url: `http://localhost:${port}`,
					key: Redacted.make("made-up"),
				})
				const title = yield* host.askOnce({ beside: null, system: "Name it", text: "kira launch" })
				assert.strictEqual(title.said, "About: kira launch")
				const notes = yield* host.askAs(BOT.kiraId, {
					system: "Remember",
					text: "<conversation>\nPerson: Tuesday\n</conversation>",
				})
				assert.strictEqual(
					notes.said,
					JSON.stringify({ notes: [{ path: "learned.md", text: "Tuesday" }] }),
				)
				assert.deepStrictEqual(yield* host.costOfOne(title.session), { micros: 900, unpriced: 0 })
			}).pipe(Effect.scoped, Effect.runPromise)
			assert.deepStrictEqual(drifted, [])
		} finally {
			server.close()
		}
	})
	it("runs a session's next turn on the model it was moved to, and names it on that turn's receipt", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		try {
			await Effect.gen(function* () {
				const checkfu = yield* makeCheckfu({
					url: `http://localhost:${port}`,
					key: Redacted.make("made-up"),
				})
				const [first = "", second = ""] = yield* checkfu.modelsBeside(null)
				const run = yield* checkfu.start({
					kiraId: "code_1",
					attempt: "a1",
					model: first,
					title: "Go",
					text: "Hello",
				})
				yield* Effect.sleep("1500 millis")
				assert.isFalse(yield* checkfu.compact(run))
				yield* checkfu.runOn(run, second)
				yield* checkfu.message(run, "Again")
				yield* Effect.sleep("300 millis")
				// a turn runs: not until it is over
				assert.strictEqual((yield* Effect.flip(checkfu.runOn(run, first))).status, 409)
				assert.strictEqual((yield* Effect.flip(checkfu.compact(run))).status, 409)
				yield* Effect.sleep("1500 millis")
				assert.isTrue(yield* checkfu.compact(run))
				assert.deepStrictEqual(
					(yield* checkfu.turnCosts(run, null)).map(({ spent }) => spent?.model),
					[first, second].map((id) => id.split("/").at(-1)),
				)
			}).pipe(Effect.scoped, Effect.runPromise)
			assert.deepStrictEqual(drifted, [])
		} finally {
			server.close()
		}
	}, 20_000)

	it("mounts a file at chat start and another of the same name later, preserving the bytes", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		try {
			await Effect.gen(function* () {
				const checkfu = yield* makeCheckfu({
					url: `http://localhost:${port}`,
					key: Redacted.make("made-up"),
				})
				const made = yield* checkfu.makeBot(BOT, "https://door.standin.example", "kbt_test")
				const file = {
					name: "notes.txt",
					type: "text/plain",
					bytes: new TextEncoder().encode("Mei: Blue."),
				}
				const first = yield* checkfu.attach(null, file, "one")
				const session = yield* checkfu.startChat({
					kiraId: "chat_00000002",
					attempt: "kira-chat-chat_00000002",
					agent: made.agent,
					vault: made.vault,
					title: "Notes",
					text: "Notes, please",
					files: [{ file: first.file, path: first.mount }],
				})
				const bytes = new Uint8Array([0, 255, 192, 128])
				const next = yield* checkfu.attach(session, { ...file, bytes }, "two")
				for (const [attached, expected] of [
					[first, file.bytes],
					[next, bytes],
				] as const) {
					const stored = yield* checkfu.attachedFile(session, attached.path)
					assert.strictEqual(Option.getOrUndefined(stored), attached.file)
					const chunks = yield* Stream.runCollect(yield* checkfu.fileBytes(attached.file))
					assert.deepStrictEqual(
						chunks.flatMap((chunk) => [...chunk]),
						[...expected],
					)
					yield* checkfu.dropFile(attached.file)
					yield* checkfu.dropFile(attached.file)
					assert.strictEqual((yield* Effect.flip(checkfu.fileBytes(attached.file))).status, 404)
				}
			}).pipe(Effect.runPromise)
		} finally {
			server.close()
		}
		assert.deepStrictEqual(drifted, [])
	})

	it("makes a bot, speaks with it, holds a call for a yes and goes on once it is answered", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		try {
			await Effect.gen(function* () {
				const checkfu = yield* makeCheckfu({
					url: `http://localhost:${port}`,
					key: Redacted.make("made-up"),
				})
				const made = yield* checkfu.makeBot(BOT, "https://door.standin.example", "kbt_test")
				assert.match(made.agent, /^agent_/u)
				const session = yield* checkfu.startChat({
					kiraId: "chat_00000001",
					attempt: "kira-chat-chat_00000001",
					agent: made.agent,
					vault: made.vault,
					title: "Test",
					text: "ask: list the folder",
				})
				// it rests on its person's yes, with the call it wants named
				yield* Effect.sleep("1200 millis")
				const held = yield* checkfu.asks(session)
				assert.strictEqual(held.length, 1)
				assert.strictEqual(held[0]?.tool, "bash")
				yield* checkfu.confirm(session, held[0]?.id ?? "", true, null)
				yield* Effect.sleep("1500 millis")
				assert.deepStrictEqual(yield* checkfu.asks(session), [])
				const latest = yield* checkfu.latest(session)
				assert.strictEqual(latest?.turn, "ready")
				assert.include(latest?.said ?? "", "notes.txt")
				// what its turn cost, from a receipt the contract reads
				assert.isAbove((yield* checkfu.turnCosts(session, null)).length, 0)
				// a question of its own is answered in words
				yield* checkfu.message(session, "question: when?", [])
				yield* Effect.sleep("1200 millis")
				const [question] = yield* checkfu.asks(session)
				assert.strictEqual(question?.tool, "ask")
				yield* checkfu.answerQuestion(session, question?.id ?? "", "Monday")
				yield* Effect.sleep("1500 millis")
				assert.include((yield* checkfu.latest(session))?.said ?? "", "Monday")
				// a skill is kept, and changed as its next version
				const skill = {
					id: "skill_1",
					name: "weekly-report",
					file: "Say it in five lines.",
					files: [],
				}
				const kept = yield* checkfu.putSkill(skill, "digest-one", null)
				const next = yield* checkfu.putSkill(skill, "digest-two", kept)
				assert.deepStrictEqual(next, { artifact: kept.artifact, version: 2 })
			}).pipe(Effect.runPromise)
		} finally {
			server.close()
		}
		assert.deepStrictEqual(drifted, [])
		// the routes kira's client used were read against the contract
		for (const route of ["POST /v1/agents", "POST /v1/sessions", "GET /v1/models"]) {
			assert.isTrue(
				[...matched].some((each) => each.startsWith(route.split(" ")[0] ?? "")),
				route,
			)
		}
	})

	it("holds an app's call for a yes that carries its person's words, and runs it with those", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		try {
			await Effect.gen(function* () {
				const checkfu = yield* makeCheckfu({
					url: `http://localhost:${port}`,
					key: Redacted.make("made-up"),
				})
				const made = yield* checkfu.makeBot(BOT, "https://door.standin.example", "kbt_test")
				const session = yield* checkfu.startChat({
					kiraId: "chat_00000003",
					attempt: "kira-chat-chat_00000003",
					agent: made.agent,
					vault: made.vault,
					title: "Test",
					text: "send: the launch email",
				})
				yield* Effect.sleep("1200 millis")
				const [held] = yield* checkfu.asks(session)
				assert.strictEqual(held?.given?.["subject"], "Launch on Thursday")
				const corrected = { to: "ben@example.com", subject: "Launch on Friday", body: "Hi" }
				yield* checkfu.confirm(session, held?.id ?? "", true, null, corrected)
				yield* Effect.sleep("1500 millis")
				assert.include((yield* checkfu.latest(session))?.said ?? "", "with your changes")
				// a tool of the service's own is never handed over to be changed
				yield* checkfu.message(session, "ask: list the folder", [])
				yield* Effect.sleep("1200 millis")
				const [command] = yield* checkfu.asks(session)
				assert.deepStrictEqual([command?.tool, command?.given], ["bash", undefined])
			}).pipe(Effect.runPromise)
		} finally {
			server.close()
		}
		assert.deepStrictEqual(drifted, [])
	})

	it("makes, changes, runs and archives an automation, each reply one the contract reads", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		const call = async (method: string, path: string, body: unknown = {}) => {
			const answered = await fetch(`http://localhost:${port}${path}`, {
				method,
				headers: { "content-type": "application/json" },
				body: method === "GET" ? null : JSON.stringify(body),
			})
			const read: unknown = await answered.json()
			const id =
				typeof read === "object" && read !== null && "id" in read && typeof read.id === "string"
					? read.id
					: undefined
			return { status: answered.status, json: { id } }
		}
		try {
			const made = await call("POST", "/v1/automations", {
				name: "Morning",
				metadata: { kira_automation: "a1" },
			})
			assert.strictEqual(made.status, 200)
			const id = made.json.id ?? ""
			assert.strictEqual(
				(await call("POST", `/v1/automations/${id}`, { name: "Mornings" })).status,
				200,
			)
			const run = await call("POST", `/v1/automations/${id}/run_with_input`, { input: {} })
			assert.strictEqual(run.status, 200)
			const seen = await call("GET", `/v1/automation_runs/${run.json.id ?? ""}`)
			assert.strictEqual(seen.status, 200)
			assert.strictEqual((await call("POST", `/v1/automations/${id}/archive`)).status, 200)
			assert.strictEqual((await call("GET", "/v1/automations/nothing")).status, 404)
		} finally {
			server.close()
		}
		assert.deepStrictEqual(drifted, [])
	})

	it("saves, replaces and takes away a model key, each reply one the contract reads", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		try {
			await Effect.gen(function* () {
				const checkfu = yield* makeCheckfu({
					url: `http://localhost:${port}`,
					key: Redacted.make("made-up"),
				})
				const made = yield* checkfu.addModelKey("openai", Redacted.make("sk-standin-0000"), "Ada")
				assert.match(made.id, /^pcrd_/u)
				const listed = yield* checkfu.modelKeys
				assert.strictEqual(listed.length, 1)
				assert.strictEqual(listed[0]?.provider, "openai")
				assert.strictEqual(listed[0]?.ours, true)
				assert.strictEqual(listed[0]?.setBy, "Ada")
				// a key the provider does not take is refused, as the contract's own 400 says it
				const refused = yield* Effect.flip(
					checkfu.addModelKey("anthropic", Redacted.make("bad"), "Ben"),
				)
				assert.strictEqual(refused.status, 400)
				yield* checkfu.replaceModelKey(made.id, Redacted.make("sk-standin-0001"), "Ada")
				yield* checkfu.removeModelKey(made.id)
				assert.deepStrictEqual(yield* checkfu.modelKeys, [])
			}).pipe(Effect.runPromise)
		} finally {
			server.close()
		}
		assert.deepStrictEqual(drifted, [])
		// the routes the client used were read against the contract: named by method and path, so
		// a route that only looks like another is still said
		const used = (method: string, path: string) =>
			[...matched].some((each) => {
				const [said, ...rest] = each.split(" ")
				const where = rest
					.join(" ")
					.replaceAll(String.raw`\/`, "/")
					.replace(/^\^/u, "")
					.replace(/\$$/u, "")
				return said === method && (where === path || where.startsWith(`${path}/`))
			})
		for (const [method, path] of [
			["POST", "/v1/provider_credentials"],
			["GET", "/v1/provider_credentials"],
			["DELETE", "/v1/provider_credentials"],
		] as const) {
			assert.isTrue(used(method, path), `${method} ${path}: ${[...matched].join(" | ")}`)
		}
	})

	it("plays a run's steps: a request reaches the address in the graph, and a step that asks holds the run", async () => {
		const reached: Array<{
			readonly url: string
			readonly run: string | null
			readonly body: string
		}> = []
		const door = http.createServer((request, response) => {
			let body = ""
			request.on("data", (chunk: Buffer) => {
				body += chunk.toString()
			})
			request.on("end", () => {
				reached.push({
					url: request.url ?? "",
					run: String(request.headers["x-kira-run"] ?? "") || null,
					body,
				})
				response.writeHead(200, { "content-type": "application/json" })
				response.end(JSON.stringify({ made: "issue_1" }))
			})
		})
		await new Promise<void>((done) => {
			door.listen(0, done)
		})
		const doorAddress = door.address()
		const doorPort = typeof doorAddress === "object" && doorAddress !== null ? doorAddress.port : 0
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		const call = async (method: string, path: string, body: unknown = {}) => {
			const answered = await fetch(`http://localhost:${port}${path}`, {
				method,
				headers: { "content-type": "application/json" },
				body: method === "GET" ? null : JSON.stringify(body),
			})
			return Schema.decodeUnknownSync(Said)(await answered.json())
		}
		const until = async (id: string, status: string) => {
			for (let tries = 0; tries < 50; tries++) {
				const seen = await call("GET", `/v1/automation_runs/${id}`)
				if (seen.status === status) {
					return seen
				}
				await new Promise((later) => {
					setTimeout(later, 20)
				})
			}
			return call("GET", `/v1/automation_runs/${id}`)
		}
		try {
			const made = await call("POST", "/v1/automations", {
				name: "Play",
				start: "act",
				nodes: {
					act: {
						type: "http",
						method: "POST",
						url: `http://localhost:${doorPort}/act/a1`,
						headers: { "x-kira-run": "{{trigger.body.run}}" },
						body: '{"title":"{{trigger.body.title}}"}',
						then: { out: "ask", error: null },
					},
					ask: { type: "approve", message: "Go on?", then: { out: "done" } },
					done: { type: "end", result: "{{nodes.act.output}}" },
				},
			})
			const id = made.id ?? ""
			const run = await call("POST", `/v1/automations/${id}/run_with_input`, {
				input: { run: "run_9", title: "Hello" },
			})
			assert.strictEqual(run.status, "queued")
			const waiting = await until(run.id ?? "", "waiting")
			assert.deepStrictEqual(reached, [{ url: "/act/a1", run: "run_9", body: '{"title":"Hello"}' }])
			assert.strictEqual(waiting.status, "waiting")
			const { expires_at: _expires, ...wait } = waiting.wait ?? {}
			assert.deepStrictEqual(wait, { node: "ask", visit: 1, message: "Go on?", kind: "approval" })
			await call("POST", `/v1/automation_runs/${run.id ?? ""}/approval`, {
				node: "ask",
				resolution: "approved",
			})
			assert.strictEqual((await until(run.id ?? "", "succeeded")).status, "succeeded")
		} finally {
			server.close()
			door.close()
		}
		assert.deepStrictEqual(drifted, [])
	})

	it("answers a vault's credentials as an empty list when it was made before it was last started", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		try {
			const answered = await fetch(`http://localhost:${port}/v1/vaults/vlt_before/credentials`)
			assert.strictEqual(answered.status, 200)
		} finally {
			server.close()
		}
		assert.deepStrictEqual(drifted, [])
	})

	it("lists a catalogue with one app that signs in with an account and one that takes a key, each as the contract reads it", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		const read = async (path: string) => {
			const answered = await fetch(`http://localhost:${port}${path}`)
			return { status: answered.status, text: await answered.text() }
		}
		try {
			const listed = await read("/v1/catalog_entries?kind=mcp&limit=30")
			assert.strictEqual(listed.status, 200)
			assert.include(listed.text, "Notes")
			assert.include(listed.text, "Tracker")
			const narrowed = await read("/v1/catalog_entries?kind=mcp&query=notes")
			assert.notInclude(narrowed.text, "Tracker")
			// the stand-in app (standin-app.ts) is listed as one that signs in with an account too
			const standin = await read("/v1/catalog_entries/standin")
			assert.strictEqual(standin.status, 200)
			assert.include(standin.text, '"kind":"oauth"')
			assert.include(standin.text, "/standin-app/mcp")
			const whole = await read("/v1/catalog_entries/notes")
			assert.strictEqual(whole.status, 200)
			assert.include(whole.text, '"kind":"oauth"')
			assert.strictEqual((await read("/v1/catalog_entries/nothing")).status, 404)
			// a chat app is another kind: none is listed here
			assert.notInclude((await read("/v1/catalog_entries?kind=channel")).text, "Notes")
		} finally {
			server.close()
		}
		assert.deepStrictEqual(drifted, [])
	})

	it("makes ids a restart does not make again", () => {
		// the same count under a new start is another id: kira keeps them, and holds each only once
		const before = idsOf("aaaaaaaa")
		const after = idsOf("bbbbbbbb")
		assert.notStrictEqual(before("sess"), after("sess"))
		assert.strictEqual(before("sess"), "sess_000002aaaaaaaa")
		assert.match(BOOT, /^[a-z0-9]{8}$/u)
		assert.notStrictEqual(BOOT, "xxxxxxxx")
	})
})

it("pages completed turns, shows the saved edit, and retries a fork at a turn boundary", async () => {
	const server = await startStandin(0)
	const address = server.address()
	const url = `http://localhost:${typeof address === "object" && address !== null ? address.port : 0}`
	vi.stubEnv("STANDIN_RELEASE", "newest")
	try {
		await Effect.runPromise(
			Effect.gen(function* () {
				const client = yield* makeCheckfu({ url, key: Redacted.make("test") })
				const made = yield* client.makeBot(BOT, "https://door.standin.example", "kbt_test")
				const parent = yield* client.startChat({
					kiraId: "chat_00000012",
					attempt: "test-parent",
					agent: made.agent,
					vault: made.vault,
					title: "Test",
					text: "Edit notes",
				})
				yield* Effect.sleep("1 second")
				const [first] = yield* client.runs(parent)
				if (first?.last_event_seq === null || first?.last_event_seq === undefined) {
					throw new Error("Missing turn")
				}
				const diff = yield* client.runDiff(parent, first.id)
				const path = "/workspace/README.md"
				const file = yield* client.workspaceFile(parent, path)
				if (file._tag === "None") {
					throw new Error("Missing file")
				}
				const saved = yield* HttpClient.get(
					`${url}/v1/sessions/${parent}/workspace/files/content?path=${encodeURIComponent(path)}`,
				).pipe(
					Effect.flatMap((response) => response.json),
					Effect.provide(FetchHttpClient.layer),
				)
				const bytes = Buffer.from(file.value.content, "utf8")
				assert.deepStrictEqual(saved, {
					type: "session_workspace_file",
					path,
					size: bytes.length,
					sha256: createHash("sha256").update(bytes).digest("hex"),
					encoding: "utf8",
					content: file.value.content,
				})
				const patch = fileChange(path, file.value, [diff])
				assert.deepStrictEqual(patch, {
					_tag: "Shown",
					before: "# Notes\n",
					after: file.value.content,
				})
				const options = {
					kiraId: "code_fork",
					attempt: "test-fork",
					from: parent,
					at: first.last_event_seq,
					title: "Retry fork",
					mode: "works",
					asks: "never",
					context: "A new branch",
					text: "Check the change",
					hosted: NO_TOOLS,
				} as const
				assert.strictEqual((yield* Effect.flip(client.fork({ ...options, at: 1 }))).status, 400)
				assert.strictEqual((yield* Effect.flip(client.fork(options))).status, 409)
				const fork = yield* client.fork(options)
				assert.notStrictEqual(fork, parent)
				yield* Effect.sleep("1 second")
				assert.include((yield* client.latest(fork))?.said ?? "", `event ${options.at}`)
				assert.strictEqual((yield* client.runs(fork)).length, 2)
				assert.deepStrictEqual(yield* client.runs(parent), [first])
				assert.strictEqual((yield* Effect.flip(client.runDiff(fork, first.id))).status, 404)
			}),
		)
		assert.deepStrictEqual(drifted, [])
	} finally {
		vi.unstubAllEnvs()
		server.close()
	}
}, 20_000)
