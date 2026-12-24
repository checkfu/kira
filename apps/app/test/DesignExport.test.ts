import { PicturesHtml } from "@kira/board/CanvasHtml"
import { assert, describe, it } from "vitest"
import {
	appFacesIn,
	DRAWN_RULES,
	DRAWN_WORDS,
	groundOf,
	heldWithin,
	storedIn,
} from "@kira/board/LookDocument"
import type { HeldFont } from "@kira/board/LookDocument"
import { pageOf } from "../src/design/Export.ts"
import { presented } from "../src/design/Present.ts"
import { fontsIn } from "../src/design/Fonts.ts"
import { lookPicture } from "../src/design/Look.ts"
import { standing } from "../src/design/Drawing.ts"
import { picturesPdf } from "../src/design/ExportPdf.ts"
import {
	another,
	asRead,
	ExportSize,
	FIRST_EXPORT,
	formatsFor,
	namedApart,
	pixelsOf,
	scaleOf,
} from "../src/design/ExportSettings.ts"
import { copyFailed } from "../src/kira/DesignExport.ts"

const HTML =
	'<div style="display: flex">\n  <img alt="Logo" src="/api/files/file_a1">\n  <img alt="Logo" src="/api/files/file_a1">\n  <div>A &amp; B</div>\n</div>'

/** A layer's HTML as the picture of it that is saved. */
const pictureOf = (
	html: string,
	held: ReadonlyMap<string, string>,
	fonts: ReadonlyArray<HeldFont> = [],
) =>
	lookPicture(
		groundOf(PicturesHtml.make(html), held, "layer-1"),
		{ x: 0, y: 0, width: 320, height: 200 },
		fonts,
	)

describe("a layer as a picture", () => {
	it("names each stored picture the HTML draws once", () => {
		assert.deepStrictEqual(storedIn(HTML), ["/api/files/file_a1"])
		assert.deepStrictEqual(storedIn('<img src="https://elsewhere.example/a.png">'), [])
	})

	it("is an SVG of the layer's size, holding its pictures and fetching nothing", () => {
		const picture = pictureOf(HTML, new Map([["/api/files/file_a1", "data:image/png;base64,AAAA"]]))
		assert.isTrue(
			picture.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"'),
		)
		assert.notInclude(picture, "/api/files/")
		assert.strictEqual(picture.split('src="data:image/png;base64,AAAA"/>').length, 3)
		assert.include(picture, "A &amp; B")
		// a picture whose bytes were not read is left empty, not fetched
		assert.include(pictureOf(HTML, new Map()), 'src=""/>')
	})

	it("is a PNG of the layer's drawn size at 1x and twice it at 2x", () => {
		const size = { width: 320.4, height: 200 }
		assert.deepStrictEqual(pixelsOf(size, 1), { width: 320, height: 200 })
		assert.deepStrictEqual(pixelsOf(size, 2), { width: 641, height: 400 })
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
		const picture = pictureOf(html, new Map([["/api/files/sky", "data:image/png;base64,AAAA"]]))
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
		const picture = pictureOf(html, new Map(), [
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

// SEEN: a saved picture wrote words that name no font in the browser's serif, and the presentation
// drew a frame with padding wider than the canvas did.
describe("a layer drawn away from the canvas", () => {
	const face = (family: string, range: string) => ({
		family,
		style: "normal",
		weight: "100 900",
		range,
		url: `/${family}.woff2`,
	})
	const latin = face("Inter", "U+0000-00FF")
	const greek = face("Inter", "U+0370-03FF")
	const other = face("Comic Mono", "")

	it("has the stage's boxes and words in a picture, a page and the presentation", () => {
		const drawn = [
			pictureOf(HTML, new Map()),
			pageOf(HTML, "Card", new Map(), [], "https://kira.example"),
			presented(HTML),
		]
		for (const each of drawn) {
			assert.include(each, DRAWN_RULES)
			assert.include(each, DRAWN_WORDS)
		}
	})

	it("carries the app's fonts its words are in, with the letters each has", () => {
		const faces = [latin, greek, other]
		assert.deepStrictEqual(appFacesIn("<p>Words</p>", faces), [latin])
		assert.deepStrictEqual(appFacesIn("<p>\u03b1</p>", faces), [greek])
		assert.deepStrictEqual(appFacesIn('<p title="Words"></p>', faces), [])
		assert.deepStrictEqual(
			appFacesIn('<p style="font-family: &quot;Comic Mono&quot;">Words</p>', faces),
			[latin, other],
		)
		const picture = pictureOf(HTML, new Map(), [
			{ family: "Inter", range: "U+0000-00FF", data: "data:font/woff2;base64,AAAA" },
		])
		assert.include(picture, "unicode-range: U+0000-00FF; }")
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

	it("reads a picture past the cap from kira, and says so", () => {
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

const named = (...names: ReadonlyArray<string>) =>
	namedApart(names.map((name) => ({ name, as: "png" as const }))).map((each) => each.name)

describe("how a layer is saved", () => {
	const DRAWN = { width: 320, height: 200 }

	it("is so many times its size, or a width or a height, and no larger than a browser draws", () => {
		assert.strictEqual(scaleOf(ExportSize.cases.Times.make({ by: 3 }), DRAWN), 3)
		assert.strictEqual(scaleOf(ExportSize.cases.Width.make({ px: 640 }), DRAWN), 2)
		assert.strictEqual(scaleOf(ExportSize.cases.Height.make({ px: 100 }), DRAWN), 0.5)
		assert.strictEqual(
			scaleOf(ExportSize.cases.Times.make({ by: 4 }), { width: 8000, height: 10 }),
			2,
		)
	})

	it("offers SVG for a drawing alone, and what not every browser writes where this one does", () => {
		assert.deepStrictEqual(formatsFor("frame", []), ["png", "jpg", "pdf", "html"])
		assert.deepStrictEqual(formatsFor("vector", ["webp"]), [
			"png",
			"jpg",
			"webp",
			"svg",
			"pdf",
			"html",
		])
	})

	it("adds the next size of the last format, named for it", () => {
		assert.deepStrictEqual(another([]), FIRST_EXPORT)
		const second = another([FIRST_EXPORT])
		assert.deepStrictEqual(second, {
			as: "png",
			size: ExportSize.cases.Times.make({ by: 1 }),
			suffix: "@1x",
		})
		assert.strictEqual(another([FIRST_EXPORT, second]).suffix, "@3x")
	})

	it("gives no two files one name, and none a name a computer refuses", () => {
		assert.deepStrictEqual(named("Card", "card", "Card 2", "a/b", ""), [
			"Card.png",
			"card 2.png",
			"Card 2 2.png",
			"a-b.png",
			"layer.png",
		])
	})

	it("reads frames from the top down, then from the left", () => {
		const frames = [
			{ id: "c", x: 0, y: 900 },
			{ id: "b", x: 500, y: 0 },
			{ id: "a", x: 0, y: 0 },
		]
		assert.deepStrictEqual(
			asRead(frames).map((each) => each.id),
			["a", "b", "c"],
		)
	})

	it("writes a drawing as its own markup, at its size, with the name an svg has in a file", () => {
		assert.strictEqual(
			standing('<svg viewBox="0 0 10 5" width="100%" fill="none"><path d="M0 0L10 5"/></svg>', {
				width: 20,
				height: 10,
			}),
			'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10" viewBox="0 0 10 5" fill="none"><path d="M0 0L10 5"/></svg>',
		)
		assert.isUndefined(standing("<div></div>"))
	})

	it("is a PDF of a page a frame, each its frame's size, its table of where each part starts right", () => {
		const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
		const page = { jpeg, pixels: { width: 640, height: 400 }, width: 320, height: 200 }
		const text = new TextDecoder("latin1").decode(picturesPdf([page, { ...page, height: 100 }]))
		assert.include(text, "/Kids [3 0 R 6 0 R] /Count 2")
		assert.include(text, "/MediaBox [0 0 240 150]")
		assert.include(text, "/MediaBox [0 0 240 75]")
		const starts = [...text.matchAll(/^(\d{10}) 00000 n /gmu)].map((each) => Number(each[1]))
		assert.lengthOf(starts, 8)
		for (const [index, start] of starts.entries()) {
			assert.isTrue(text.slice(start).startsWith(`${index + 1} 0 obj`))
		}
	})
})
