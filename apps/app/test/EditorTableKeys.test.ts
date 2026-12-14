import { assert, describe, it } from "vitest"
import { stopsAtTable } from "../src/ui/uicontext/components/EditorMount.ts"

// SEEN (read from the code, after a browser walk): with the caret in a doc's table cell, Cmd/Ctrl+K
// did not open search (it does from a line of text), and Cmd+\, Cmd+. and F6 did nothing. The
// table's listener on the editor stopped every one of its events, keys too, so the page never
// heard a key the cell does not use. A key the cell uses it cancels, so the page passes over it.

describe("a table cell's events in the editor", () => {
	it("let a key go on to the page", () => {
		assert.isFalse(stopsAtTable("keydown"))
	})

	it("keep the rest from the page's own handlers", () => {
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
			assert.isTrue(stopsAtTable(type), type)
		}
	})

	it("let focus moving in and out go on, as before", () => {
		assert.isFalse(stopsAtTable("focusin"))
		assert.isFalse(stopsAtTable("focusout"))
	})
})
