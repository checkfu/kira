import { FRAME_HEADERS } from "@kira/board/ScreensDoor"
import { assert, describe, it } from "vitest"
import { assetAnswer, IMMUTABLE } from "../AssetFiles.ts"
import worker from "../worker.ts"

// The app's built files carry a hash of what is in them, so one never changes: a browser keeps it
// a year and does not ask again. The asset layer answers a file that is not there with the index
// page (so a deep link opens the app), and that page must never be kept in a script's place.

const APP = "https://kira-app-test-abc.example.workers.dev"
const INDEX = "<!doctype html><title>kira</title>"
const STALE = "public, max-age=0, must-revalidate"

/** The asset layer as Cloudflare makes it: the files that are there, and the index page for the rest. */
const layer = (files: Readonly<Record<string, string>>) => ({
	fetch: async (request: Request) => {
		const path = new URL(request.url).pathname
		const type = files[path]
		return type === undefined
			? new Response(INDEX, {
					headers: { "content-type": "text/html; charset=utf-8", "cache-control": STALE },
				})
			: new Response(`body of ${path}`, {
					headers: { "content-type": type, "cache-control": STALE, etag: '"abc"' },
				})
	},
})

const FILES = {
	"/assets/index-3f9a1c2b.js": "text/javascript; charset=utf-8",
	"/assets/index-9c0d77aa.css": "text/css; charset=utf-8",
	"/assets/Inter-5d2e8f10.woff2": "font/woff2",
}

const ask = (path: string, files: Readonly<Record<string, string>> = FILES) =>
	worker.fetch(
		new Request(`${APP}${path}`),
		{
			ASSETS: layer(files),
			KIRA: { fetch: async () => Response.json({}) },
			OAUTH_KV: {
				get: async () => null,
				put: async () => undefined,
				delete: async () => undefined,
			},
		},
		{},
	)

describe("a built file that is there", () => {
	it("is kept a year and never asked about again", async () => {
		for (const path of Object.keys(FILES)) {
			const answer = await ask(path)
			assert.strictEqual(answer.status, 200, path)
			assert.strictEqual(answer.headers.get("cache-control"), IMMUTABLE, path)
			assert.strictEqual(await answer.text(), `body of ${path}`)
			// what it was served as, and its tag, are the asset layer's own
			assert.strictEqual(answer.headers.get("etag"), '"abc"')
		}
	})

	it("is still never shown inside another site's page", async () => {
		const answer = await ask("/assets/index-3f9a1c2b.js")
		for (const [name, value] of Object.entries(FRAME_HEADERS)) {
			assert.strictEqual(answer.headers.get(name), value)
		}
	})
})

describe("a built file that is not there", () => {
	it("is a 404 that is kept nowhere, never the index page", async () => {
		const answer = await ask("/assets/Missing-00000000.js")
		assert.strictEqual(answer.status, 404)
		assert.strictEqual(answer.headers.get("cache-control"), "no-store")
		assert.notInclude(answer.headers.get("content-type") ?? "", "html")
		assert.notInclude(await answer.text(), "<title>")
	})

	it("is the same for a stylesheet or a font, and for a folder", async () => {
		for (const path of [
			"/assets/Missing-00000000.css",
			"/assets/Gone.woff2",
			"/assets/",
			"/assets",
		]) {
			const answer = await ask(path)
			assert.strictEqual(answer.status, path === "/assets" ? 200 : 404, path)
		}
	})
})

describe("the pages and everything else", () => {
	it("stay as the asset layer sends them, so a new release is seen at once", async () => {
		for (const path of ["/", "/docs", "/issues/KIR-1", "/index.html", "/favicon.svg"]) {
			const answer = await ask(path)
			assert.strictEqual(answer.status, 200, path)
			assert.strictEqual(answer.headers.get("cache-control"), STALE, path)
			assert.strictEqual(await answer.text(), INDEX, path)
		}
	})
})

describe("what the asset layer answered", () => {
	const index = () =>
		new Response(INDEX, { headers: { "content-type": "text/html; charset=utf-8" } })

	it("is kept as a file when it is not the index page, a 304 included", () => {
		const script = assetAnswer(
			"/assets/a-1.js",
			new Response("x", { headers: { "content-type": "text/javascript" } }),
		)
		assert.strictEqual(script.headers.get("cache-control"), IMMUTABLE)
		const same = assetAnswer("/assets/a-1.js", new Response(null, { status: 304 }))
		assert.strictEqual(same.status, 304)
		assert.strictEqual(same.headers.get("cache-control"), IMMUTABLE)
	})

	it("is a 404 when it is the index page or a failure, under /assets only", () => {
		assert.strictEqual(assetAnswer("/assets/a-1.js", index()).status, 404)
		assert.strictEqual(assetAnswer("/assets/a-1.js", new Response("", { status: 404 })).status, 404)
		assert.strictEqual(assetAnswer("/assets/a-1.js", new Response("", { status: 500 })).status, 404)
		// elsewhere it is not this function's to change
		const page = index()
		assert.strictEqual(assetAnswer("/docs", page), page)
	})
})
