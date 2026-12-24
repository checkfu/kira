import { assert, describe, it } from "vitest"
import { PicturesHtml } from "@kira/board/CanvasHtml"
import { groundOf } from "@kira/board/LookDocument"
import { cutOf, lookPicture, onPixels, scaleOf } from "../src/design/Look.ts"

const LAYER = { x: 24, y: 100, width: 320, height: 200 }

describe("a layer drawn for an agent to see", () => {
	it("is cut to the layer, or to the part of it asked for, never past its edges", () => {
		assert.deepStrictEqual(cutOf(LAYER, null), LAYER)
		assert.deepStrictEqual(cutOf(LAYER, { x: 10, y: 20, width: 50, height: 60 }), {
			x: 34,
			y: 120,
			width: 50,
			height: 60,
		})
		assert.deepStrictEqual(cutOf(LAYER, { x: 300, y: 0, width: 999, height: 999 }), {
			x: 324,
			y: 100,
			width: 20,
			height: 200,
		})
		assert.isUndefined(cutOf(LAYER, { x: 320, y: 0, width: 10, height: 10 }))
		assert.isUndefined(cutOf({ ...LAYER, height: 0 }, null))
	})

	it("is drawn smaller than asked only when a side would pass the longest there may be", () => {
		assert.strictEqual(scaleOf(LAYER, 2), 2)
		assert.strictEqual(scaleOf({ ...LAYER, height: 16_000 }, 1), 0.5)
	})

	it("holds its ground in an SVG of the cut's size, with its pictures closed for XML", () => {
		const ground = groundOf(
			PicturesHtml.make('<img src="/api/files/a">'),
			new Map([["/api/files/a", "data:,"]]),
		)
		const picture = lookPicture(ground, LAYER, [])
		assert.include(picture, 'width="320" height="200" viewBox="24 100 320 200"')
		assert.include(picture, '<img src="data:,"/>')
		assert.include(picture, "box-sizing: border-box")
	})
	it("shows one layer alone when asked, unfaded and uncut by what holds it", () => {
		const ground = groundOf(PicturesHtml.make("<p></p>"), new Map(), "layer-1")
		assert.include(ground, "[data-ground] { visibility: hidden; }")
		assert.include(ground, '[data-layer="layer-1"] { visibility: visible; }')
		assert.include(ground, ':has([data-layer="layer-1"]) { opacity: 1 !important')
		assert.notInclude(groundOf(PicturesHtml.make("<p></p>"), new Map()), "visibility")
	})

	it("cuts whole pixels of its picture, from where the page drew the layer", () => {
		const at = { x: 534.28, y: 246.39, width: 99.56, height: 21 }
		assert.deepStrictEqual(onPixels(at, 1), { x: 534, y: 246, width: 100, height: 21 })
		assert.deepStrictEqual(onPixels(at, 2), { x: 534.5, y: 246.5, width: 99.5, height: 21 })
	})
})
