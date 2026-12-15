import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { tint } from "./tints.stylex.ts"
import { color, corner, stroke } from "./tokens.stylex.ts"

// ColorDot: the small mark that ties a thing to its color: a project, a label, a calendar, a line in a
// legend. The color is the user's or the data's, any CSS color, so it's a dynamic style. A hairline ring
// keeps a pale color visible on a pale surface. It's hidden from screen readers unless it has a
// `label`; the name beside it usually says what it is.
//
//   h.span.children(ColorDot(h, { color: "#7c3aed" }), "Mobile app")
//   ColorDot(h, { color: calendar.color, shape: "square", label: "Work calendar" })
//   ColorDot(h, { color: "#16a34a", shape: "ring" })   // an outline: a calendar that's hidden

const styles = stylex.create({
	dot: {
		display: "inline-block",
		flexShrink: 0,
		boxSizing: "border-box",
		borderRadius: corner.pill,
		// a pale color still shows on a pale surface
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${tint.fgSoft}`,
		verticalAlign: "middle",
	},
	square: { borderRadius: `calc(${corner.tag} / 2)` },
})

const sizes = stylex.create({
	xs: { inlineSize: 6, blockSize: 6 },
	sm: { inlineSize: 8, blockSize: 8 },
	md: { inlineSize: 10, blockSize: 10 },
	lg: { inlineSize: 12, blockSize: 12 },
})

// the color is the user's or the data's
const paint = stylex.create({
	fill: (fill: string) => ({ backgroundColor: fill }),
	ring: (ring: string) => ({
		backgroundColor: "transparent",
		boxShadow: `inset 0 0 0 2px ${ring}`,
	}),
})

export interface ColorDotOptions {
	/** Any CSS color: "#7c3aed", "oklch(62% 0.2 300)", a theme variable. */
	readonly color: string
	/** `dot` (the default), `square` for labels and calendars, `ring` for one that's off or hidden. */
	readonly shape?: "dot" | "square" | "ring"
	/** 8px (`sm`) by default. */
	readonly size?: keyof typeof sizes
	/** What the color means, when nothing beside it says: "Work calendar". */
	readonly label?: string
	readonly style?: Style
}

/** A small mark in any color, for what a color stands for. */
export const ColorDot = <M>(h: Html.H<M>, options: ColorDotOptions): View.Content<M> =>
	h.span.attrs({
		...(options.label === undefined
			? { "aria-hidden": "true" }
			: { role: "img", "aria-label": options.label }),
		...sx(
			styles.dot,
			sizes[options.size ?? "sm"],
			options.shape === "square" && styles.square,
			options.shape === "ring" ? paint.ring(options.color) : paint.fill(options.color),
			options.style,
		),
	})
