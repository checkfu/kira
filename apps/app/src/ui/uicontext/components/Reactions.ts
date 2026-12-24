import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { compactCount } from "./domain/Comment.ts"
import type { Reaction } from "./domain/Comment.ts"
import { EmojiPicker } from "./Emoji.ts"
import { Popover, PopoverTrigger } from "./Popover.ts"
import { sx } from "./Sx.ts"
import { color, font, motion, space, corner } from "./tokens.stylex.ts"

// Reactions: the small emoji answers under a message ("👍 3"), and a picker to add one. A chip shows
// the emoji and how many reacted; the reader's own reaction is tinted and pressed, and pressing a
// chip asks to add or take back theirs. The app owns the counts: chips and the picker only report
// what was asked, `onToggle(emoji, on)`.
//
//   Reactions(h, { reactions: message.reactions, onToggle: (emoji, on) => Msg.Reacted({ emoji, on }),
//     picker: { id: `react-${message.id}`, open, onToggle: (open) => Msg.ToggledPicker({ open }) } })

export { Reaction, toggleReaction, compactCount } from "./domain/Comment.ts"

const listOf = (names: ReadonlyArray<string>) =>
	names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`

// on a phone the grid is nearly as wide as the page: with no room on either side of its trigger it
// keeps to the page's own edge, above it or below
const aboveAtEdge = stylex.positionTry({
	bottom: "anchor(top)",
	top: "auto",
	insetInlineStart: space.xl,
	insetInlineEnd: "auto",
	marginBottom: space.xs,
})
const belowAtEdge = stylex.positionTry({
	top: "anchor(bottom)",
	bottom: "auto",
	insetInlineStart: space.xl,
	insetInlineEnd: "auto",
	marginTop: space.xs,
})

const styles = stylex.create({
	bar: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.xs, minWidth: 0 },
	chip: {
		boxSizing: "border-box",
		display: "inline-flex",
		alignItems: "center",
		gap: 5,
		height: { default: 26, "@media (pointer: coarse)": 44 },
		paddingInline: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.line, ":hover": color.lineStrong },
		borderRadius: corner.pill,
		backgroundColor: { default: color.raised, ":hover": color.hover },
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: 600,
		fontVariantNumeric: "tabular-nums",
		cursor: "pointer",
		transitionProperty: "background-color, border-color, color, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
		transform: { default: "none", ":active": `scale(${motion.press})` },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: 1,
	},
	mine: {
		borderColor: {
			default: `color-mix(in srgb, ${color.info} 45%, ${color.line})`,
			":hover": color.info,
		},
		backgroundColor: {
			default: `color-mix(in srgb, ${color.info} 10%, ${color.panel})`,
			":hover": `color-mix(in srgb, ${color.info} 16%, ${color.panel})`,
		},
		color: color.info,
	},
	emoji: { fontSize: 14, lineHeight: 1 },
	add: {
		display: "inline-grid",
		placeItems: "center",
		width: { default: 26, "@media (pointer: coarse)": 44 },
		height: { default: 26, "@media (pointer: coarse)": 44 },
		padding: 0,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: "transparent", ":hover": color.line },
		borderRadius: corner.pill,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: { default: color.faint, ":hover": color.fg },
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	popover: {
		minWidth: 0,
		padding: space.xs,
		positionTryFallbacks: `flip-block, flip-inline, flip-block flip-inline, ${aboveAtEdge}, ${belowAtEdge}`,
	},
})

/** The smiley-with-a-plus that opens the picker. */
export const AddReactionIcon = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({ width: "16", height: "16", viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" })
		.children(
			h.path.attrs({
				d: "M13.5 7.6A5.6 5.6 0 1 1 8.4 2.4M5.7 9.4a2.8 2.8 0 0 0 4.6 0M6 6.4h.01M10 6.4h.01M12.5 1.5v4M10.5 3.5h4",
				stroke: "currentColor",
				"stroke-width": "1.4",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
			}),
		)

/** A button builder, for the functions below that leave what a press does to the caller. */
export type ButtonBuilder<M> = Html.Element<M, never, Html.Events, HTMLButtonElement, "button">

/**
 * The chips on their own. `chip` gets each chip's button and what pressing it asks (the emoji, and
 * whether to add the reader's reaction or take it back), and binds the press.
 */
export const ReactionChips = <M>(
	h: Html.H<M>,
	options: {
		/** each emoji with its count, who reacted, and whether the reader did */
		readonly reactions: ReadonlyArray<Reaction>
		/** binds each chip's press: gets the button, the emoji, and whether pressing adds the reader's reaction */
		readonly chip: (button: ButtonBuilder<M>, emoji: string, on: boolean) => ButtonBuilder<M>
		/** shows the chips without letting the reader press them */
		readonly disabled?: boolean
	},
) =>
	options.reactions.map((r) => {
		const who = r.names === undefined || r.names.length === 0 ? `${r.count}` : listOf(r.names)
		return options
			.chip(
				h.button.key(r.emoji).attrs({
					type: "button",
					"aria-pressed": `${r.mine}`,
					"aria-label": `${r.emoji} ${r.count}: ${who} reacted${r.mine ? ", including you" : ""}`,
					title: `${who} reacted with ${r.emoji}`,
					disabled: options.disabled === true ? "" : undefined,
					...sx(styles.chip, r.mine && styles.mine),
				}),
				r.emoji,
				!r.mine,
			)
			.children(
				h.span.attrs({ "aria-hidden": "true", ...sx(styles.emoji) }).children(r.emoji),
				compactCount(r.count),
			)
	})

export interface ReactionPickerOptions<M> {
	/** unique on the page: the popover's id */
	readonly id: string
	/** whether the grid shows */
	readonly open: boolean
	/** the browser opened or closed it (its button, Escape, a click outside) */
	readonly onToggle: (open: boolean) => M
	/** the reader picked an emoji: add theirs, or take it back if it's already theirs */
	readonly onPick: (emoji: string, on: boolean) => M
	/** what the reader has already reacted with, shown chosen */
	readonly mine?: ReadonlyArray<string>
}

/** A round button that opens a picker with a search field; picking an emoji asks to add it (or take it back). */
export const ReactionPicker = <M>(h: Html.H<M>, options: ReactionPickerOptions<M>) => [
	PopoverTrigger(h, { target: options.id, style: styles.add })
		.attrs({ "aria-label": "Add a reaction", title: "Add a reaction" })
		.children(AddReactionIcon(h)),
	Popover(h, {
		id: options.id,
		open: options.open,
		onToggle: options.onToggle,
		label: "Pick a reaction",
		placement: "top-start",
		style: styles.popover,
		// a search field, the categories and the grid, keeping their own search; drawn only while
		// open, as it is hundreds of buttons and every message has one
		children: options.open
			? [
					EmojiPicker(h, {
						key: `picker-${options.id}`,
						props: options.mine === undefined ? {} : { mine: options.mine },
						onEmit: { Picked: ({ emoji, on }) => options.onPick(emoji, on) },
					}),
				]
			: [],
	}),
]

export interface ReactionsOptions<M> {
	/** each emoji with its count, who reacted, and whether the reader did */
	readonly reactions: ReadonlyArray<Reaction>
	/** the reader pressed a chip: `on` adds theirs, false takes it back */
	readonly onToggle: (emoji: string, on: boolean) => M
	/** a picker after the chips, to add a new one */
	readonly picker?: Omit<ReactionPickerOptions<M>, "onPick" | "mine">
	/** "react" when the reader may react; read-only chips without it */
	readonly can?: ReadonlyArray<"react">
}

/** The chips under a message, and the picker to add one. */
export const Reactions = <M>(h: Html.H<M>, options: ReactionsOptions<M>) => {
	const canReact = options.can === undefined || options.can.includes("react")
	if (options.reactions.length === 0 && (options.picker === undefined || !canReact)) {
		return null
	}
	return h.div.attrs({ role: "group", "aria-label": "Reactions", ...sx(styles.bar) }).children(
		...ReactionChips(h, {
			reactions: options.reactions,
			disabled: !canReact,
			chip: (button, emoji, on) => button.on("click", options.onToggle(emoji, on)),
		}),
		options.picker !== undefined &&
			canReact &&
			ReactionPicker(h, {
				...options.picker,
				onPick: options.onToggle,
				mine: options.reactions.filter((r) => r.mine).map((r) => r.emoji),
			}),
	)
}
