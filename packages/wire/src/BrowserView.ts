import * as Schema from "effect/Schema"

/**
 * What passes between a page and the browser an agent drives on its person's machine, on a channel of
 * the machine's data line: the page's own words and input one way, and how the browser stands the
 * other, with each picture of it as bytes of a JPEG, or none where there is nothing to show. Only the
 * session's owner has such a page. What they type is in these messages, so none of them is ever logged
 * or kept.
 */

/** The size its pages are laid out and drawn in, in pixels: places in it are counted in these. */
export const PAGE = { width: 1280, height: 800 }

/** The most pasted in at once. */
export const TEXT_MOST = 20_000

export const BrowserStands = Schema.Union([
	/** its agent has not opened it, or it has closed */
	Schema.TaggedStruct("Shut", {}),
	Schema.TaggedStruct("Up", {
		/** its person has it: nothing its agent asks is done in it */
		held: Schema.Boolean,
		/** its machine's owner lets kira type there (`bun connector setup`) */
		typing: Schema.Boolean,
		address: Schema.String,
		title: Schema.String,
	}),
])
export type BrowserStands = typeof BrowserStands.Type

/** Alt 1, Control 2, Command or Windows 4, Shift 8, added up. */
const Modifiers = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 15 }))
const Across = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: PAGE.width }))
const Down = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: PAGE.height }))
const Rolled = Schema.Finite.check(Schema.isBetween({ minimum: -10_000, maximum: 10_000 }))
const KeyName = Schema.String.check(Schema.isMaxLength(32))

/** What a person does in a browser they have. */
export const BrowserInput = Schema.Union([
	Schema.TaggedStruct("Mouse", {
		kind: Schema.Literals(["Moved", "Pressed", "Released"]),
		x: Across,
		y: Down,
		button: Schema.Literals(["none", "left", "middle", "right"]),
		/** which are down: left 1, right 2, middle 4, added up */
		buttons: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 7 })),
		/** 2 for the second press of a double click */
		clicks: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3 })),
		modifiers: Modifiers,
	}),
	Schema.TaggedStruct("Wheel", {
		x: Across,
		y: Down,
		dx: Rolled,
		dy: Rolled,
		modifiers: Modifiers,
	}),
	/** `key` and `code` as the page's own browser names them */
	Schema.TaggedStruct("Key", {
		down: Schema.Boolean,
		key: KeyName,
		code: KeyName,
		modifiers: Modifiers,
		repeat: Schema.Boolean,
	}),
	/** put in as it is: what was pasted, or a letter that took more than one key */
	Schema.TaggedStruct("Text", { text: Schema.String.check(Schema.isMaxLength(TEXT_MOST)) }),
])
export type BrowserInput = typeof BrowserInput.Type

export const FromViewer = Schema.Union([
	/** the last picture is drawn: the next may come */
	Schema.TaggedStruct("Drew", {}),
	Schema.TaggedStruct("Take", {}),
	Schema.TaggedStruct("GiveBack", {}),
	...BrowserInput.members,
])
export type FromViewer = typeof FromViewer.Type

const StandsText = Schema.fromJsonString(BrowserStands)
const FromViewerText = Schema.fromJsonString(FromViewer)
export const writeStands = Schema.encodeSync(StandsText)
export const readStands = Schema.decodeOption(StandsText)
export const writeFromViewer = Schema.encodeSync(FromViewerText)
export const readFromViewer = Schema.decodeOption(FromViewerText)
