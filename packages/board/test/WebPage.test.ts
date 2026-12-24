import { assert, describe, it } from "vitest"
import {
	baseOf,
	drawnOnly,
	importsIn,
	sheetsNamed,
	sheetsWhole,
	wholeSheet,
	withSheets,
} from "../src/WebPage.ts"

const AT = "https://shop.example/en/index.html"

describe("a page of another site", () => {
	it("names its sheets whole, those a screen draws with and no other", () => {
		const html = `<link rel="stylesheet" href="../a.css?x=1&amp;y=2"><link href=//cdn.example/b.css rel='preload stylesheet' media="(min-width: 600px)">
			<link rel="stylesheet" href="print.css" media="print"><link rel="alternate stylesheet" href="night.css"><link rel="icon" href="i.png"><link rel="stylesheet" href="../a.css?x=1&amp;y=2">`
		assert.deepStrictEqual(sheetsNamed(html, AT), [
			"https://shop.example/a.css?x=1&y=2",
			"https://cdn.example/b.css",
		])
		const whole = withSheets(
			html,
			AT,
			new Map([["https://cdn.example/b.css", "p{color:red}</style><script>x</script>"]]),
		)
		assert.include(whole, '<style media="(min-width: 600px)">p{color:red}')
		assert.notInclude(whole, "</style><script>")
		assert.notInclude(whole, "<link")
	})

	it("is told from the base it names, else from where it is", () => {
		assert.strictEqual(baseOf('<base href="/v2/">', AT), "https://shop.example/v2/")
		assert.strictEqual(baseOf("<p>", AT), AT)
	})

	it("leaves out what is never drawn", () => {
		assert.strictEqual(
			drawnOnly("<p>a</p><!-- <link> --><script>1 < 2</script><noscript><img></noscript><p>b</p>"),
			"<p>a</p><p>b</p>",
		)
	})

	it("is gone through once, however much of it is left open", () => {
		const many = 400_000
		const open = ["<script ", "<!-- ", "<link ", "<base "].map((mark) => mark.repeat(many))
		const before = performance.now()
		for (const html of open) {
			withSheets(drawnOnly(html), baseOf(html, AT), new Map())
			sheetsNamed(html, AT)
		}
		for (const mark of ["/* ", "@import ", 'url("', "url( ", "@import url("]) {
			const css = mark.repeat(many)
			importsIn(css, AT)
			wholeSheet(css, AT, () => undefined)
		}
		// read again from each mark, one of these alone is minutes
		assert.isBelow(performance.now() - before, 20_000)
	})

	it("comes to no more than it may, however often a sheet names another", () => {
		const at = (name: string) => `https://cdn.example/${name}.css`
		const naming = (name: string) => `@import "${name}.css";`.repeat(50_000)
		const read = new Map([
			[at("a"), { css: naming("b"), base: at("a") }],
			[at("b"), { css: naming("c"), base: at("b") }],
			[at("c"), { css: `@import "a.css"; p { color: red }`, base: at("c") }],
		])
		const sheets = sheetsWhole([at("a")], read, 100_000)
		assert.isAtMost(sheets.get(at("a"))?.length ?? 0, 100_000)
		const held = sheetsWhole([at("c")], new Map([[at("c"), { css: "p{}", base: at("c") }]]), 100)
		const page = withSheets(`<link rel="stylesheet" href="/c.css">`.repeat(50_000), at("p"), held)
		assert.strictEqual(page, "<style>p{}</style>")
	})

	it("holds the sheets a sheet brings in, in their layer and their screen, each address its own", () => {
		const css = `/* @import "no.css"; */ @import url(base.css) layer(base); @import "wide.css" screen and (min-width: 9px); @import 'paper.css' print;
			.a { background: url(img/a.png) } .b { mask: url("#m") } .c { background: url('data:image/png;base64,AA') }`
		const base = "https://cdn.example/css/main.css"
		assert.deepStrictEqual(importsIn(css, base), [
			"https://cdn.example/css/base.css",
			"https://cdn.example/css/wide.css",
			"https://cdn.example/css/paper.css",
		])
		const whole = wholeSheet(css, base, (address) => `/*${address.split("/").at(-1)}*/`)
		assert.include(whole, "@layer base {\n/*base.css*/\n}")
		assert.include(whole, "@media screen and (min-width: 9px) {\n/*wide.css*/\n}")
		assert.notInclude(whole, "paper.css")
		assert.notInclude(whole, "@import")
		assert.include(whole, 'url("https://cdn.example/css/img/a.png")')
		assert.include(whole, 'url("#m")')
		assert.include(whole, "url('data:image/png;base64,AA')")
	})

	// a site chooses what it sends: 80 KB of any of these once held the reader for seconds, and a sheet may be 2 MB
	it.each([
		["addresses that never end", "url(".repeat(500_000)],
		["an address of nothing but spaces", `url(${" ".repeat(2_000_000)}`],
		["a sheet named by nothing but spaces", `@import url(${" ".repeat(2_000_000)}`],
	])("goes through a sheet once: %s", (_, css) => {
		assert.deepStrictEqual(importsIn(css, "https://a.example/"), [])
		assert.strictEqual(
			wholeSheet(css, "https://a.example/", () => undefined),
			css,
		)
	})
})
