import { assert, describe, it } from "vitest"
import { restingPassesOn } from "../src/ui/uicontext/components/EditorMount.ts"

// SEEN (read from the code, after a browser walk): in a doc, Escape chose the block the caret was
// in, and a second Escape let go of it, leaving nothing chosen and no caret with focus still in
// the editor. There every key was cancelled: Cmd+K did not open search, Cmd+R and F5 did not
// reload, F6, Cmd+\ and Cmd+. did nothing. A plain key doing nothing there is deliberate (there is
// nowhere to write); a key held with Ctrl or Cmd, or a function key, is the page's or the
// browser's, except Mod+A, which chooses every block.

const press = (
	key: string,
	held: { ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean } = {},
) => ({
	key,
	ctrlKey: held.ctrl === true,
	metaKey: held.meta === true,
	altKey: held.alt === true,
	shiftKey: held.shift === true,
})

describe("a key after a second Escape in the editor", () => {
	it("goes on to the page and the browser when held with Cmd or Ctrl", () => {
		// on a Mac, Mod is Cmd
		for (const key of ["k", "r", "f", "p", "l", "\\", ".", "/"]) {
			assert.isTrue(restingPassesOn(press(key, { meta: true }), true), `Cmd+${key}`)
		}
		// elsewhere, Mod is Ctrl
		for (const key of ["k", "r", "f", "\\", "."]) {
			assert.isTrue(restingPassesOn(press(key, { ctrl: true }), true), `Ctrl+${key}`)
		}
	})

	it("goes on when it is a function key", () => {
		for (const key of ["F1", "F5", "F6", "F12"])
			assert.isTrue(restingPassesOn(press(key), false), key)
		assert.isTrue(restingPassesOn(press("F6", { shift: true }), false))
	})

	it("stays the editor's for Mod+A, which chooses every block", () => {
		assert.isFalse(restingPassesOn(press("a", { meta: true }), true))
		assert.isFalse(restingPassesOn(press("A", { ctrl: true }), true))
	})

	it("does nothing for a plain key: there is nowhere to write", () => {
		for (const key of ["a", "F", "Enter", "Backspace", " ", "/", "ArrowDown"]) {
			assert.isFalse(restingPassesOn(press(key), false), key)
		}
		assert.isFalse(restingPassesOn(press("A", { shift: true }), false))
	})
})
