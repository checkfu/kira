import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN at 390 by touch (coarse pointer): a list row's link left 2px of the row dead above and below
// it (the row's clear border), a thread's "Replied to" line was 18px tall, the archived shelf's name
// 24, the composer's field 32, and the toolbar's Filter and Display 36. Each is held to 44px by what
// it is drawn with here, measured in a real touch browser (see KIR-226): the layout cannot be seen
// by a scene test, so these name the rules that give it.

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8")

describe("a finger's 44px", () => {
	it("takes the whole of a list row, its clear border too", () => {
		const list = read("ui/uicontext/components/RecordList.ts")
		assert.match(list, /insetBlock: \{ default: 0, "@media \(pointer: coarse\)": -2 \}/u)
	})

	it("is the composer field's line on a coarse pointer", () => {
		const composer = read("ui/uicontext/components/Composer.ts")
		assert.include(composer, '"@media (pointer: coarse)": "calc((44px - 1lh) / 2)"')
		assert.match(composer, /minHeight: \{[\s\S]*?"@media \(pointer: coarse\)": 44,?\s*\}/u)
	})

	it("is as tall as a sidebar row for the archived shelf's name, and reaches a reply's own line as the thread row does", () => {
		assert.include(
			read("Sidebar.ts"),
			'height: { default: 24, "@media (pointer: coarse)": density.navRow }',
		)
		const thread = read("ThreadPanel.ts")
		assert.include(thread, "sx(touch.target, styles.repliedTo)")
		assert.include(thread, "sx(touch.target, styles.threadRow")
	})

	it("reaches the toolbar's round Filter and Display past their 36px", () => {
		const toolbar = read("ListToolbar.ts")
		assert.match(toolbar, /width: \{ default: 30, "@media \(pointer: coarse\)": 36 \}/u)
		assert.include(toolbar, "insetBlock: touchArea.reach")
	})

	// SEEN in Make a bot, on live with a mouse: Name drew 28 high, the switch 20, Cancel and Make bot 24.
	// Under a touch pointer all four were measured at 44 (a hit test over the open dialog at 390): the
	// field's height, the switch's reach and the buttons' height each have their coarse rule here.
	it("holds Make a bot's name field, switch and two buttons to it on a coarse pointer", () => {
		const tokens = read("ui/uicontext/components/tokens.stylex.ts")
		assert.match(
			tokens,
			/field: \{ default: "32px", "@media \(pointer: coarse\)": "max\(32px, 44px\)" \}/u,
		)
		assert.match(read("ui/uicontext/components/Button.ts"), /"@media \(pointer: coarse\)": 44/u)
		assert.include(
			read("ui/uicontext/components/Switch.ts"),
			"insetBlock: `min(-8px, ${touchArea.reach})`",
		)
	})
})
