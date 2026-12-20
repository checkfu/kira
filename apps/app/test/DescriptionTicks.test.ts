import { assert, describe, it } from "vitest"
import { withTicked } from "../src/DescriptionBlocks.ts"

describe("a description's to-do ticked by its place", () => {
	it("changes only that line's box, nested or not, and leaves a code block's alone", () => {
		const text = "```\n- [ ] not a to-do\n```\n- [ ] first\n  * [X] second\n\nwords"
		assert.strictEqual(
			withTicked(text, 0, true),
			"```\n- [ ] not a to-do\n```\n- [x] first\n  * [X] second\n\nwords",
		)
		assert.strictEqual(
			withTicked(text, 1, false),
			"```\n- [ ] not a to-do\n```\n- [ ] first\n  * [ ] second\n\nwords",
		)
		assert.isUndefined(withTicked(text, 1, true))
		assert.isUndefined(withTicked(text, 2, true))
	})
})
