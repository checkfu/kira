import { assert, describe, it } from "vitest"
import { stopsAtTable } from "../src/ui/uicontext/components/EditorMount.ts"

// SEEN (read from the code, after a browser walk): with the caret in a doc's table cell, Cmd/Ctrl+K
// did not open search (it does from a line of text), and Cmd+\, Cmd+. and F6 did nothing. The
// table's listener on the editor stopped every one of its keys. A plain key typed in a cell must
// still stop there, so the page's single-key shortcuts (c, ?, g then i) never hear it, and so must
// the Mod keys the cell uses itself: undo, redo and its menu.

const press = (key: string, held: { ctrl?: boolean; meta?: boolean; shift?: boolean } = {}) => ({
	key,
	ctrlKey: held.ctrl === true,
	metaKey: held.meta === true,
	altKey: false,
	shiftKey: held.shift === true,
})

describe("a key pressed in a table cell", () => {
	it("stops at the editor when it is typed: a plain letter, Enter, an arrow", () => {
		for (const key of ["c", "?", "/", "g", "Enter", "ArrowDown", "Tab", "Escape"]) {
			assert.isTrue(stopsAtTable("keydown", press(key), false), key)
		}
		assert.isTrue(stopsAtTable("keydown", press("C", { shift: true }), false))
	})

	it("goes on to the page with Cmd or Ctrl, or as a function key", () => {
		assert.isFalse(stopsAtTable("keydown", press("k", { meta: true }), true), "Cmd+K")
		assert.isFalse(stopsAtTable("keydown", press("k", { ctrl: true }), true), "Ctrl+K")
		assert.isFalse(stopsAtTable("keydown", press("\\", { meta: true }), true), "Cmd+\\")
		assert.isFalse(stopsAtTable("keydown", press(".", { meta: true }), true), "Cmd+.")
		assert.isFalse(stopsAtTable("keydown", press("F6"), false), "F6")
		assert.isFalse(stopsAtTable("keydown", press("F6", { shift: true }), false), "Shift+F6")
	})

	it("stops when it is one the cell uses: undo, redo, its menu", () => {
		assert.isTrue(stopsAtTable("keydown", press("z", { meta: true }), true), "Mod+Z")
		assert.isTrue(
			stopsAtTable("keydown", press("Z", { meta: true, shift: true }), true),
			"Mod+Shift+Z",
		)
		assert.isTrue(stopsAtTable("keydown", press("y", { ctrl: true }), true), "Mod+Y")
		assert.isTrue(stopsAtTable("keydown", press("/", { meta: true }), true), "Mod+/")
	})

	it("keeps its other events from the page's own handlers, as before", () => {
		for (const type of [
			"beforeinput",
			"input",
			"keyup",
			"paste",
			"copy",
			"cut",
			"drop",
			"mousedown",
			"click",
		]) {
			assert.isTrue(stopsAtTable(type, null, false), type)
		}
		assert.isFalse(stopsAtTable("focusin", null, false))
		assert.isFalse(stopsAtTable("focusout", null, false))
	})
})
