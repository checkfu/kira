import type { Html } from "effect/ui/html"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { BoardMessage } from "./BoardMessages.ts"
import type { Choices } from "./Choices.ts"
import { entriesOf, messageOf } from "./MenuParts.ts"
import type { Message, Part } from "./MenuParts.ts"
import { SHEETS } from "./Sheets.ts"
import type { SheetName } from "./Sheets.ts"

// The board's main menu, at its top left: what is done with the whole board, and how its person
// likes every board. The right-click menu (BoardMenu.ts) is for what is picked.

interface OnMainMenu {
	readonly choices: Choices
	/** a tool stays picked after drawing with it */
	readonly toolLocked: boolean
	/** the board can be looked at and not changed: it has no tools */
	readonly locked: boolean
	/** the board is in view mode, or null for an archived one, which is only looked at */
	readonly viewing: boolean | null
	/** only the board, its tools and this menu are shown */
	readonly zen: boolean
	/** nothing is on the board */
	readonly empty: boolean
	/** what the board is drawn on, by name */
	readonly background: SheetName
	/** something is picked, to bring into view */
	readonly picked: boolean
	/** a phone's board: it has no keys to show, and no line of hints */
	readonly phone: boolean
}

export const mainParts = (on: OnMainMenu): ReadonlyArray<Part> => [
	...(on.locked ? [] : [{ label: "Add shapes from file…", sends: BoardMessage.ClickedOpenFile() }]),
	{ label: "Save as a file", off: on.empty, sends: BoardMessage.ClickedSaveFile() },
	{
		label: "Export image…",
		shortcut: "mod+shift+e",
		off: on.empty,
		sends: BoardMessage.OpenedExport(),
	},
	...(on.locked ? [] : [{ label: "Library", sends: BoardMessage.ToggledLibrary() }]),
	"line",
	{ label: "Find…", shortcut: "mod+f", off: on.empty, sends: BoardMessage.OpenedFind() },
	{
		label: "Zoom to fit",
		shortcut: "shift+1",
		off: on.empty,
		sends: BoardMessage.ClickedZoom({ value: "fit" }),
	},
	{
		label: "Zoom to selection",
		shortcut: "shift+2",
		off: !on.picked,
		sends: BoardMessage.ClickedZoom({ value: "selection" }),
	},
	...(on.phone
		? []
		: [{ label: "Keyboard shortcuts", shortcut: "?", sends: BoardMessage.ClickedHelp() }]),
	"line",
	...(on.locked
		? []
		: [
				{
					label: "Canvas background",
					parts: [
						{
							label: "Canvas background",
							oneOf: SHEETS.map(({ name, label }) => ({
								label,
								checked: name === on.background,
								sends: BoardMessage.PickedBackground({ background: name }),
							})),
						},
					],
				},
			]),
	{
		label: "Preferences",
		parts: [
			...(on.locked
				? []
				: [
						{
							label: "Keep the tool picked",
							shortcut: "q",
							checked: on.toolLocked,
							sends: BoardMessage.ToggledToolLock(),
						},
					]),
			{
				label: "Show grid",
				shortcut: "mod+'",
				checked: on.choices.grid,
				sends: BoardMessage.Chose({ more: { grid: !on.choices.grid } }),
			},
			...(on.locked
				? []
				: [
						{
							label: "Snap to objects",
							shortcut: "alt+s",
							checked: on.choices.objects,
							sends: BoardMessage.Chose({ more: { objects: !on.choices.objects } }),
						},
					]),
			...(on.phone
				? []
				: [
						{
							label: "Show hints",
							checked: on.choices.hints,
							sends: BoardMessage.Chose({ more: { hints: !on.choices.hints } }),
						},
					]),
			"line",
			{
				label: "Zen mode",
				shortcut: "alt+z",
				checked: on.zen,
				sends: BoardMessage.ToggledMode({ mode: "zen" }),
			},
			...(on.viewing === null
				? []
				: [
						{
							label: "View mode",
							shortcut: "alt+r",
							checked: on.viewing,
							sends: BoardMessage.ToggledMode({ mode: "view" }),
						},
					]),
			"line",
			{
				label: "Select on",
				oneOf: [
					{
						label: "Wrap",
						checked: on.choices.marquee === "enclosed",
						sends: BoardMessage.Chose({ more: { marquee: "enclosed" } }),
					},
					{
						label: "Overlap",
						checked: on.choices.marquee === "touched",
						sends: BoardMessage.Chose({ more: { marquee: "touched" } }),
					},
				],
			},
		],
	},
]

/** The button and its menu. */
export const MainMenu = (h: Html.H<Message>, on: OnMainMenu) => {
	const parts = mainParts(on)
	return Menu(h, {
		key: "main",
		props: {
			label: "Board menu",
			iconOnly: true,
			icon: "menu",
			emphasis: "ghost",
			align: "start",
			entries: entriesOf(parts),
		},
		onEmit: (event) => messageOf(parts, event),
	})
}
