import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { onKeysAsked, SHEET_KEYS } from "./KeysAsked.ts"
import { arrivingInside, lazyPage } from "./LazyPage.ts"
import { ownPresses } from "./ui/uicontext/components/OwnKeys.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

// ? or ⌘/ shows the keys. What the sheet lists (KeysList.ts) is read from the tables of every
// page, the canvases' too, so it is fetched when the sheet is first opened.

const KeysList = lazyPage("KeysList", () =>
	import("./KeysList.ts").then((module) => module.KeysList),
)

const styles = stylex.create({
	// one grid for the whole sheet, its columns the list's; its inline padding puts it on the title's line
	body: {
		display: "grid",
		gridTemplateColumns: "max-content 1fr",
		columnGap: space.lg,
		rowGap: space.lg,
		paddingBlock: "12px 24px",
		paddingInline: 24,
	},
	row: { gridColumn: "1 / -1", display: "grid" },
})

const KeysSheetMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	Sought: { words: Schema.String },
})

/** Listens for ? and ⌘/, and for a page's own button (KeysAsked), and shows the keys. */
export const KeysSheet = Html.component({
	name: "KeysSheet",
	model: Schema.Struct({
		open: Schema.Boolean,
		/** what is looked for in the sheet, all of it when empty; null until it is first opened */
		sought: Schema.NullOr(Schema.String),
	}),
	message: KeysSheetMessage,
	/** the page that is open, as the sheet's table names it: "issues", "whiteboard", "design", … */
	props: Schema.Struct({ page: Schema.String }),
	queries: { preferences: ownKeysQuery },
}).make({
	init: () => ({ open: false, sought: null }),
	subscriptions: ($) => [
		pageKeys(
			ownPresses(
				ownKeysOf($),
				SHEET_KEYS.presses.map((press) => ({
					...press,
					message: KeysSheetMessage.ChangedOpen({ open: true }),
				})),
			),
		),
		onKeysAsked(KeysSheetMessage.ChangedOpen({ open: true })),
	],
	update: ($, message) =>
		KeysSheetMessage.match(message, {
			// each opening starts with the whole sheet
			ChangedOpen: ({ open }) => $.evolve({ open, sought: "" }),
			Sought: ({ words }) => $.evolve({ sought: words }),
		}),
	view: (h, { open, sought }) =>
		Dialog(h, {
			key: "keys",
			open,
			onOpenChange: (next) => KeysSheetMessage.ChangedOpen({ open: next }),
			title: "Keyboard shortcuts",
			size: "md",
			children: h.div.attrs(sx(styles.body)).children(
				h.div.attrs(sx(styles.row)).children(
					Input(h, { size: "md" })
						.attrs({
							type: "search",
							"aria-label": "Find a shortcut",
							placeholder: "Find a shortcut",
							autocomplete: "off",
						})
						.value(sought ?? "")
						.on("input", ({ value }) => KeysSheetMessage.Sought({ words: value })),
				),
				sought !== null &&
					KeysList(h, {
						key: "list",
						props: { page: h.props.page, sought },
						fallback: (result) => h.div.attrs(sx(styles.row)).children(arrivingInside(h)(result)),
					}),
			),
		}),
})
