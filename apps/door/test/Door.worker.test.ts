import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import { MACHINE_PROTOCOL, protocolToken, tokenProtocol } from "@kira/wire/Machine"
import { assert, describe, it } from "vitest"
import door from "../src/Door.worker.ts"

const DOOR = "https://kira-door-test.example.workers.dev"

/** A key-value store in memory, as far as the door uses one before anyone has signed in. */
const store = () => {
	const held = new Map<string, string>()
	return {
		get: async (key: string) => held.get(key) ?? null,
		put: async (key: string, value: string) => {
			held.set(key, value)
		},
		delete: async (key: string) => {
			held.delete(key)
		},
		list: async () => ({ keys: [], list_complete: true, cacheStatus: null }),
	}
}

/**
 * What the runtime hands a worker beside the request. Before anyone has signed
 * in, the door and its sign-in library use none of it but `waitUntil`, so that
 * is all this one has.
 */
interface Waits {
	readonly waitUntil: (work: Promise<unknown>) => void
	readonly passThroughOnException: () => void
}
const isContext = (value: Waits): value is Waits & ExecutionContext =>
	typeof value.waitUntil === "function"
const contextOf = (): ExecutionContext => {
	const made = { waitUntil: () => undefined, passThroughOnException: () => undefined }
	if (!isContext(made)) {
		throw new Error("unreachable")
	}
	return made
}

const DUMP_KEY = "made-up-for-this-test"

const setUp = (more: { readonly KIRA_DUMP_KEY?: string } = { KIRA_DUMP_KEY: DUMP_KEY }) => {
	const sent: Array<Request> = []
	const env = {
		OAUTH_KV: store(),
		KIRA: {
			fetch: async (request: Request) => {
				sent.push(request)
				return new Response("the server answered")
			},
		},
		APP_URL: "https://kira-app-test.example.workers.dev",
		...more,
	}
	const ask = (path: string, init?: RequestInit) =>
		door.fetch(new Request(`${DOOR}${path}`, init), env, contextOf())
	return { sent, ask }
}

describe("the agent door, to someone who has not signed in", () => {
	it("answers /mcp with where to sign in, and the server hears nothing", async () => {
		const { sent, ask } = setUp()
		const answer = await ask("/mcp", { method: "POST", body: "{}" })
		assert.strictEqual(answer.status, 401)
		assert.isTrue((answer.headers.get("www-authenticate") ?? "").includes("resource_metadata="))
		assert.strictEqual(sent.length, 0)
	})

	it("is not opened by a made-up token, or by headers that name a person and an agent", async () => {
		const { sent, ask } = setUp()
		const answer = await ask("/mcp", {
			method: "POST",
			headers: {
				authorization: "Bearer made-up",
				[ACTOR_HEADER]: "ada@example.com",
				[AGENT_HEADER]: `agent_${"a".repeat(32)}`,
			},
			body: "{}",
		})
		assert.strictEqual(answer.status, 401)
		assert.strictEqual(sent.length, 0)
	})

	it("keeps a machine's line shut the same way", async () => {
		const { sent, ask } = setUp()
		const answer = await ask("/machine/line", { headers: { authorization: "Bearer made-up" } })
		assert.strictEqual(answer.status, 401)
		assert.strictEqual(sent.length, 0)
	})

	it("answers a line whose token spells nothing as it answers one with no token", async () => {
		const { sent, ask } = setUp()
		const line = async (protocol: string) => {
			const answer = await ask("/machine/line", {
				headers: { "sec-websocket-protocol": protocol },
			})
			return { status: answer.status, says: answer.headers.get("www-authenticate") }
		}
		const none = await line(MACHINE_PROTOCOL)
		assert.strictEqual(none.status, 401)
		// "token.Cg" spells the end of a line, which no header can carry
		for (const spelled of ["token.A", "token.AAAAA", "token.", "token.Cg", "nope"]) {
			assert.deepStrictEqual(await line(`${MACHINE_PROTOCOL}, ${spelled}`), none, spelled)
		}
		assert.strictEqual(sent.length, 0)
	})

	it("says where its sign-in is, for an app and for a machine", async () => {
		const { ask } = setUp()
		const app = await ask("/.well-known/oauth-protected-resource/mcp")
		assert.strictEqual(app.status, 200)
		const machine = await ask("/.well-known/oauth-protected-resource/machine")
		assert.strictEqual(machine.status, 200)
		const server = await ask("/.well-known/oauth-authorization-server")
		assert.strictEqual(server.status, 200)
	})

	it("passes on the deployer's /dump and /seed carrying nothing of the caller's", async () => {
		for (const path of ["/dump", "/seed"]) {
			const { sent, ask } = setUp()
			const answer = await ask(path, {
				method: "POST",
				headers: {
					authorization: `Bearer ${DUMP_KEY}`,
					[ACTOR_HEADER]: "ada@example.com",
					"content-type": "application/json",
				},
				body: JSON.stringify({ tables: {} }),
			})
			assert.strictEqual(await answer.text(), "the server answered")
			const [forwarded] = sent
			assert.strictEqual(new URL(forwarded?.url ?? "").pathname, `/api${path}`)
			assert.strictEqual(forwarded?.headers.has(ACTOR_HEADER), false)
			assert.strictEqual(forwarded?.headers.has("authorization"), false)
			assert.strictEqual(await forwarded?.text(), "")
			// only a POST asks for it
			assert.notStrictEqual((await ask(path)).status, 200)
			assert.strictEqual(sent.length, 1)
		}
	})

	it("has no /dump or /seed for anyone without the deployer's key, or when none is set", async () => {
		for (const path of ["/dump", "/seed"]) {
			for (const [set, sends] of [
				[{ KIRA_DUMP_KEY: DUMP_KEY }, undefined],
				[{ KIRA_DUMP_KEY: DUMP_KEY }, "Bearer another"],
				[{}, `Bearer ${DUMP_KEY}`],
				[{ KIRA_DUMP_KEY: "" }, "Bearer "],
			] as const) {
				const { sent, ask } = setUp(set)
				const answer = await ask(path, {
					method: "POST",
					...(sends === undefined ? {} : { headers: { authorization: sends } }),
				})
				assert.strictEqual(answer.status, 404)
				assert.strictEqual(sent.length, 0)
			}
		}
	})
})

describe("a machine's token, spelled as a subprotocol", () => {
	it("is read back as it was", () => {
		for (const token of ["ada@example.com:abc:DEF123", "zoë@example.com:a?b:c>d"]) {
			assert.strictEqual(protocolToken(tokenProtocol(token)), token)
		}
	})

	it("is none when the letters spell nothing a header could carry", () => {
		for (const spelled of ["token.A", "token.AAAAA", "token.", "token.Cg", "nope"]) {
			assert.isUndefined(protocolToken(spelled), spelled)
		}
	})
})

describe("the door, to a bot that lives in Kira", () => {
	const KEY = `kbt_${"0a".repeat(32)}`
	it("passes its key on unread for the server to check, with nothing else that names anyone", async () => {
		const { sent, ask } = setUp()
		const answer = await ask("/bot/mcp", {
			method: "POST",
			headers: {
				authorization: `Bearer ${KEY}`,
				[ACTOR_HEADER]: "mallory@example.com",
				[AGENT_HEADER]: `agent_${"f".repeat(32)}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
		})
		assert.strictEqual(await answer.text(), "the server answered")
		const [forwarded] = sent
		assert.strictEqual(new URL(forwarded?.url ?? "").pathname, "/mcp")
		assert.strictEqual(forwarded?.headers.get("x-kira-bot-key"), KEY)
		assert.isNull(forwarded?.headers.get("authorization") ?? null)
		assert.isNull(forwarded?.headers.get(ACTOR_HEADER) ?? null)
		assert.isNull(forwarded?.headers.get(AGENT_HEADER) ?? null)
		assert.strictEqual(await forwarded?.text(), '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
	})

	it("refuses a call with no key, or something else in its place, and the server hears nothing", async () => {
		const { sent, ask } = setUp()
		for (const authorization of [undefined, "Bearer nope", `Bearer ${KEY}x`]) {
			const answer = await ask("/bot/mcp", {
				method: "POST",
				headers: authorization === undefined ? {} : { authorization },
			})
			assert.strictEqual(answer.status, 401)
		}
		// a key claimed in a header of the door's own is dropped like any other claim
		const claimed = await ask("/bot/mcp", { method: "POST", headers: { "x-kira-bot-key": KEY } })
		assert.strictEqual(claimed.status, 401)
		assert.deepStrictEqual(sent, [])
	})
})

describe("a webhook from outside, at the door", () => {
	const SECRET = "a".repeat(64)

	it("hands a signed delivery to the workspace as it came, naming nobody", async () => {
		const { sent, ask } = setUp()
		const answer = await ask("/api/code/github", {
			method: "POST",
			headers: {
				"content-length": "17",
				"content-type": "application/json",
				"x-hub-signature-256": "sha256=abc",
				"x-github-delivery": "d1",
				"x-github-event": "pull_request",
				[ACTOR_HEADER]: "ada@example.com",
				[AGENT_HEADER]: "agent_1",
				authorization: "Bearer made-up",
				cookie: "session=1",
			},
			body: '{"action":"open"}',
		})
		assert.strictEqual(await answer.text(), "the server answered")
		const [forwarded] = sent
		assert.strictEqual(new URL(forwarded?.url ?? "").pathname, "/api/code/github")
		assert.strictEqual(forwarded?.method, "POST")
		// its bytes and its signature are what the workspace checks
		assert.strictEqual(await forwarded?.text(), '{"action":"open"}')
		assert.strictEqual(forwarded?.headers.get("x-hub-signature-256"), "sha256=abc")
		assert.strictEqual(forwarded?.headers.get("x-github-delivery"), "d1")
		for (const name of [ACTOR_HEADER, AGENT_HEADER, "authorization", "cookie"]) {
			assert.isNull(forwarded?.headers.get(name), name)
		}
	})

	it("hands on an automation's delivery at its address", async () => {
		const { sent, ask } = setUp()
		const path = `/api/hooks/automation/a1/${SECRET}`
		await ask(path, { method: "POST", headers: { "content-length": "2" }, body: "hi" })
		assert.strictEqual(new URL(sent[0]?.url ?? "").pathname, path)
		assert.strictEqual(await sent[0]?.text(), "hi")
	})

	it("turns away what it can without the workspace, which hears nothing", async () => {
		const { sent, ask } = setUp()
		const signed = { "x-hub-signature-256": "sha256=abc", "content-length": "2" }
		const tries: ReadonlyArray<readonly [string, RequestInit, number]> = [
			["/api/code/github", { method: "GET" }, 405],
			["/api/code/github", { method: "POST", headers: { "content-length": "2" }, body: "hi" }, 401],
			[
				"/api/code/github",
				{ method: "POST", headers: { ...signed, "content-length": "1000001" }, body: "hi" },
				413,
			],
			[`/api/hooks/automation/a1/${SECRET}`, { method: "GET" }, 405],
			["/api/hooks/automation/a1/short", { method: "POST", headers: signed, body: "hi" }, 404],
		]
		for (const [path, init, status] of tries) {
			assert.strictEqual((await ask(path, init)).status, status, `${init.method} ${path}`)
		}
		assert.lengthOf(sent, 0)
	})
})
