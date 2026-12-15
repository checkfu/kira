import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx, visuallyHidden } from "./Sx.ts"
import { color, corner, font, leading, space, stroke, weight } from "./tokens.stylex.ts"
import type { Tone } from "./variants.ts"

// A status as a hairline pill with a colored dot, and text only screen readers hear.

const styles = stylex.create({
	badge: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		height: 20,
		paddingInline: space.sm,
		borderRadius: corner.pill,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		fontSize: font.xs,
		fontWeight: weight.medium,
		whiteSpace: "nowrap",
		lineHeight: leading.solid,
		fontVariantNumeric: "tabular-nums",
	},
	dot: { width: 6, height: 6, borderRadius: corner.pill, flexShrink: 0 },
})

// Pills stay neutral; the tone shows in the dot.
const tint = stylex.create({
	neutral: { color: color.muted },
	accent: { color: color.fg },
	danger: { color: color.fg },
	warning: { color: color.fg },
	success: { color: color.fg },
	info: { color: color.fg },
})

const dotTone = stylex.create({
	neutral: { backgroundColor: color.muted },
	accent: { backgroundColor: color.accent },
	danger: { backgroundColor: color.danger },
	warning: { backgroundColor: color.warning },
	success: { backgroundColor: color.success },
	info: { backgroundColor: color.info },
})

/** A status as a hairline pill with a colored dot: "Running", "Paused", "Failed". */
export const StatusBadge = <M>(
	h: Html.H<M>,
	options: {
		/** The dot's color, for what the status means. */
		readonly tone: Tone
		/** The status in a word or two. */
		readonly label: string
	},
) =>
	h.span
		.attrs(sx(styles.badge, tint[options.tone]))
		.children(
			h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot, dotTone[options.tone]) }),
			options.label,
		)

/** Text for screen readers only. */
export const VisuallyHidden = <M>(h: Html.H<M>, text: string) =>
	h.span.attrs(sx(visuallyHidden)).children(text)
