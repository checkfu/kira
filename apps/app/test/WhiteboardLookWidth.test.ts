import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"
import { LOOK_WIDTH } from "../src/whiteboard/LookRoom.ts"

// The whiteboard's look panel says its wide width in two files: the panel's own style, and the
// board's style that is laid over it (the board needs the property to let a phone's sheet span the
// screen). The style system reads each file alone, so the number cannot be one constant. SEEN in a
// browser: at 212 the seven swatches of a row wrapped as six and one. This holds the two together.

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8")

describe("the whiteboard's look panel", () => {
	it("is as wide on the board as the panel says it is", () => {
		const panel = /\bpanel: \{ width: (\d+),/u.exec(
			source("ui/uicontext/components/whiteboard/StylePanel.ts"),
		)?.[1]
		// the first width said after `look: {`
		const look = /\blook: \{.*?\bwidth: \{ default: (\d+), \[NARROW\]: "auto" \}/su.exec(
			source("whiteboard/Board.ts"),
		)?.[1]
		assert.isDefined(panel, "the panel's width is no longer where this test reads it")
		assert.isDefined(look, "the board's width for the look is no longer where this test reads it")
		assert.strictEqual(look, panel)
		// and the room the board keeps clear of it, when what is picked is brought out from under it
		assert.strictEqual(String(LOOK_WIDTH), panel)
	})
})
