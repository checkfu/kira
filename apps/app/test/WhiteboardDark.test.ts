import { assert, describe, it } from "vitest"
import { boardCss, inDark, isLight, parseHex } from "../src/ui/uicontext/components/canvas/Color.ts"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"

// A whiteboard in the dark: each color turned over, light for dark, with its hue kept. What the
// board keeps is the light color; only what is shown differs.

const note: Shape = {
	id: "n",
	kind: "sticky",
	name: "n",
	parent: null,
	x: 0,
	y: 0,
	w: 200,
	h: 200,
	text: "Plan",
	fills: [{ id: "f", color: "#FFEC99" }],
}
const photo: Shape = {
	id: "p",
	kind: "image",
	name: "p",
	parent: null,
	x: 300,
	y: 0,
	w: 100,
	h: 100,
	src: "data:image/png;base64,AA",
}

describe("a whiteboard's colors in the dark", () => {
	it("are the board itself for white, and near white for ink", () => {
		assert.strictEqual(inDark("#FFFFFF"), "#121212")
		assert.strictEqual(inDark("#1E1E1E"), "#D3D3D3")
		assert.strictEqual(inDark("transparent"), "transparent")
	})

	it("are deep for a pastel, of the same hue", () => {
		const yellow = parseHex(inDark("#FFEC99"))
		assert.isNotNull(yellow)
		assert.isFalse(isLight(inDark("#FFEC99")))
		// still yellow: red and green over blue
		assert.isAbove(yellow?.r ?? 0, yellow?.b ?? 0)
		assert.isAbove(yellow?.g ?? 0, yellow?.b ?? 0)
	})

	it("follow the theme on the board, keeping the light color as it is", () => {
		assert.strictEqual(boardCss("#FFFFFF"), "light-dark(rgb(255 255 255 / 1), rgb(18 18 18 / 1))")
		assert.include(boardCss("#E03131", 0.5), "light-dark(rgb(224 49 49 / 0.5), ")
	})

	it("are the same in a dark picture, with photos left alone", () => {
		const svg =
			sceneToSvg([note, photo], { sketch: true, background: "#FFFFFF", dark: true })?.svg ?? ""
		assert.include(svg, 'fill="#121212"')
		assert.include(svg, boardCss("#FFEC99").split("), ")[1]?.slice(0, -1) ?? "missing")
		// its words are light on the deep paper
		const ink = /<text[^>]* fill="(#[0-9A-F]{6})"/u.exec(svg)?.[1] ?? ""
		assert.isTrue(isLight(ink), ink)
		assert.include(svg, photo.src ?? "missing")
		assert.notInclude(svg, "filter:")
		// and the light picture is as it was
		assert.include(
			sceneToSvg([note], { sketch: true, background: "#FFFFFF" })?.svg ?? "",
			"rgb(255 236 153 / 1)",
		)
	})

	it("draw only what is asked for in a dark picture", () => {
		const svg =
			sceneToSvg([note, photo], { sketch: true, background: null, dark: true }, ["n"])?.svg ?? ""
		assert.notInclude(svg, "<image")
		assert.notInclude(svg, "rgb(255 236 153 / 1)")
	})
})
