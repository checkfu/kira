import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { DESIGN_PARTS } from "./design/Keys.ts"
import { ISSUE_KEYS } from "./fields.ts"
import { text } from "./text.stylex.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { INBOX_SETUP } from "./InboxPage.ts"
import { shellShortcuts } from "./ui/uicontext/components/AppShell.ts"
import { appShellLabels } from "./ui/uicontext/components/locale/en/appShell.ts"
import { INBOX_KEYMAP, toolsOf } from "./ui/uicontext/components/Inbox.core.ts"
import { collectionKeymap, gridKeymap, KeymapLegend } from "./ui/uicontext/components/RecordKeys.ts"
import type { KeymapEntry } from "./ui/uicontext/components/RecordKeys.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, space } from "./ui/uicontext/components/tokens.stylex.ts"
import {
	WHITEBOARD_SHAPES,
	WHITEBOARD_TOOLS,
	WHITEBOARD_VIEW,
} from "./ui/uicontext/components/whiteboard/keys.ts"
import { LOOK_KEYS } from "./whiteboard/Look.ts"
import { offeredByName } from "./whiteboard/Offered.ts"
import { KIRA_WORDS } from "./words.ts"

// ? shows the keys: what works from anywhere, in an issue list, and on an issue's page; in the
// inbox and in a table, theirs; on an open whiteboard or design, the canvas's own. Each part is read from where the keys are defined, so
// the sheet says what the keys do.

const FIELD_NAMES: Readonly<Record<(typeof ISSUE_KEYS)[number]["field"], string>> = {
	status: "status",
	priority: "priority",
	assignee: "assignee",
	project: "project",
}

/** The frame's words for its own keys, the app's over the kit's: what its ⌘/ list shows. */
const SHELL_WORDS: Readonly<Record<string, string>> = { ...appShellLabels, ...KIRA_WORDS }

/**
 * The frame's own keys (⌘B, ⌘., F6), read from the frame's list of them. Its ⌘/ is left out: that
 * opens the frame's own list, and ? stands for showing these keys here.
 */
const FRAME_KEYS: ReadonlyArray<KeymapEntry> = shellShortcuts.flatMap((shortcut) =>
	shortcut.keys === "mod+/"
		? []
		: [{ keys: [shortcut.keys], does: SHELL_WORDS[shortcut.label] ?? shortcut.label }],
)

/** What works from any page. */
export const ANYWHERE: ReadonlyArray<KeymapEntry> = [
	{ keys: ["mod+k"], does: "Search, and go to what you find" },
	{ keys: ["c"], does: "New issue; inside a project, in that project" },
	{ keys: ["mod+z"], does: "Undo your last change" },
	...FRAME_KEYS,
	{ keys: ["?"], does: "Show these keys" },
]

/** The inbox's tools this app turns on, read from the setup its page gives the list. */
const INBOX_TOOLS = toolsOf(INBOX_SETUP)

type Parts = ReadonlyArray<{
	readonly heading: string
	readonly entries: ReadonlyArray<KeymapEntry>
}>

/** What works anywhere on a canvas: it keeps its single keys (C is a tool there, not a new issue), and its own undo. */
const ON_A_CANVAS = (): ReadonlyArray<KeymapEntry> =>
	ANYWHERE.filter((entry) => !entry.keys.includes("c") && !entry.keys.includes("mod+z"))

/** The sheets of the pages that have keys of their own, by page; any other page shows Anywhere alone. */
const SHEETS = {
	whiteboard: () => [
		{ heading: "Anywhere", entries: ON_A_CANVAS().filter((entry) => !entry.keys.includes("?")) },
		// the tools the board's bar shows: the canvas has letters for more
		{
			heading: "Tools",
			entries: WHITEBOARD_TOOLS.filter((entry) => offeredByName(entry.does)),
		},
		// the canvas's own keys, then the board's for a look: copied from one, pasted on others
		{ heading: "Picked shapes", entries: [...WHITEBOARD_SHAPES, ...LOOK_KEYS] },
		{ heading: "The board", entries: WHITEBOARD_VIEW },
	],
	design: () => [{ heading: "Anywhere", entries: ON_A_CANVAS() }, ...DESIGN_PARTS],
	inbox: () => [
		{ heading: "Anywhere", entries: ANYWHERE },
		{
			heading: "In the inbox",
			entries: INBOX_KEYMAP.filter(
				(entry) => entry.needs === undefined || INBOX_TOOLS.has(entry.needs),
			),
		},
	],
	table: () => [
		{ heading: "Anywhere", entries: ANYWHERE },
		{ heading: "In a table", entries: gridKeymap },
	],
	issues: () => [
		{ heading: "Anywhere", entries: ANYWHERE },
		{ heading: "In an issue list", entries: IN_A_LIST },
		{ heading: "On an issue", entries: ON_AN_ISSUE },
	],
} satisfies Readonly<Record<string, () => Parts>>

/** A page the sheet has parts for. */
const hasSheet = (page: string): page is keyof typeof SHEETS => Object.hasOwn(SHEETS, page)

/** The sheet's parts, for the page that is open: one with keys of its own, or any other. */
export const keysFor = (page: string): Parts =>
	hasSheet(page) ? SHEETS[page]() : [{ heading: "Anywhere", entries: ANYWHERE }]

/** What works in an issue list. */
export const IN_A_LIST: ReadonlyArray<KeymapEntry> = collectionKeymap(
	ISSUE_KEYS.map((shortcut) => ({ ...shortcut, label: FIELD_NAMES[shortcut.field] })),
	{ one: "issue", other: "issues" },
)

/** What works on an issue's page. */
export const ON_AN_ISSUE: ReadonlyArray<KeymapEntry> = [
	...ISSUE_KEYS.map(({ key, field }) => ({
		keys: [key],
		does: `Change its ${FIELD_NAMES[field]}`,
	})),
	{ keys: ["escape"], does: "Back to where you opened it from" },
	{ keys: ["1"], does: "In Triage: accept it into the backlog" },
	{ keys: ["2"], does: "In Triage: decline it" },
	{ keys: ["3"], does: "In Triage: mark it a duplicate" },
]

const styles = stylex.create({
	// one grid for the whole sheet, so every part's keys share one column and every name starts at one x;
	// its inline padding puts it on the title's line
	body: {
		display: "grid",
		gridTemplateColumns: "max-content 1fr",
		columnGap: space.lg,
		rowGap: space.lg,
		paddingBlock: "12px 24px",
		paddingInline: 24,
	},
	// a part spans both columns and takes them from the sheet
	part: {
		display: "grid",
		gridColumn: "1 / -1",
		gridTemplateColumns: "subgrid",
		rowGap: space.sm,
	},
	heading: {
		gridColumn: "1 / -1",
		margin: 0,
		fontSize: text.base,
		fontWeight: 500,
		color: color.fg,
	},
	// the legend takes its columns from the part, so its keys line up with every other part's
	legend: { gridColumn: "1 / -1", gridTemplateColumns: "subgrid" },
})

const KeysSheetMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
})

/** Listens for ? and shows the keys. */
export const KeysSheet = Html.component({
	name: "KeysSheet",
	model: Schema.Struct({ open: Schema.Boolean }),
	message: KeysSheetMessage,
	/** the page that is open, as the sheet's table names it: "issues", "whiteboard", "design", … */
	props: Schema.Struct({ page: Schema.String }),
}).make({
	init: () => ({ open: false }),
	subscriptions: () => [
		pageKeys([{ key: "?", message: KeysSheetMessage.ChangedOpen({ open: true }) }]),
	],
	update: ($, message) =>
		KeysSheetMessage.match(message, { ChangedOpen: ({ open }) => $.evolve({ open }) }),
	view: (h, model) =>
		Dialog(h, {
			key: "keys",
			open: model.open,
			onOpenChange: (open) => KeysSheetMessage.ChangedOpen({ open }),
			title: "Keyboard shortcuts",
			size: "md",
			children: h.div.attrs(sx(styles.body)).children(
				...keysFor(h.props.page).map(({ heading, entries }) =>
					h.section
						.key(heading)
						.attrs(sx(styles.part))
						.children(
							h.h3.attrs(sx(styles.heading)).children(heading),
							KeymapLegend(h, entries, heading, styles.legend),
						),
				),
			),
		}),
})
