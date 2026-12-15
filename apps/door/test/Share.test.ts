import { assert, describe, it } from "vitest"
import door from "../src/Door.worker.ts"
import { LIMITS } from "../src/Limits.ts"
import type { Limiter, Limiters } from "../src/Limits.ts"
import { NOT_ON, PAGE_POLICY, sharedAt } from "../src/Share.ts"

// A link to a design that anyone with the address may open, to look: the door serves its page and
// reads for it with no sign-in, and tells a visitor nothing of why an address opens nothing.

const DOOR = "https://kira-door-test.example.workers.dev"
const SECRET = "0a".repeat(32)

/** What the runtime hands a worker beside the request: here, only what the door uses of it. */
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

const setUp = (
	answer: () => Response = () =>
		new Response('{"kind":"design"}', { headers: { "content-type": "application/json" } }),
	limiters: Limiters = {},
) => {
	const sent: Array<Request> = []
	const env = {
		OAUTH_KV: {
			get: async () => null,
			put: async () => undefined,
			delete: async () => undefined,
			list: async () => ({ keys: [], list_complete: true, cacheStatus: null }),
		},
		KIRA: {
			fetch: async (request: Request) => {
				sent.push(request)
				return answer()
			},
		},
		APP_URL: "https://kira-app-test.example.workers.dev",
		...limiters,
	}
	const ask = (path: string, init?: RequestInit) =>
		door.fetch(new Request(`${DOOR}${path}`, init), env, contextOf())
	return { sent, ask }
}

describe("what is a link's", () => {
	it("is its page, its script and style, and a read of its record or of one picture", () => {
		assert.deepStrictEqual(sharedAt("GET", `/share/${SECRET}`), { _tag: "Page" })
		assert.deepStrictEqual(sharedAt("GET", "/share/viewer.js"), { _tag: "Script" })
		assert.deepStrictEqual(sharedAt("GET", "/share/viewer.css"), { _tag: "Style" })
		assert.deepStrictEqual(sharedAt("GET", `/share/${SECRET}/data`), {
			_tag: "Forward",
			path: `/api/share/${SECRET}`,
		})
		assert.deepStrictEqual(sharedAt("GET", `/share/${SECRET}/file/logo_1`), {
			_tag: "Forward",
			path: `/api/share/${SECRET}/file/logo_1`,
		})
		assert.deepStrictEqual(sharedAt("GET", "/mcp"), { _tag: "Elsewhere" })
	})

	it("is refused for anything else under it: a guess, a method that writes, a longer path", () => {
		for (const [method, path] of [
			["POST", `/share/${SECRET}`],
			["PUT", `/share/${SECRET}/data`],
			["GET", "/share/short"],
			["GET", `/share/${SECRET}/other`],
			["GET", `/share/${SECRET}/file/a/b`],
			["GET", `/share/${SECRET}/file/a b`],
			["GET", `/share/${"A".repeat(64)}`],
		] as const) {
			assert.deepStrictEqual(sharedAt(method, path), { _tag: "Refused" }, `${method} ${path}`)
		}
	})
})

describe("the door, to a visitor of a link", () => {
	it("serves the page with a strict policy, no search finding it, and the workspace hears nothing", async () => {
		const { sent, ask } = setUp()
		const page = await ask(`/share/${SECRET}`)
		assert.strictEqual(page.status, 200)
		const policy = page.headers.get("content-security-policy") ?? ""
		assert.strictEqual(policy, PAGE_POLICY)
		// its own script alone, framed by no one, no form, nothing from another address
		assert.include(policy, "script-src 'self'")
		assert.include(policy, "frame-ancestors 'none'")
		assert.include(policy, "default-src 'none'")
		assert.notInclude(policy, "script-src 'self' 'unsafe")
		assert.include(page.headers.get("x-robots-tag") ?? "", "noindex")
		assert.strictEqual(page.headers.get("referrer-policy"), "no-referrer")
		assert.strictEqual(page.headers.get("x-frame-options"), "DENY")
		const html = await page.text()
		// the page holds no script of its own, and the secret is not in it: it reads it from its address
		assert.notInclude(html, SECRET)
		assert.notMatch(html, /<script(?![^>]*\ssrc=)/u)
		assert.strictEqual(sent.length, 0)
		for (const file of ["viewer.js", "viewer.css"]) {
			const served = await ask(`/share/${file}`)
			assert.strictEqual(served.status, 200)
			assert.strictEqual(served.headers.get("x-content-type-options"), "nosniff")
		}
	})

	it("draws a design's pages in frames that run no script, and reads only its own address", async () => {
		const { ask } = setUp()
		const script = await (await ask("/share/viewer.js")).text()
		assert.include(script, 'setAttribute("sandbox", "")')
		// a read of its own address, with no credentials and no referrer
		assert.include(script, 'credentials: "omit"')
		assert.include(script, '"/data"')
		// nothing else is fetched, and no socket is opened
		assert.strictEqual([...script.matchAll(/fetch\(/gu)].length, 1)
		assert.notInclude(script, "WebSocket")
		assert.notInclude(script, "XMLHttpRequest")
		assert.notInclude(script, "eval(")
	})

	it("asks the workspace for the one record by its address, and sends it no claim of who is asking", async () => {
		const { sent, ask } = setUp()
		const data = await ask(`/share/${SECRET}/data`, {
			headers: { "x-kira-actor": "ada@example.com", cookie: "a=b", authorization: "Bearer x" },
		})
		assert.strictEqual(data.status, 200)
		assert.strictEqual(data.headers.get("cache-control"), "no-store")
		assert.strictEqual(sent.length, 1)
		const [asked] = sent
		assert.strictEqual(new URL(asked?.url ?? "").pathname, `/api/share/${SECRET}`)
		assert.strictEqual(asked?.method, "GET")
		for (const name of ["x-kira-actor", "cookie", "authorization"]) {
			assert.isFalse(asked?.headers.has(name), name)
		}
		await ask(`/share/${SECRET}/file/logo`)
		assert.strictEqual(new URL(sent[1]?.url ?? "").pathname, `/api/share/${SECRET}/file/logo`)
	})

	it("says the same of an address that is wrong, ended or archived, whatever the workspace said", async () => {
		const words: Array<string> = []
		for (const status of [404, 403, 500, 502]) {
			const { ask } = setUp(() => new Response("something that says why", { status }))
			const answer = await ask(`/share/${SECRET}/data`)
			assert.strictEqual(answer.status, 404)
			words.push(await answer.text())
		}
		// and an address that is not even shaped like one
		const { sent, ask } = setUp()
		const guess = await ask("/share/not-a-secret/data")
		assert.strictEqual(guess.status, 404)
		words.push(await guess.text())
		assert.deepStrictEqual([...new Set(words)], [NOT_ON])
		assert.strictEqual(sent.length, 0)
	})

	it("passes a picture on as a picture alone, never as a page", async () => {
		const { ask } = setUp(
			() =>
				new Response("png", { headers: { "content-type": "image/png", "content-length": "3" } }),
		)
		const picture = await ask(`/share/${SECRET}/file/logo`)
		assert.strictEqual(picture.headers.get("content-type"), "image/png")
		assert.include(picture.headers.get("content-security-policy") ?? "", "sandbox")
		assert.strictEqual(picture.headers.get("x-content-type-options"), "nosniff")
		// a font is read by a frame that has no origin of its own
		assert.strictEqual(picture.headers.get("access-control-allow-origin"), "*")
	})

	it("counts by address, all links together, and turns away the call too many", async () => {
		const keys: Array<string> = []
		let allowed = true
		const limiter: Limiter = {
			limit: async ({ key }) => {
				keys.push(key)
				return { success: allowed }
			},
		}
		const { sent, ask } = setUp(undefined, { SHARE_LIMIT: limiter })
		const from = { "cf-connecting-ip": "203.0.113.7" }
		await ask(`/share/${SECRET}`, { headers: from })
		await ask(`/share/${"1b".repeat(32)}/data`, { headers: from })
		assert.deepStrictEqual(keys, [
			"kira-door-test.example.workers.dev:/share:203.0.113.7",
			"kira-door-test.example.workers.dev:/share:203.0.113.7",
		])
		allowed = false
		const before = sent.length
		const turned = await ask(`/share/${SECRET}/data`, { headers: from })
		assert.strictEqual(turned.status, 429)
		assert.strictEqual(sent.length, before)
		assert.isAbove(LIMITS.SHARE_LIMIT.simple.limit, 0)
	})
})
