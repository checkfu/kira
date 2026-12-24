import { PROJECT_FIELDS, PROJECT_FILTER } from "./ProjectKeys.ts"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { DESCRIPTION_MARKS } from "./DescriptionOn.ts"
import { DESIGN_PARTS } from "./design/Keys.ts"
import { ISSUE_KEYS, LIST_FIELD_KEYS } from "./fields.ts"
import { FIELD_NAMES, ISSUE_LIST_KEYS, ISSUE_PAGE_KEYS } from "./issue/Keys.ts"
import { ISSUE_COPIES } from "./IssueCopyKeys.ts"
import { IN_SEARCH } from "./Search.ts"
import { SETTINGS_KEYS } from "./Settings.ts"
import type { Mark } from "./ui/uicontext/components/Blocks.ts"
import { SHELL_KEYS } from "./ui/uicontext/components/AppShell.ts"
import { LINK_KEY, MARK_KEYS } from "./ui/uicontext/components/EditorMount.ts"
import { appShellLabels } from "./ui/uicontext/components/locale/en/appShell.ts"
import { QUOTE_KEY } from "./QuoteSelection.ts"
import { BOT_ACTS, BOT_NUMBERS_KEY, CODE_ACTS, RECALL_KEY } from "./PageActs.ts"
import { INBOX_SETUP } from "./InboxNotices.ts"
import { INBOX_KEYMAP, toolsOf } from "./ui/uicontext/components/Inbox.core.ts"
import { boardKeymap } from "./ui/uicontext/components/RecordBoard.core.ts"
import { collectionKeymap, gridKeymap, KeymapLegend } from "./ui/uicontext/components/RecordKeys.ts"
import type { KeymapEntry } from "./ui/uicontext/components/RecordKeys.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import {
	WHITEBOARD_SHAPES,
	WHITEBOARD_TOOLS,
	WHITEBOARD_VIEW,
} from "./ui/uicontext/components/whiteboard/keys.ts"
import { LOOK_KEYS } from "./whiteboard/Look.ts"
import { SHEET_KEYS } from "./KeysAsked.ts"
import { EXPORT_KEY } from "./whiteboard/ExportKey.ts"
import { FIND_KEY } from "./whiteboard/FindBar.ts"
import { MODES } from "./whiteboard/ModeKey.ts"
import { PICTURE_KEY } from "./whiteboard/PictureKey.ts"
import { offeredByName } from "./whiteboard/Offered.ts"

// What the keys sheet (KeysSheet.ts) lists, fetched when it is first opened: it reads the tables
// of every page, the canvases' too. It is the app's one list of them: what works from anywhere and in Search; in an
// issue list, on an issue's page and in its description, in a doc; in the inbox and in a table,
// theirs; on an open whiteboard or design, the canvas's own. Each part is read from the table its
// keys are bound from (the frame's, an issue page's, Search's, an editor's), so a key bound there
// is listed here.

/** What works from any page: the app's keys, then the frame's, read from the table it binds them from. */
export const ANYWHERE: ReadonlyArray<KeymapEntry> = [
	{
		keys: ["mod+k"],
		does: "Search, and go to what you find (in a description, or on words picked in a doc: a link)",
	},
	{ keys: ["c"], does: "New issue; inside a project, in that project" },
	{ keys: ["mod+z"], does: "Undo your last change" },
	{ keys: ["mod+shift+z"], does: "Redo what you undid" },
	{ keys: SETTINGS_KEYS.keys, does: SETTINGS_KEYS.does },
	{ keys: SHEET_KEYS.keys, does: SHEET_KEYS.does },
	...SHELL_KEYS.map(({ keys, label }) => ({ keys, does: appShellLabels[label] })),
]

/** What a mark key does in a doc, by its mark. */
const MARK_WORDS: Readonly<Record<Mark, string>> = {
	bold: "Bold",
	italic: "Italic",
	underline: "Underline",
	strike: "Strike through",
	code: "Code",
}

/** What works in a doc: the editor's mark keys, read from the table it binds them from, and its link key. */
const IN_A_DOC: ReadonlyArray<KeymapEntry> = [
	...[...new Set(MARK_KEYS.map(([, , mark]) => mark))].map((mark) => ({
		keys: MARK_KEYS.flatMap(([key, shift, each]) =>
			each === mark ? [`mod+${shift ? "shift+" : ""}${key}`] : [],
		),
		does: MARK_WORDS[mark],
	})),
	{
		keys: [`mod+${LINK_KEY}`],
		does: "Link the words picked, or edit the link at the caret; with neither, Search",
	},
]

/** What works in a description, read from the table the field binds them from. */
const IN_A_DESCRIPTION: ReadonlyArray<KeymapEntry> = DESCRIPTION_MARKS.map(({ key, does }) => ({
	keys: [`mod+${key}`],
	does,
}))

/** The inbox's tools this app turns on, read from the setup its page gives the list. */
const INBOX_TOOLS = toolsOf(INBOX_SETUP)

type Parts = ReadonlyArray<{
	readonly heading: string
	readonly entries: ReadonlyArray<KeymapEntry>
}>

/** What works anywhere, then in Search, which opens on every page. */
const anywhere = (entries: ReadonlyArray<KeymapEntry> = ANYWHERE): Parts => [
	{ heading: "Anywhere", entries },
	{ heading: "In Search", entries: IN_SEARCH },
]

/** What works anywhere on a canvas: it keeps its single keys (C is a tool there, not a new issue), and its own undo. */
const ON_A_CANVAS = (): ReadonlyArray<KeymapEntry> =>
	ANYWHERE.filter(({ keys }) => !["c", "mod+z", "mod+shift+z"].some((own) => keys.includes(own)))

/** On a design ⌘. is for its own panels, and is listed with them. */
const ON_A_DESIGN = (): ReadonlyArray<KeymapEntry> =>
	ON_A_CANVAS().filter((entry) => !entry.keys.includes("mod+."))

/** The sheets of the pages that have keys of their own, by page; any other page shows Anywhere alone. */
const SHEETS = {
	whiteboard: () => [
		// the board's own part lists ?
		...anywhere(
			ON_A_CANVAS().map((entry) => ({ ...entry, keys: entry.keys.filter((key) => key !== "?") })),
		),
		// the tools the board's bar shows: the canvas has letters for more
		{
			heading: "Tools",
			entries: WHITEBOARD_TOOLS.filter((entry) => offeredByName(entry.does)),
		},
		// the canvas's own keys, then the board's for a look: copied from one, pasted on others
		{ heading: "Picked shapes", entries: [...WHITEBOARD_SHAPES, ...LOOK_KEYS] },
		{
			heading: "The board",
			entries: [...WHITEBOARD_VIEW, ...MODES, FIND_KEY, EXPORT_KEY, PICTURE_KEY],
		},
	],
	design: () => [...anywhere(ON_A_DESIGN()), ...DESIGN_PARTS],
	inbox: () => [
		...anywhere(),
		{
			heading: "In the inbox",
			entries: INBOX_KEYMAP.filter(
				(entry) => entry.needs === undefined || INBOX_TOOLS.has(entry.needs),
			),
		},
	],
	table: () => [...anywhere(), { heading: "In a table", entries: gridKeymap }],
	Projects: () => [
		...anywhere(),
		{
			heading: "In Projects",
			entries: [
				{ keys: ["j", "↓"], does: "Next project" },
				{ keys: ["k", "↑"], does: "Previous project" },
				{ keys: ["enter"], does: "Open the project" },
				{ keys: ["space"], does: "Peek at the project" },
				{ keys: [PROJECT_FILTER], does: "Filter projects" },
				...PROJECT_FIELDS.map(({ key, field }) => ({ keys: [key], does: `Set project ${field}` })),
			],
		},
	],
	issues: () => [
		...anywhere(),
		{ heading: "In an issue list", entries: IN_A_LIST },
		{ heading: "On an issue board", entries: ON_A_BOARD },
		{ heading: "On an issue", entries: ON_AN_ISSUE },
		{ heading: "In a description", entries: IN_A_DESCRIPTION },
	],
	doc: () => [...anywhere(), { heading: "In a doc", entries: IN_A_DOC }],
	code: () => [
		...anywhere(),
		{ heading: "In Code", entries: [...CODE_ACTS, QUOTE_KEY, RECALL_KEY] },
	],
	bots: () => [
		...anywhere(),
		{ heading: "In Bots", entries: [BOT_NUMBERS_KEY, ...BOT_ACTS, QUOTE_KEY, RECALL_KEY] },
	],
} satisfies Readonly<Record<string, () => Parts>>

/** A page the sheet has parts for. */
const hasSheet = (page: string): page is keyof typeof SHEETS => Object.hasOwn(SHEETS, page)

/** The sheet's parts, for the page that is open: one with keys of its own, or any other. */
export const keysFor = (page: string): Parts => (hasSheet(page) ? SHEETS[page]() : anywhere())

/** What works in an issue list. */
export const IN_A_LIST: ReadonlyArray<KeymapEntry> = [
	...collectionKeymap(
		LIST_FIELD_KEYS.map((shortcut) => ({ ...shortcut, label: FIELD_NAMES[shortcut.field] })),
		{ one: "issue", other: "issues" },
	),
	// the list's own keys, read from the table the list binds them from
	...ISSUE_LIST_KEYS.map(({ key, does }) => ({ keys: [key], does })),
	// copying, on the focused row, from the table the list binds it from
	...ISSUE_COPIES.map(({ keys, does }) => ({ keys: [keys], does })),
]

/** What works on the issues drawn as a board, read from the table the board binds them from. */
export const ON_A_BOARD: ReadonlyArray<KeymapEntry> = boardKeymap(
	ISSUE_KEYS.map((shortcut) => ({ ...shortcut, label: FIELD_NAMES[shortcut.field] })),
	"issue",
)

/** What works on an issue's page, read from the table the page binds them from. */
export const ON_AN_ISSUE: ReadonlyArray<KeymapEntry> = [
	...ISSUE_PAGE_KEYS.map(({ key, does }) => ({ keys: [key], does })),
	...ISSUE_COPIES.map(({ keys, does }) => ({ keys: [keys], does })),
]

const styles = stylex.create({
	// the sheet's two columns, taken from its body, so every part's keys share one and every name
	// starts at one x
	list: {
		display: "grid",
		gridColumn: "1 / -1",
		gridTemplateColumns: "subgrid",
		rowGap: space.lg,
	},
	none: { gridColumn: "1 / -1", margin: 0, color: color.muted },
	// a part spans both columns and takes them from the list
	part: {
		display: "grid",
		gridColumn: "1 / -1",
		gridTemplateColumns: "subgrid",
		rowGap: space.sm,
	},
	heading: {
		gridColumn: "1 / -1",
		margin: 0,
		fontSize: font.base,
		fontWeight: 500,
		color: color.fg,
	},
	// the legend takes its columns from the part, so its keys line up with every other part's
	legend: { gridColumn: "1 / -1", gridTemplateColumns: "subgrid" },
})

/** What a key is called by whoever looks for it, beside how it is written. */
const CALLED = new Map([
	["mod", "mod cmd command ctrl control ⌘"],
	["alt", "alt option ⌥"],
	["shift", "shift ⇧"],
	["backspace", "backspace delete"],
	["escape", "escape esc"],
	["enter", "enter return"],
])

const calledBy = ({ keys, does }: KeymapEntry): string =>
	[does, ...keys, ...keys.flatMap((each) => each.split("+").map((key) => CALLED.get(key) ?? key))]
		.join(" ")
		.toLowerCase()

/** The parts of a sheet with a key for every word looked for, in what it does or in its name. */
export const keysFound = (parts: Parts, sought: string): Parts => {
	const words = sought.toLowerCase().split(/\s+/u).filter(Boolean)
	return words.length === 0
		? parts
		: parts.flatMap(({ heading, entries }) => {
				const found = entries.filter((entry) => {
					const called = calledBy(entry)
					return words.every((word) => called.includes(word))
				})
				return found.length === 0 ? [] : [{ heading, entries: found }]
			})
}

/** The keys of the page that is open: all of them, or those found by the words looked for. */
export const KeysList = Html.component({
	name: "KeysList",
	model: Schema.Struct({}),
	message: Schema.Never,
	props: Schema.Struct({
		/** the page that is open, as the sheet's table names it: "issues", "whiteboard", "design", … */
		page: Schema.String,
		/** what is looked for; all of it shows when nothing is */
		sought: Schema.String,
	}),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const found = keysFound(keysFor(h.props.page), h.props.sought)
		return h.div.attrs(sx(styles.list)).children(
			found.length === 0 &&
				h.p.attrs({ role: "status", ...sx(styles.none) }).children("No shortcut like that here."),
			...found.map(({ heading, entries }) =>
				h.section
					.key(heading)
					.attrs(sx(styles.part))
					.children(
						h.h3.attrs(sx(styles.heading)).children(heading),
						KeymapLegend(h, entries, heading, styles.legend),
					),
			),
		)
	},
})
