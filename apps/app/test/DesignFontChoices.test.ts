import { assert, describe, it } from "vitest"
import { choiceOf, fontChoices, fontName, FONTS } from "../src/design/FontChoices.ts"

const offered = (over: Partial<Parameters<typeof fontChoices>[0]>) =>
	fontChoices({
		query: "",
		now: "",
		carried: ["Brand"],
		google: ["Roboto", "Brand", "Brandish"],
		computer: null,
		asks: true,
		...over,
	}).map(({ label, hint = "" }) => (hint === "" ? label : `${label} (${hint})`))

describe("a font menu's choices", () => {
	it("are the design's, every computer's, then Google's, and a way to this computer's", () => {
		const names = offered({})
		assert.strictEqual(names.at(0), "Brand (In this design)")
		assert.deepStrictEqual(names.slice(1, 3), ["Inter", "System"])
		// one the design has is not offered again from elsewhere
		assert.deepStrictEqual(names.slice(-3), [
			"Roboto (Google)",
			"Brandish (Google)",
			"Show fonts on this computer…",
		])
		assert.notInclude(offered({ asks: false }), "Show fonts on this computer…")
	})

	it("are found by any part of a name, wherever they are from", () => {
		assert.deepStrictEqual(offered({ query: "ΚΟΣ", carried: ["ΚΟΣΜΟΣ"], computer: [] }), [
			"ΚΟΣΜΟΣ (In this design)",
		])
		assert.deepStrictEqual(
			offered({ query: " brand", computer: ["BRAND", "Old Brand", "Menlo"] }),
			["Brand (In this design)", "Brandish (Google)", "Old Brand (This computer)"],
		)
	})

	it("keep the one the text has, when it is none of these", () => {
		assert.strictEqual(offered({ now: "'Comic Neue', cursive" }).at(0), "Comic Neue (Now)")
	})

	it("say by their value what they are", () => {
		assert.deepStrictEqual(choiceOf('stack:"A: B", serif'), {
			_tag: "Stack",
			stack: '"A: B", serif',
		})
		assert.deepStrictEqual(choiceOf("google:Open Sans"), { _tag: "Google", family: "Open Sans" })
		assert.deepStrictEqual(choiceOf("computer:"), { _tag: "AskComputer" })
		assert.strictEqual(new Set(FONTS.map(fontName)).size, FONTS.length)
	})
})
