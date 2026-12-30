import { ACT_RUN_HEADER, ACT_SECRET_HEADER, ACT_STEP_HEADER } from "@kira/board/AutomationActWire"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import { AUTOMATION_ACT_PATH, automationHookPath, HOOK_SECRET_HEADER } from "@kira/board/HookSecret"
import {
	ACP_SESSIONS,
	MACHINE_CAN_HEADER,
	MACHINE_HEADER,
	MACHINE_PROTOCOL,
	protocolToken,
	tokenProtocol,
} from "@kira/wire/Machine"
import * as Schema from "effect/Schema"
import { assert, describe, it } from "vitest"
import door, { cleanRequest } from "../src/Door.worker.ts"
import { GUEST_HEADER } from "@kira/wire/LinksApi"
import { LIMITS } from "../src/Limits.ts"
import type { Limiter, Limiters } from "../src/Limits.ts"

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

const setUp = (limiters: Limiters = {}) => {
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
		...limiters,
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

	it("checks for an empty workspace without posting a seed or forwarding a caller", async () => {
		const { sent, ask } = setUp()
		await ask("/seed", { method: "HEAD", headers: { [ACTOR_HEADER]: "ada@example.com" } })
		assert.strictEqual(sent.length, 1)
		assert.strictEqual(sent[0]?.method, "HEAD")
		assert.strictEqual(new URL(sent[0]?.url ?? "").pathname, "/api/seed")
		assert.isFalse(sent[0]?.headers.has(ACTOR_HEADER))
	})

	it("passes on a seed request carrying nothing of the caller's", async () => {
		const { sent, ask } = setUp()
		const answer = await ask("/seed", {
			method: "POST",
			headers: { [ACTOR_HEADER]: "ada@example.com", "content-type": "application/json" },
			body: JSON.stringify({ tables: {} }),
		})
		assert.strictEqual(await answer.text(), "the server answered")
		const [forwarded] = sent
		assert.strictEqual(new URL(forwarded?.url ?? "").pathname, "/api/seed")
		assert.strictEqual(forwarded?.headers.has(ACTOR_HEADER), false)
		assert.strictEqual(await forwarded?.text(), "")
		// only a POST asks for it
		assert.notStrictEqual((await ask("/seed")).status, 200)
		assert.strictEqual(sent.length, 1)
	})

	it("passes on a request for a dump carrying nothing of the caller's", async () => {
		const { sent, ask } = setUp()
		const answer = await ask("/dump", {
			method: "POST",
			headers: { [ACTOR_HEADER]: "ada@example.com", "content-type": "application/json" },
			body: JSON.stringify({ to: "theirs" }),
		})
		assert.strictEqual(await answer.text(), "the server answered")
		const [forwarded] = sent
		assert.strictEqual(new URL(forwarded?.url ?? "").pathname, "/api/dump")
		assert.strictEqual(forwarded?.headers.has(ACTOR_HEADER), false)
		assert.strictEqual(await forwarded?.text(), "")
		// only a POST asks for it
		assert.notStrictEqual((await ask("/dump")).status, 200)
		assert.strictEqual(sent.length, 1)
	})

	it("passes on a request to rewind carrying nothing of the caller's", async () => {
		const { sent, ask } = setUp()
		const answer = await ask("/rewind", {
			method: "POST",
			headers: { [ACTOR_HEADER]: "ada@example.com", "content-type": "application/json" },
			body: JSON.stringify({ bookmark: "theirs" }),
		})
		assert.strictEqual(await answer.text(), "the server answered")
		const [forwarded] = sent
		assert.strictEqual(new URL(forwarded?.url ?? "").pathname, "/api/rewind")
		assert.strictEqual(forwarded?.headers.has(ACTOR_HEADER), false)
		assert.strictEqual(await forwarded?.text(), "")
		// only a POST asks for it
		assert.notStrictEqual((await ask("/rewind")).status, 200)
		assert.strictEqual(sent.length, 1)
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

describe("the door, to a bot that lives in kira", () => {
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

	it("passes a script's key on the same way, so many a minute for each key", async () => {
		const { sent, ask } = setUp(limiters())
		const call = (key: string) =>
			ask("/bot/mcp", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: "{}" })
		const [one, other] = [`ksk_${"0a".repeat(32)}`, `ksk_${"0b".repeat(32)}`]
		for (let asked = 0; asked < LIMITS.KEY_LIMIT.simple.limit; asked += 1) {
			assert.strictEqual((await call(one)).status, 200)
		}
		assert.strictEqual((await call(one)).status, 429)
		assert.strictEqual((await call(other)).status, 200)
		assert.strictEqual(sent.at(-1)?.headers.get("x-kira-bot-key"), other)
	})

	it("counts a script by a digest of its key, never the key", async () => {
		const keys: Array<string> = []
		const { ask } = setUp({
			KEY_LIMIT: {
				limit: async ({ key }) => {
					keys.push(key)
					return { success: true }
				},
			},
		})
		const key = `ksk_${"0a".repeat(32)}`
		await ask("/bot/mcp", { method: "POST", headers: { authorization: `Bearer ${key}` } })
		assert.lengthOf(keys, 1)
		assert.notInclude(keys[0] ?? key, key.slice(4))
	})

	it("passes a script's calls to bots on to a path of the server's own, whole", async () => {
		const { sent, ask } = setUp(limiters())
		const key = `ksk_${"0c".repeat(32)}`
		const answer = await ask("/api/bots/chats/chat_1?after=4&wait=50", {
			headers: { authorization: `Bearer ${key}`, [ACTOR_HEADER]: "ada@example.com" },
		})
		assert.strictEqual(answer.status, 200)
		const forwarded = sent.at(-1)
		const { pathname, search } = new URL(forwarded?.url ?? "")
		assert.strictEqual(`${pathname}${search}`, "/door/bots/chats/chat_1?after=4&wait=50")
		assert.strictEqual(forwarded?.headers.get("x-kira-bot-key"), key)
		assert.isNull(forwarded?.headers.get("authorization") ?? null)
		assert.isNull(forwarded?.headers.get(ACTOR_HEADER) ?? null)
		await ask("/api/bots/Max/messages", {
			method: "POST",
			headers: { authorization: `Bearer ${key}`, "idempotency-key": "one" },
			body: '{"message":"hi"}',
		})
		assert.strictEqual(new URL(sent.at(-1)?.url ?? "").pathname, "/door/bots/Max/messages")
		assert.strictEqual(sent.at(-1)?.headers.get("idempotency-key"), "one")
		assert.strictEqual(await sent.at(-1)?.text(), '{"message":"hi"}')
		// with no key the server hears nothing
		const heard = sent.length
		assert.strictEqual((await ask("/api/bots")).status, 401)
		assert.lengthOf(sent, heard)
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

	it("hands on the agent service's signed call at the same address, with its own headers", async () => {
		const { sent, ask } = setUp()
		const answer = await ask("/api/code/github", {
			method: "POST",
			headers: {
				"content-length": "2",
				"webhook-id": "d1",
				"webhook-timestamp": "1800000000",
				"webhook-signature": "v1,abc",
				[ACTOR_HEADER]: "ada@example.com",
				cookie: "session=1",
			},
			body: "{}",
		})
		assert.strictEqual(await answer.text(), "the server answered")
		const [forwarded] = sent
		assert.strictEqual(new URL(forwarded?.url ?? "").pathname, "/api/code/github")
		assert.strictEqual(forwarded?.headers.get("webhook-signature"), "v1,abc")
		assert.strictEqual(forwarded?.headers.get("webhook-id"), "d1")
		// no one is named on it
		for (const name of [ACTOR_HEADER, "cookie"]) {
			assert.isNull(forwarded?.headers.get(name), name)
		}
		// with no signature of either kind, the door turns it away itself
		const bare = await ask("/api/code/github", {
			method: "POST",
			headers: { "content-length": "2" },
			body: "{}",
		})
		assert.strictEqual(bare.status, 401)
	})

	it("hands on an automation's delivery with its secret beside the path, which a trace holds", async () => {
		const { sent, ask } = setUp()
		const path = `/api/hooks/automation/a1/${SECRET}`
		await ask(path, {
			method: "POST",
			headers: { "content-length": "2", [HOOK_SECRET_HEADER]: "f".repeat(64) },
			body: "hi",
		})
		assert.strictEqual(new URL(sent[0]?.url ?? "").pathname, "/api/hooks/automation/a1")
		assert.strictEqual(sent[0]?.headers.get(HOOK_SECRET_HEADER), SECRET)
		assert.strictEqual(await sent[0]?.text(), "hi")
	})

	it("hands on an action step's call with its proof, its run and its step, naming nobody", async () => {
		const { sent, ask } = setUp()
		// as the agent service sends it: the names are the graph's own
		const headers = {
			[ACT_SECRET_HEADER]: `sha256=${"0".repeat(64)}`,
			[ACT_RUN_HEADER]: "a1.7",
			[ACT_STEP_HEADER]: "file",
			"idempotency-key": "k1",
		}
		const answer = await ask(`${AUTOMATION_ACT_PATH}a1`, {
			method: "POST",
			headers: {
				...headers,
				"content-length": "2",
				[ACTOR_HEADER]: "ada@example.com",
				[AGENT_HEADER]: "agent_1",
			},
			body: "hi",
		})
		assert.strictEqual(await answer.text(), "the server answered")
		const [forwarded] = sent
		assert.deepStrictEqual(
			Object.keys(headers).map((name) => forwarded?.headers.get(name)),
			Object.values(headers),
		)
		for (const name of [ACTOR_HEADER, AGENT_HEADER]) {
			assert.isNull(forwarded?.headers.get(name), name)
		}
	})

	it("takes a public link to the server as the door's own word, never a caller's", async () => {
		const { sent, ask } = setUp()
		await ask(`/s/${SECRET}`, {
			headers: { [GUEST_HEADER]: "f".repeat(64), [ACTOR_HEADER]: "ada" },
		})
		assert.lengthOf(sent, 1)
		assert.strictEqual(sent[0]?.headers.get(GUEST_HEADER), SECRET)
		assert.isNull(sent[0]?.headers.get(ACTOR_HEADER))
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

const Endpoints = Schema.decodeUnknownSync(Schema.Struct({ token_endpoint: Schema.String }))

/** A limiter that counts as Cloudflare's does, within one window. */
const counting = (most: number): Limiter => {
	const seen = new Map<string, number>()
	return {
		limit: async ({ key }) => {
			const count = (seen.get(key) ?? 0) + 1
			seen.set(key, count)
			return { success: count <= most }
		},
	}
}
const limiters = (): Limiters => ({
	SIGN_IN_LIMIT: counting(LIMITS.SIGN_IN_LIMIT.simple.limit),
	CALL_LIMIT: counting(LIMITS.CALL_LIMIT.simple.limit),
	HOOK_LIMIT: counting(LIMITS.HOOK_LIMIT.simple.limit),
	GUEST_LIMIT: counting(LIMITS.GUEST_LIMIT.simple.limit),
	KEY_LIMIT: counting(LIMITS.KEY_LIMIT.simple.limit),
	PREVIEW_LIMIT: counting(LIMITS.PREVIEW_LIMIT.simple.limit),
})
const from = (address: string) => ({ "cf-connecting-ip": address })

describe("how often the door is asked", () => {
	it("turns away an address's eleventh app registration in a minute, and nobody else's", async () => {
		const { ask } = setUp(limiters())
		const register = async (address: string) =>
			(
				await ask("/register", {
					method: "POST",
					headers: { ...from(address), "content-type": "application/json" },
					body: JSON.stringify({
						redirect_uris: ["http://localhost:9/back"],
						client_name: "An app",
					}),
				})
			).status
		for (let asked = 0; asked < 10; asked += 1) {
			assert.notStrictEqual(await register("203.0.113.1"), 429)
		}
		assert.strictEqual(await register("203.0.113.1"), 429)
		assert.notStrictEqual(await register("203.0.113.2"), 429)
	})

	it("says when to come back, and the server hears nothing of a call too many", async () => {
		const { sent, ask } = setUp(limiters())
		const most = LIMITS.CALL_LIMIT.simple.limit
		for (let asked = 0; asked < most; asked += 1) {
			await ask("/dump", { method: "POST", headers: from("203.0.113.1") })
		}
		const answer = await ask("/dump", { method: "POST", headers: from("203.0.113.1") })
		assert.strictEqual(answer.status, 429)
		assert.strictEqual(answer.headers.get("retry-after"), "60")
		assert.strictEqual(sent.length, most)
	})
	it("counts a call to rewind, whose bucket only its deployer writes to", async () => {
		const { ask } = setUp(limiters())
		const most = LIMITS.CALL_LIMIT.simple.limit
		for (let asked = 0; asked < most; asked += 1) {
			await ask("/rewind", { method: "POST", headers: from("203.0.113.1") })
		}
		const answer = await ask("/rewind", { method: "POST", headers: from("203.0.113.1") })
		assert.strictEqual(answer.status, 429)
		assert.strictEqual(answer.headers.get("retry-after"), "60")
	})

	it("never counts a call that carries a sign-in or a bot's key", async () => {
		const none: Limiter = { limit: async () => ({ success: false }) }
		const { ask } = setUp({ SIGN_IN_LIMIT: none, CALL_LIMIT: none, HOOK_LIMIT: none })
		for (const path of ["/mcp", "/machine/line", "/bot/mcp"]) {
			const answer = await ask(path, {
				method: "POST",
				headers: { authorization: "Bearer made-up" },
				body: "{}",
			})
			assert.strictEqual(answer.status, 401, path)
		}
		// a delivery is counted, and so is a code traded for a token, where the door says it is traded
		const { token_endpoint: traded } = Endpoints(
			await (await ask("/.well-known/oauth-authorization-server")).json(),
		)
		for (const path of [
			"/api/code/github",
			"/api/automation/act/run_1",
			new URL(traded).pathname,
		]) {
			assert.strictEqual((await ask(path, { method: "POST", body: "{}" })).status, 429, path)
		}
	})

	it("counts an automation's deliveries without its secret", async () => {
		const keys: Array<string> = []
		const limiter: Limiter = {
			limit: async ({ key }) => {
				keys.push(key)
				return { success: true }
			},
		}
		const { ask } = setUp({ HOOK_LIMIT: limiter })
		const secret = "0a".repeat(32)
		await ask(automationHookPath("automation_1", secret), {
			method: "POST",
			headers: from("203.0.113.1"),
			body: "{}",
		})
		assert.deepStrictEqual(keys, [
			"kira-door-test.example.workers.dev:/api/hooks/automation/automation_1:203.0.113.1",
		])
	})

	it("counts every guess at a public link together, and tells the count no secret", async () => {
		const { ask } = setUp(limiters())
		const guess = async (address: string, n: number) =>
			(await ask(`/s/${n.toString(16).padStart(64, "0")}`, { headers: from(address) })).status
		for (let n = 0; n < LIMITS.GUEST_LIMIT.simple.limit; n += 1) {
			assert.notStrictEqual(await guess("203.0.113.1", n), 429)
		}
		assert.strictEqual(await guess("203.0.113.1", 9999), 429)
		assert.notStrictEqual(await guess("203.0.113.2", 9999), 429)
		const keys: Array<string> = []
		const counted = setUp({
			GUEST_LIMIT: {
				limit: async ({ key }) => {
					keys.push(key)
					return { success: true }
				},
			},
		})
		await counted.ask(`/s/${"0a".repeat(32)}/files/f1`, { headers: from("203.0.113.1") })
		assert.deepStrictEqual(keys, ["kira-door-test.example.workers.dev:/s/:203.0.113.1"])
	})

	it("stays open when the count can't be kept", async () => {
		const broken: Limiter = { limit: () => Promise.reject(new Error("no count today")) }
		const { ask } = setUp({ CALL_LIMIT: broken })
		assert.strictEqual((await ask("/dump", { method: "POST" })).status, 200)
	})
})

it("keeps connector capabilities only on machine calls and drops caller identities", () => {
	const headers = {
		[ACTOR_HEADER]: "other",
		[MACHINE_HEADER]: "fake",
		[MACHINE_CAN_HEADER]: ACP_SESSIONS,
	}
	for (const path of ["/machine/sessions", "/mcp"]) {
		const clean = cleanRequest(new Request(DOOR + path, { headers }))
		assert.isNull(clean.headers.get(ACTOR_HEADER))
		assert.isNull(clean.headers.get(MACHINE_HEADER))
		assert.equal(clean.headers.get(MACHINE_CAN_HEADER), path === "/mcp" ? null : ACP_SESSIONS)
	}
})
