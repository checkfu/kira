import type { Html } from "effect/ui/html"
import { RadioGroup as KitRadioGroup } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { formatNumber } from "./domain/Format.ts"
import { touchArea } from "./touch.stylex.ts"
import type { FieldControlAttrs } from "./FormControls.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	motion,
	space,
	stroke,
	weight,
	state,
} from "./tokens.stylex.ts"

// Segmented Control: a compact row of two to eight mutually exclusive choices, such as List and
// Board, or Day, Week and Month, with a raised indicator that slides to the picked one. It is a
// radio group: one Tab stop, the arrow keys move and pick, and screen readers hear "radio, 2 of 3".
// The caller owns the value: pass `value`, store what `onChange` asks for.
//
//   SegmentedControl(h, { label: "View", value: model.view, options: [{ value: "list", label: "List" },
//     { value: "board", label: "Board" }], onChange: (value) => Msg.PickedView({ value }) })
//
// The segments share the width equally, so the indicator's place and size come from the picked
// segment's index alone: no measuring, no inline styles, and it slides even before scripts run.

export interface Segment {
	readonly value: string
	readonly label: string
	/** a short glyph before the label, such as "☰"; hidden from screen readers */
	readonly icon?: string
	/** How many it holds, after the label: "In progress 3". None shows for 0. */
	readonly count?: number
	readonly disabled?: boolean
	/** What pointing at it says, when its label alone would not: "As big as its content". */
	readonly title?: string
}

const styles = stylex.create({
	root: {
		boxSizing: "border-box",
		position: "relative",
		display: "inline-grid",
		gridAutoFlow: "column",
		gridAutoColumns: "minmax(0, 1fr)",
		alignItems: "stretch",
		padding: space.xxs,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
		backgroundColor: color.raised,
		isolation: "isolate",
		maxInlineSize: "100%",
		// in a toolbar's row, keep the labels: the equal columns would otherwise give way to "C…"
		flexShrink: 0,
	},
	full: { display: "grid", inlineSize: "100%", flexShrink: 1 },
	md: { height: density.control },
	// a sidebar column's: as tall as its rows plus the track, and in the rows' own text size
	lg: { height: `calc(${density.control} + 4px)` },
	sm: {
		height: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
	},
	indicator: {
		position: "absolute",
		zIndex: -1,
		insetBlock: 2,
		insetInlineStart: 2,
		boxSizing: "border-box",
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		borderRadius: `calc(${corner.control} - 2px)`,
		backgroundColor: color.panel,
		boxShadow: elevation.control,
		// slides to the picked segment; with reduced motion, or when arrow keys pick (a focus-visible
		// segment), it's just there
		transitionProperty: "translate",
		transitionDuration: { default: motion.move, ":has(~ :focus-visible)": "0s" },
		transitionTimingFunction: motion.easeInOut,
		pointerEvents: "none",
	},
	segment: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		gap: space.sm,
		minInlineSize: 0,
		margin: 0,
		paddingInline: space.lg,
		borderWidth: 0,
		borderRadius: `calc(${corner.control} - 2px)`,
		backgroundColor: "transparent",
		color: {
			default: color.muted,
			":hover:not(:disabled, [data-readonly])": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": color.fg,
			},
			":is([data-checked])": color.fg,
		},
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: weight.medium,
		lineHeight: 1,
		whiteSpace: "nowrap",
		cursor: { default: "pointer", ":disabled": "not-allowed", ":is([data-readonly])": "default" },
		opacity: { default: 1, ":disabled": state.disabled },
		transitionProperty: "color, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
		transform: {
			default: null,
			":active:not(:disabled, [data-readonly])": `scale(${motion.press})`,
		},
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		// on a touch screen a segment takes taps out to the control's edge, past the inset and border
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": { content: touchArea.content, position: "absolute", insetInline: 0, insetBlock: -3 },
	},
	segmentSm: { paddingInline: space.md, fontSize: font.xs },
	segmentLg: { fontSize: font.base },
	// its width is shared out, not its label's: the room is for the word
	segmentShared: { paddingInline: space.xs },
	text: { overflow: "hidden", textOverflow: "ellipsis" },
	icon: { flexShrink: 0, fontSize: font.sm, lineHeight: 1 },
	count: { flexShrink: 0, color: color.muted, fontVariantNumeric: "tabular-nums" },
})

// The indicator's width for each number of segments, and its offset for each place: one segment
// width per place, as `translate` percentages are of the indicator's own width.
const widths = stylex.create({
	1: { width: "calc(100% - 4px)" },
	2: { width: "calc((100% - 4px) / 2)" },
	3: { width: "calc((100% - 4px) / 3)" },
	4: { width: "calc((100% - 4px) / 4)" },
	5: { width: "calc((100% - 4px) / 5)" },
	6: { width: "calc((100% - 4px) / 6)" },
	7: { width: "calc((100% - 4px) / 7)" },
	8: { width: "calc((100% - 4px) / 8)" },
})
const places = stylex.create({
	0: { translate: "0 0" },
	1: { translate: { default: "100% 0", ":dir(rtl)": "-100% 0" } },
	2: { translate: { default: "200% 0", ":dir(rtl)": "-200% 0" } },
	3: { translate: { default: "300% 0", ":dir(rtl)": "-300% 0" } },
	4: { translate: { default: "400% 0", ":dir(rtl)": "-400% 0" } },
	5: { translate: { default: "500% 0", ":dir(rtl)": "-500% 0" } },
	6: { translate: { default: "600% 0", ":dir(rtl)": "-600% 0" } },
	7: { translate: { default: "700% 0", ":dir(rtl)": "-700% 0" } },
})
const isWidth = (count: number): count is keyof typeof widths => count in widths
const isPlace = (place: number): place is keyof typeof places => place in places

/** The most segments a control lays out. */
export const MAX_SEGMENTS = 8

/** Where the indicator sits: the picked segment's place, or nowhere when nothing is picked. */
export const indicatorPlace = (
	segments: ReadonlyArray<{ readonly value: string }>,
	value: string | null,
) => {
	const index = value === null ? -1 : segments.findIndex((segment) => segment.value === value)
	return index < 0 || index >= MAX_SEGMENTS ? undefined : index
}

export interface SegmentedControlOptions<M> {
	/** names the control among others in the same view; needed for more than one */
	readonly key?: string
	/** The picked segment's value, or null for none. The caller keeps it. */
	readonly value: string | null
	/** two to eight segments */
	readonly options: ReadonlyArray<Segment>
	/** what a pick asks for: the value to store and pass back as `value` */
	readonly onChange: (value: string) => M
	/** the accessible name of the group, such as "View"; leave it out inside a FormField */
	readonly label?: string
	/** The control's height and text; `md` by default. `lg` is a sidebar column's: its rows' text size. */
	readonly size?: "sm" | "md" | "lg"
	/** stretch to the container's width */
	readonly fullWidth?: boolean
	/** No segment can be picked. */
	readonly disabled?: boolean
	/** Shows the pick and stays focusable, but no segment can be picked. */
	readonly readOnly?: boolean
	/** the form field: the picked value submits under `name` */
	readonly name?: string
	/** a FormField's attributes (with `group: true`): its label names the control */
	readonly field?: FieldControlAttrs
	/** StyleX styles applied after the control’s own. */
	readonly style?: Style
}

export const SegmentedControl = <M>(h: Html.H<M>, options: SegmentedControlOptions<M>) => {
	const segments = options.options.slice(0, MAX_SEGMENTS)
	const count = Math.max(1, segments.length)
	const place = indicatorPlace(segments, options.value)
	const size = options.size ?? "md"
	return KitRadioGroup(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: {
			value: options.value,
			items: segments.map((segment) => ({
				value: segment.value,
				disabled: segment.disabled === true,
			})),
			disabled: options.disabled === true,
			readOnly: options.readOnly === true,
			...(options.name === undefined ? {} : { name: options.name }),
		},
		onEmit: { Picked: ({ value }) => options.onChange(value) },
		view: (radioGroup) =>
			radioGroup
				.root(h.div)
				.attrs({
					id: options.field?.id,
					"aria-label": options.label,
					"aria-labelledby": options.field?.["aria-labelledby"],
					"aria-describedby": options.field?.["aria-describedby"],
					"aria-orientation": "horizontal",
					...sx(styles.root, styles[size], options.fullWidth && styles.full, options.style),
				})
				.children(
					place !== undefined &&
						h.span.key("indicator").attrs({
							"aria-hidden": "true",
							...sx(
								styles.indicator,
								isWidth(count) && widths[count],
								isPlace(place) && places[place],
							),
						}),
					...segments.map((segment) =>
						radioGroup
							.radio({ element: h.button, value: segment.value })
							.attrs({
								title: segment.title ?? segment.label,
								...sx(
									styles.segment,
									size === "sm" && styles.segmentSm,
									size === "lg" && styles.segmentLg,
									size === "sm" && options.fullWidth === true && styles.segmentShared,
								),
							})
							.children(
								segment.icon !== undefined &&
									h.span
										.attrs({ "aria-hidden": "true", ...sx(styles.icon) })
										.children(segment.icon),
								h.span.attrs(sx(styles.text)).children(segment.label),
								segment.count !== undefined &&
									segment.count > 0 &&
									h.span.attrs(sx(styles.count)).children(formatNumber(segment.count)),
							),
					),
				),
	})
}
