import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import { chromium } from "playwright-core"
import type { Browser } from "playwright-core"
import { WEB_PAGE_RUN } from "../apps/server/src/WebPageRun.ts"
import { stillSaid, STILL_READY } from "../packages/board/src/LookDocument.ts"
import { resolveGiven } from "../packages/board/src/ResolveGiven.ts"
import { drawnOnly } from "../packages/board/src/WebPage.ts"
import { layPage } from "../packages/board/src/WebPageLay.ts"

// A page of another site as the server's own browser lays it out (apps/server/src/CapturePage.ts), in
// a real one: only that has a cascade, and only that would run a script or ask for a picture.

const HERO = "https://shop.example.com/hero.png?a=1&b=2"
const DOT =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
let browser: Browser

const laid = async (html: string, width = 900) => {
	const page = await browser.newPage({ viewport: { width, height: 900 } })
	const asked: Array<string> = []
	await page.route("**/*", (route) => {
		asked.push(route.request().url())
		return route.abort()
	})
	await page.setContent(
		layPage(
			{
				html,
				base: "https://shop.example.com/",
				width,
				pictures: [[HERO, DOT]],
				given: resolveGiven("", true),
			},
			WEB_PAGE_RUN,
			"abc",
		),
	)
	await page.waitForSelector(STILL_READY, { timeout: 15_000, state: "attached" })
	const said: unknown = JSON.parse(stillSaid(await page.content()) ?? "null")
	const ran = await page.evaluate("globalThis.ran ?? null")
	await page.close()
	return { said, asked, ran }
}

await describe("a page of another site in the server's own browser", () => {
	before(async () => {
		browser = await chromium.launch()
	})
	after(() => browser.close())

	void test("comes as layers, each look worked in, and a picture by its own address", async () => {
		const { said, asked } = await laid(
			`<title>Shop</title><style>:root{--color-brand:#aa3300} .bar{display:flex;gap:12px;background:var(--color-brand)} @media (max-width:500px){.bar{flex-direction:column}}</style>
			<div class="bar"><h1>Spring</h1><img data-src="/hero.png?a=1&amp;b=2" loading="lazy" alt="Hero"></div>`,
		)
		assert.ok(typeof said === "object" && said !== null && "html" in said)
		const html = String(said.html)
		assert.match(html, /--color-brand: #aa3300/u)
		assert.match(html, /display: ?flex/u)
		assert.match(html, /gap: ?12px|column-gap: ?12px/u)
		assert.match(html, /Spring/u)
		assert.ok(html.includes(HERO.replace("&", "&amp;")), "the picture is said by its address")
		assert.ok(!html.includes("data:image"), "and not by its bytes")
		assert.doesNotMatch(html, /flex-direction: ?column/u)
		assert.deepEqual(asked, [])
	})

	void test("is laid out as wide as was asked", async () => {
		const { said } = await laid(
			`<style>.bar{display:flex} @media (max-width:500px){.bar{flex-direction:column}}</style><div class="bar"><p>a</p><p>b</p></div>`,
			390,
		)
		assert.match(JSON.stringify(said), /flex-direction: ?column/u)
		assert.match(JSON.stringify(said), /width: ?390px/u)
	})

	void test("runs nothing of the site's, and asks the network for nothing", async () => {
		const { said, asked, ran } = await laid(
			`</script><script>globalThis.ran = 1; parent.ran = 1</script><script nonce="abc">top.ran = 1</script>
			<img src="https://10.0.0.1/a.png" onerror="parent.ran = 1"><img src=x onerror="top.ran = 1">
			<iframe srcdoc="<script nonce='abc'>top.ran = 1</script>"></iframe><iframe src="https://169.254.169.254/latest"></iframe>
			<link rel="stylesheet" href="https://10.0.0.1/a.css"><style>@import "https://10.0.0.1/b.css"; p{background:url(https://10.0.0.1/c.png)} @font-face{font-family:x;src:url(https://10.0.0.1/d.woff2)} p{font-family:x}</style>
			<svg><script>top.ran = 1</script><image href="https://10.0.0.1/e.png"/></svg><meta http-equiv="refresh" content="0;url=https://10.0.0.1/f">
			<object data="https://10.0.0.1/g"></object><video src="https://10.0.0.1/h" poster="https://10.0.0.1/i.png" autoplay></video><p>Words</p>`,
		)
		assert.match(JSON.stringify(said), /Words/u)
		assert.equal(ran, null)
		assert.deepEqual(asked, [])
	})

	void test("says so when its scripts would have drawn it", async () => {
		const { said } = await laid(drawnOnly(`<div id="root"></div><script>draw()</script>`))
		assert.deepEqual(said, { _tag: "Bare" })
	})
})
