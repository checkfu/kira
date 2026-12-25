import assert from "node:assert/strict"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { stripTypeScriptTypes } from "node:module"
import { after, before, describe, test } from "node:test"
import { chromium } from "playwright-core"
import type { Browser } from "playwright-core"
import { PNG } from "pngjs"
import { DRAWN_STYLE } from "../packages/board/src/Alone.ts"
import { apply, empty, layersIn, tokensOf } from "../packages/board/src/Canvas.ts"
import type { Canvas } from "../packages/board/src/Canvas.ts"
import { aloneHtml, fromHtml } from "../packages/board/src/CanvasHtml.ts"
import { drawnOps } from "../packages/board/src/DrawOps.ts"
import { withDrawings } from "../packages/board/src/FromWeb.ts"
import { DRAWN_RULES } from "../packages/board/src/LookDocument.ts"
import { resolveGiven } from "../packages/board/src/ResolveGiven.ts"

// Style sheets worked into a page's elements, in a real browser: only one has a cascade to ask.
// Each page is drawn, resolved, read into a design, and drawn again from the design.

const OUT = new URL("../.look/resolve/", import.meta.url)
/** The resolver as a script: it imports nothing, so its own text is all of it. */
const RESOLVER = stripTypeScriptTypes(
	readFileSync(new URL("../packages/board/src/ResolveHtml.ts", import.meta.url), "utf8"),
).replaceAll(/^export /gmu, "")
const SIZE = { width: 900, height: 700 }

let browser: Browser

const designed = (html: string): Canvas => {
	const read = fromHtml(html, () => true)
	assert.ok(typeof read !== "string", `it can be read: ${String(read)}`)
	assert.deepEqual(read.left, [])
	const page = apply(empty, { _tag: "AddPage", id: "p", page: "page", name: "Page", place: "i" })
	return drawnOps(page.canvas, read.layers, () => ({ page: "page" }), "made-", {
		theme: read.tokens,
		moved: read.motions,
	}).ops.reduce((canvas, op) => {
		const { canvas: next, outcome } = apply(canvas, op, () => true)
		assert.equal(outcome, "applied")
		return next
	}, page.canvas)
}

/** A page brought in, and how much of its picture is another color once it is a design. */
const brought = async (
	name: string,
	source: string,
	whole = true,
	/** each drawing the page names, by its address, as whoever brings a page in reads it */
	drawings: ReadonlyMap<string, string> = new Map(),
) => {
	const page = await browser.newPage({ viewport: SIZE })
	await page.setContent(source)
	const before = await page.screenshot()
	const resolved = await page.evaluate(
		`(() => { ${RESOLVER}; return resolveHtml(document, ${JSON.stringify(resolveGiven("The page", whole))}) })()`,
	)
	assert.ok(typeof resolved === "object" && resolved !== null)
	assert.ok("html" in resolved && typeof resolved.html === "string")
	assert.ok("left" in resolved && Array.isArray(resolved.left))
	const { left } = resolved
	const html = withDrawings(resolved.html, drawings)
	const canvas = designed(html)
	const tops = layersIn(canvas, { page: "page" })
	// the stage draws a layer right after another, with no space between them
	const drawn = tops.map((each) => aloneHtml(canvas, each).replaceAll(/>\s+</gu, "><")).join("")
	const base = Object.entries(DRAWN_STYLE)
		.map(([prop, value]) => `${prop}:${value}`)
		.join(";")
	await page.setContent(
		`<!doctype html><style>${DRAWN_RULES}body{margin:0;${base}}</style>${drawn}`,
	)
	const now = await page.screenshot()
	await page.close()
	writeFileSync(new URL(`${name}-source.png`, OUT), before)
	writeFileSync(new URL(`${name}-design.png`, OUT), now)
	writeFileSync(new URL(`${name}.html`, OUT), html)
	const [one, other] = [PNG.sync.read(before), PNG.sync.read(now)]
	let off = 0
	for (let at = 0; at < one.data.length; at += 4) {
		const by = [0, 1, 2].map((part) =>
			Math.abs((one.data[at + part] ?? 0) - (other.data[at + part] ?? 0)),
		)
		off += Math.max(...by) > 40 ? 1 : 0
	}
	return { html, left, canvas, tops, off: off / (SIZE.width * SIZE.height) }
}

const inIt = (canvas: Canvas, name: string) => {
	const layer = [...canvas.layers.values()].find((each) => each.name === name)
	assert.ok(layer !== undefined, `there is a layer called ${name}`)
	return layer
}

await describe("style sheets worked in", () => {
	before(async () => {
		browser = await chromium.launch()
		mkdirSync(OUT, { recursive: true })
	})
	after(() => browser.close())

	void test("a card styled by classes is the same card", async () => {
		const { canvas, off } = await brought(
			"card",
			`<!doctype html><style>
		*{box-sizing:border-box}
		body{font-family:Helvetica,Arial,sans-serif;background:#f4f4f5;margin:0;padding:40px}
		.card{width:20rem;padding:1.5rem;border-radius:12px;background:white;border:1px solid #d4d4d8;box-shadow:0 4px 12px rgb(0 0 0 / .12)}
		.card h2{margin:0 0 8px;font-size:20px;line-height:1.3}
		.card p{color:#52525b;line-height:1.5;margin:0 0 16px}
		.card p.lead{color:#1d4ed8}
		#go.go{background:#18181b;color:#fff;border:0;padding:10px 16px;border-radius:8px;font:600 14px Arial}
		.go:hover{background:#3f3f46}
		</style><div class="card"><h2>Quarterly plan</h2><p class="lead">Three goals and <strong>one</strong> page.</p><p>What was left out is as <em>important</em> as what was kept.</p><button id="go" class="go">Open it</button></div>`,
		)
		assert.ok(off < 0.002, `${(off * 100).toFixed(3)}% differs`)
		const card = inIt(canvas, "card")
		assert.equal(card.styles.get("width"), "320px")
		assert.equal(card.styles.get("padding-left"), "24px")
		assert.equal(inIt(canvas, "go").styles.get("hover:background-color"), "rgb(63, 63, 70)")
	})

	void test("a toolbar keeps its flex layout, and its boxes the sizes they were given", async () => {
		const { canvas, off } = await brought(
			"toolbar",
			`<!doctype html><style>
		body{margin:0;font:14px Arial}
		.bar{display:flex;align-items:center;gap:12px;height:56px;padding:0 5%;border-bottom:2px solid #e4e4e7}
		.grow{flex:1;max-width:50%}
		.grow input{width:100%;height:32px;border:1px solid #a1a1aa;border-radius:6px;padding:0 10px;background:#fff}
		.right{margin-left:auto;display:flex;gap:8px}
		.tag{display:inline-block;padding:2px 8px;border-radius:999px;background:#dcfce7;color:#166534}
		.grid{display:grid;grid-template-columns:1fr 2fr;gap:16px;padding:16px}
		.grid>div{height:60px;background:#e0e7ff}
		svg{width:24px;height:24px;color:#db2777}.ring{fill:none;stroke:currentColor;stroke-width:2}
		</style><div class="bar"><svg viewBox="0 0 24 24"><circle class="ring" cx="12" cy="12" r="9"/></svg><b>Board</b><div class="grow"><input placeholder="Search"></div><div class="right"><span class="tag">Live</span> <span class="tag">New</span></div></div>
		<div class="grid"><div></div><div></div></div>
		<div style="padding:16px">Words <span class="tag">one</span> and <span class="tag">two</span> on a line</div>`,
		)
		assert.ok(off < 0.004, `${(off * 100).toFixed(3)}% differs`)
		const bar = inIt(canvas, "bar")
		assert.equal(bar.styles.get("display"), "flex")
		assert.equal(bar.styles.get("column-gap"), "12px")
		assert.equal(bar.styles.get("padding-left"), "5%")
		assert.equal(bar.styles.get("width"), undefined)
		assert.equal(inIt(canvas, "right").styles.get("margin-left"), "auto")
		assert.equal(inIt(canvas, "grid").styles.get("grid-template-columns"), "1fr 2fr")
	})

	void test("a page's custom properties are the design's tokens", async () => {
		const { canvas, off } = await brought(
			"tokens",
			`<!doctype html><style>
		@layer base, utilities;
		@layer utilities { .p { padding: calc(var(--space) * 2) } }
		@layer base { .p { padding: 1px } }
		:root{--brand:#7c3aed;--Ink:#1e1b4b;--space:.5rem;--radius-card:10px;--line:1px solid var(--brand);--unused:red}
		body{margin:0;font-family:Arial;color:var(--Ink)}
		.panel{--brand:#db2777;color:var(--brand)}
		.box{background:var(--brand);border-radius:var(--radius-card);color:white;margin:var(--space)}
		.line{border:var(--line);margin:20px;padding:var(--space) 20px}
		.box:hover{background:var(--Ink)}
		@media (min-width:600px){.box{width:50vw}}
		@media (max-width:500px){.box{width:10px}}
		@supports (display:grid){.line{width:200px}}
		</style><div class="box p">Brand</div><div class="line">Line</div><div class="panel">Its own</div>`,
		)
		assert.ok(off < 0.002, `${(off * 100).toFixed(3)}% differs`)
		const box = [...canvas.layers.values()].find((each) => each.content === "Brand")
		assert.equal(box?.styles.get("background-color"), "var(--color-brand)")
		assert.equal(box?.styles.get("border-top-left-radius"), "var(--radius-card)")
		assert.equal(box?.styles.get("margin-top"), "var(--spacing-space)")
		assert.equal(box?.styles.get("padding-top"), "calc(var(--spacing-space) * 2)")
		assert.equal(box?.styles.get("width"), "450px")
		assert.equal(box?.styles.get("hover:background-color"), "var(--color-ink)")
		const own = [...canvas.layers.values()].find((each) => each.content === "Its own")
		assert.equal(own?.styles.get("color"), "rgb(219, 39, 119)")
		assert.deepEqual(
			tokensOf(canvas).map(({ name, value }) => [name, value]),
			[
				["color-brand", "#7c3aed"],
				["color-ink", "#1e1b4b"],
				["radius-card", "10px"],
				["spacing-space", "8px"],
			],
		)
	})

	void test("part of a page is what is in it, and what can't come is named", async () => {
		const { canvas, tops, left } = await brought(
			"part",
			`<style>.a{display:flex;gap:4px}.a::before{content:"x"}li{color:red}</style><section class="a"><ul><li>One</li></ul><video></video></section>`,
			false,
		)
		assert.deepEqual(
			tops.map((each) => each.name),
			["section"],
		)
		assert.equal(inIt(canvas, "video").kind, "frame")
		assert.deepEqual(left, [
			"words and marks a style sheet adds before or after",
			"the marks before a list's items",
			"a video",
		])
	})

	void test("a page held to a width in the middle stands as it did", async () => {
		const { off, canvas, tops } = await brought(
			"middle",
			`<!doctype html><style>html{background:#eee}body{font:16px Arial;max-width:26em;margin:auto;padding:15vh 2em 2em;text-align:center}</style><p>Words that take more than the one line they would have with all of the room there is.</p>`,
		)
		assert.ok(off < 0.004, `${(off * 100).toFixed(3)}% differs`)
		assert.equal(canvas.layers.get(tops[0]?.id ?? "")?.styles.get("max-width"), "none")
	})

	void test("a band as wide as the window, out of a narrower middle, stands as it did", async () => {
		const { canvas, off } = await brought(
			"band",
			`<!doctype html><style>body{margin:0;font:16px Arial}main{max-width:500px;margin-inline:auto;padding-inline:5vw}.band{position:relative;inset-inline:50%;margin-inline:-50vw;inline-size:100vw;background:#1e40af}.in{max-width:500px;margin-inline:auto;padding:20px 5vw;padding-left:max(45px,calc(15px + env(safe-area-inset-left)))}</style><main><p>Before it</p><div class="band"><div class="in"><p>In the band</p></div></div><p>After it</p></main>`,
		)
		const band = [...canvas.layers.values()].find((each) => each.name === "band")
		assert.equal(band?.styles.get("left"), "50%")
		assert.equal(band?.styles.get("width"), "900px")
		assert.ok(off < 0.004, `${(off * 100).toFixed(3)}% differs`)
	})

	void test("a drawing behind a box is a layer behind what is in it, where it was", async () => {
		const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 40 20"><path fill="#be185d" d="M0 0h40v20H0z"/><path fill="#fde047" d="M20 0h10v20H20z"/></svg>`
		const address = `data:image/svg+xml,${encodeURIComponent(drawing)}`
		const { canvas, left, off } = await brought(
			"behind",
			`<!doctype html><style>body{margin:20px;font:16px Arial}div{width:300px;height:60px;margin-bottom:12px;background:#e0e7ff url("${address}") no-repeat}
			.own{background-position:0 0}.sized{background-size:80px 40px;background-position:100% 50%}.whole{background-size:contain;width:120px;background-position:center}.part{width:20px;height:20px;background-position:-20px 0}.words{background-position:10px 50%;padding:0 0 0 60px;line-height:60px}</style><div class="own"></div><div class="sized"></div><div class="whole"></div><div class="part"></div><div class="words">Beside it</div>`,
			true,
			new Map([[address, drawing]]),
		)
		assert.deepEqual(left, [])
		assert.equal([...canvas.layers.values()].filter((each) => each.kind === "vector").length, 5)
		assert.equal(inIt(canvas, "words").styles.get("background-color"), "rgb(224, 231, 255)")
		assert.ok(off < 0.0002, `${(off * 100).toFixed(3)}% differs`)
	})

	void test("a drawing that would repeat is there once, and that is said", async () => {
		const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><path fill="#be185d" d="M0 0h40v20H0z"/></svg>`
		const address = `data:image/svg+xml,${encodeURIComponent(drawing)}`
		const { left, off } = await brought(
			"once",
			`<!doctype html><style>body{margin:20px}h1{margin:0;width:40px;height:20px;background-image:url("${address}")}</style><h1></h1>`,
			true,
			new Map([[address, drawing]]),
		)
		assert.deepEqual(left, ["a drawing repeated behind a box, which is there once"])
		assert.ok(off < 0.0002, `${(off * 100).toFixed(3)}% differs`)
	})

	void test("a box a mask cuts into an icon is said to be plain", async () => {
		const page = await browser.newPage({ viewport: SIZE })
		await page.setContent(
			`<style>i{display:block;width:20px;height:20px;background:#111;mask-image:url("data:image/svg+xml,x")}</style><i></i>`,
		)
		const said = await page.evaluate(
			`(() => { ${RESOLVER}; return resolveHtml(document, ${JSON.stringify(resolveGiven("", true))}).left })()`,
		)
		await page.close()
		assert.deepEqual(said, ["the shape a mask cuts, so an icon made with one is a plain box"])
	})

	void test("a table's cells are side by side, as wide as they were", async () => {
		const { off } = await brought(
			"table",
			`<!doctype html><style>body{margin:20px;font:14px Arial}table{border-collapse:separate;border-spacing:0;width:400px}td,th{padding:8px;text-align:left;border-bottom:1px solid #ccc}th{background:#eee}</style><table><thead><tr><th>Name</th><th>Role</th></tr></thead><tbody><tr><td>Ada</td><td>Engineer</td></tr></tbody></table>`,
		)
		assert.ok(off < 0.004, `${(off * 100).toFixed(3)}% differs`)
	})
})
