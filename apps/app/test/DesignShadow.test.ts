import { checkStyle } from "@kira/board/Canvas"
import { assert, describe, it } from "vitest"
import {
	carriedOfKind,
	FIRST_SHADOW,
	readShadows,
	reshaped,
	writeShadows,
} from "../src/design/Shadow.ts"

describe("a layer's shadows", () => {
	it("reads each shadow of a list, in any order of its words", () => {
		assert.deepStrictEqual(readShadows("0 4px 12px rgba(0, 0, 0, 0.2), inset 1px 1px #fff"), [
			{ x: 0, y: 4, blur: 12, spread: 0, color: "rgba(0, 0, 0, 0.2)", inset: false, hidden: false },
			{ x: 1, y: 1, blur: 0, spread: 0, color: "#fff", inset: true, hidden: false },
		])
		assert.deepStrictEqual(readShadows("var(--shade) 2px -3px 4px 5px"), [
			{ x: 2, y: -3, blur: 4, spread: 5, color: "var(--shade)", inset: false, hidden: false },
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

	it("keeps a hidden one in its place, drawn as nothing, and brings it back as it was", () => {
		const [first, second] = [
			{ ...FIRST_SHADOW, color: "oklch(62% 0.19 250 / 0.5)", hidden: true },
			FIRST_SHADOW,
		]
		const css = writeShadows([first, second])
		assert.strictEqual(
			css,
			"0 4px 12px 0 color-mix(in srgb, oklch(62% 0.19 250 / 0.5) 0%, transparent), 0 4px 12px 0 #00000026",
		)
		assert.isTrue(checkStyle("box-shadow", css))
		assert.deepStrictEqual(readShadows(css), [first, second])
	})

	it("reads a text's own, which has no spread and none inside", () => {
		const read = readShadows("0 1px 2px red", "text-shadow") ?? []
		assert.strictEqual(writeShadows(read, "text-shadow"), "0 1px 2px red")
		assert.isUndefined(readShadows("0 1px 2px 3px red", "text-shadow"))
		assert.isUndefined(readShadows("inset 0 1px red", "text-shadow"))
	})

	it("carries one among its own kind, past the others", () => {
		const read = readShadows("1px 0 red, inset 2px 0 red, 3px 0 red") ?? []
		assert.deepStrictEqual(
			carriedOfKind(read, false, 0, 1).map(({ x }) => x),
			[3, 2, 1],
		)
		assert.deepStrictEqual(carriedOfKind(read, true, 0, 1), read)
	})
})
