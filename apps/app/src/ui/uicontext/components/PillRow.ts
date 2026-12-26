import { Effect } from "effect"
import { Component, Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { RadioGroup as KitRadioGroup } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { FrameIcon } from "./AppFrame.ts"
import { formatNumber } from "./domain/Format.ts"
import type { IconName } from "./icons/paths.ts"
import { touchArea } from "./touch.stylex.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { tint } from "./tints.stylex.ts"
import {
	color,
	corner,
	density,
	font,
	motion,
	space,
	stroke,
	weight,
	state,
} from "./tokens.stylex.ts"

// Pill Row: a row of separate round pills, one of which is picked, such as a list's views (All,
// Active, Backlog) or Assigned, Created and Subscribed. Each pill is outlined on its own; the picked
// one is filled. It is not a segmented control: the pills do not share a frame or a width, and
// nothing slides between them. It is a radio group, like the segmented control: one Tab stop, the
// arrow keys move and pick. The caller owns the value.
//
//   PillRow(h, { label: "Views", value: model.tab, options: [{ value: "all", label: "All issues" },
//     { value: "active", label: "Active" }], onChange: (value) => Msg.ChoseTab({ value }) })

export interface Pill {
	readonly value: string
	readonly label: string
	/** How many it holds, after the label. None shows for 0. */
	readonly count?: number
	readonly disabled?: boolean
	/** A mark before the label. */
	readonly icon?: IconName
	/** What pointing at it says, when its label alone would not. */
	readonly title?: string
}

const styles = stylex.create({
	root: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		minInlineSize: 0,
		maxInlineSize: "100%",
	},
	// a row that scrolls sideways cuts off what reaches past it, so on a touch screen it is as tall as
	// the taps its pills take
	scroll: {
		minInlineSize: 0,
		overflowX: "auto",
		scrollbarWidth: "none",
		minBlockSize: { default: null, "@media (pointer: coarse)": density.control },
		// and as wide: the first and last pills' taps reach 22px past them at most, and the row's own
		// edge would cut them. The padding is taken back by a negative margin, so nothing moves
		paddingInline: { default: null, "@media (pointer: coarse)": 22 },
		marginInline: { default: null, "@media (pointer: coarse)": -22 },
		// ... and is let past its place by as much: held to it, a row alone there cut its last pill
		maxInlineSize: { default: "100%", "@media (pointer: coarse)": "calc(100% + 44px)" },
	},
	pill: {
		boxSizing: "border-box",
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		gap: space.sm,
		flexShrink: 0,
		height: 28,
		margin: 0,
		paddingInline: 10,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: {
			default: color.line,
			":hover:not(:disabled)": color.lineStrong,
			":is([data-checked])": color.lineStrong,
		},
		borderRadius: corner.pill,
		backgroundColor: { default: "transparent", ":is([data-checked])": tint.fgSoft },
		color: {
			default: color.muted,
			":hover:not(:disabled)": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": color.fg,
			},
			":is([data-checked])": color.fg,
		},
		fontFamily: "inherit",
		fontSize: font.meta,
		fontWeight: weight.medium,
		lineHeight: 1,
		whiteSpace: "nowrap",
		cursor: { default: "pointer", ":disabled": "not-allowed" },
		opacity: { default: 1, ":disabled": state.disabled },
		transitionProperty: "color, background-color, border-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		// on a touch screen a pill takes taps out past its border, 44px of them each way
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	// a row that fills its place: equal pills, a step taller, as the Display panel's layout is
	fill: { display: "flex", width: "100%" },
	fillPill: { flexGrow: 1, flexBasis: 0, height: 32 },
	// a pill that is a link, drawn as the picked one
	on: { borderColor: color.lineStrong, backgroundColor: tint.fgSoft, color: color.fg },
	// the pill is as tall as its block size says, so its words keep a normal line height: a tighter
	// box cuts the tail of a g or a y where the ellipsis clips
	text: { overflow: "hidden", textOverflow: "ellipsis", lineHeight: "normal" },
	count: { flexShrink: 0, color: color.muted, fontVariantNumeric: "tabular-nums" },
})

/** The pills' look, for a row of links (a page's tabs) that is not a radio group: `on` marks the current page's. */
export const pillStyle = {
	row: styles.root,
	scroll: styles.scroll,
	pill: styles.pill,
	on: styles.on,
	count: styles.count,
} as const

/**
 * Where the row is wider than its place (a phone), it scrolls sideways in its own space: the picked
 * pill is scrolled into view as the row appears, so the page never opens with its own tab hidden.
 */
const ShowPicked = /* @__PURE__ */ Mount.make("PillRow.ShowPicked", {}, (node: HTMLElement) =>
	// once the row is laid out and its picked pill is marked: a moment after it appears
	Effect.sleep("80 millis").pipe(
		Effect.andThen(
			Effect.sync(() => {
				node
					.querySelector<HTMLElement>("[data-checked]")
					?.scrollIntoView({ block: "nearest", inline: "nearest" })
			}),
		),
		Effect.as(Component.noop),
	),
)

export interface PillRowOptions<M> {
	/** names the row among others in the same view; needed for more than one */
	readonly key?: string
	/** The picked pill's value, or null for none. The caller keeps it. */
	readonly value: string | null
	readonly options: ReadonlyArray<Pill>
	/** what a pick asks for: the value to store and pass back as `value` */
	readonly onChange: (value: string) => M
	/** the accessible name of the row, such as "Views" */
	readonly label: string
	/** The pills share the row's width equally, each 32px tall. */
	readonly fill?: boolean
	/** No pill can be picked. */
	readonly disabled?: boolean
	/** StyleX styles applied after the row's own. */
	readonly style?: Style
}

export const PillRow = <M>(h: Html.H<M>, options: PillRowOptions<M>) =>
	KitRadioGroup(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: {
			value: options.value,
			items: options.options.map((pill) => ({
				value: pill.value,
				disabled: pill.disabled === true,
			})),
			disabled: options.disabled === true,
			readOnly: false,
		},
		onEmit: { Picked: ({ value }) => options.onChange(value) },
		view: (radioGroup) =>
			radioGroup
				.root(h.div)
				.attrs({
					"aria-label": options.label,
					"aria-orientation": "horizontal",
					...sx(styles.root, options.fill === true && styles.fill, options.style),
				})
				.onMount(ShowPicked({}))
				.children(
					...options.options.map((pill) =>
						radioGroup
							.radio({ element: h.button, value: pill.value })
							.attrs({
								title: pill.title ?? pill.label,
								...sx(styles.pill, options.fill === true && styles.fillPill),
							})
							.children(
								pill.icon !== undefined && FrameIcon(h, pill.icon, 14),
								h.span.attrs(sx(styles.text)).children(pill.label),
								pill.count !== undefined &&
									pill.count > 0 &&
									h.span.attrs(sx(styles.count)).children(formatNumber(pill.count)),
							),
					),
				),
	})
