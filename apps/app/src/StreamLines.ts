import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { ago, exactMoment } from "./Dates.ts"
import type { Actor } from "./Issue.ts"
import { nameOf } from "./Kira.ts"
import { OutsideMark } from "./Outside.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Avatar, Glyph, GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { touch } from "./ui/uicontext/components/Touch.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"

// One quiet line of a stream: who, what they did, when. What can be done about a line shows
// when the line is pointed at or holds the focus, at its end, so every line reads as one line.
// A line is set a size below what people wrote, in the dim color; who did it and the values it
// names (a status, a person, a label) keep the text's own color, so the facts stand out.

/** A line's words: plain words, and the values they name as `{ fact }`, drawn to stand out. */
export const Said = Schema.Array(
	Schema.Union([Schema.String, Schema.Struct({ fact: Schema.String })]),
)
export type Said = typeof Said.Type

/** A line's words as one sentence: for a name read aloud, a sheet, or plain text. */
export const saidText = (said: Said): string =>
	said.map((part) => (typeof part === "string" ? part : part.fact)).join("")

/** A dated line: who did what and when, a mark that shows it, and what can be done about it. */
export const StreamLine = Schema.Struct({
	id: Schema.String,
	at: Schema.Int,
	by: Schema.String,
	/** the person a bot did it for, where it says: a shared bot acts for whoever chats with it */
	for: Schema.optional(Schema.String),
	/** the automation run it was done in: "Triage urgent bugs, run 12", and where that is */
	run: Schema.optional(Schema.Struct({ words: Schema.String, href: Schema.String })),
	said: Said,
	glyph: Schema.optional(Glyph),
	/** a bot that isn't trusted wrote it */
	outside: Schema.optional(Schema.Boolean),
	actions: Schema.Array(
		Schema.Struct({
			key: Schema.String,
			label: Schema.String,
			/** the action and its line, for a reader that hears the button alone */
			name: Schema.String,
			title: Schema.String,
		}),
	),
})
export type StreamLine = typeof StreamLine.Type

/** The bot someone did a thing through, if they used one, once both names are open. */
const viaOf = (people: ReadonlyArray<Actor>, email: string) => {
	const actor = people.find((p) => p.email === email)
	return actor?.via === undefined || actor.via === "" || actor.name === "" ? undefined : actor.via
}

const styles = stylex.create({
	line: {
		position: "relative",
		display: "flex",
		alignItems: "flex-start",
		gap: 12,
		minHeight: density.field,
		// the face of a comment card below sits at the same inset: one column of faces
		paddingInlineStart: 12,
		// a mark drawn in the current color stays as dim as the words
		color: color.muted,
	},
	/** among things set apart by a gap: lines keep their own closer pitch */
	close: { marginBlock: -6 },
	/** the rule that joins a line to the next */
	joined: {
		position: "absolute",
		// the middle of the mark, which is 20px wide after the line's own 12px inset
		insetInlineStart: 21,
		insetBlockStart: 26,
		// to the next line's mark, however many lines this one's words take
		insetBlockEnd: -6,
		width: 1,
		backgroundColor: color.line,
	},
	mark: {
		display: "grid",
		placeItems: "center",
		// the size of a face in a comment: every face in the activity is one size
		width: 20,
		height: 20,
		marginBlockStart: 6,
		flexShrink: 0,
	},
	// the time stays with the last words
	when: { whiteSpace: "nowrap" },
	// a long line goes on to a second one rather than being cut
	words: {
		minWidth: 0,
		paddingBlock: 6,
		lineHeight: "20px",
		overflowWrap: "anywhere",
		color: color.muted,
		fontSize: font.meta,
	},
	actor: { color: color.fg, fontWeight: 500 },
	// a value the line names: a status, a person, a label
	fact: { color: color.fg },
	// who it went through is a footnote to the line, a size below it
	via: { color: color.muted, fontSize: font.xs },
	run: {
		color: "inherit",
		textDecoration: { default: "none", ":hover": "underline", ":focus-visible": "underline" },
	},
	actions: {
		gap: 2,
		marginInlineStart: "auto",
		alignSelf: "center",
		flexShrink: 0,
		opacity: {
			default: 0,
			":focus-within": 1,
			[stylex.when.ancestor(":hover")]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
		},
		// nothing to point with: the same actions wait behind the line's "⋯"
		display: { default: "flex", "@media (hover: none)": "none" },
	},
	// a touch screen's one button per line: it opens the line's actions as a sheet
	more: {
		display: { default: "none", "@media (hover: none)": "inline-flex" },
		marginInlineStart: "auto",
		alignSelf: "center",
		flexShrink: 0,
	},
	// the browser's own popover, from the bottom edge: no state of ours says whether it is open
	sheet: {
		position: "fixed",
		inset: "auto 0 0 0",
		margin: 0,
		width: "100%",
		maxWidth: "none",
		boxSizing: "border-box",
		padding: 12,
		paddingBlockEnd: "calc(12px + env(safe-area-inset-bottom))",
		borderWidth: 0,
		borderBlockStartWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderStartStartRadius: 12,
		borderStartEndRadius: 12,
		backgroundColor: color.panel,
		color: color.fg,
		"::backdrop": { backgroundColor: "rgba(0, 0, 0, 0.3)" },
	},
	sheetOpen: {
		display: { default: null, ":popover-open": "flex" },
		flexDirection: "column",
		gap: 4,
	},
	sheetSaid: {
		margin: 0,
		paddingBlock: 6,
		paddingInline: 8,
		color: color.muted,
		fontSize: font.base,
	},
})

/** The line, in the element the stream is made of (a list's item, or a plain box). */
export const streamLine = <M>(
	h: Html.H<M>,
	options: {
		readonly line: StreamLine
		readonly actors: ReadonlyArray<Actor>
		/** the shell's shared time, which "5m ago" counts from */
		readonly now: number | null
		/** joined to a line after it */
		readonly joined: boolean
		readonly press?: ((action: string) => M) | undefined
		readonly element?: "li" | "div"
	},
) => {
	const { line, actors, press } = options
	const via = viaOf(actors, line.by)
	// a bot's line names the person it acted for, who is not always the bot's own person
	const who = nameOf(actors, via !== undefined && line.for !== undefined ? line.for : line.by)
	const sheetId = h.id(`line-actions-${line.id}`)
	const said = saidText(line.said)
	return (options.element === "div" ? h.div : h.li)
		.key(`line:${line.id}`)
		.attrs(sx(styles.line, options.element === "div" && styles.close, stylex.defaultMarker()))
		.children(
			options.joined && h.span.attrs({ "aria-hidden": "true", ...sx(styles.joined) }),
			h.span
				.attrs(sx(styles.mark))
				.children(
					line.glyph === undefined
						? Avatar(h, { id: line.by, name: nameOf(actors, line.by) }, 20)
						: GlyphView(h, line.glyph, 16),
				),
			h.span.attrs(sx(styles.words)).children(
				h.span.attrs(sx(styles.actor)).children(who),
				via !== undefined && h.span.attrs(sx(styles.via)).children(` via ${via}`),
				line.run !== undefined &&
					h.span
						.attrs(sx(styles.via))
						.children(
							", via automation ",
							h.a
								.attrs({ href: line.run.href, ...sx(touch.words, styles.run) })
								.children(line.run.words),
						),
				" ",
				line.said.map((part, index) =>
					typeof part === "string"
						? part
						: h.span.key(`fact:${index}`).attrs(sx(styles.fact)).children(part.fact),
				),
				" ",
				h.span.attrs(sx(styles.when)).children(
					"· ",
					h.time
						.attrs({
							datetime: new Date(line.at).toISOString(),
							title: exactMoment(line.at),
						})
						.children(ago(line.at, options.now)),
				),
				line.outside === true && " ",
				line.outside === true && OutsideMark(h),
			),
			press !== undefined &&
				line.actions.length > 0 &&
				h.span
					.attrs(sx(styles.actions))
					.children(
						line.actions.map((action) =>
							Button(h, { size: "sm", emphasis: "ghost" })
								.key(action.key)
								.attrs({ "aria-label": action.name, title: action.title })
								.on("click", press(action.key))
								.children(action.label),
						),
					),
			// on a touch screen: one "⋯", and the same actions in a sheet, each named in full
			press !== undefined &&
				line.actions.length > 0 &&
				Button(h, { size: "sm", emphasis: "ghost", style: styles.more })
					.attrs({
						"aria-label": `Actions for: ${said}`,
						popovertarget: sheetId,
					})
					.children("⋯"),
			press !== undefined &&
				line.actions.length > 0 &&
				h.div
					.attrs({ id: sheetId, popover: "auto", ...sx(styles.sheet, styles.sheetOpen) })
					.children(
						h.p.attrs(sx(styles.sheetSaid)).children(`${who} ${said}`),
						line.actions.map((action) =>
							Button(h, { emphasis: "ghost" })
								.key(action.key)
								.attrs({
									"aria-label": action.name,
									popovertarget: sheetId,
									popovertargetaction: "hide",
								})
								.on("click", press(action.key))
								.children(action.title),
						),
					),
		)
}
