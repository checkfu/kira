import { checkStyle } from "@kira/board/Canvas"
import { assert, describe, it } from "vitest"
import { clampedTo, linesOf, unclamped } from "../src/design/Clamp.ts"
import { withUnit } from "../src/design/Units.ts"

describe("a text's lines", () => {
	it("are cut by styles the board takes, read back as the same count", () => {
		const styles = Object.fromEntries(clampedTo(3))
		for (const [prop, value] of Object.entries(styles)) {
			assert.isTrue(checkStyle(prop, value), prop)
		}
		assert.strictEqual(linesOf(styles), 3)
		assert.isNull(linesOf({ "-webkit-line-clamp": "3" }))
		assert.isNull(linesOf({}))
	})

	it("all show while the text is typed in, and once the count is taken away", () => {
		const styles = { color: "red", ...Object.fromEntries(clampedTo(2)) }
		assert.isNull(linesOf(unclamped(styles)))
		assert.strictEqual(unclamped(styles)["color"], "red")
		assert.isUndefined(unclamped(styles)["overflow-y"])
		const plain = { "overflow-y": "hidden" }
		assert.strictEqual(unclamped(plain), plain)
		assert.deepStrictEqual(
			clampedTo(null).map(([, value]) => value),
			["", "", "", "", ""],
		)
	})

	it("take a height and a spacing as a designer types them", () => {
		assert.strictEqual(withUnit("line-height", "Auto"), "normal")
		assert.strictEqual(withUnit("letter-spacing", "-0.02"), "-0.02em")
		assert.strictEqual(withUnit("letter-spacing", "0.5"), "0.5px")
		assert.strictEqual(withUnit("letter-spacing", "0"), "0")
		assert.strictEqual(withUnit("text-underline-offset", "4"), "4px")
	})

	it("has its line and its stroke taken by the board", () => {
		assert.isTrue(checkStyle("text-decoration-skip-ink", "none"))
		assert.isTrue(checkStyle("paint-order", "stroke"))
	})
})
