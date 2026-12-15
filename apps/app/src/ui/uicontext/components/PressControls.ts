/**
 * What a press means on its own, read with `closest`: a link, a button (a picture's thumbnail,
 * which opens the viewer, is one), a field, a menu that is open. A press on one is that control's,
 * never a press to write: the one rule of the message list and of the message box's card.
 */
export const PRESS_CONTROLS = [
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
	// a menu, a picker or a question that is open: a press in it is its own, not the box's
	'[role="menu"]',
	'[role="listbox"]',
	'[role="dialog"]',
].join(", ")

/** Whether an event's target is an element, which `closest` can read up from (a text node is not). */
export const isElement = (target: EventTarget | null): target is Element =>
	target !== null && "closest" in target
