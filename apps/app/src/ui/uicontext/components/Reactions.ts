import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema, Stream } from "effect"
import { Popover, PopoverTrigger } from "./Popover.ts"
import { sx } from "./Sx.ts"
import { color, font, motion, space, corner, elevation } from "./tokens.stylex.ts"

// Reactions: the small emoji answers under a message ("👍 3"), and a picker to add one. A chip shows
// the emoji and how many reacted; the reader's own reaction is tinted and pressed, and pressing a
// chip asks to add or take back theirs. The app owns the counts: chips and the picker only report
// what was asked, `onToggle(emoji, on)`.
//
//   Reactions(h, { reactions: message.reactions, onToggle: (emoji, on) => Msg.Reacted({ emoji, on }),
//     picker: { id: `react-${message.id}`, open, onToggle: (open) => Msg.ToggledPicker({ open }) } })

export const Reaction = Schema.Struct({
	emoji: Schema.String,
	count: Schema.Number,
	/** the reader reacted with this one */
	mine: Schema.Boolean,
	/** who reacted, for the chip's tooltip: "Ada, Ben and Scout" */
	names: Schema.optional(Schema.Array(Schema.String)),
})
export type Reaction = typeof Reaction.Type

/** The picker's choices: a short, calm set that covers what a team says with a reaction. */
export const REACTION_CHOICES = [
	"👍",
	"❤️",
	"🎉",
	"👀",
	"✅",
	"🙏",
	"😄",
	"🚀",
	"🔥",
	"💯",
	"🤔",
	"👎",
] as const

/** The reactions after the reader toggles `emoji`: the pure update an app applies optimistically. */
export const toggleReaction = (
	reactions: ReadonlyArray<Reaction>,
	emoji: string,
	on: boolean,
	me?: string,
): ReadonlyArray<Reaction> => {
	const found = reactions.find((r) => r.emoji === emoji)
	if (found === undefined) {
		return on
			? [
					...reactions,
					{ emoji, count: 1, mine: true, ...(me === undefined ? {} : { names: [me] }) },
				]
			: reactions
	}
	if (found.mine === on) {
		return reactions
	}
	return reactions
		.map((r) =>
			r.emoji !== emoji
				? r
				: {
						...r,
						mine: on,
						count: r.count + (on ? 1 : -1),
						...(r.names === undefined || me === undefined
							? {}
							: { names: on ? [...r.names, me] : r.names.filter((n) => n !== me) }),
					},
		)
		.filter((r) => r.count > 0)
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })
/** A chip's count, short enough for a chip: 1.2K past a thousand. The label keeps the exact number. */
export const compactCount = (n: number) => (n < 1000 ? String(n) : compact.format(n))

const listOf = (names: ReadonlyArray<string>) =>
	names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`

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
	grid: {
		display: "grid",
		gridTemplateColumns: {
			default: "repeat(6, 36px)",
			"@media (pointer: coarse)": "repeat(6, 44px)",
		},
		gap: 2,
		padding: space.xs,
	},
	choice: {
		display: "grid",
		placeItems: "center",
		width: { default: 36, "@media (pointer: coarse)": 44 },
		height: { default: 36, "@media (pointer: coarse)": 44 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": color.hover,
			":focus-visible": color.hover,
		},
		fontSize: 20,
		cursor: "pointer",
		transitionProperty: "transform, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
		// grows under a mouse, never on a tap; sinks when pressed
		transform: {
			default: "none",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "scale(1.12)" },
			":active": `scale(${motion.press})`,
		},
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	chosen: { backgroundColor: color.selected },
	popover: { minWidth: 0, padding: space.xs },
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

/** The style of the round "add a reaction" button, for a caller that draws its own trigger. */
export const addReactionStyle = styles.add
/** The style of the picker's popover surface. */
export const reactionPopoverStyle = styles.popover
/** The row the chips sit in, for a caller that lays out its own. */
export const reactionBarStyle = styles.bar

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

/**
 * The grid's keyboard, as a grid of buttons should have it: one Tab stop, arrows move between the
 * emoji (Up and Down by a row, following the columns the layout draws), Home and End go to the first
 * and last, and Enter or Space picks. When the popover around it opens, the reader's own reaction,
 * or else the first emoji, takes focus. Focus is DOM state, so this lives in a mount, not a Model.
 */
const RoveReactionGrid = Mount.makeStream("Reactions.RoveGrid", { args: {} }, (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const buttons = () => [...node.querySelectorAll<HTMLButtonElement>("button")]
				const columns = () =>
					getComputedStyle(node)
						.gridTemplateColumns.split(" ")
						.filter((c) => c !== "").length || 1
				const settle = (current: HTMLButtonElement | undefined) => {
					for (const b of buttons()) {
						b.tabIndex = b === current ? 0 : -1
					}
				}
				const start = () =>
					buttons().find((b) => b.getAttribute("aria-pressed") === "true") ?? buttons()[0]
				settle(start())
				const keydown = (event: KeyboardEvent) => {
					const all = buttons()
					const at = all.indexOf(document.activeElement as HTMLButtonElement)
					if (at < 0) {
						return
					}
					const step: Record<string, number> = {
						ArrowRight: 1,
						ArrowLeft: -1,
						ArrowDown: columns(),
						ArrowUp: -columns(),
					}
					const next =
						event.key === "Home"
							? 0
							: event.key === "End"
								? all.length - 1
								: step[event.key] === undefined
									? -1
									: at + step[event.key]!
					if (next === -1 && event.key !== "Home") {
						return
					}
					event.preventDefault()
					const target = all[Math.min(Math.max(next, 0), all.length - 1)]
					settle(target)
					target?.focus()
				}
				const focusin = (event: FocusEvent) => settle(event.target as HTMLButtonElement)
				const popover = node.closest<HTMLElement>("[popover]")
				const toggle = (event: Event) => {
					if ((event as ToggleEvent).newState !== "open") {
						return
					}
					const first = start()
					settle(first)
					first?.focus()
				}
				node.addEventListener("keydown", keydown)
				node.addEventListener("focusin", focusin)
				popover?.addEventListener("toggle", toggle)
				return { keydown, focusin, toggle, popover }
			}),
			({ keydown, focusin, toggle, popover }) =>
				Effect.sync(() => {
					node.removeEventListener("keydown", keydown)
					node.removeEventListener("focusin", focusin)
					popover?.removeEventListener("toggle", toggle)
				}),
		),
	),
)

/** The picker's grid of emoji. `choice` binds each button: the emoji, and whether it adds or takes back. */
export const ReactionGrid = <M>(
	h: Html.H<M>,
	options: {
		/** what the reader has already reacted with, shown chosen */
		readonly mine?: ReadonlyArray<string>
		/** the emoji to offer; a common set by default */
		readonly choices?: ReadonlyArray<string>
		/** binds each emoji's press: gets the button, the emoji, and whether pressing adds it */
		readonly choice: (button: ButtonBuilder<M>, emoji: string, on: boolean) => ButtonBuilder<M>
	},
) => {
	const mine = new Set(options.mine ?? [])
	return h.div
		.attrs({ role: "group", "aria-label": "Pick a reaction", ...sx(styles.grid) })
		.onMount(RoveReactionGrid({}))
		.children(
			...(options.choices ?? REACTION_CHOICES).map((emoji) =>
				options
					.choice(
						h.button.key(emoji).attrs({
							type: "button",
							"aria-label": `React with ${emoji}`,
							"aria-pressed": `${mine.has(emoji)}`,
							...sx(styles.choice, mine.has(emoji) && styles.chosen),
						}),
						emoji,
						!mine.has(emoji),
					)
					.children(emoji),
			),
		)
}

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
	/** the emoji to offer; a common set by default */
	readonly choices?: ReadonlyArray<string>
}

/** A round button that opens a grid of emoji; picking one asks to add it (or take it back). */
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
		children: [
			ReactionGrid(h, {
				...(options.mine === undefined ? {} : { mine: options.mine }),
				...(options.choices === undefined ? {} : { choices: options.choices }),
				choice: (button, emoji, on) => button.on("click", options.onPick(emoji, on)),
			}),
		],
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
