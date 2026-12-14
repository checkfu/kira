import { assert, describe, it } from "vitest"
import { markKey } from "../src/ui/uicontext/components/EditorMount.ts"

// SEEN by a tester: Cmd+B did nothing on a word selected in a doc, while Cmd+I made it italic.
// The editor reads both keys from this one table, by the same path; this holds that B is bold
// there exactly as I is italic, with Cmd on a Mac and Ctrl elsewhere.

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

describe("a mark key in the editor", () => {
	it("makes Cmd+B bold and Cmd+I italic on a Mac, Ctrl+B and Ctrl+I elsewhere", () => {
		assert.strictEqual(markKey(press("b", { meta: true }), true), "bold")
		assert.strictEqual(markKey(press("i", { meta: true }), true), "italic")
		assert.strictEqual(markKey(press("b", { ctrl: true }), false), "bold")
		assert.strictEqual(markKey(press("i", { ctrl: true }), false), "italic")
		// Caps Lock on
		assert.strictEqual(markKey(press("B", { meta: true }), true), "bold")
	})

	it("is no mark without Mod, with Alt, or with Shift where the mark has none", () => {
		assert.isUndefined(markKey(press("b"), true))
		assert.isUndefined(markKey(press("b", { ctrl: true }), true))
		assert.isUndefined(markKey(press("b", { meta: true }), false))
		assert.isUndefined(markKey(press("b", { meta: true, alt: true }), true))
		assert.isUndefined(markKey(press("b", { meta: true, shift: true }), true))
	})

	it("makes the rest of the marks by their keys", () => {
		assert.strictEqual(markKey(press("u", { meta: true }), true), "underline")
		assert.strictEqual(markKey(press("e", { meta: true }), true), "code")
		assert.strictEqual(markKey(press("s", { meta: true, shift: true }), true), "strike")
		assert.strictEqual(markKey(press("x", { ctrl: true, shift: true }), false), "strike")
	})
})
