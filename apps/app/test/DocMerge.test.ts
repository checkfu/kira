import { assert, describe, it } from "vitest"
import { mergedWords } from "../src/doc/Merge.ts"

// KIR-146: two people typing in one block both keep their words where their changes are apart
describe("two people's words for one block", () => {
	it("keeps both where they changed different places", () => {
		assert.strictEqual(
			mergedWords("The plan is set.", "The new plan is set.", "The plan is set for May."),
			"The new plan is set for May.",
		)
		assert.strictEqual(
			mergedWords("The plan is set.", "The plan is set for May.", "The new plan is set."),
			"The new plan is set for May.",
		)
	})

	it("takes the one change where only one person changed it, or both wrote the same", () => {
		assert.strictEqual(mergedWords("A.", "A b.", "A."), "A b.")
		assert.strictEqual(mergedWords("A.", "A.", "A c."), "A c.")
		assert.strictEqual(mergedWords("A.", "A b.", "A b."), "A b.")
	})

	it("leaves to a person two changes that meet or touch", () => {
		assert.isUndefined(mergedWords("The plan.", "The big plan.", "The small plan."))
		assert.isUndefined(mergedWords("ab", "aXb", "aYb"))
		assert.isUndefined(mergedWords("abcd", "aXcd", "abYd"))
	})

	it("keeps a deletion and an insertion apart", () => {
		assert.strictEqual(
			mergedWords("one two three four", "one three four", "one two three four five"),
			"one three four five",
		)
	})
})
