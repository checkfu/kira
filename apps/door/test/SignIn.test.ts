import { SIGNED_OUT_HEADER } from "@kira/board/Handlers"
import * as Schema from "effect/Schema"
import { assert, describe, it } from "vitest"
import door from "../src/Door.worker.ts"
import { readWaiting, writeWaiting } from "../src/Waiting.ts"
import { CONNECT_PATH, ConnectRequest } from "@kira/board/Connect"

// An app signs in through the door from start to end (it registers, its person allows it, it
// trades the code for tokens) and calls Kira. Once Kira says the app was disconnected, its next
// call is refused 401 and its refresh token no longer works; a call Kira merely refuses (a paused
// app) ends nothing.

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
	async list(options?: { readonly prefix?: string }) {
		return {
			keys: [...this.#held.keys()].flatMap((name) =>
				name.startsWith(options?.prefix ?? "") ? [{ name }] : [],
			),
			list_complete: true,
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

/** What Kira answers a call until a test says otherwise. */
const SERVED = () => new Response("the server answered")

/** A door, with what Kira answers each call set by the test. */
const setUp = () => {
	let answer = SERVED
	/** What Kira answers each call from now on. */
	const kiraAnswers = (next: () => Response) => {
		answer = next
	}
	const env = {
		OAUTH_KV: new MemoryStore(),
		KIRA: {
			// Kira reads the door's connect request with the one shape both sides share: a door that
			// names a field its own way is refused here, as the server would refuse it
			fetch: async (request: Request) =>
				new URL(request.url).pathname === CONNECT_PATH
					? new Response(null, {
							status: Schema.is(ConnectRequest)(await request.json()) ? 204 : 403,
						})
					: answer(),
		},
		APP_URL: APP,
	}
	const ask = (path: string, init?: RequestInit) =>
		door.fetch(new Request(`${DOOR}${path}`, init), env, contextOf())
	/** An app signed in, all the way: its tokens. */
	const signIn = async () => {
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
			scope: "kira offline_access",
			state: "s1",
			code_challenge: challenge,
			code_challenge_method: "S256",
			resource: `${DOOR}/mcp`,
		})
		const sent = await ask(`/authorize?${authorize}`)
		assert.strictEqual(sent.status, 302, await sent.clone().text())
		const consent = new URL(sent.headers.get("Location") ?? "")
		assert.strictEqual(consent.origin, APP)
		const id = consent.searchParams.get("sign-in") ?? ""
		// the consent page, behind sign-in, writes the person's answer
		const waiting = await readWaiting(env.OAUTH_KV, id)
		assert.isNotNull(waiting)
		if (waiting !== null) {
			await writeWaiting(env.OAUTH_KV, id, { ...waiting, answer: { approved: true, person: ADA } })
		}
		const back = await ask(`/authorize/answered?sign-in=${id}`, {
			headers: { Cookie: cookiesOf(sent) },
		})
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
				resource: `${DOOR}/mcp`,
			}),
		})
		assert.strictEqual(traded.status, 200, await traded.clone().text())
		const tokens = Tokens(await traded.json())
		return { client, ...tokens }
	}
	const call = (token: string) =>
		ask("/mcp", {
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
	return { kiraAnswers, signIn, call, refresh }
}

describe("an app signed in through the door", () => {
	it("calls Kira, and once it is disconnected its next call is 401 and its refresh is refused", async () => {
		const { kiraAnswers, signIn, call, refresh } = setUp()
		const { client, access_token: access, refresh_token: renewal } = await signIn()
		assert.strictEqual(await (await call(access)).text(), "the server answered")
		// a refresh works while it is connected, and gives a new refresh token
		const renewed = await refresh(client, renewal)
		assert.strictEqual(renewed.status, 200, await renewed.clone().text())
		const next = Tokens(await renewed.json())
		assert.notStrictEqual(next.refresh_token, renewal)
		// Kira says the app was disconnected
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

	it("keeps its sign-in when Kira only refuses a call, as for a paused app", async () => {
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
