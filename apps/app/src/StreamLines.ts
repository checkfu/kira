import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { ago } from "./Dates.ts"
import type { Actor } from "./Issue.ts"
import { nameOf } from "./Kira.ts"
import { OutsideMark } from "./Outside.ts"
import { text } from "./text.stylex.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Avatar, Glyph, GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// One quiet line of a stream: who, what they did, when. What can be done about a line shows
// when the line is pointed at or holds the focus, at its end, so every line reads as one line.

/** A dated line: who did what and when, a mark that shows it, and what can be done about it. */
export const StreamLine = Schema.Struct({
	id: Schema.String,
	at: Schema.Int,
	by: Schema.String,
	/** the person a bot did it for, where it says: a shared bot acts for whoever chats with it */
	for: Schema.optional(Schema.String),
	said: Schema.String,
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
		minHeight: 32,
		paddingInlineStart: 8,
		color: color.muted,
		fontSize: text.base,
	},
	/** among things set apart by a gap: lines keep their own closer pitch */
	close: { marginBlock: -6 },
	/** the rule that joins a line to the next */
	joined: {
		position: "absolute",
		insetInlineStart: 15,
		insetBlockStart: 24,
		// to the next line's mark, however many lines this one's words take
		insetBlockEnd: -8,
		width: 1,
		backgroundColor: color.line,
	},
	mark: {
		display: "grid",
		placeItems: "center",
		width: 16,
		height: 16,
		marginBlockStart: 8,
		flexShrink: 0,
	},
	// the time stays with the last words
	when: { whiteSpace: "nowrap" },
	// a long line goes on to a second one rather than being cut
	words: { minWidth: 0, paddingBlock: 6, lineHeight: "20px", overflowWrap: "anywhere" },
	actor: { color: color.fg, fontWeight: 500 },
	via: { color: color.muted },
	actions: {
		display: "flex",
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
			// nothing to point with: always there
			"@media (hover: none)": 1,
		},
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
	return (options.element === "div" ? h.div : h.li)
		.key(`line:${line.id}`)
		.attrs(sx(styles.line, options.element === "div" && styles.close, stylex.defaultMarker()))
		.children(
			options.joined && h.span.attrs({ "aria-hidden": "true", ...sx(styles.joined) }),
			h.span
				.attrs(sx(styles.mark))
				.children(
					line.glyph === undefined
						? Avatar(h, { id: line.by, name: nameOf(actors, line.by) }, 16)
						: GlyphView(h, line.glyph, 14),
				),
			h.span.attrs(sx(styles.words)).children(
				h.span.attrs(sx(styles.actor)).children(who),
				via !== undefined && h.span.attrs(sx(styles.via)).children(` via ${via}`),
				` ${line.said} `,
				h.span.attrs(sx(styles.when)).children(
					"· ",
					h.time
						.attrs({
							datetime: new Date(line.at).toISOString(),
							title: new Date(line.at).toLocaleString(),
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
		)
}
