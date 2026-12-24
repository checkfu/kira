import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN at 390 by touch (KIR-226): the archived shelf's name was 24px tall and a thread's "Replied to"
// line 18. The others a finger missed are measured by tools/PathLayouts.ts; these two are named here,
// by the rules that give them their 44px.

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8")

describe("a finger's 44px", () => {
	it("is as tall as a sidebar row for the archived shelf's name and a reply's own line", () => {
		assert.include(
			read("Sidebar.ts"),
			'height: { default: 24, "@media (pointer: coarse)": density.navRow }',
		)
		const thread = read("ThreadPanel.ts")
		assert.include(thread, "sx(touch.target, styles.repliedTo)")
	})
})
