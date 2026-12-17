import * as stylex from "@stylexjs/stylex"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { StyleXStyles } from "@stylexjs/stylex"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import {
	color,
	corner,
	elevation,
	font,
	space,
	stroke,
	tracking,
	weight,
} from "./ui/uicontext/components/tokens.stylex.ts"

// An automation drawn as the kit's flow diagram draws a workflow: a dotted board, what starts it
// as the first card, each step a card under it, a line from each to the next. The same look on
// its page, where it is read, and in its builder, where it is written: one place says it.

const NARROW = "@container (max-width: 559px)"

export const flow = stylex.create({
	/** the dotted surface the cards sit on */
	board: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		margin: 0,
		paddingBlock: { default: space.xl, [NARROW]: space.lg },
		paddingInline: { default: space.xl, [NARROW]: space.sm },
		borderRadius: corner.card,
		backgroundColor: color.app,
		backgroundImage: `radial-gradient(${color.line} 1px, transparent 1px)`,
		backgroundSize: "16px 16px",
		containerType: "inline-size",
		listStyle: "none",
	},
	/** a column of cards: the steps' own list, laid out as the board is */
	list: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		alignSelf: "stretch",
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	/** one card: what starts it, or one step */
	card: {
		position: "relative",
		boxSizing: "border-box",
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		// as wide as a reading column takes: the board around it is not left empty
		width: "min(100%, 600px)",
		paddingBlock: space.md,
		paddingInline: { default: space.lg, [NARROW]: space.md },
		borderRadius: corner.card,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.overlay,
		boxShadow: elevation.card,
		listStyle: "none",
	},
	/** a step that can't run as it is: a warm edge, seen at a glance */
	cardProblem: { borderInlineStartWidth: 3, borderInlineStartColor: color.danger },
	/** the card's head: its tile, what kind it is over what it does, and its own actions */
	head: {
		display: "grid",
		gridTemplateColumns: "auto minmax(0, 1fr) auto",
		alignItems: "center",
		columnGap: space.md,
		minWidth: 0,
	},
	/** the square that says, by its icon, what kind of thing the card is */
	tile: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 32,
		height: 32,
		borderRadius: corner.control,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.raised,
		color: color.muted,
	},
	tileStart: { backgroundColor: color.fg, borderColor: color.fg, color: color.panel },
	words: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 },
	/** "1. Trigger", "2. Bot": small, over the title */
	kind: { margin: 0, fontSize: font.xs, fontWeight: weight.medium, color: color.muted },
	title: {
		margin: 0,
		fontSize: font.base,
		fontWeight: weight.semibold,
		letterSpacing: tracking.title,
		color: color.fg,
		overflowWrap: "anywhere",
	},
	/** what it does, in a plain sentence, under the head */
	sentence: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	/** the line from one card down to the next */
	line: {
		flexShrink: 0,
		width: 1,
		height: 28,
		backgroundColor: color.lineStrong,
		listStyle: "none",
	},
	/** the line with a "+" on it to add a step there: as tall as its button needs */
	joint: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		// as wide as the board: a card of few words is as wide as the others. SEEN: a step with no
		// name drew narrow beside the full-width card above it
		alignSelf: "stretch",
		listStyle: "none",
	},
	/** what a step is given when it runs, inside its sentence: a value, not words */
	filled: {
		paddingInline: 4,
		borderRadius: 4,
		backgroundColor: color.panel,
		boxShadow: `inset 0 0 0 1px ${color.line}`,
		color: color.fg,
		whiteSpace: "nowrap",
	},
	short: { height: 12 },
})

/** What a kind of step is drawn as. */
const STEP_ICONS = new Map<string, FrameIconName>([
	["agent", "bot"],
	["chat", "chat"],
	["tool", "plug"],
	["web", "globe"],
	["code", "terminal"],
	["if", "branch"],
	["decide", "branch"],
	["transform", "sliders"],
	["filter", "branch"],
	["loop", "flow"],
	["wait", "clock"],
	["approve", "check"],
	["sub", "flow"],
	["parallel", "grid4"],
	["end", "flag"],
])

/** What a kind of start is drawn as. */
const TRIGGER_ICONS = new Map<string, FrameIconName>([
	["manual", "person"],
	["schedule", "calendar"],
	["event", "pulse"],
	["date", "clock"],
	["webhook", "link"],
	["email", "mail"],
	["queue", "inbox"],
])

/** A step's icon by its kind; a kind this does not know is drawn as a step of the flow. */
export const stepIcon = (kind: string): FrameIconName => STEP_ICONS.get(kind) ?? "flow"

/** A tile in its family's colour: soft behind, the colour itself on the icon and edge. */
const tinted = (hue: string) => ({
	color: hue,
	backgroundColor: `color-mix(in srgb, ${hue} 10%, ${color.panel})`,
	borderColor: `color-mix(in srgb, ${hue} 28%, transparent)`,
})

const tints = stylex.create({
	bot: tinted(color.agent),
	reach: tinted(color.info),
	code: tinted(color.done),
	logic: tinted(color.caution),
	wait: tinted(color.warning),
	approve: tinted(color.success),
})

/**
 * Each kind's family, by its colour: a bot's step is the bots' violet, what reaches outside Kira blue, code indigo, what decides
 * the way amber, a wait orange, an approval green. SEEN by the owner: every tile was the same grey,
 * so a run of steps read as one
 */
const STEP_TINTS = new Map<string, keyof typeof tints>([
	["agent", "bot"],
	["tool", "reach"],
	["web", "reach"],
	["code", "code"],
	["if", "logic"],
	["decide", "logic"],
	["loop", "logic"],
	["parallel", "logic"],
	["sub", "logic"],
	["transform", "logic"],
	["filter", "logic"],
	["wait", "wait"],
	["approve", "approve"],
])

/** A step kind's tile colour, or none for a kind drawn plain. */
export const stepTint = (kind: string): StyleXStyles | null => {
	const family = STEP_TINTS.get(kind)
	return family === undefined ? null : tints[family]
}

/** A start's icon by its kind. */
export const triggerIcon = (kind: string): FrameIconName => TRIGGER_ICONS.get(kind) ?? "pulse"

/** The tile at a card's start. `start` marks what starts it: filled, so the top reads first. */
const FlowTile = <M>(
	h: Html.H<M>,
	icon: FrameIconName,
	start = false,
	tint: StyleXStyles | null = null,
): View.Content<M> =>
	h.span
		.attrs({ "aria-hidden": "true", ...sx(flow.tile, tint, start && flow.tileStart) })
		.children(FrameIcon(h, icon, 16))

/** A card's head: its tile, its kind over its title, and what may be done to it at the end. */
export const FlowHead = <M>(
	h: Html.H<M>,
	options: {
		readonly icon: FrameIconName
		/** in the tile's place: whose step it is, as a bot's face */
		readonly face?: View.Content<M> | undefined
		readonly start?: boolean
		/** its family's colour, from `stepTint` */
		readonly tint?: StyleXStyles | null | undefined
		/** what kind it is, in parts said in order with a dot between: "Step 2", "Bot" */
		readonly kind: string | ReadonlyArray<string>
		readonly title: View.Content<M>
		readonly end?: View.Content<M> | false | undefined
	},
): View.Content<M> =>
	h.div.attrs(sx(flow.head)).children(
		options.face ?? FlowTile(h, options.icon, options.start === true, options.tint ?? null),
		h.div.attrs(sx(flow.words)).children(
			h.span.attrs(sx(flow.kind)).children(
				// each part its own words, so "Bot" reads as itself; every child keyed
				(typeof options.kind === "string" ? [options.kind] : options.kind).flatMap((part, at) => [
					...(at === 0
						? []
						: [h.span.key(`dot-${at}`).attrs({ "aria-hidden": "true" }).children(" · ")]),
					h.span.key(`part-${at}`).children(part),
				]),
			),
			options.title,
		),
		options.end === undefined || options.end === false ? h.span() : options.end,
	)
