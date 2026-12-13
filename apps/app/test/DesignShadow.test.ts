import { assert, describe, it } from "vitest"
import { FIRST_SHADOW, readShadows, reshaped, writeShadows } from "../src/design/Shadow.ts"

describe("a layer's shadows", () => {
	it("reads each shadow of a list, in any order of its words", () => {
		assert.deepStrictEqual(readShadows("0 4px 12px rgba(0, 0, 0, 0.2), inset 1px 1px #fff"), [
			{ x: 0, y: 4, blur: 12, spread: 0, color: "rgba(0, 0, 0, 0.2)", inset: false },
			{ x: 1, y: 1, blur: 0, spread: 0, color: "#fff", inset: true },
		])
		assert.deepStrictEqual(readShadows("var(--shade) 2px -3px 4px 5px"), [
			{ x: 2, y: -3, blur: 4, spread: 5, color: "var(--shade)", inset: false },
		])
		assert.deepStrictEqual(readShadows(""), [])
		assert.deepStrictEqual(readShadows("none"), [])
	})

	it("leaves what it cannot read to the field that writes CSS", () => {
		assert.isUndefined(readShadows("1em 1em red"))
		assert.isUndefined(readShadows("2px red blue"))
		assert.isUndefined(readShadows("2px"))
		assert.isUndefined(readShadows("1px 1px -2px red"))
		assert.isUndefined(readShadows("1px 2px 3px 4px 5px red"))
	})

	it("writes back what it read, and a change to one shadow alone", () => {
		const css = "0 4px 12px 0 #00000026, inset 1px 1px 0 0 #fff"
		const read = readShadows(css) ?? []
		assert.strictEqual(writeShadows(read), css)
		assert.strictEqual(
			writeShadows(reshaped(read, 1, { y: 2.5, inset: false })),
			"0 4px 12px 0 #00000026, 1px 2.5px 0 0 #fff",
		)
		assert.strictEqual(writeShadows([FIRST_SHADOW]), "0 4px 12px 0 #00000026")
		assert.strictEqual(writeShadows([]), "")
	})
})
