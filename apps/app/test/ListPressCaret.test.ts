import { describe, expect, it } from "vitest"
import { DRAG_FROM, pressGivesCaret } from "../src/ThreadPanel.ts"
import { PRESS_CONTROLS } from "../src/ui/uicontext/components/PressControls.ts"

// SEEN: with a picture attached, a click beside a message's words or right of a picture gave the
// caret to the scrolling list (a ring round it), not the box: " cat" then ran the page's keys and
// opened New issue titled "at". The press only counted on the list's own background.
// The rule: a press anywhere in the list, not on a control, that ends with no drag and no words
// selected gives the box the caret. The test host runs no listeners, so the rule is pinned here,
// fact by fact, as the listener reads them off the press.

const plain = { pointer: "mouse", onControl: false, selected: false, moved: 0 } as const

describe("a press in the message list", () => {
	it.each([
		["beside a message's words", true, plain],
		["in the blank right of a picture", true, { ...plain, moved: 1 }],
		["with a pen", true, { ...plain, pointer: "pen" }],
		[
			"on a link, a button or a picture that opens the viewer",
			false,
			{ ...plain, onControl: true },
		],
		["that selects words to copy", false, { ...plain, selected: true }],
		["that drags", false, { ...plain, moved: DRAG_FROM }],
		["with a finger: the keyboard would cover the list", false, { ...plain, pointer: "touch" }],
	] as const)("%s: the box takes the caret: %s", (_, gives, press) => {
		expect(pressGivesCaret(press)).toBe(gives)
	})

	// what is a control, read as the listener reads it (closest): a picture's thumbnail is a button
	it.each([
		"a[href]",
		"button",
		"input",
		"textarea",
		"select",
		"summary",
		"label",
		'[role="button"]',
		'[role="link"]',
		'[role="menuitem"]',
		'[contenteditable="true"]',
		'[role="menu"]',
		'[role="listbox"]',
		'[role="dialog"]',
	])("%s is a control", (selector) => {
		expect(PRESS_CONTROLS.split(", ")).toContain(selector)
	})
})
