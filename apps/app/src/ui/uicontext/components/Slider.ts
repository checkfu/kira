import type { Html } from "effect/ui/html"
import { Slider as KitSlider } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { formatNumber } from "./domain/Format.ts"
import { type Style, sx, visuallyHidden } from "./Sx.ts"
import { touchArea } from "./touch.stylex.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	motion,
	space,
	weight,
	stroke,
	state,
} from "./tokens.stylex.ts"

// Slider: pick a number, or a range, by dragging along a track. The kit's `Slider` owns the pointer,
// the keys and the hidden range inputs; this draws the track, the thumbs, the marks and a bubble with
// the value over the thumb being dragged or focused. The caller owns the value: pass `value`, store
// what `onMove` asks for, and save on `onCommit` when the person lets go.
//
//   Slider(h, { label: "Volume", value: model.volume, onMove: (v) => Msg.MovedVolume({ volume: v }) })
//   Slider(h, { label: "Price", value: [20, 80], min: 0, max: 200, step: 5,
//     format: (n) => `$${n}`, onMove: ([low, high]) => Msg.MovedPrice({ low, high }) })
//
// Keys on a thumb: arrows step, Shift+arrows and Page Up/Down take a large step, Home and End go to the
// ends. A press anywhere on the track moves the nearest thumb there.

const styles = stylex.create({
	root: { display: "grid", gap: space.sm, minInlineSize: 0, inlineSize: "100%" },
	head: {
		display: "flex",
		alignItems: "baseline",
		justifyContent: "space-between",
		gap: space.lg,
		minInlineSize: 0,
	},
	label: {
		minInlineSize: 0,
		overflowWrap: "anywhere",
		fontSize: font.sm,
		fontWeight: weight.medium,
		color: color.fg,
	},
	value: {
		flexShrink: 0,
		fontSize: font.sm,
		color: color.muted,
		fontVariantNumeric: "tabular-nums",
	},
	disabled: { opacity: state.disabled },
	control: {
		position: "relative",
		display: "flex",
		alignItems: "center",
		// the press area is taller than the track, and taller still for a finger
		blockSize: {
			default: `calc(${density.control} - 8px)`,
			"@media (pointer: coarse)": density.control,
		},
		// a vertical swipe still scrolls the page; a sideways one drags
		touchAction: "pan-y",
		cursor: { default: "pointer", ":is([data-disabled])": "not-allowed" },
		userSelect: "none",
	},
	track: {
		position: "relative",
		flexGrow: 1,
		blockSize: 4,
		borderRadius: corner.pill,
		backgroundColor: color.selected,
	},
	// the kit counts positions from the left in both directions (reversing the values in right-to-left
	// text), so the indicator and the thumb are placed from the physical left
	indicator: {
		position: "absolute",
		insetBlock: 0,
		// eslint-disable-next-line no-restricted-syntax -- the kit measures from the left
		left: "var(--slider-indicator-start)",
		inlineSize: "var(--slider-indicator-size)",
		borderRadius: "inherit",
		backgroundColor: color.accent,
	},
	thumb: {
		position: "absolute",
		insetBlockStart: "50%",
		// eslint-disable-next-line no-restricted-syntax -- the kit measures from the left
		left: "var(--slider-thumb-position)",
		boxSizing: "border-box",
		inlineSize: 16,
		blockSize: 16,
		// eslint-disable-next-line no-restricted-syntax -- centers on a position measured from the left
		marginLeft: -8,
		marginBlockStart: `calc(-1 * ${space.md})`,
		borderRadius: corner.pill,
		borderWidth: 2,
		borderStyle: "solid",
		borderColor: color.accent,
		backgroundColor: color.panel,
		boxShadow: elevation.control,
		cursor: {
			default: "grab",
			":is([data-dragging])": "grabbing",
			":is([data-disabled])": "not-allowed",
		},
		// grows a touch while held, so the finger or pointer feels it caught
		transform: { default: "none", ":is([data-dragging])": "scale(1.15)" },
		transitionProperty: "transform, box-shadow",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
		outline: {
			default: "none",
			":has(input:focus-visible)": `${stroke.focus} solid ${color.focusRing}`,
		},
		outlineOffset: stroke.focusGap,
		// a bigger target than the thumb you see
		"::before": {
			content: '""',
			position: "absolute",
			inset: `min(-10px, ${touchArea.reach})`,
			borderRadius: corner.pill,
		},
	},
	// the value over the thumb: shown while it's held, focused from the keyboard, or hovered
	bubble: {
		position: "absolute",
		insetBlockEnd: "calc(100% + 8px)",
		// eslint-disable-next-line no-restricted-syntax -- centered over the thumb, the same either way
		left: "50%",
		paddingBlock: space.xxs,
		paddingInline: space.sm,
		borderRadius: corner.tag,
		backgroundColor: color.fg,
		color: color.app,
		fontSize: font.xs,
		fontWeight: weight.medium,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
		pointerEvents: "none",
		transformOrigin: "bottom center",
		transitionProperty: "opacity, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	// held, or focused from the keyboard; on hover too where there's a pointer to hover with
	bubbleShown: {
		opacity: {
			default: 0,
			":is([data-show] > *, :has(> input:focus-visible) > *)": 1,
			"@media (hover: hover) and (pointer: fine)": {
				default: 0,
				":is([data-show] > *, :has(> input:focus-visible) > *, :hover > *)": 1,
			},
		},
		transform: {
			default: `translateX(-50%) scale(${motion.pop})`,
			":is([data-show] > *, :has(> input:focus-visible) > *)": "translateX(-50%)",
			"@media (hover: hover) and (pointer: fine)": {
				default: `translateX(-50%) scale(${motion.pop})`,
				":is([data-show] > *, :has(> input:focus-visible) > *, :hover > *)": "translateX(-50%)",
			},
		},
	},
	marks: {
		position: "relative",
		blockSize: "1.4em",
		marginInline: 0,
		fontSize: font.xs,
		color: color.muted,
	},
	tick: {
		position: "absolute",
		insetBlockStart: "50%",
		inlineSize: 4,
		blockSize: 4,
		marginInlineStart: `calc(-1 * ${space.xxs})`,
		marginBlockStart: `calc(-1 * ${space.xxs})`,
		borderRadius: corner.pill,
		backgroundColor: color.controlLine,
		pointerEvents: "none",
	},
	tickIn: { backgroundColor: color.accentFg, opacity: 0.7 },
	markLabel: {
		position: "absolute",
		insetBlockStart: 0,
		transform: "translateX(-50%)",
		whiteSpace: "nowrap",
		fontVariantNumeric: "tabular-nums",
	},
	markFirst: { transform: "none" },
	markLast: { transform: { default: "translateX(-100%)", ":dir(rtl)": "translateX(100%)" } },
})

// marks count from the start, as the values run in either direction
const place = stylex.create({ at: (start: string) => ({ insetInlineStart: start }) })

export interface SliderMark {
	readonly value: number
	/** Shown under the track; leave it out for a tick only. */
	readonly label?: string
}

type Range = readonly [number, number]

export interface SliderOptions<M, V extends number | Range> {
	/** Names the slider among others in the same view; needed for more than one. */
	readonly key?: string
	/** What it sets: "Volume", "Price". Shown above the track, and each thumb's name. */
	readonly label: string
	/** Hide the label but keep it as the name, when the slider's meaning is plain from where it sits. */
	readonly hideLabel?: boolean
	/** One number, or `[low, high]` for a range with two thumbs. The caller keeps it. */
	readonly value: V
	/** `0` by default. */
	readonly min?: number
	/** `100` by default. */
	readonly max?: number
	/** What a key press and a drag move by; `1` by default. */
	readonly step?: number
	/** What Shift with an arrow, Page Up and Page Down move by; ten steps by default. */
	readonly largeStep?: number
	/** For a range: the fewest steps between the two thumbs; 0 by default. */
	readonly minStepsBetween?: number
	/** Points along the track, as ticks, with a label under the ones that have one. */
	readonly marks?: ReadonlyArray<SliderMark>
	/** A value as people read it: `(n) => \`${n}%\``, `(n) => \`$${n}\``. A grouped number by default. */
	readonly format?: (value: number) => string
	/** The value beside the label; true by default. */
	readonly showValue?: boolean
	/** The bubble over the thumb: while held or focused, and on hover (`auto`), or `never`; `auto` by default. */
	readonly bubble?: "auto" | "never"
	readonly disabled?: boolean
	/** The form field the value submits under; a range submits two values under it. */
	readonly name?: string
	/** Each value the person moves to, during a drag and per key. Store it and pass it back as `value`. */
	readonly onMove: (value: V) => M
	/** The value once the person lets go or presses a key: save it here, not on every move. */
	readonly onCommit?: (value: V) => M
	/** StyleX styles applied after the slider's own. */
	readonly style?: Style
}

const percent = (value: number, min: number, max: number) =>
	max === min ? 0 : ((value - min) / (max - min)) * 100

export const Slider = <M, V extends number | Range>(h: Html.H<M>, options: SliderOptions<M, V>) => {
	const min = options.min ?? 0
	const max = options.max ?? 100
	const step = options.step ?? 1
	const format = options.format ?? ((n: number) => formatNumber(n))
	const range = Array.isArray(options.value)
	const labelId = h.id("slider-label", options.key ?? "")
	const asValue = (value: number | ReadonlyArray<number>): V =>
		(Array.isArray(value) ? [value[0] ?? min, value[1] ?? max] : value) as V
	return KitSlider(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: {
			value: options.value as number | ReadonlyArray<number>,
			min,
			max,
			step,
			largeStep: options.largeStep ?? step * 10,
			...(options.minStepsBetween === undefined
				? {}
				: { minStepsBetweenValues: options.minStepsBetween }),
			disabled: options.disabled === true,
		},
		onEmit: {
			Moved: ({ value }) => options.onMove(asValue(value)),
			Committed: ({ value }) =>
				options.onCommit === undefined ? undefined : options.onCommit(asValue(value)),
		},
		view: (slider) => {
			const values = slider.values
			const low = values[0] ?? min
			const high = values[values.length - 1] ?? min
			const shown = range ? `${format(low)} – ${format(high)}` : format(low)
			const marks = options.marks ?? []
			const thumb = (index: number) => {
				const value = values[index] ?? min
				const name = range ? `${options.label}, ${index === 0 ? "minimum" : "maximum"}` : undefined
				return slider
					.thumb({
						index,
						element: h.span.key(String(index)).attrs({
							"data-show": slider.dragging && slider.activeThumbIndex === index ? "" : undefined,
							...sx(styles.thumb),
						}),
						input: h.input.attrs({
							name: options.name,
							"aria-label": name,
							"aria-labelledby": name === undefined ? labelId : undefined,
							"aria-valuetext": format(value),
						}),
					})
					.children(
						options.bubble === "never"
							? null
							: h.span
									.attrs({ "aria-hidden": "true", ...sx(styles.bubble, styles.bubbleShown) })
									.children(format(value)),
					)
			}
			// a disabled slider says so to assistive technology, and is exempt from contrast as an inactive control
			return slider
				.root(h.div)
				.attrs({
					"aria-disabled": slider.disabled ? "true" : undefined,
					...sx(styles.root, slider.disabled && styles.disabled, options.style),
				})
				.children(
					h.div
						.attrs(
							sx(
								options.hideLabel === true && options.showValue === false
									? visuallyHidden
									: styles.head,
							),
						)
						.children(
							h.span
								.attrs({
									id: labelId,
									...sx(options.hideLabel === true ? visuallyHidden : styles.label),
								})
								.children(options.label),
							options.showValue === false
								? null
								: slider.value(h.output).attrs(sx(styles.value)).children(shown),
						),
					slider
						.control(h.div)
						.attrs(sx(styles.control))
						.children(
							slider
								.track(h.div)
								.attrs(sx(styles.track))
								.children(
									slider.indicator(h.div).attrs(sx(styles.indicator)),
									marks.map((mark) => {
										const inside = mark.value >= (range ? low : min) && mark.value <= high
										return h.span
											.key(`tick-${mark.value}`)
											.attrs(
												sx(
													styles.tick,
													inside && styles.tickIn,
													place.at(`${percent(mark.value, min, max)}%`),
												),
											)
									}),
									values.map((_, index) => thumb(index)),
								),
						),
					marks.some((mark) => mark.label !== undefined)
						? h.div.attrs({ "aria-hidden": "true", ...sx(styles.marks) }).children(
								marks.map((mark) => {
									const at = percent(mark.value, min, max)
									return mark.label === undefined
										? null
										: h.span
												.key(`label-${mark.value}`)
												.attrs(
													sx(
														styles.markLabel,
														at <= 0 && styles.markFirst,
														at >= 100 && styles.markLast,
														place.at(`${at}%`),
													),
												)
												.children(mark.label)
								}),
							)
						: null,
				)
		},
	})
}
