import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx, visuallyHidden } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import {
	color,
	corner,
	font,
	leading,
	motion,
	space,
	stroke,
	tracking,
	weight,
	family,
} from "../tokens.stylex.ts"
import type { ChartFormat, StatChange } from "./Data.ts"
import { formatDelta, formatShort, formatValue } from "./Format.ts"
import { Sparkline } from "./Sparkline.ts"
import { labels, localeOf, localeSource } from "../Locale.ts"
import { statLabels } from "../locale/en/stat.ts"

const { t } = labels(statLabels)

// Stat: one number that matters, how it changed, against when, and where it's heading.
//
//   Stat(h, { label: "Monthly recurring revenue", value: 248_120, format: { style: "currency", currency: "USD" },
//     change: { value: 0.084, period: "vs October" }, trend: [...] })
//
// The change's color says whether it's good, not which way it went: latency going down is green.
// Its words say both for screen readers: "Up 8.4% vs October, an improvement".

export type { StatChange }

export interface StatOptions {
	readonly label: string
	/** null: no value yet, shown as "—" */
	readonly value: number | null
	readonly format?: ChartFormat | undefined
	readonly change?: StatChange | undefined
	/** which way is good: up (revenue, the default), down (latency, churn) or neither */
	readonly good?: "up" | "down" | "neither" | undefined
	/** recent values, oldest first, drawn as a sparkline */
	readonly trend?: ReadonlyArray<number | null> | undefined
	/** a link to the full report: the label becomes it */
	readonly href?: string | undefined
	/** shows a placeholder in the value's place */
	readonly loading?: boolean | undefined
	readonly locale?: string | undefined
	readonly style?: Style
}

// a card too narrow for the trend beside the value
const narrow = "@container (max-width: 260px)"

const styles = stylex.create({
	root: {
		containerType: "inline-size",
		inlineSize: "100%",
		boxSizing: "border-box",
		position: "relative",
		display: "grid",
		gap: space.sm,
		minWidth: 0,
		padding: space.xl,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.panel,
		color: color.fg,
		fontFamily: family.sans,
	},
	label: {
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
		fontWeight: weight.medium,
		minWidth: 0,
		overflow: "hidden",
		display: "-webkit-box",
		WebkitLineClamp: 2,
		WebkitBoxOrient: "vertical",
		overflowWrap: "anywhere",
	},
	link: {
		color: "inherit",
		textDecoration: "none",
		outline: "none",
		// the whole card opens the report
		"::after": {
			content: "''",
			position: "absolute",
			inset: 0,
			borderRadius: `calc(${corner.control} + 4px)`,
		},
		":focus-visible::after": {
			outline: `${stroke.focus} solid ${color.focusRing}`,
			outlineOffset: stroke.focusGap,
		},
	},
	// the trend sits beside the value; in a narrow card it moves under it, full width, rather than hiding
	row: {
		display: "flex",
		flexWrap: { default: "nowrap", [narrow]: "wrap" },
		alignItems: "flex-end",
		justifyContent: "space-between",
		columnGap: space.lg,
		rowGap: space.sm,
		minWidth: 0,
	},
	value: {
		margin: 0,
		fontSize: { default: font.xxl, "@container (max-width: 180px)": font.xl },
		fontWeight: weight.semibold,
		letterSpacing: tracking.display,
		lineHeight: leading.title,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
	},
	spark: {
		display: "block",
		flexShrink: 0,
		inlineSize: { default: 80, [narrow]: "100%" },
		marginBottom: space.xxs,
	},
	// the change and its period on one line; in a narrow card, always on two, so a row of cards reads alike
	foot: {
		display: "flex",
		flexDirection: { default: "row", [narrow]: "column" },
		flexWrap: "wrap",
		alignItems: { default: "center", [narrow]: "flex-start" },
		columnGap: space.sm,
		rowGap: space.xxs,
		margin: 0,
		fontSize: font.sm,
		minWidth: 0,
	},
	change: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xxs,
		fontWeight: weight.semibold,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
	},
	good: { color: color.success },
	bad: { color: color.danger },
	flat: { color: color.muted },
	arrow: { inlineSize: 12, blockSize: 12, flexShrink: 0 },
	period: { color: color.muted },
	placeholder: {
		display: "block",
		inlineSize: "60%",
		// the value's own line box, so the card keeps its height when the number replaces it
		fontSize: { default: font.xxl, "@container (max-width: 180px)": font.xl },
		blockSize: "1.1em",
		borderRadius: corner.tag,
		backgroundColor: color.hover,
		transitionProperty: "opacity",
		transitionDuration: motion.slow,
	},
})

const arrowUp = "M6 10V2M2.5 5.5 6 2l3.5 3.5"
const arrowDown = "M6 2v8M2.5 6.5 6 10l3.5-3.5"

/** A key number in a card: its label, value, change against a period, and an optional trend. */
export const Stat = <M>(h: Html.H<M>, options: StatOptions) => {
	const locale = localeOf(h, options.locale)
	const change = options.change
	const good = options.good ?? "up"
	const changeFormat: ChartFormat =
		change?.as === "absolute" ? (options.format ?? { style: "number" }) : { style: "percent" }
	const delta = change === undefined ? "" : formatDelta(change.value, changeFormat, locale)
	// a change too small to show a digit reads as none: "No change", not "↑ +0%"
	const rounded = !/[1-9]/u.test(delta)
	const direction =
		change === undefined || change.value === 0 || rounded
			? "flat"
			: change.value > 0
				? "up"
				: "down"
	const tone =
		direction === "flat" || good === "neither"
			? styles.flat
			: direction === good
				? styles.good
				: styles.bad
	// no change says so in words: "0%" next to the other cards' arrows reads as a number to check
	const changeText = direction === "flat" ? "No change" : delta
	const verdict =
		direction === "flat" || good === "neither"
			? ""
			: direction === good
				? ", an improvement"
				: ", a decline"
	const spoken =
		change === undefined
			? ""
			: direction === "flat"
				? `No change ${change.period}`
				: `${direction === "up" ? "Up" : "Down"} ${formatShort(Math.abs(change.value), changeFormat, locale)} ${change.period}${verdict}`
	const label =
		options.href === undefined
			? options.label
			: h.a.attrs({ href: options.href, ...sx(styles.link) }).children(options.label)
	return h.div.attrs(sx(styles.root, options.style)).children(
		// clamped to two lines in a narrow card; the title holds the whole label
		h.p.attrs({ title: options.label, ...sx(styles.label) }).children(label),
		h.div
			.attrs(sx(styles.row))
			.children(
				options.loading === true
					? h.span.attrs({
							role: "status",
							"aria-label": t(h, "stat.loadingLabel", { label: options.label }),
							...sx(styles.placeholder),
						})
					: h.p
							.attrs({
								title: formatValue(options.value, options.format, locale),
								...sx(styles.value),
							})
							.children(formatShort(options.value, options.format, locale)),
				options.trend !== undefined &&
					options.trend.length > 1 &&
					options.loading !== true &&
					h.span
						.attrs(sx(styles.spark))
						.children(
							Sparkline(h, {
								values: options.trend,
								label: t(h, "stat.labelTrend", { label: options.label }),
								format: options.format,
								width: "fill",
								height: 28,
								area: true,
								locale,
							}),
						),
			),
		change !== undefined &&
			options.loading !== true &&
			h.p
				.attrs(sx(styles.foot))
				.children(
					h.span
						.attrs({ "aria-hidden": "true", ...sx(styles.change, tone) })
						.children(
							direction !== "flat" &&
								h.svg
									.attrs({
										viewBox: "0 0 12 12",
										fill: "none",
										stroke: "currentColor",
										"stroke-width": "1.5",
										"stroke-linecap": "round",
										"stroke-linejoin": "round",
										...sx(styles.arrow),
									})
									.children(h.path.attrs({ d: direction === "up" ? arrowUp : arrowDown })),
							changeText,
						),
					h.span.attrs({ "aria-hidden": "true", ...sx(styles.period) }).children(change.period),
					h.span.attrs(sx(visuallyHidden)).children(spoken),
				),
	)
}
