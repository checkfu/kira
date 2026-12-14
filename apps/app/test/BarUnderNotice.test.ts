import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN in a browser at 390 by touch, on a first run: an issue filed, its "Filed KIR-1" notice
// showing, and a tap on the bar's Chat did nothing. The notice lay across the bottom of the screen,
// over the bar's Inbox, Chat and Search, for as long as it showed.
//
// The notices rise above anything at the bottom of the screen that is marked `data-toast-avoid`
// (the kit's own rule, which a bottom sheet and a phone's dialog already use). The rail, which is
// the bar along the bottom on a phone, carries the mark.
//
// No scene can hold where a notice is drawn: the host records the notices' mount, it does not run
// it. So this holds the two halves the browser showed working together.

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8")

describe("a notice on a phone", () => {
	it("rises above the bar: the rail is marked for the notices to avoid", () => {
		const rail = /\brail: h\.div\.attrs\(\{([^}]*)\}\)/u.exec(read("app.ts"))?.[1] ?? ""
		assert.include(rail, '"data-toast-avoid": ""')
		assert.include(rail, "sx(styles.rail)")
	})

	it("and the notices still look for that mark, only at the bottom of the screen", () => {
		const toast = read("ui/uicontext/components/Toast.ts")
		assert.include(toast, 'querySelectorAll<HTMLElement>("[data-toast-avoid]")')
		// a rail down the side starts at the top of the screen, so it is not taken for a bar
		assert.match(toast, /box\.top > height \* 0\.35/u)
	})
})
