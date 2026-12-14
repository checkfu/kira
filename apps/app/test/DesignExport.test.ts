import { assert, describe, it } from "vitest"
import { heldWithin, pageOf, pictureOf, storedIn } from "../src/design/Export.ts"
import { fontsIn } from "../src/design/Fonts.ts"
import { copyFailed, pngSize } from "../src/kira/Designs.ts"

const HTML =
	'<div style="display: flex">\n  <img alt="Logo" src="/api/files/file_a1">\n  <img alt="Logo" src="/api/files/file_a1">\n  <div>A &amp; B</div>\n</div>'

describe("a layer as a picture", () => {
	it("names each stored picture the HTML draws once", () => {
		assert.deepStrictEqual(storedIn(HTML), ["/api/files/file_a1"])
		assert.deepStrictEqual(storedIn('<img src="https://elsewhere.example/a.png">'), [])
	})

	it("is an SVG of the layer's size, holding its pictures and fetching nothing", () => {
		const picture = pictureOf(
			HTML,
			{ width: 320.4, height: 200 },
			new Map([["/api/files/file_a1", "data:image/png;base64,AAAA"]]),
		)
		assert.isTrue(
			picture.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"'),
		)
		assert.notInclude(picture, "/api/files/")
		assert.strictEqual(picture.split('src="data:image/png;base64,AAAA"/>').length, 3)
		assert.include(picture, "A &amp; B")
		// a picture whose bytes were not read is left empty, not fetched
		assert.include(pictureOf(HTML, { width: 1, height: 1 }, new Map()), 'src=""/>')
	})

	it("is a PNG of the layer's drawn size at 1x and twice it at 2x", () => {
		assert.deepStrictEqual(pngSize(320.4, 200, 1), { width: 320, height: 200 })
		assert.deepStrictEqual(pngSize(320.4, 200, 2), { width: 641, height: 400 })
	})

	it("says why its picture is not on the clipboard: no way to put one there, refused, or not drawn", () => {
		assert.strictEqual(copyFailed("no clipboard"), "unsupported")
		assert.strictEqual(copyFailed("blocked"), "refused")
		assert.strictEqual(copyFailed("no canvas"), "undrawn")
		assert.strictEqual(copyFailed("unreadable"), "undrawn")
	})

	it("holds a frame's picture fill as data too", () => {
		const html =
			'<div style="background-image: url(&quot;/api/files/sky&quot;); background-size: cover"></div>'
		assert.deepStrictEqual(storedIn(html), ["/api/files/sky"])
		const picture = pictureOf(
			html,
			{ width: 10, height: 10 },
			new Map([["/api/files/sky", "data:image/png;base64,AAAA"]]),
		)
		assert.include(picture, "url(&quot;data:image/png;base64,AAAA&quot;)")
		assert.notInclude(picture, "/api/files/")
	})

	it("carries the fonts its HTML names, as data, and only those", () => {
		const html = '<div style="font-family: &quot;Brand&quot;, system-ui">Hi</div>'
		const carried = [
			{ family: "Brand", file: "/api/files/f1" },
			{ family: "Other", file: "/api/files/f2" },
		]
		// the board writes a style's quotes as &quot; in an attribute
		assert.deepStrictEqual(
			fontsIn(html, carried).map((font) => font.family),
			["Brand"],
		)
		const picture = pictureOf(html, { width: 10, height: 10 }, new Map(), [
			{ family: "Brand", data: "data:font/woff2;base64,AAAA" },
			// nothing but plain data is written into the rule
			{ family: "Bad", data: 'data:x;base64,") } * { color: red' },
		])
		assert.include(
			picture,
			'<style>@font-face { font-family: "Brand"; src: url("data:font/woff2;base64,AAAA"); }</style>',
		)
		assert.notInclude(picture, "Bad")
		assert.notInclude(picture, "/api/files/")
	})
})

describe("a layer as a page of HTML and CSS", () => {
	const FROM = "https://kira.example"
	const TWO =
		'<div><img alt="A" src="/api/files/file_a1"><div style="background-image: url(&quot;/api/files/file_b2&quot;)"></div></div>'

	it("is a page of its own that holds its pictures and fonts and fetches nothing", () => {
		const page = pageOf(
			TWO,
			"Card <one>",
			new Map([
				["/api/files/file_a1", "data:image/png;base64,QQ=="],
				["/api/files/file_b2", "data:image/png;base64,Qg=="],
			]),
			[{ family: "Brand", data: "data:font/woff2;base64,AAAA" }],
			FROM,
		)
		assert.isTrue(page.startsWith("<!DOCTYPE html>"))
		assert.include(page, "<title>Card &lt;one&gt;</title>")
		assert.include(page, 'src="data:image/png;base64,QQ=="')
		assert.include(page, "url(&quot;data:image/png;base64,Qg==&quot;)")
		assert.include(page, '@font-face { font-family: "Brand"')
		assert.notInclude(page, "/api/files/")
		assert.notInclude(page, "too large")
	})

	it("reads a picture past the cap from Kira, and says so", () => {
		const held = heldWithin(
			[
				["/api/files/file_a1", "x".repeat(6)],
				["/api/files/file_b2", "y".repeat(6)],
			],
			10,
		)
		assert.deepStrictEqual([...held.keys()], ["/api/files/file_a1"])
		const page = pageOf(TWO, "Card", held, [], FROM)
		assert.include(page, 'src="xxxxxx"')
		assert.include(page, "url(&quot;https://kira.example/api/files/file_b2&quot;)")
		assert.include(page, "One picture was too large to hold in this file")
	})
})
