import { ACTOR_HEADER, AGENT_HEADER, BOT_KEY_HEADER, SIGNED_OUT_HEADER } from "@kira/board/Handlers"
import {
	MACHINE_HEADER,
	MACHINE_NAME_HEADER,
	MACHINE_PROTOCOL,
	tokenProtocol,
} from "@kira/wire/Machine"
import * as Schema from "effect/Schema"
import { assert, describe, it, vi } from "vitest"
import door from "../src/Door.worker.ts"
import { readWaiting, writeWaiting } from "../src/Waiting.ts"
import { CONNECT_PATH, ConnectRequest } from "@kira/board/Connect"

// An app signs in through the door from start to end (it registers, its person allows it, it
// trades the code for tokens) and calls kira. Once kira says the app was disconnected, its next
// call is refused 401 and its refresh token no longer works; a call kira merely refuses (a paused
// app) ends nothing. Each call reaches kira stamped with who signed in, whatever it says of itself,
// and an app's token and a machine's each open their own way in only.

const DOOR = "https://kira-door-test.example.workers.dev"
const APP = "https://kira-app-test.example.workers.dev"
const ADA = "ada@example.com"
const BACK = "http://127.0.0.1:8976/callback"

const parseJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))

/** A key-value store in memory, answering as much of the runtime's as the door and its library ask. */
class MemoryStore {
	readonly #held = new Map<string, string>()
	get(key: string): Promise<string | null>
	get(key: string, options: { readonly type?: string }): Promise<Schema.Json | null>
	async get(key: string, options?: { readonly type?: string }): Promise<Schema.Json | null> {
		const value = this.#held.get(key) ?? null
		return value !== null && options?.type === "json" ? parseJson(value) : value
	}
	async put(key: string, value: string) {
		this.#held.set(key, value)
	}
	async delete(key: string) {
		this.#held.delete(key)
	}
	async list(options?: {
		readonly prefix?: string
		readonly cursor?: string
		readonly limit?: number
	}) {
		const names = [...this.#held.keys()]
			.filter((name) => name.startsWith(options?.prefix ?? "") && name > (options?.cursor ?? ""))
			.toSorted()
		const page = names.slice(0, Math.min(1, options?.limit ?? 1))
		return {
			keys: page.map((name) => ({ name })),
			list_complete: names.length === page.length,
			cursor: page.at(-1),
			cacheStatus: null,
		}
	}
}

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

/** What the door answers a registration, a code or refresh traded, and a trade refused. */
const Registered = Schema.decodeUnknownSync(Schema.Struct({ client_id: Schema.String }))
const Tokens = Schema.decodeUnknownSync(
	Schema.Struct({ access_token: Schema.String, refresh_token: Schema.String }),
)
const Failed = Schema.decodeUnknownSync(Schema.Struct({ error: Schema.String }))

/** The cookies a response sets, as a browser sends them back. */
const cookiesOf = (response: Response) =>
	response.headers
		.getSetCookie()
		.map((each) => each.split(";")[0] ?? "")
		.join("; ")

const base64url = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "")

/** What kira answers a call until a test says otherwise. */
const SERVED = () => new Response("the server answered")

/** A door, with what kira answers each call set by the test. */
const setUp = (resource = "mcp", store = new MemoryStore()) => {
	let answer = SERVED
	/** Every call kira was handed, but for the asks to connect an app. */
	const heard: Array<Request> = []
	/** Every ask to connect an app, and whether kira lets it. */
	const connects: Array<Request> = []
	const kira = { connectStatus: 204 }
	/** What kira answers each call from now on. */
	const kiraAnswers = (next: () => Response) => {
		answer = next
	}
	const env = {
		OAUTH_KV: store,
		KIRA: {
			// kira reads the door's connect request with the one shape both sides share: a door that
			// names a field its own way is refused here, as the server would refuse it
			fetch: async (request: Request) => {
				if (new URL(request.url).pathname !== CONNECT_PATH) {
					heard.push(request)
					return answer()
				}
				connects.push(request)
				const read = Schema.is(ConnectRequest)(await request.clone().json())
				return new Response(null, { status: read ? kira.connectStatus : 403 })
			},
		},
		APP_URL: APP,
	}
	const ask = (path: string, init?: RequestInit) =>
		door.fetch(new Request(`${DOOR}${path}`, init), env, contextOf())
	const SCOPE = resource === "machine" ? "machine offline_access" : "kira offline_access"
	/** An app that asks to sign in: what the door answers its browser. */
	const begin = async (scope = SCOPE) => {
		const registered = await ask("/register", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				client_name: "Test app",
				redirect_uris: [BACK],
				token_endpoint_auth_method: "none",
				grant_types: ["authorization_code", "refresh_token"],
				response_types: ["code"],
			}),
		})
		assert.strictEqual(registered.status, 201, await registered.clone().text())
		const { client_id: client } = Registered(await registered.json())
		const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
		const challenge = base64url(
			new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
		)
		const authorize = new URLSearchParams({
			response_type: "code",
			client_id: client,
			redirect_uri: BACK,
			scope,
			state: "s1",
			code_challenge: challenge,
			code_challenge_method: "S256",
			resource: `${DOOR}/${resource}`,
		})
		return { client, verifier, sent: await ask(`/authorize?${authorize}`) }
	}
	/** Its person's answer given, and what the door then sends the browser back to the app with. */
	const answered = async (sent: Response, approved: boolean) => {
		assert.strictEqual(sent.status, 302, await sent.clone().text())
		const consent = new URL(sent.headers.get("Location") ?? "")
		assert.strictEqual(consent.origin, APP)
		const id = consent.searchParams.get("sign-in") ?? ""
		// the consent page, behind sign-in, writes the person's answer
		const waiting = await readWaiting(env.OAUTH_KV, id)
		assert.isNotNull(waiting)
		if (waiting !== null) {
			await writeWaiting(env.OAUTH_KV, id, {
				...waiting,
				answer: { approved, person: ADA, mayWrite: true, trusted: false },
			})
		}
		return ask(`/authorize/answered?sign-in=${id}`, { headers: { Cookie: cookiesOf(sent) } })
	}
	/** An app signed in, all the way: its tokens. */
	const signIn = async () => {
		const { client, verifier, sent } = await begin()
		const back = await answered(sent, true)
		assert.strictEqual(back.status, 302, await back.clone().text())
		const code = new URL(back.headers.get("Location") ?? "").searchParams.get("code") ?? ""
		const traded = await ask("/oauth/token", {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({
				grant_type: "authorization_code",
				code,
				redirect_uri: BACK,
				client_id: client,
				code_verifier: verifier,
				resource: `${DOOR}/${resource}`,
			}),
		})
		assert.strictEqual(traded.status, 200, await traded.clone().text())
		const tokens = Tokens(await traded.json())
		return { client, ...tokens }
	}
	const call = (token: string) =>
		ask(resource === "machine" ? "/machine/line" : "/mcp", {
			method: "POST",
			headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
		})
	const refresh = (client: string, token: string) =>
		ask("/oauth/token", {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({
				grant_type: "refresh_token",
				refresh_token: token,
				client_id: client,
			}),
		})
	return { ask, heard, connects, kira, kiraAnswers, begin, answered, signIn, call, refresh }
}

describe("an app signed in through the door", () => {
	it("calls kira, and once it is disconnected its next call is 401 and its refresh is refused", async () => {
		const { kiraAnswers, signIn, call, refresh } = setUp()
		const { client, access_token: access, refresh_token: renewal } = await signIn()
		assert.strictEqual(await (await call(access)).text(), "the server answered")
		// a refresh works while it is connected, and gives a new refresh token
		const renewed = await refresh(client, renewal)
		assert.strictEqual(renewed.status, 200, await renewed.clone().text())
		const next = Tokens(await renewed.json())
		assert.notStrictEqual(next.refresh_token, renewal)
		// kira says the app was disconnected
		kiraAnswers(
			() =>
				new Response("This app's sign-in has ended.", {
					status: 401,
					headers: { [SIGNED_OUT_HEADER]: "agent" },
				}),
		)
		const ended = await call(next.access_token)
		assert.strictEqual(ended.status, 401)
		assert.include(ended.headers.get("WWW-Authenticate") ?? "", "invalid_token")
		const refused = await refresh(client, next.refresh_token)
		assert.strictEqual(refused.status, 400)
		assert.strictEqual(Failed(await refused.json()).error, "invalid_grant")
	})

	for (const resource of ["mcp", "machine"]) {
		it(`revokes only the matching ${resource} grant beyond the first page`, async () => {
			const store = new MemoryStore()
			const { kiraAnswers, signIn, call, refresh } = setUp(resource, store)
			const tokens = await signIn()
			const unrelated = `grant:${ADA}:!other`
			await store.put(unrelated, JSON.stringify({ id: "!other", metadata: { agent: "other" } }))
			kiraAnswers(
				() => new Response(null, { status: 401, headers: { [SIGNED_OUT_HEADER]: resource } }),
			)
			const ended = await call(tokens.access_token)
			assert.strictEqual(ended.status, 401)
			assert.include(ended.headers.get("WWW-Authenticate") ?? "", "invalid_token")
			assert.isNotNull(await store.get(unrelated))
			assert.strictEqual((await refresh(tokens.client, tokens.refresh_token)).status, 400)
		})
	}

	it("stops a cycle of empty pages and keeps the signed-out response", async () => {
		const store = new MemoryStore()
		const { kiraAnswers, signIn, call } = setUp("mcp", store)
		const tokens = await signIn()
		let pages = 0
		const listing = vi.spyOn(store, "list").mockImplementation(async (options) => {
			pages += 1
			if (pages > 4) {
				throw new Error("unexpected extra page")
			}
			return {
				keys: [],
				list_complete: false,
				cursor: options?.cursor === "a" ? "b" : "a",
				cacheStatus: null,
			}
		})
		kiraAnswers(() => new Response(null, { status: 401 }))
		assert.strictEqual((await call(tokens.access_token)).status, 401)
		assert.strictEqual(listing.mock.calls.length, 0)
		kiraAnswers(
			() => new Response(null, { status: 401, headers: { [SIGNED_OUT_HEADER]: "agent" } }),
		)
		const ended = await call(tokens.access_token)
		assert.strictEqual(ended.status, 401)
		assert.include(ended.headers.get("WWW-Authenticate") ?? "", "invalid_token")
		assert.strictEqual(listing.mock.calls.length, 3)
	})

	it("bounds the provider's own reads even when every page has a new cursor", async () => {
		const store = new MemoryStore()
		const { kiraAnswers, signIn, call } = setUp("mcp", store)
		const tokens = await signIn()
		let pages = 0
		vi.spyOn(store, "list").mockImplementation(async () => {
			pages += 1
			return { keys: [], list_complete: pages >= 1000, cursor: String(pages), cacheStatus: null }
		})
		kiraAnswers(
			() => new Response(null, { status: 401, headers: { [SIGNED_OUT_HEADER]: "agent" } }),
		)
		const ended = await call(tokens.access_token)
		assert.strictEqual(ended.status, 401)
		assert.include(ended.headers.get("WWW-Authenticate") ?? "", "invalid_token")
		assert.isBelow(pages, 1000)
		assert.isAbove(pages, 1)
	})

	it("keeps its sign-in when kira only refuses a call, as for a paused app", async () => {
		const { kiraAnswers, signIn, call, refresh } = setUp()
		const { client, access_token: access, refresh_token: renewal } = await signIn()
		kiraAnswers(() =>
			Response.json({
				jsonrpc: "2.0",
				id: 1,
				result: { isError: true, content: [{ type: "text", text: "This app is paused." }] },
			}),
		)
		const paused = await call(access)
		assert.strictEqual(paused.status, 200)
		assert.strictEqual((await refresh(client, renewal)).status, 200)
	})
})

describe("who a signed-in call reaches kira as", () => {
	/** What a caller may write of itself, none of which is believed. */
	const CLAIMS = {
		[ACTOR_HEADER]: "mallory@example.com",
		[AGENT_HEADER]: `agent_${"f".repeat(32)}`,
		[MACHINE_HEADER]: `machine_${"f".repeat(32)}`,
		[MACHINE_NAME_HEADER]: "Theirs",
		[BOT_KEY_HEADER]: `kbt_${"f".repeat(64)}`,
	}

	it("is the person who allowed the app, through the agent made for it", async () => {
		const { ask, heard, connects, signIn } = setUp()
		const { access_token: token } = await signIn()
		const { bot, ...chose } = Schema.decodeUnknownSync(ConnectRequest)(await connects[0]?.json())
		assert.deepStrictEqual(chose, { client: "Test app", mayWrite: true, trusted: false })
		assert.strictEqual(connects[0]?.headers.get(ACTOR_HEADER), ADA)
		await ask("/mcp", { method: "POST", headers: { ...CLAIMS, Authorization: `Bearer ${token}` } })
		assert.strictEqual(heard.length, 1)
		assert.strictEqual(heard[0]?.headers.get(ACTOR_HEADER), ADA)
		assert.strictEqual(heard[0]?.headers.get(AGENT_HEADER), bot)
		for (const never of [MACHINE_HEADER, MACHINE_NAME_HEADER, BOT_KEY_HEADER]) {
			assert.isFalse(heard[0]?.headers.has(never), never)
		}
	})

	it("is the machine and its person on a line, and the token in the protocol goes no further", async () => {
		const { ask, heard, connects, signIn } = setUp("machine")
		const { access_token: token } = await signIn()
		// a machine is no app: kira is asked to connect nothing
		assert.strictEqual(connects.length, 0)
		await ask("/machine/line", {
			headers: {
				...CLAIMS,
				"sec-websocket-protocol": `${MACHINE_PROTOCOL}, ${tokenProtocol(token)}`,
			},
		})
		assert.strictEqual(heard.length, 1)
		assert.strictEqual(heard[0]?.headers.get(ACTOR_HEADER), ADA)
		assert.match(heard[0]?.headers.get(MACHINE_HEADER) ?? "", /^machine_[0-9a-f]{32}$/u)
		assert.notStrictEqual(heard[0]?.headers.get(MACHINE_HEADER), CLAIMS[MACHINE_HEADER])
		assert.strictEqual(heard[0]?.headers.get(MACHINE_NAME_HEADER), "Test%20app")
		assert.strictEqual(heard[0]?.headers.get("sec-websocket-protocol"), MACHINE_PROTOCOL)
		for (const never of [AGENT_HEADER, BOT_KEY_HEADER]) {
			assert.isFalse(heard[0]?.headers.has(never), never)
		}
	})

	it("is nobody at the other way in: a machine's token opens no call, an app's opens no line", async () => {
		for (const [resource, other] of [
			["machine", "/mcp"],
			["mcp", "/machine/line"],
		] as const) {
			const { ask, heard, signIn } = setUp(resource)
			const { access_token: token } = await signIn()
			const refused = await ask(other, {
				method: "POST",
				headers: { Authorization: `Bearer ${token}` },
			})
			assert.include([401, 403], refused.status, other)
			assert.strictEqual(heard.length, 0, other)
		}
	})
})

describe("a sign-in that ends in no", () => {
	it("goes back to the app as denied, with no code, and connects nothing", async () => {
		const { connects, begin, answered } = setUp()
		const back = await answered((await begin()).sent, false)
		assert.strictEqual(back.status, 302)
		const to = new URL(back.headers.get("Location") ?? "")
		assert.strictEqual(to.origin + to.pathname, BACK)
		assert.strictEqual(to.searchParams.get("error"), "access_denied")
		assert.isFalse(to.searchParams.has("code"))
		assert.strictEqual(connects.length, 0)
	})

	it("gives no code when kira would not connect the app", async () => {
		const { kira, connects, begin, answered } = setUp()
		kira.connectStatus = 403
		const back = await answered((await begin()).sent, true)
		assert.strictEqual(back.status, 403)
		assert.include(await back.text(), "viewer")
		assert.isFalse(back.headers.has("Location"))
		assert.strictEqual(connects.length, 1)
	})

	it("asks a member to retry instead of blaming their role when the workspace is unavailable", async () => {
		const { kira, begin, answered } = setUp()
		kira.connectStatus = 500
		const back = await answered((await begin()).sent, true)
		assert.strictEqual(back.status, 503)
		assert.isFalse(back.headers.has("Location"))
		assert.notInclude(await back.text(), "viewer")
	})

	it("is refused at the start when it asks for an app's way in and a machine's at once", async () => {
		for (const [resource, scope] of [
			["mcp", "kira machine"],
			["machine", "kira machine"],
			["mcp", "machine"],
			["machine", "kira"],
		]) {
			const { begin } = setUp(resource)
			const { sent } = await begin(scope)
			assert.strictEqual(sent.status, 400, `${resource} with ${scope}`)
			assert.isFalse(sent.headers.has("Location"))
		}
	})
})
