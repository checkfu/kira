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
		const rail = /\brail = h\.div\.attrs\(\{([^}]*)\}\)/u.exec(read("app.ts"))?.[1] ?? ""
		assert.include(rail, '"data-toast-avoid": ""')
		assert.include(rail, "sx(styles.rail)")
	})

	it("and the notices still look for that mark, only at the bottom of the screen", () => {
		const toast = read("ui/uicontext/components/Toast.ts")
		assert.include(toast, 'querySelectorAll<HTMLElement>("[data-toast-avoid]")')
		// a rail down the side starts at the top of the screen, so it is not taken for a bar
		assert.match(toast, /box\.top > height \* 0\.35/u)
	})

	// SEEN at 390: "You're offline…" lay over the bar's Inbox and Chat. It is not one of the toasts,
	// so it had a place of its own; now it is marked as sitting with them and takes the same lift.
	it("and the offline notice sits with them: the stack measures for it too, one rule", () => {
		const toast = read("ui/uicontext/components/Toast.ts")
		// a notice that is showing has the stack measure, with or without a toast in it
		assert.include(toast, '"[data-toast-lifted]"')
		const offline = read("ui/uicontext/components/app/Connection.ts")
		assert.include(offline, '"data-toast-lifted": ""')
		assert.include(offline, "toastVars.lift")
	})
})

// SEEN: the composer's refusal ("Couldn't send: …", "This change couldn't be saved.") was bare red
// text, the one error left without the kit's notice and its icon.
describe("the composer's refusals", () => {
	it("are the kit's notice, not a red paragraph of its own", () => {
		const composer = read("ui/uicontext/components/Composer.ts")
		assert.notInclude(composer, "sx(styles.refusal)")
		assert.strictEqual(composer.match(/InlineNotice\(h, \{[^}]*tone: "danger"/gu)?.length, 2)
	})
})
