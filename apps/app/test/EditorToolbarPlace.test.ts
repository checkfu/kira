import { assert, describe, it } from "vitest"
import { TOOLBAR_GAP, toolbarSide } from "../src/ui/uicontext/components/EditorMount.ts"

// SEEN by a tester: the doc's selection toolbar sat above the selection, over the line above. An
// undo brought that line back under it ("for a second it looks like the undo ate the other
// line"), and a double-click on a word there landed on the toolbar. It goes above only where
// nothing is to cover: the editor's own margin over its first line.

/** A doc whose editor starts at 100 and whose text starts 48 below it, in lines 24 high. */
const EDITOR = 100
const TEXT = 148
const LINE = 24
const HEIGHT = 32
const SCREEN = 900

const line = (n: number) => ({ top: TEXT + n * LINE, bottom: TEXT + (n + 1) * LINE })
const side = (
	lines: ReadonlyArray<ReturnType<typeof line>>,
	over: Partial<{ editorTop: number; screenBottom: number }> = {},
) =>
	toolbarSide({
		lines,
		textTop: TEXT,
		editorTop: over.editorTop ?? EDITOR,
		height: HEIGHT,
		screenBottom: over.screenBottom ?? SCREEN,
	})

describe("the selection toolbar's side", () => {
	it("goes above a selection on the first line when the editor's margin holds it", () => {
		assert.isAtLeast(TEXT - EDITOR, HEIGHT + TOOLBAR_GAP)
		assert.strictEqual(side([line(0)]), "above")
	})

	it("goes below a selection on the first line when the margin is too small: it would cover what is above the editor", () => {
		assert.strictEqual(side([line(0)], { editorTop: TEXT - 10 }), "below")
	})

	it("goes below a selection in the middle: the line above stays seen and can be pressed", () => {
		assert.strictEqual(side([line(5)]), "below")
	})

	it("goes below a selection over several lines, under its last one", () => {
		assert.strictEqual(side([line(0), line(1), line(2)], { editorTop: TEXT - 10 }), "below")
		assert.strictEqual(side([line(4), line(5)]), "below")
	})

	it("goes below a selection on the doc's last line while the screen has room under it", () => {
		assert.strictEqual(side([line(20)]), "below")
	})

	it("goes above a selection on the screen's last line, where below would be off the screen", () => {
		const bottom = line(20).bottom + 10
		assert.strictEqual(side([line(20)], { screenBottom: bottom }), "above")
	})

	it("goes below when there is no selection to place it by", () => {
		assert.strictEqual(side([]), "below")
	})
})
