import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { assert, describe, it } from "vitest"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { SKETCH_LEADING, sketchFonts } from "../src/ui/uicontext/components/canvas/Sketch.ts"
import { dataOf, facesFor, inBoardFonts, withFaces } from "../src/whiteboard/BoardFonts.ts"
import type { Face } from "../src/whiteboard/BoardFonts.ts"

// A whiteboard's three fonts come with the app, and a picture of the board takes them along.

const text = (words: string, family: string): Shape => ({
	id: words,
	kind: "text",
	name: "Text",
	parent: null,
	x: 0,
	y: 0,
	w: 200,
	h: 25,
	text: words,
	font: {
		family,
		size: 20,
		weight: 400,
		lineHeight: SKETCH_LEADING,
		letterSpacing: 0,
		align: "left",
	},
})

const face = (family: string, range = ""): Face => ({
	family,
	style: "normal",
	weight: "400",
	range,
	url: `/${family}.woff2`,
})

const FACES = [
	face("Comic Neue", "U+0000-00FF, U+2019"),
	face("Nunito Variable", "U+00??"),
	face("Nunito Variable", "U+0400-045F"),
	face("Comic Mono"),
	face("Inter Variable"),
]

const picture = (...shapes: ReadonlyArray<Shape>) =>
	sceneToSvg(shapes, { sketch: true, background: null })?.svg ?? ""

const named = (svg: string) => facesFor(svg, FACES).map((each) => `${each.family} ${each.range}`)

describe("a whiteboard's fonts", () => {
	it("are each first in their stack, and each brought by the app", () => {
		const entry = readFileSync(fileURLToPath(new URL("../src/entry.ts", import.meta.url)), "utf8")
		for (const [stack, family, from] of [
			[sketchFonts.hand, "Comic Neue", "@fontsource/comic-neue"],
			[sketchFonts.sans, "Nunito Variable", "@fontsource-variable/nunito"],
			[sketchFonts.mono, "Comic Mono", "@fontsource/comic-mono"],
		] as const) {
			assert.isTrue(stack.startsWith(`"${family}",`), stack)
			assert.include(entry, `import "${from}"`)
		}
	})

	it("are what a board kept before they came is written in", () => {
		const hand = text("a", sketchFonts.hand)
		const shapes = [
			hand,
			text("b", "Inter, ui-sans-serif, system-ui, sans-serif"),
			text("c", 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'),
		]
		const now = inBoardFonts(shapes)
		assert.deepStrictEqual(
			now.map((each) => each.font?.family),
			[sketchFonts.hand, sketchFonts.sans, sketchFonts.mono],
		)
		assert.strictEqual(now[0], hand)
		assert.strictEqual(inBoardFonts(now), now)
	})
})

describe("a picture of a board", () => {
	it("takes the fonts it is written in, and only the files with letters it uses", () => {
		assert.deepStrictEqual(named(picture(text("Plan", sketchFonts.hand))), [
			"Comic Neue U+0000-00FF, U+2019",
		])
		assert.deepStrictEqual(named(picture(text("Plan", sketchFonts.sans))), [
			"Nunito Variable U+00??",
		])
		assert.deepStrictEqual(named(picture(text("План", sketchFonts.sans))), [
			"Nunito Variable U+0400-045F",
		])
		assert.deepStrictEqual(named(picture(text("x = 1", sketchFonts.mono))), ["Comic Mono "])
	})

	it("holds each font's file, inside the drawing", () => {
		const svg = picture(text("Plan", sketchFonts.hand))
		const [first] = facesFor(svg, FACES)
		assert.isDefined(first)
		const held = withFaces(
			svg,
			first === undefined ? [] : [{ face: first, data: "data:font/woff2;base64,AAAA" }],
		)
		assert.match(held, /^<svg[^>]*><style>@font-face\{font-family:"Comic Neue";/u)
		assert.include(held, "url(data:font/woff2;base64,AAAA)")
		assert.strictEqual(withFaces(svg, []), svg)
	})

	it("reads a file as data of the kind it is sent as, or the one named, with no header of its own", async () => {
		const sent: Array<string> = []
		const site: typeof globalThis.fetch = (input, init) => {
			sent.push(...new Headers(init?.headers).keys())
			return Promise.resolve(
				String(input).endsWith("/gone")
					? new Response("no", { status: 404 })
					: new Response(new Uint8Array([0, 255, 7]), { headers: { "content-type": "image/png" } }),
			)
		}
		const read = (url: string, kind?: string) =>
			Effect.runPromise(
				dataOf(url, kind).pipe(
					Effect.orElseSucceed(() => "not read"),
					Effect.withSpan("a save"),
					Effect.provideService(FetchHttpClient.Fetch, site),
				),
			)
		assert.strictEqual(await read("https://pictures.example/a"), "data:image/png;base64,AP8H")
		assert.strictEqual(
			await read("https://pictures.example/a", "font/woff2"),
			"data:font/woff2;base64,AP8H",
		)
		assert.strictEqual(await read("https://pictures.example/gone"), "not read")
		assert.deepStrictEqual(sent, [])
	})
})
