import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { ISSUE_KEYS } from "./fields.ts"
import { text } from "./text.stylex.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { collectionKeymap, KeymapLegend } from "./ui/uicontext/components/RecordKeys.ts"
import type { KeymapEntry } from "./ui/uicontext/components/RecordKeys.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, space } from "./ui/uicontext/components/tokens.stylex.ts"

// ? shows the keys: what works from anywhere, in an issue list, and on an issue's page. Each part
// is read from where the keys are defined, so the sheet says what the keys do.

const FIELD_NAMES: Readonly<Record<(typeof ISSUE_KEYS)[number]["field"], string>> = {
	status: "status",
	priority: "priority",
	assignee: "assignee",
	project: "project",
}

/** What works from any page. */
export const ANYWHERE: ReadonlyArray<KeymapEntry> = [
	{ keys: ["mod+k"], does: "Search, and go to what you find" },
	{ keys: ["c"], does: "New issue; inside a project, in that project" },
	{ keys: ["mod+z"], does: "Undo your last change" },
	{ keys: ["?"], does: "Show these keys" },
]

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
	// on the title's line
	body: {
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
		paddingBlock: "12px 24px",
		paddingInline: 24,
	},
	part: { display: "flex", flexDirection: "column", gap: space.sm },
	heading: { margin: 0, fontSize: text.base, fontWeight: 500, color: color.fg },
})

const KeysSheetMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
})

/** Listens for ? and shows the keys. */
export const KeysSheet = Html.component({
	name: "KeysSheet",
	model: Schema.Struct({ open: Schema.Boolean }),
	message: KeysSheetMessage,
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
				...[
					{ heading: "Anywhere", entries: ANYWHERE },
					{ heading: "In an issue list", entries: IN_A_LIST },
					{ heading: "On an issue", entries: ON_AN_ISSUE },
				].map(({ heading, entries }) =>
					h.section
						.key(heading)
						.attrs(sx(styles.part))
						.children(
							h.h3.attrs(sx(styles.heading)).children(heading),
							KeymapLegend(h, entries, heading),
						),
				),
			),
		}),
})
