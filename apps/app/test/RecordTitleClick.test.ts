import { assert, describe, it } from "vitest"
import { extendsSelection } from "../src/ui/uicontext/components/RecordKeys.ts"

// SEEN in a walk of the issue list at 1440: Shift-click on a row's title did nothing (a click on its
// checkbox extended the selection): the title's link took the click as the row's own. Shift on the
// title, its link or the cell round it, extends the selection, in a list whose rows can be selected.

describe("a click on a row's title", () => {
	it("extends the selection with Shift, and only where rows can be selected", () => {
		assert.isTrue(extendsSelection({ shift: true }, true))
		assert.isFalse(extendsSelection({ shift: false }, true))
		assert.isFalse(extendsSelection({ shift: true }, false))
	})
})
