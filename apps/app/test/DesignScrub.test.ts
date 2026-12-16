import { assert, describe, it } from "vitest"
import { fieldOf, scrubbed } from "../src/design/Scrub.ts"

describe("scrubbing a number", () => {
	it("moves a pixel a pixel, ten with shift, and keeps the unit", () => {
		assert.strictEqual(scrubbed("390px", 12, false), "402px")
		assert.strictEqual(scrubbed("390px", -3, true), "360px")
		assert.strictEqual(scrubbed("50%", 5, false), "55%")
		assert.strictEqual(scrubbed("45deg", -50, false), "-5deg")
		assert.strictEqual(scrubbed("0.25turn", 3, false), "0.28turn")
		assert.strictEqual(scrubbed("-4px", -2, false), "-6px")
	})

	it("moves a number without a unit by hundredths, between nothing and one", () => {
		assert.strictEqual(scrubbed("0.5", 10, false), "0.6")
		assert.strictEqual(scrubbed("0.95", 20, false), "1")
		assert.strictEqual(scrubbed("0.1", -50, false), "0")
	})

	it("leaves alone what is not one number", () => {
		for (const written of ["", "auto", "1px 2px", "calc(1px + 2px)", "red"]) {
			assert.isUndefined(scrubbed(written, 5, false))
		}
	})

	it("changes the field of the label its caption is in, not of what is beside the caption", () => {
		// SEEN in a browser: the drag did nothing, for the caption's own parent holds no input: the
		// label's frame is between them
		const input = { name: "the field" }
		const label = { querySelector: (selector: string) => (selector === "input" ? input : null) }
		const caption = { closest: (selector: string) => (selector === "label" ? label : null) }
		assert.strictEqual(fieldOf(caption), input)
		assert.isNull(fieldOf({ closest: () => null }))
	})
})
