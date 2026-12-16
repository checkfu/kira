import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN at 390 wide: a design's header ran 17px past the edge and Comments was cut, because the
// trail kept 7rem for the page's name whatever the actions beside it needed. On a phone the name
// gives way first, to an ellipsis, and the actions are whole.

const FRAME = readFileSync(
	new URL("../src/ui/uicontext/components/AppFrame.ts", import.meta.url),
	"utf8",
)

describe("a page's header on a phone", () => {
	it("lets the name shrink below the room it keeps on a wide screen, in both of its starts", () => {
		const kept = FRAME.match(
			/minWidth: \{ default: "min\(7rem, 40%\)", \[compact\]: "min\(3rem, 25%\)" \}/gu,
		)
		assert.strictEqual(kept?.length, 2)
		assert.notInclude(FRAME, 'minWidth: "min(7rem, 40%)"')
	})
})
