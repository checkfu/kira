import { ACTOR_HEADER, DOOR_URL_HEADER } from "@kira/board/Handlers"
import { automationHookPath, HOOK_SECRET_HEADER } from "@kira/board/HookSecret"
import { LOGO_GATE_PATH } from "@kira/board/Logos"
import { PAGE_HEADERS } from "@kira/board/ScreensDoor"
import { CONSENT_PATH } from "@kira/door/Waiting"
import { Schema } from "effect"
import { afterEach, assert, describe, it, vi } from "vitest"
import worker from "../worker.ts"

const APP = "https://kira-app-test-abc.example.workers.dev"

/** What the runtime hands over in local dev: who signed in. */
const signedIn = (email: string) => ({ access: { getIdentity: async () => ({ email }) } })

/** A worker's surroundings: static files, and a server that answers with what it was sent. */
const setUp = (
	more: {
		readonly DOOR_URL?: string
		readonly MAIL_ADDRESS?: string
		readonly ACCESS_TEAM?: string
	} = {},
) => {
	const sent: Array<Request> = []
	const env = {
		ASSETS: { fetch: async () => new Response("the page") },
		KIRA: {
			fetch: async (request: Request) => {
				sent.push(request)
				return Response.json({ as: request.headers.get(ACTOR_HEADER) })
			},
		},
		OAUTH_KV: {
			get: async () => null,
			put: async () => undefined,
			delete: async () => undefined,
		},
		ACCESS_AUD: "aud",
		...more,
	}
	const ask = (
		path: string,
		init: RequestInit & { readonly headers?: Record<string, string> },
		ctx: { readonly access?: { getIdentity(): Promise<{ readonly email?: string } | undefined> } },
	) => worker.fetch(new Request(`${APP}${path}`, init), env, ctx)
	return { sent, ask, env }
}

const OWN = { origin: APP, "sec-fetch-site": "same-origin" }

describe("where the door is, as the worker says it", () => {
	const Told = Schema.Struct({ url: Schema.NullOr(Schema.String), local: Schema.Boolean })
	const door = async (url: string, more: { readonly DOOR_URL?: string } = {}) => {
		const { env } = setUp(more)
		const { origin } = new URL(url)
		const answer = await worker.fetch(
			new Request(url, { headers: { origin, "sec-fetch-site": "same-origin" } }),
			env,
			{},
		)
		return Schema.decodeUnknownSync(Told)(await answer.json())
	}

	it("says whether this is a run on this machine, beside the address it was told or has none", async () => {
		assert.deepInclude(await door("http://localhost:1337/api/door"), { url: null, local: true })
		assert.deepInclude(await door("http://127.0.0.1:1337/api/door"), { local: true })
		assert.deepInclude(
			await door("http://localhost:1337/api/door", { DOOR_URL: "http://localhost:1338" }),
			{ url: "http://localhost:1338", local: true },
		)
		// a deployment: its door is named by its own, and it is not a local run
		assert.deepInclude(await door(`${APP}/api/door`), {
			url: "https://kira-door-test-abc.example.workers.dev",
			local: false,
		})
	})
})

describe("the policy a page is under", () => {
	it("is the page's own alone where it brings one, as the sign-in page does", async () => {
		const { ask } = setUp()
		const page = await ask(CONSENT_PATH, {}, signedIn("ada@example.com"))
		// its form leads on to the app that asked, wherever that is
		assert.include(page.headers.get("content-security-policy") ?? "", "http: https: kira:")
		assert.isNull(page.headers.get("content-security-policy-report-only"))
		assert.strictEqual(page.headers.get("x-content-type-options"), "nosniff")
	})

	it("is the app's for an answer that brings none", async () => {
		const { ask } = setUp()
		const answer = await ask("/api/rpc", { method: "POST", headers: OWN, body: "{}" }, {})
		for (const [name, value] of Object.entries(PAGE_HEADERS)) {
			assert.strictEqual(answer.headers.get(name), value)
		}
	})
})

describe("the gate in front of the board", () => {
	it("names the person who signed in, in lower case, and nobody a header names", async () => {
		const { sent, ask } = setUp()
		const answer = await ask(
			"/api/rpc",
			{ method: "POST", headers: { ...OWN, [ACTOR_HEADER]: "eve@example.com" }, body: "{}" },
			signedIn("Ada@Example.com"),
		)
		assert.deepStrictEqual(await answer.json(), { as: "ada@example.com" })
		assert.strictEqual(sent.length, 1)
	})

	it("passes nobody's name when nobody signed in, whatever the request claims", async () => {
		const { ask } = setUp()
		const answer = await ask(
			"/api/rpc",
			{
				method: "POST",
				headers: {
					...OWN,
					[ACTOR_HEADER]: "eve@example.com",
					"cf-access-jwt-assertion": "not.a.token",
				},
				body: "{}",
			},
			{},
		)
		assert.deepStrictEqual(await answer.json(), { as: null })
	})

	it("passes the code host's webhook on with no page's word and nobody's name: its signature is its gate", async () => {
		const { sent, ask } = setUp()
		const answer = await ask(
			"/api/code/github",
			{
				method: "POST",
				// GitHub sends no origin; whatever else it claims, it names nobody
				headers: { [ACTOR_HEADER]: "eve@example.com", "x-github-event": "pull_request" },
				body: "{}",
			},
			signedIn("ada@example.com"),
		)
		assert.deepStrictEqual(await answer.json(), { as: null })
		assert.strictEqual(sent[0]?.headers.get("x-github-event"), "pull_request")
	})

	it("passes an automation's delivery on with its secret beside the path, which a trace holds", async () => {
		const { sent, ask } = setUp()
		const secret = "a".repeat(64)
		await ask(automationHookPath("a1", secret), { method: "POST", body: "{}" }, {})
		assert.strictEqual(new URL(sent[0]?.url ?? "").pathname, "/api/hooks/automation/a1")
		assert.strictEqual(sent[0]?.headers.get(HOOK_SECRET_HEADER), secret)
	})

	it("refuses a command or a read sent from another site's page", async () => {
		const { sent, ask } = setUp()
		const answer = await ask(
			"/api/rpc",
			{
				method: "POST",
				headers: { origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" },
				body: "{}",
			},
			signedIn("ada@example.com"),
		)
		assert.strictEqual(answer.status, 403)
		assert.strictEqual(sent.length, 0)
	})

	it("refuses a line another site's page opens, as to a browser someone is signed in to", async () => {
		const { sent, ask } = setUp()
		const line = "/api/code/sessions/code_one/browser/line"
		for (const headers of [
			{ origin: "https://elsewhere.example" },
			{ "sec-fetch-site": "cross-site" },
			// a line says where it is from, or is not from a page of kira's
			{ upgrade: "websocket" },
		]) {
			const answer = await ask(
				line,
				{ headers: { upgrade: "websocket", ...headers } },
				signedIn("ada@example.com"),
			)
			assert.strictEqual(answer.status, 403)
		}
		assert.strictEqual(sent.length, 0)
	})

	it("serves the page from static files, never to be framed by another site", async () => {
		const { sent, ask } = setUp()
		const answer = await ask("/projects", { method: "GET" }, {})
		assert.strictEqual(await answer.text(), "the page")
		assert.strictEqual(sent.length, 0)
		assert.isTrue(
			answer.headers.has("x-frame-options") || answer.headers.has("content-security-policy"),
		)
	})

	it("tells the page the bot door's address from its own", async () => {
		const { ask } = setUp()
		const answer = await ask("/api/door", { method: "GET", headers: OWN }, {})
		assert.deepStrictEqual(await answer.json(), {
			url: "https://kira-door-test-abc.example.workers.dev",
			local: false,
		})
	})

	it("tells the page the address automations are sent email at, when there is one", async () => {
		const { ask } = setUp({ MAIL_ADDRESS: "kira@example.com" })
		const answer = await ask("/api/door", { method: "GET", headers: OWN }, {})
		assert.deepInclude(await answer.json(), { mail: "kira@example.com" })
	})

	it("gives the door's address it was told, for a local run behind a tunnel, and tells the server", async () => {
		const { ask, sent } = setUp({ DOOR_URL: "https://door.tunnel.example/ " })
		const answer = await ask("/api/door", { method: "GET", headers: OWN }, {})
		assert.deepStrictEqual(await answer.json(), {
			url: "https://door.tunnel.example",
			local: false,
		})
		await ask("/api/rpc", { method: "POST", headers: OWN }, signedIn("ada@example.com"))
		assert.strictEqual(sent[0]?.headers.get(DOOR_URL_HEADER), "https://door.tunnel.example")
	})
})

describe("a deployment's sign-in", () => {
	afterEach(() => vi.unstubAllGlobals())

	it("is ended at this address and at its team's, one after the other, and comes back here", async () => {
		const TEAM = "https://ours.cloudflareaccess.com"
		const { ask, sent } = setUp({ ACCESS_TEAM: TEAM })
		const headers = { "sec-fetch-site": "same-origin" }
		const answer = await ask("/api/sign-out", { headers }, {})
		assert.strictEqual(answer.status, 302)
		const first = new URL(answer.headers.get("location") ?? "")
		assert.strictEqual(`${first.origin}${first.pathname}`, `${APP}/cdn-cgi/access/logout`)
		const second = new URL(first.searchParams.get("returnTo") ?? "")
		assert.strictEqual(`${second.origin}${second.pathname}`, `${TEAM}/cdn-cgi/access/logout`)
		assert.strictEqual(second.searchParams.get("returnTo"), `${APP}/`)
		assert.strictEqual(answer.headers.get("cache-control"), "no-store")
		// nothing of it reaches the board, and another site's page can't send anyone here
		assert.deepStrictEqual(sent, [])
		const elsewhere = await ask(
			"/api/sign-out",
			{ headers: { "sec-fetch-site": "cross-site" } },
			{},
		)
		assert.strictEqual(elsewhere.status, 403)
	})

	it("has nobody to end where there is none, on a local run", async () => {
		const answer = await setUp().ask("/api/sign-out", { headers: OWN }, {})
		assert.strictEqual(answer.headers.get("location"), `${APP}/`)
	})

	it("is its own Access team's alone: another's token, or a worker told no team, names nobody", async () => {
		const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }
		const keys = await crypto.subtle.generateKey(
			{ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
			true,
			["sign", "verify"],
		)
		const jwk = await crypto.subtle.exportKey("jwk", keys.publicKey)
		const url = (text: string) =>
			btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
		// every team publishes this key, so only whose token it is can refuse one
		const asked: Array<string> = []
		vi.stubGlobal("fetch", async (address: string) => {
			asked.push(address)
			return Response.json({ keys: [{ ...jwk, kid: "k1" }] })
		})
		const tokenOf = async (team: string) => {
			const claims = {
				iss: team,
				aud: "aud",
				exp: Date.now() / 1000 + 60,
				email: "ada@example.com",
			}
			const text = `${url(JSON.stringify({ alg: "RS256", kid: "k1" }))}.${url(JSON.stringify(claims))}`
			const signed = await crypto.subtle.sign(RSA, keys.privateKey, new TextEncoder().encode(text))
			return `${text}.${url(String.fromCodePoint(...new Uint8Array(signed)))}`
		}
		const OURS = "https://ours.cloudflareaccess.com"
		const THEIRS = "https://theirs.cloudflareaccess.com"
		const named = async (team: string, more: { readonly ACCESS_TEAM?: string }) => {
			const headers = { ...OWN, "cf-access-jwt-assertion": await tokenOf(team) }
			const answer = await setUp(more).ask("/api/rpc", { method: "POST", headers, body: "{}" }, {})
			const said: unknown = await answer.json()
			return said
		}
		assert.deepStrictEqual(await named(THEIRS, { ACCESS_TEAM: OURS }), { as: null })
		assert.deepStrictEqual(await named(OURS, {}), { as: null })
		assert.deepStrictEqual(asked, [])
		assert.deepStrictEqual(await named(OURS, { ACCESS_TEAM: OURS }), { as: "ada@example.com" })
		assert.deepStrictEqual(asked, [`${OURS}/cdn-cgi/access/certs`])
	})
})

describe("an app's logo, at the worker", () => {
	const SITE = "https://good.example/favicon.ico"
	const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
	const web = () => {
		const asked: Array<string> = []
		vi.stubGlobal("fetch", async (url: string) => {
			asked.push(url)
			return url === SITE ? new Response(PNG) : new Response("", { status: 404 })
		})
		return asked
	}
	afterEach(() => vi.unstubAllGlobals())

	it("is asked of the server whether the caller is a member, then fetched here and not by the server", async () => {
		const asked = web()
		const { sent, ask } = setUp()
		const answer = await ask(
			"/api/logo/good.example",
			{ headers: OWN },
			signedIn("Ada@Example.com"),
		)
		assert.strictEqual(answer.headers.get("content-type"), "image/png")
		// the server was asked only the gate, naming the person and nothing else of the request
		assert.deepStrictEqual(
			sent.map((request) => [new URL(request.url).pathname, request.headers.get(ACTOR_HEADER)]),
			[[LOGO_GATE_PATH, "ada@example.com"]],
		)
		assert.deepStrictEqual(asked, [SITE])
	})

	it("fetches nothing for one the server sends away", async () => {
		const asked = web()
		const { ask, env } = setUp()
		env.KIRA.fetch = async () => Response.json({ error: "no" }, { status: 401 })
		const answer = await ask(
			"/api/logo/good.example",
			{ headers: OWN },
			signedIn("eve@example.com"),
		)
		assert.strictEqual(answer.status, 401)
		assert.deepStrictEqual(asked, [])
	})

	it("is no way to anything that is not a host's name, and asks the server nothing for it", async () => {
		const asked = web()
		const { sent, ask } = setUp()
		for (const path of ["/api/logo/192.168.1.1", "/api/logo/%E0%A4%A"]) {
			const answer = await ask(path, { headers: OWN }, signedIn("ada@example.com"))
			assert.strictEqual(answer.status, 404)
		}
		assert.strictEqual(
			(
				await ask(
					"/api/logo/good.example",
					{ method: "POST", headers: OWN },
					signedIn("ada@example.com"),
				)
			).status,
			404,
		)
		assert.deepStrictEqual([sent.length, asked.length], [0, 0])
	})

	it("answers a tile for a host it will not fetch, so no page shows a broken picture", async () => {
		const asked = web()
		const { sent, ask } = setUp()
		const answer = await ask("/api/logo/localhost", { headers: OWN }, signedIn("ada@example.com"))
		// the app's initials, kept a minute as a site that could not be read is; nothing is fetched
		assert.strictEqual(answer.headers.get("content-type"), "image/svg+xml")
		assert.strictEqual(answer.headers.get("cache-control"), "private, max-age=60")
		assert.deepStrictEqual(
			sent.map((request) => new URL(request.url).pathname),
			[LOGO_GATE_PATH],
		)
		assert.deepStrictEqual(asked, [])
	})
})
