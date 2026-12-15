import { indexScene, topmost } from "../ui/uicontext/components/canvas/Scene.ts"
import type { CanvasCommand, Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { hasPoints } from "../ui/uicontext/components/canvas/LineEdit.ts"
import { marqueeCandidates } from "../ui/uicontext/components/canvas/Hit.ts"
import { alignKeys, commandKeys } from "../ui/uicontext/components/canvas/Viewport.core.ts"
import type { FlatEntry, MenuEntry, MenuEvents } from "../ui/uicontext/components/Menu.core.ts"
import type { ArrangeAction } from "../ui/uicontext/components/whiteboard/StylePanel.ts"
import { BoardMessage } from "./BoardMessages.ts"
import type { Choices } from "./Choices.ts"
import { hiddenIds, lockedIds } from "./Locks.ts"
import { LOOK_KEYS } from "./Look.ts"

// The board's right-click menu (a long press on a touch screen): for the shapes picked, or for the
// board when none are. Each item sends what its key sends, and shows that key from the table the
// canvas acts on. An item that does nothing here is there and dimmed, so each keeps its place.

/** What the menu is about. */
export interface OnMenu {
	readonly shapes: ReadonlyArray<Shape>
	readonly selection: ReadonlyArray<string>
	/** the board can be looked at and not changed */
	readonly locked: boolean
	/** a look was copied, to put on others */
	readonly look: boolean
	/** what this person chose for every board */
	readonly choices: Choices
}

type Message = typeof BoardMessage.Type

/** An item: what it says, the key that does the same, when it applies, and what it sends. */
interface MenuItem {
	readonly label: string
	readonly shortcut?: string | undefined
	readonly off?: boolean
	readonly danger?: boolean
	readonly checked?: boolean
	readonly sends: Message
}

type Part =
	| MenuItem
	| "line"
	| { readonly label: string; readonly parts: ReadonlyArray<MenuItem | "line"> }
	// one of these holds: the one `checked`
	| { readonly label: string; readonly oneOf: ReadonlyArray<MenuItem> }

const LINE = { _tag: "Separator" } as const

/** The first key a table gives for what is done. */
const keyOf = <A extends string>(table: Readonly<Record<string, A>>, does: A) =>
	Object.keys(table).find((key) => table[key] === does)

const lookKey = (look: "copy" | "paste") => LOOK_KEYS.find((each) => each.look === look)?.keys[0]

const canvas = (event: Extract<Message, { readonly _tag: "RequestedCanvas" }>["event"]) =>
	BoardMessage.RequestedCanvas({ event })

const commanded = (label: string, command: CanvasCommand, off: boolean): MenuItem => ({
	label,
	shortcut: keyOf(commandKeys, command),
	off,
	sends: canvas({ _tag: "RequestedCommand", command }),
})

const arranged = (
	label: string,
	action: ArrangeAction,
	shortcut: string | undefined,
	off: boolean,
): MenuItem => ({ label, shortcut, off, sends: BoardMessage.PickedArrange({ action }) })

const pictures = (shapes: ReadonlyArray<Shape>): ReadonlyArray<MenuItem> => [
	{
		label: "Copy as PNG",
		off: shapes.length === 0,
		sends: BoardMessage.ClickedPicture({ way: "copied" }),
	},
	{
		label: "Copy as SVG",
		off: shapes.length === 0,
		sends: BoardMessage.ClickedPicture({ way: "copied-svg" }),
	},
]

const paste = (locked: boolean): MenuItem => ({
	label: "Paste",
	shortcut: "mod+v",
	off: locked,
	sends: BoardMessage.ClickedPaste(),
})

/** The menu with nothing picked: what is done to the whole board. */
const onBoard = ({
	shapes,
	locked,
	choices: { grid, marquee, hints },
}: OnMenu): ReadonlyArray<Part> => {
	const all = marqueeCandidates(indexScene(shapes), null).map((shape) => shape.id)
	return [
		paste(locked),
		"line",
		...pictures(shapes),
		"line",
		{
			label: "Select all",
			shortcut: "mod+a",
			off: locked || all.length === 0,
			sends: canvas({ _tag: "RequestedSelect", ids: all }),
		},
		{
			label: "Unlock all",
			off: locked || lockedIds(shapes).length === 0,
			sends: BoardMessage.ClickedUnlockAll(),
		},
		{
			label: "Show hidden",
			off: locked || hiddenIds(shapes).length === 0,
			sends: BoardMessage.ClickedShowHidden(),
		},
		"line",
		{
			label: "Show grid",
			shortcut: "mod+'",
			checked: grid,
			sends: canvas({ _tag: "RequestedGrid", shown: !grid }),
		},
		{
			label: "Show hints",
			checked: hints,
			sends: BoardMessage.Chose({ more: { hints: !hints } }),
		},
		{
			label: "Select on",
			oneOf: [
				{
					label: "Wrap",
					checked: marquee === "enclosed",
					sends: BoardMessage.Chose({ more: { marquee: "enclosed" } }),
				},
				{
					label: "Overlap",
					checked: marquee === "touched",
					sends: BoardMessage.Chose({ more: { marquee: "touched" } }),
				},
			],
		},
	]
}

/** The line whose points can be opened: the one shape picked, when it is a line that has them and is not locked. */
export const lineToEdit = (
	shapes: ReadonlyArray<Shape>,
	selection: ReadonlyArray<string>,
): string | undefined => {
	const line = selection.length === 1 ? shapes.find((each) => each.id === selection[0]) : undefined
	return line !== undefined && hasPoints(line) && line.locked !== true ? line.id : undefined
}

/** The menu for the shapes picked. */
const onShapes = ({ shapes, selection, locked, look }: OnMenu): ReadonlyArray<Part> => {
	const index = indexScene(shapes)
	const ids = [...selection]
	const picked = ids.flatMap((id) => index.byId.get(id) ?? [])
	const several = topmost(index, ids).length
	const fixed = picked.every((shape) => shape.locked === true)
	const alone = several < 2
	const few = several < 3
	return [
		{
			label: "Cut",
			shortcut: "mod+x",
			off: locked,
			sends: canvas({ _tag: "RequestedCut", ids }),
		},
		{ label: "Copy", shortcut: "mod+c", sends: canvas({ _tag: "RequestedCopy", ids }) },
		paste(locked),
		"line",
		...pictures(shapes),
		"line",
		{ label: "Copy styles", shortcut: lookKey("copy"), sends: BoardMessage.PressedCopyLook() },
		{
			label: "Paste styles",
			shortcut: lookKey("paste"),
			off: locked || !look,
			sends: BoardMessage.PressedPasteLook(),
		},
		"line",
		commanded("Group", "group", locked || alone),
		commanded(
			"Ungroup",
			"ungroup",
			locked || !picked.some((shape) => shape.kind === "group" || shape.kind === "frame"),
		),
		commanded("Put in a frame", "frame", locked),
		{
			label: "Arrange",
			parts: [
				commanded("Bring forward", "forward", locked),
				commanded("Send backward", "backward", locked),
				commanded("Bring to front", "front", locked),
				commanded("Send to back", "back", locked),
				"line",
				arranged("Align left", "left", keyOf(alignKeys, "left"), locked || alone),
				arranged("Align centres across", "hcenter", keyOf(alignKeys, "hcenter"), locked || alone),
				arranged("Align right", "right", keyOf(alignKeys, "right"), locked || alone),
				arranged("Align top", "top", keyOf(alignKeys, "top"), locked || alone),
				arranged(
					"Align centres up and down",
					"vcenter",
					keyOf(alignKeys, "vcenter"),
					locked || alone,
				),
				arranged("Align bottom", "bottom", keyOf(alignKeys, "bottom"), locked || alone),
				"line",
				arranged("Space evenly across", "distribute-x", "alt+shift+h", locked || few),
				arranged("Space evenly up and down", "distribute-y", "alt+shift+v", locked || few),
				"line",
				commanded("Flip horizontal", "flip-x", locked),
				commanded("Flip vertical", "flip-y", locked),
			],
		},
		"line",
		{
			label: "Edit line",
			shortcut: "mod+enter",
			off: locked || lineToEdit(shapes, ids) === undefined,
			sends: BoardMessage.ClickedEditLine(),
		},
		commanded("Duplicate", "duplicate", locked),
		commanded(fixed ? "Unlock" : "Lock", "lock", locked),
		commanded("Hide", "hide", locked),
		"line",
		{ ...commanded("Delete", "delete", locked), danger: true },
	]
}

const parts = (on: OnMenu) => (on.selection.length === 0 ? onBoard(on) : onShapes(on))

// an item's words name it: no two items of one menu say the same
const entry = (part: MenuItem | "line"): FlatEntry => {
	if (part === "line") {
		return LINE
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

const drawn = (part: Part): MenuEntry => {
	if (part === "line" || "sends" in part) {
		return entry(part)
	}
	const { label } = part
	if ("parts" in part) {
		return { _tag: "Submenu", value: label, label, entries: part.parts.map(entry) }
	}
	const options = part.oneOf.map((each) => ({ value: each.label, label: each.label }))
	const value = part.oneOf.find((each) => each.checked === true)?.label ?? null
	return {
		_tag: "Submenu",
		value: label,
		label,
		entries: [{ _tag: "Radio", group: label, value, options }],
	}
}

/** The menu's entries, as it draws them. */
export const menuEntries = (on: OnMenu): ReadonlyArray<MenuEntry> => parts(on).map(drawn)

const itemsOf = (part: Part): ReadonlyArray<MenuItem | "line"> =>
	part === "line" || "sends" in part ? [part] : "parts" in part ? part.parts : part.oneOf

/** What a pick in the menu sends. */
export const menuMessage = (event: typeof MenuEvents.Type, on: OnMenu): Message | undefined => {
	for (const part of parts(on).flatMap(itemsOf)) {
		if (part !== "line" && part.label === event.value && part.off !== true) {
			return part.sends
		}
	}
	return undefined
}
