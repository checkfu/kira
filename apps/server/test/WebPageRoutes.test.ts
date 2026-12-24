import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { WebPage } from "@kira/board/WebPage"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeWebPageRoutes, makeWebPages } from "../src/WebPageRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

// A member brings a page of another site into a design. What the page names is the site's to choose,
// so every address in it is read by the same rules as the one the person typed.

const ADA = "ada@example.com"
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const page = (html: string) => () =>
	new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })
const css = (text: string) => () => new Response(text, { headers: { "content-type": "text/css" } })
const to = (location: string) => () => new Response(null, { status: 302, headers: { location } })
const WEB = new Map<string, () => Response>(
	Object.entries({
		"https://shop.example.com/": page(
			`<title>Shop</title><link rel=stylesheet href=/s/main.css><link rel="stylesheet" href="https://10.0.0.1/admin.css">
			<link rel="stylesheet" href="/s/sent-inside.css"><script>steal()</script><h1>Spring</h1><img src="/hero.png">`,
		),
		"https://shop.example.com/s/main.css": css(
			'@import "type.css"; h1 { background: url(bg.png) }',
		),
		"https://shop.example.com/s/type.css": css(
			'@import "main.css"; @import "https://printer.local/x.css"; h1 { color: red }',
		),
		"https://shop.example.com/s/sent-inside.css": to("https://169.254.169.254/latest"),
		"https://shop.example.com/moved": to("/"),
		"https://shop.example.com/inside": to("https://192.168.0.1/"),
		"https://shop.example.com/paper": () =>
			new Response("%PDF-1.7", { headers: { "content-type": "application/pdf" } }),
		"https://shop.example.com/large": page("a".repeat(5 * 1024 * 1024 + 1)),
		"https://shop.example.com/hero.png": () =>
			new Response(PNG, { headers: { "content-type": "text/html" } }),
		"https://shop.example.com/mark.svg": () =>
			new Response('<?xml version="1.0"?>\n<!-- by hand -->\n<svg viewBox="0 0 8 8"></svg>'),
		"https://shop.example.com/not.png": () =>
			new Response("<script>x</script>", { headers: { "content-type": "image/png" } }),
	}),
)

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const read: Array<string> = []
	const routes = builtOf(makeWebPageRoutes(board, makeWebPages()))
	const ask = (path: string, url: string, who: string | null = ADA) =>
		Effect.gen(function* () {
			const answer = yield* answeredBy(
				routes,
				new Request(`http://kira${path}`, {
					method: "POST",
					body: JSON.stringify({ url }),
					headers: {
						"content-type": "application/json",
						...(who === null ? {} : { [ACTOR_HEADER]: who }),
					},
				}),
			)
			return HttpServerResponse.toWeb(Option.getOrThrow(answer))
		}).pipe(
			Effect.provideService(FetchHttpClient.Fetch, async (input) => {
				const address = new Request(input).url
				read.push(address)
				return WEB.get(address)?.() ?? new Response("", { status: 404 })
			}),
		)
	return { ask, read }
}
const PAGE = "/api/web-page"
const PICTURE = "/api/web-picture"
const readPage = Schema.decodeUnknownEffect(WebPage)
const saidBy = (answer: Response) => Effect.promise(() => answer.text())

describe("a page brought from its address", () => {
	it.effect("comes with its sheets inside it, and those that name others whole", () =>
		Effect.gen(function* () {
			const { ask, read } = setUp()
			const answer = yield* ask(PAGE, "https://shop.example.com/moved")
			assert.strictEqual(answer.status, 200)
			const got = yield* readPage(JSON.parse(yield* saidBy(answer)))
			assert.strictEqual(got.base, "https://shop.example.com/")
			assert.include(got.html, "<h1>Spring</h1>")
			assert.include(got.html, "h1 { color: red }")
			assert.include(got.html, 'url("https://shop.example.com/s/bg.png")')
			assert.notInclude(got.html, "steal()")
			assert.notInclude(got.html, "@import")
			// what the page names is read by the rules the address itself was
			assert.strictEqual(got.unread, 3)
			assert.deepStrictEqual(read.toSorted(), [
				"https://shop.example.com/",
				"https://shop.example.com/moved",
				"https://shop.example.com/s/main.css",
				"https://shop.example.com/s/sent-inside.css",
				"https://shop.example.com/s/type.css",
			])
		}),
	)

	it.effect("is refused with why when it is private, sent on to one, too large, or no page", () =>
		Effect.gen(function* () {
			const { ask, read } = setUp()
			for (const url of [
				"http://shop.example.com/",
				"https://localhost/",
				"https://127.0.0.1/",
				"https://2130706433/",
				"https://[::1]/",
				"https://169.254.169.254/latest",
				"https://router.lan/",
				"https://shop.example.com:8443/",
				"https://me:secret@shop.example.com/",
				"file:///etc/passwd",
				"words",
			]) {
				for (const path of [PAGE, PICTURE]) {
					const answer = yield* ask(path, url)
					assert.strictEqual(answer.status, 400, url)
					assert.include(yield* saidBy(answer), "only an https address on the public web", url)
				}
			}
			assert.deepStrictEqual(read, [])
			for (const [path, why] of [
				["inside", "only an https address on the public web"],
				["paper", "isn't a web page"],
				["large", "more than 5 MB"],
				["gone", "answered 404"],
			] as const) {
				const answer = yield* ask(PAGE, `https://shop.example.com/${path}`)
				assert.strictEqual(answer.status, 400, path)
				assert.include(yield* saidBy(answer), why, path)
			}
		}),
	)

	it.effect("gives a picture as what its bytes are, and nothing that isn't one", () =>
		Effect.gen(function* () {
			const { ask } = setUp()
			const answer = yield* ask(PICTURE, "https://shop.example.com/hero.png")
			assert.strictEqual(answer.headers.get("content-type"), "image/png")
			assert.strictEqual((yield* Effect.promise(() => answer.arrayBuffer())).byteLength, PNG.length)
			const drawing = yield* ask(PICTURE, "https://shop.example.com/mark.svg")
			assert.strictEqual(drawing.headers.get("content-type"), "image/svg+xml")
			assert.include(drawing.headers.get("content-security-policy"), "sandbox")
			assert.strictEqual((yield* ask(PICTURE, "https://shop.example.com/not.png")).status, 400)
		}),
	)

	it.effect("is a member's to ask for, so many a minute", () =>
		Effect.gen(function* () {
			const { ask, read } = setUp()
			for (const path of [PAGE, PICTURE]) {
				assert.strictEqual((yield* ask(path, "https://shop.example.com/", null)).status, 401)
				assert.strictEqual(
					(yield* ask(path, "https://shop.example.com/", "eve@example.com")).status,
					403,
				)
			}
			assert.deepStrictEqual(read, [])
			for (let nth = 0; nth < 20; nth += 1) {
				yield* ask(PAGE, "https://shop.example.com/gone")
			}
			assert.strictEqual((yield* ask(PAGE, "https://shop.example.com/")).status, 429)
		}),
	)
})
