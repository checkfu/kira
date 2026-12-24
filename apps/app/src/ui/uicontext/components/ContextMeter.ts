import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Button, ButtonLabel } from "./Button.ts"
import { formatTokenCount } from "./domain/Format.ts"
import { iconStroke } from "./IconStroke.ts"
import { labels, localeSource } from "./Locale.ts"
import { contextMeterLabels } from "./locale/en/contextMeter.ts"
import { Popover, PopoverTrigger } from "./Popover.ts"
import { sx } from "./Sx.ts"
import {
	color,
	corner,
	density,
	font,
	leading,
	motion,
	space,
	stroke,
	weight,
} from "./tokens.stylex.ts"

const { t } = labels(contextMeterLabels)

// Context Meter: how much of the model's context window a session fills, as a small ring beside the
// message box that fills as the session grows. Its numbers show on hover, and pressing it opens them
// with what they mean. From CONTEXT_NEAR on it turns amber, and red once it is full. Where nobody says
// how large the window is, it says the tokens alone.
//
//   ContextMeter(h, { props: { used: 74_500, size: 200_000 } })
//
// Given `compact`, its numbers have a button that asks for the conversation to be made shorter.

/** From this share on, the oldest of a session is about to go. */
const CONTEXT_NEAR = 0.8

const styles = stylex.create({
	trigger: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		gap: space.xs,
		height: density.control,
		minWidth: density.control,
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		fontVariantNumeric: "tabular-nums",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	near: { color: color.caution },
	full: { color: color.danger },
	ring: { flexShrink: 0, transform: "rotate(-90deg)" },
	track: { stroke: color.line },
	arc: {
		stroke: "currentColor",
		transitionProperty: "stroke-dasharray",
		transitionDuration: motion.slow,
		transitionTimingFunction: motion.easeOut,
	},
	// beside its ring, and never past the window's end: a phone's is narrower than the ring's place and it
	popover: { insetInlineStart: "max(8px, min(anchor(self-start), 100vw - 18rem - 16px))" },
	panel: {
		boxSizing: "border-box",
		width: "min(18rem, calc(100vw - 16px))",
		display: "grid",
		gap: space.md,
		padding: space.lg,
	},
	head: {
		display: "flex",
		alignItems: "baseline",
		justifyContent: "space-between",
		gap: space.md,
	},
	title: { margin: 0, fontSize: font.sm, fontWeight: weight.semibold },
	total: {
		color: color.muted,
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
	},
	note: { margin: 0, color: color.muted, fontSize: font.xs, lineHeight: leading.body },
})

const RING = 14
const RADIUS = 5.5
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/** "38%": whole percents, but never 0% for a session that has started, nor 100% before it is full. */
const percentText = (share: number) => {
	const percent = share * 100
	if (percent > 0 && percent < 1) {
		return "1%"
	}
	return percent > 99 && percent < 100 ? "99%" : `${Math.round(percent)}%`
}

const ContextMeterMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the browser opened or closed its numbers */
	Toggled: { open: Schema.Boolean },
	ClickedCompact: {},
})
const ContextMeterEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the conversation is to be made shorter */
	RequestedCompact: {},
})

export const ContextMeter = /* @__PURE__ */ Html.component({
	name: "ContextMeter",
	props: Schema.Struct({
		/** tokens in the context now */
		used: Schema.Int,
		/** tokens the model's window takes; null where that is not known */
		size: Schema.NullOr(Schema.Int),
		/** whether it can be asked for a shorter conversation: now, not while the agent works, or it is under way */
		compact: Schema.optional(Schema.Literals(["ready", "waits", "compacting"])),
	}),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: ContextMeterMessage,
	events: ContextMeterEvents,
	reads: { locale: localeSource },
	restore: () => ({ open: false }),
}).make({
	init: () => ({ open: false }),
	update: {
		Toggled: ($, { open }) => $.evolve({ open }),
		ClickedCompact: ($) =>
			$.props.compact === "ready" ? $.emit(ContextMeterEvents.RequestedCompact()) : $.model,
	},
	view: (h, model) => {
		const { size } = h.props
		const used = formatTokenCount(h.props.used)
		const share = size === null || size <= 0 ? null : Math.min(1, h.props.used / size)
		const percent = share === null ? null : percentText(share)
		const said =
			size === null || percent === null
				? t(h, "contextMeter.usedUnknown", { used })
				: t(h, "contextMeter.usedPercent", { percent, used, size: formatTokenCount(size) })
		const id = h.id("context")
		return h.div.children(
			PopoverTrigger(h, {
				target: id,
				style: [
					styles.trigger,
					...(share !== null && share >= CONTEXT_NEAR ? [styles.near] : []),
					...(share === 1 ? [styles.full] : []),
				],
			})
				.attrs({ "aria-label": said, title: said, "aria-expanded": model.open ? "true" : "false" })
				.children(
					share !== null &&
						h.svg
							.attrs({
								width: String(RING),
								height: String(RING),
								viewBox: `0 0 ${RING} ${RING}`,
								fill: "none",
								"aria-hidden": "true",
								...sx(styles.ring),
							})
							.children(
								h.circle.attrs({
									cx: "7",
									cy: "7",
									r: String(RADIUS),
									"stroke-width": "2",
									...sx(iconStroke.w200, styles.track),
								}),
								h.circle.attrs({
									cx: "7",
									cy: "7",
									r: String(RADIUS),
									"stroke-width": "2",
									"stroke-linecap": share > 0 ? "round" : "butt",
									"stroke-dasharray": `${(share * CIRCUMFERENCE).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`,
									...sx(iconStroke.w200, styles.arc),
								}),
							),
					h.span.attrs({ "aria-hidden": "true" }).children(percent ?? used),
				),
			Popover(h, {
				id,
				open: model.open,
				onToggle: (open) => ContextMeterMessage.Toggled({ open }),
				placement: "top-start",
				label: t(h, "contextMeter.contextWindow"),
				style: styles.popover,
				children: [
					h.div.attrs(sx(styles.panel)).children(
						h.div
							.attrs(sx(styles.head))
							.children(
								h.p.attrs(sx(styles.title)).children(t(h, "contextMeter.contextWindow")),
								h.span
									.attrs(sx(styles.total))
									.children(
										size === null
											? t(h, "contextMeter.used", { used })
											: t(h, "contextMeter.usedOf", { used, size: formatTokenCount(size) }),
									),
							),
						h.p
							.attrs(sx(styles.note))
							.children(
								share === 1
									? t(h, "contextMeter.full")
									: share !== null && share >= CONTEXT_NEAR
										? t(h, "contextMeter.near")
										: t(h, "contextMeter.note"),
							),
						h.props.compact !== undefined &&
							Button(h, { size: "sm" })
								.disabled(h.props.compact !== "ready")
								.on("click", ContextMeterMessage.ClickedCompact())
								.children(
									ButtonLabel(
										h,
										h.props.compact === "compacting",
										t(h, "contextMeter.compact"),
										t(h, "contextMeter.compacting"),
									),
								),
					),
				],
			}),
		)
	},
})
