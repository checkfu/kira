import { assert, describe, it } from "vitest"
import { gutterPlace } from "../src/ui/uicontext/components/EditorMount.ts"

// The gutter (the add button and the handle, 24px each and 2px apart) beside a block. A doc's and
// an issue's text sit 56px inside the page that clips them: the gutter belongs in that margin,
// where the reader looks for it, and not on the block's right end over the words.

const GUTTER = 50
const PAGE = 285

describe("the block gutter", () => {
	it("sits in a page's 56px margin, clear of the text", () => {
		const placed = gutterPlace({ left: PAGE + 56 }, GUTTER, PAGE)
		assert.isFalse(placed.inside)
		assert.isAtLeast(placed.left, PAGE)
		assert.isAtMost(placed.left + GUTTER, PAGE + 56 - 4)
	})

	it("goes on the block's right end where the margin can't hold it", () => {
		assert.isTrue(gutterPlace({ left: PAGE + 16 }, GUTTER, PAGE).inside)
	})
})
