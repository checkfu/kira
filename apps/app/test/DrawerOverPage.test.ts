import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN in a browser at 390 by touch, on a first run: a channel made from Chat's drawer opened with
// the cursor in its composer, and the drawer stayed open over it. A tap on the composer landed on
// the drawer, for as long as the person left it.
//
// The drawer closed when it lost focus to a field on the page. A new channel's name field is taken
// away as the channel opens, so focus is on nothing first and the drawer then loses none. It
// closes now when a field on the page takes focus while it is open, wherever focus was before.
//
// The host records mounts instead of running them, so no scene can hold this: the rule is held as
// it is written, and was seen working in a browser (drawer shut once the composer had focus).

const shell = readFileSync(
	new URL("../src/ui/uicontext/components/AppShell.ts", import.meta.url),
	"utf8",
)
// its words alone: how the lines are broken is the formatter's
const mount = (/const CloseOnLink = [\s\S]*?\n\)\n/u.exec(shell)?.[0] ?? "").replaceAll(
	/\s+/gu,
	" ",
)

describe("a phone's drawer", () => {
	it("closes when a field on the page takes focus, however the drawer lost it", () => {
		assert.include(mount, 'ownerDocument.addEventListener("focusin", focusin)')
		assert.include(mount, 'ownerDocument.removeEventListener("focusin", focusin)')
		// only while it is open, and only for a field outside it
		assert.include(mount, 'node.contains(to) || !node.matches(":popover-open")')
		assert.notInclude(mount, '"focusout"')
	})
})
