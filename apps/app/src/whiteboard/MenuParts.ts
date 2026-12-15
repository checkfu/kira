import type { FlatEntry, MenuEntry, MenuEvents } from "../ui/uicontext/components/Menu.core.ts"
import type { BoardMessage } from "./BoardMessages.ts"

// What the board's menus are written in: items that each send a message, rules between them, and
// what opens beside one. An item's words name it: no two items of one menu say the same.

export type Message = typeof BoardMessage.Type

/** An item: what it says, the key that does the same, when it applies, and what it sends. */
export interface MenuItem {
	readonly label: string
	readonly shortcut?: string | undefined
	readonly off?: boolean
	readonly danger?: boolean
	readonly checked?: boolean
	readonly sends: Message
}

/**
 * One of these holds: the one `checked`. Its label is the heading over them, which the menu they
 * are in leaves out when it goes by the same words.
 */
export interface OneOf {
	readonly label: string
	readonly oneOf: ReadonlyArray<MenuItem>
}

type Flat = MenuItem | "line" | OneOf

export type Part = Flat | { readonly label: string; readonly parts: ReadonlyArray<Flat> }

const LINE = { _tag: "Separator" } as const

const chosen = ({ label, oneOf }: OneOf, inside: string | null): FlatEntry => ({
	_tag: "Radio",
	group: label,
	...(label !== inside && { label }),
	value: oneOf.find((each) => each.checked === true)?.label ?? null,
	options: oneOf.map((each) => ({ value: each.label, label: each.label })),
})

/** A part as it is drawn: in the menu opened by the item `inside`, or in the first one. */
const entry = (part: Flat, inside: string | null): FlatEntry => {
	if (part === "line") {
		return LINE
	}
	if ("oneOf" in part) {
		return chosen(part, inside)
	}
	const item = {
		value: part.label,
		label: part.label,
		disabled: part.off === true,
		...(part.shortcut !== undefined && { shortcut: part.shortcut }),
	}
	return part.checked === undefined
		? { _tag: "Item", ...item, ...(part.danger === true && { tone: "danger" as const }) }
		: { _tag: "Checkbox", ...item, checked: part.checked }
}

/** The parts as a menu draws them. */
export const entriesOf = (parts: ReadonlyArray<Part>): ReadonlyArray<MenuEntry> =>
	parts.map((part): MenuEntry =>
		part !== "line" && "parts" in part
			? {
					_tag: "Submenu",
					value: part.label,
					label: part.label,
					entries: part.parts.map((each) => entry(each, part.label)),
				}
			: entry(part, null),
	)

const itemsOf = (part: Part): ReadonlyArray<MenuItem> =>
	part === "line"
		? []
		: "parts" in part
			? part.parts.flatMap(itemsOf)
			: "oneOf" in part
				? part.oneOf
				: [part]

/** What a pick sends. */
export const messageOf = (
	parts: ReadonlyArray<Part>,
	event: typeof MenuEvents.Type,
): Message | undefined =>
	parts.flatMap(itemsOf).find((item) => item.label === event.value && item.off !== true)?.sends
