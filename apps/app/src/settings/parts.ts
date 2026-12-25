import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font } from "../ui/uicontext/components/tokens.stylex.ts"

/** A phone's width: the dialog sits in the top layer, so this asks the viewport. */
const NARROW = "@media (max-width: 639px)"

// What every section of Settings is made of: a title with a line under it, cards of rows,
// and the words in them.

export const part = stylex.create({
	// a section's own box draws as if it were not there: its parts lay out in the dialog's column
	section: { display: "contents" },
	sections: { display: "flex", flexDirection: "column", gap: 24, marginBlockStart: 24 },
	inviteForm: { display: "flex", gap: 8, alignItems: "center", marginBlock: "16px" },
	// a dim line under a form's field, said where it matters: the form's own space above it is kept
	formHint: {
		margin: 0,
		marginBlock: "-8px 16px",
		fontSize: font.base,
		color: color.muted,
		lineHeight: 1.5,
	},
	title: {
		margin: 0,
		fontSize: font.xxl,
		fontWeight: 500,
		letterSpacing: "-0.01em",
		color: color.fg,
	},
	lede: {
		margin: 0,
		marginBlockStart: 6,
		fontSize: font.base,
		color: color.muted,
		lineHeight: 1.5,
	},
	heading: {
		margin: 0,
		marginBlock: "32px 12px",
		fontSize: font.prose,
		fontWeight: 500,
		color: color.fg,
	},
	// SEEN across the apps: a card is outlined, not filled (every section's card is one of rows)
	card: {
		marginBlockStart: 24,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
	},
	afterHeading: { marginBlockStart: 0 },
	// a heading that opens what few people need, folded until it is pressed
	fold: { cursor: "pointer" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: 12,
		minHeight: 56,
		boxSizing: "border-box",
		paddingBlock: 10,
		paddingInline: 14,
		borderBlockStartWidth: { default: 1, ":first-child": 0 },
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	rowText: { flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 },
	// on a phone a row of a person gives its words a line's width and puts what it offers under them,
	// so a whole address is read there
	person: { flexWrap: { default: null, [NARROW]: "wrap" } },
	personText: {
		flexBasis: { default: null, [NARROW]: "70%" },
		overflowWrap: { default: null, [NARROW]: "anywhere" },
	},
	personHint: { whiteSpace: { default: "nowrap", [NARROW]: "normal" } },
	personEnd: { display: "flex", alignItems: "center", gap: 12, marginInlineStart: "auto" },
	label: { fontSize: font.base, fontWeight: 500, color: color.fg },
	hint: {
		fontSize: font.base,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	// a hint that is a sentence, not a value: it wraps rather than cut off
	hintWrap: { whiteSpace: "normal", lineHeight: 1.45 },
	value: { fontSize: font.base, color: color.muted },
	named: { display: "flex", alignItems: "center", gap: 8 },
	code: {
		fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
		fontSize: font.meta,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	empty: { margin: 0, padding: 16, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
	error: { margin: 0, marginBlockStart: 12, fontSize: font.base, color: color.danger },
	inlineLink: { color: color.fg, textDecoration: "underline" },
	// a line under a card that says what to do next, with the one control that does it
	note: { display: "flex", alignItems: "center", gap: 12, marginBlockStart: 12 },
	noteText: { margin: 0, flexGrow: 1, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
})

/** A section's title and the line under it. */
export const header = <M>(h: Html.H<M>, title: string, lede: string) => [
	h.h2.attrs(sx(part.title)).children(title),
	h.p.attrs(sx(part.lede)).children(lede),
]

/** One row of a card: what it is, a hint under that, and its control at the end. */
export const row = <M>(h: Html.H<M>, label: string, hint: View.Input<M>, control: View.Input<M>) =>
	h.div
		.attrs(sx(part.row))
		.children(
			h.div.attrs(sx(part.rowText)).children(h.span.attrs(sx(part.label)).children(label), hint),
			control,
		)

/** The same for a control as wide as the longest of its names: on a phone it goes under the words. */
export const wideRow = <M>(
	h: Html.H<M>,
	label: string,
	hint: View.Input<M>,
	control: View.Input<M>,
) =>
	h.div
		.attrs(sx(part.row, part.person))
		.children(
			h.div
				.attrs(sx(part.rowText, part.personText))
				.children(h.span.attrs(sx(part.label)).children(label), hint),
			control,
		)

/** What a section could not do, said once under it. */
export const failed = <M>(h: Html.H<M>, error: string | null) =>
	error === null ? null : h.p.attrs({ role: "alert", ...sx(part.error) }).children(error)
