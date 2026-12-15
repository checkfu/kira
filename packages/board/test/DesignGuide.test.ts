import { assert, describe, it } from "vitest"
import { fromHtml, readStyles } from "../src/CanvasHtml.ts"
import { DESIGN_GUIDE, GUIDE_HTML, SHORTHANDS } from "../src/DesignGuide.ts"
import { COMMANDS } from "../src/DoorSchemas.ts"

describe("the design guide for bots", () => {
	it("its example is drawn whole, with nothing left out", () => {
		const read = fromHtml(GUIDE_HTML)
		assert.isNotString(read)
		if (typeof read !== "string") {
			assert.deepStrictEqual(read.left, [])
			assert.deepStrictEqual(
				read.layers.map((layer) => [layer.kind, layer.name, layer.inside.length]),
				[["frame", "Sign in", 1]],
			)
		}
	})

	it("every shorthand it names is read", () => {
		for (const shorthand of SHORTHANDS) {
			assert.deepStrictEqual(readStyles(shorthand).left, [], shorthand)
		}
		assert.lengthOf(readStyles("font: 14px Inter").left, 1)
	})

	it("every command it names is one", () => {
		const named = new Set(DESIGN_GUIDE.match(/\bDesign[A-Z][A-Za-z]+/gu))
		assert.isAbove(named.size, 4)
		for (const command of named) {
			assert.include(COMMANDS, command)
		}
	})
})
