import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { labelCell } from "./Truncated.ts"
import { tint } from "./tints.stylex.ts"
import { color, corner, font, leading, space, stroke, tracking, weight } from "./tokens.stylex.ts"
import type { Tone } from "./variants.ts"

// Badge: a short label that marks something: "Beta", "3 new", "Admin", "Overdue". It isn't
// interactive and says nothing to screen readers beyond its text, so the text has to carry the
// meaning on its own; the color only adds to it. For the state of a run or a job, with a colored dot,
// the kit's StatusBadge is the closer fit.
//
//   Badge(h).children("Beta")
//   Badge(h, { tone: "success", emphasis: "solid" }).children("Paid")
//   Badge(h, { tone: "danger", dot: true }).children("Overdue")

const styles = stylex.create({
	base: {
		boxSizing: "border-box",
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		maxWidth: "100%",
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: "transparent",
		borderRadius: corner.tag,
		fontFamily: "inherit",
		fontWeight: weight.medium,
		lineHeight: leading.solid,
		letterSpacing: tracking.label,
		whiteSpace: "nowrap",
		overflow: "hidden",
		textOverflow: "ellipsis",
		fontVariantNumeric: "tabular-nums",
		verticalAlign: "middle",
	},
	md: { height: 22, paddingInline: space.sm, fontSize: font.xs },
	sm: {
		height: 18,
		paddingInline: 5,
		fontSize: font.xs,
		borderRadius: `calc(${corner.tag} - 2px)`,
	},
	pill: { borderRadius: corner.pill },
	dot: {
		width: 6,
		height: 6,
		flexShrink: 0,
		borderRadius: corner.pill,
		backgroundColor: "currentColor",
	},
})

// Soft: the tone's text on a faint wash of it. Outline: a hairline in the tone. Solid: filled.
const soft = stylex.create({
	neutral: { backgroundColor: color.selected, color: color.fg, borderColor: color.line },
	accent: {
		backgroundColor: `color-mix(in srgb, ${color.accent} 10%, ${color.panel})`,
		color: color.accent,
	},
	danger: {
		backgroundColor: `color-mix(in srgb, ${color.danger} 10%, ${color.panel})`,
		color: color.danger,
	},
	warning: {
		backgroundColor: `color-mix(in srgb, ${color.warning} 10%, ${color.panel})`,
		color: color.warning,
	},
	success: {
		backgroundColor: `color-mix(in srgb, ${color.success} 10%, ${color.panel})`,
		color: color.success,
	},
	info: {
		backgroundColor: `color-mix(in srgb, ${color.info} 10%, ${color.panel})`,
		color: color.info,
	},
})
const outline = stylex.create({
	neutral: { borderColor: color.lineStrong, color: color.muted },
	accent: { borderColor: tint.accentEdge, color: color.accent },
	danger: { borderColor: tint.dangerEdge, color: color.danger },
	warning: { borderColor: tint.warningEdge, color: color.warning },
	success: { borderColor: tint.successEdge, color: color.success },
	info: { borderColor: tint.infoEdge, color: color.info },
})
const solid = stylex.create({
	neutral: { backgroundColor: color.fg, color: color.panel },
	accent: { backgroundColor: color.accent, color: color.accentFg },
	danger: { backgroundColor: color.danger, color: color.accentFg },
	warning: { backgroundColor: color.warning, color: color.accentFg },
	success: { backgroundColor: color.success, color: color.accentFg },
	info: { backgroundColor: color.info, color: color.accentFg },
})
export type BadgeEmphasis = "soft" | "outline" | "solid"

const toneStyle = (emphasis: BadgeEmphasis, tone: Tone) =>
	emphasis === "solid" ? solid[tone] : emphasis === "outline" ? outline[tone] : soft[tone]

export interface BadgeOptions {
	/** what it means; neutral by default */
	readonly tone?: Tone
	/** soft (a faint wash, the default), outline (a hairline) or solid (filled, for counts that must stand out) */
	readonly emphasis?: BadgeEmphasis
	/** The text size and padding; `md` by default. */
	readonly size?: "sm" | "md"
	/** fully rounded, for counts */
	readonly pill?: boolean
	/** a small dot before the text in the tone's color */
	readonly dot?: boolean
	/** StyleX styles applied after the badge’s own. */
	readonly style?: Style
}

/** The StyleX styles of a badge, for an element that must look like one (a link in a table cell). */
export const badgeStyle = (options: BadgeOptions = {}): ReadonlyArray<Style> => [
	styles.base,
	styles[options.size ?? "md"],
	toneStyle(options.emphasis ?? "soft", options.tone ?? "neutral"),
	options.pill && styles.pill,
	options.style,
]

/** A badge: a `<span>` the caller fills with `.children(...)`. */
export const Badge = <M>(h: Html.H<M>, options: BadgeOptions = {}) =>
	labelCell(h.span.attrs(sx(...badgeStyle(options)))).children(
		options.dot === true && h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot) }),
	)
