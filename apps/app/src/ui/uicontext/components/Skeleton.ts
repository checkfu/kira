import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx, visuallyHidden } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, corner, density, font, leading, motion, space } from "./tokens.stylex.ts"
import { localeSource } from "./Locale.ts"

// Skeleton: grey shapes in the place of content that's loading. Build one from the real layout: the
// same container, the same gaps, a text line for each line of text at its font size, a circle for an
// avatar, a block for an image. When the content arrives nothing moves.
//
//   SkeletonGroup(h, { label: "Loading issues" }).children(
//     Skeleton(h, { shape: "circle", style: styles.avatar }),
//     Skeleton(h, { text: "base", lines: 2 }),
//   )
//
// A text line is one line box tall at its font size, with the bar where the letters would be, so a
// line of skeleton and a line of text take the same height. One sweep of light runs across every
// shape; with reduced motion the shapes breathe in place instead.

const sweep = stylex.keyframes({
	from: { transform: "translateX(-100%)" },
	to: { transform: "translateX(100%)" },
})
const breathe = stylex.keyframes({
	"0%": { opacity: 1 },
	"50%": { opacity: 0.5 },
	"100%": { opacity: 1 },
})
const appear = stylex.keyframes({ from: { opacity: 0 } })

const shine = `light-dark(rgb(255 255 255 / 0.7), rgb(255 255 255 / 0.06))`

const styles = stylex.create({
	shape: {
		display: "block",
		flexShrink: 0,
		boxSizing: "border-box",
		position: "relative",
		overflow: "hidden",
		backgroundColor: color.selected,
		// with reduced motion the shape breathes in place instead
		animationName: { default: "none", "@media (prefers-reduced-motion: reduce)": breathe },
		animationDuration: `calc(${motion.pulse} * 1.25)`,
		animationTimingFunction: motion.easeInOut,
		animationIterationCount: "infinite",
		userSelect: "none",
	},
	rect: { inlineSize: "100%", blockSize: 96, borderRadius: corner.control },
	circle: { inlineSize: 32, blockSize: 32, borderRadius: corner.pill },
	// a bar where the letters sit, centred in a line box of the same font size and line height
	text: {
		inlineSize: "100%",
		blockSize: "0.72em",
		marginBlock: "calc((1lh - 0.72em) / 2)",
		borderRadius: corner.tag,
	},
	xs: { fontSize: font.xs, lineHeight: leading.label },
	sm: { fontSize: font.sm, lineHeight: leading.label },
	base: { fontSize: font.base, lineHeight: leading.body },
	lg: { fontSize: font.lg, lineHeight: leading.label },
	xl: { fontSize: font.xl, lineHeight: leading.label },
	xxl: { fontSize: font.xxl, lineHeight: leading.title },
	lines: { display: "grid", minInlineSize: 0, inlineSize: "100%" },
	// the last line of a paragraph stops short, so the block reads as text and not a grid
	last: { inlineSize: "62%" },
	// waits a beat before it shows, so a fast load never flashes grey
	delayed: {
		animationName: appear,
		animationDuration: motion.slow,
		animationDelay: "300ms",
		animationFillMode: "both",
	},
	block: { display: "grid", gap: space.md, minInlineSize: 0 },
})

const pseudo = stylex.create({
	// a band of light crosses each shape, moved by transform so nothing repaints
	band: {
		"::after": {
			content: "''",
			position: "absolute",
			inset: 0,
			backgroundImage: `linear-gradient(90deg, transparent 0, ${shine} 50%, transparent 100%)`,
			transform: "translateX(-100%)",
			animationName: { default: sweep, "@media (prefers-reduced-motion: reduce)": "none" },
			animationDuration: motion.sweep,
			animationTimingFunction: motion.easeInOut,
			animationIterationCount: "infinite",
		},
	},
})
// StyleX types a style with a condition inside a pseudo-element as no style at all, though stylex.attrs applies it
const band = pseudo.band as unknown as Style

export type SkeletonText = "xs" | "sm" | "base" | "lg" | "xl" | "xxl"

export interface SkeletonOptions {
	/**
	 * `text` for a line of text (pass `text` for its size), `circle` for an avatar or an icon, `rect`
	 * for an image, a chart or a field. `text` when `text` or `lines` is given, `rect` otherwise.
	 */
	readonly shape?: "text" | "circle" | "rect" | undefined
	/** The font size of the text it stands in for, so the line is as tall as the text will be; `base` by default. */
	readonly text?: SkeletonText | undefined
	/** Lines of a paragraph, the last one shorter; 1 by default. */
	readonly lines?: number | undefined
	/**
	 * StyleX styles for the size the real content takes: `{ inlineSize: 120 }` for a short title,
	 * `{ inlineSize: 40, blockSize: 40 }` for a larger avatar, an aspect ratio for an image.
	 */
	readonly style?: Style | undefined
}

/** One placeholder shape. Put shapes in a `SkeletonGroup`, which tells assistive technology what's loading. */
export const Skeleton = <M>(h: Html.H<M>, options: SkeletonOptions = {}) => {
	const shape =
		options.shape ?? (options.text !== undefined || options.lines !== undefined ? "text" : "rect")
	if (shape !== "text") {
		return h.span.attrs({
			"aria-hidden": "true",
			...sx(styles.shape, band, styles[shape], options.style),
		})
	}
	const size = styles[options.text ?? "base"]
	const lines = Math.max(1, Math.floor(options.lines ?? 1))
	if (lines === 1) {
		return h.span.attrs({
			"aria-hidden": "true",
			...sx(styles.shape, band, size, styles.text, options.style),
		})
	}
	return h.span
		.attrs({ "aria-hidden": "true", ...sx(styles.lines, size, options.style) })
		.children(
			Array.from({ length: lines }, (_, i) =>
				h.span
					.key(String(i))
					.attrs(sx(styles.shape, band, styles.text, i === lines - 1 && styles.last)),
			),
		)
}

export interface SkeletonGroupOptions {
	/** What's loading, read once to a screen reader: "Loading issues". */
	readonly label: string
	/**
	 * Wait 300 ms before showing, so a load that finishes quickly shows nothing at all; true by default.
	 * Turn it off when the placeholder is the first paint of a page.
	 */
	readonly delay?: boolean | undefined
	/** StyleX styles for the group's box; it adds none of its own, so the shapes sit in your layout. */
	readonly style?: Style | undefined
}

/**
 * Wraps a loading placeholder: one busy status for assistive technology, and the short delay that
 * stops a flash. Add the shapes with `.children(...)`, laid out as the real content will be.
 */
export const SkeletonGroup = <M>(h: Html.H<M>, options: SkeletonGroupOptions) =>
	h.div
		.attrs({
			role: "status",
			"aria-busy": "true",
			...sx(styles.block, options.delay !== false && styles.delayed, options.style),
		})
		.forward((group) => group.children(h.span.attrs(sx(visuallyHidden)).children(options.label)))

const list = stylex.create({
	row: {
		display: "flex",
		alignItems: "center",
		gap: space.lg,
		blockSize: `calc(${density.row} - 4px)`,
	},
	dot: { inlineSize: 16, blockSize: 16 },
	// a share of the row that gives way beside the mark, so the row never runs past its box
	rowText: { flexShrink: 1, minInlineSize: 0 },
	block: { blockSize: 96, borderRadius: corner.card },
	// line widths vary so the placeholder reads as text, not a grid
	w0: { inlineSize: "92%" },
	w1: { inlineSize: "76%" },
	w2: { inlineSize: "84%" },
	w3: { inlineSize: "64%" },
	w4: { inlineSize: "88%" },
	w5: { inlineSize: "70%" },
})
const widths = [list.w0, list.w1, list.w2, list.w3, list.w4, list.w5]

export interface SkeletonListOptions {
	/** What's loading, read once to a screen reader: "Loading members". */
	readonly label: string
	/** Lines of text, list rows with a leading mark, or one block such as a card or a chart; `text` by default. */
	readonly shape?: "text" | "rows" | "block" | undefined
	/** How many lines or rows; 3 by default. */
	readonly count?: number | undefined
	/** StyleX styles applied after the placeholder's own. */
	readonly style?: Style | undefined
}

/**
 * A ready-made placeholder for a panel whose layout isn't worth drawing: lines, rows or one block, in
 * a SkeletonGroup. For a screen whose layout is known, build it from Skeleton shapes instead.
 *
 *   SkeletonList(h, { label: "Loading members", shape: "rows", count: 5 })
 */
export const SkeletonList = <M>(h: Html.H<M>, options: SkeletonListOptions) => {
	const count = Math.max(1, Math.floor(options.count ?? 3))
	const shape = options.shape ?? "text"
	return SkeletonGroup(
		h,
		options.style === undefined
			? { label: options.label }
			: { label: options.label, style: options.style },
	).children(
		shape === "block"
			? Skeleton(h, { style: list.block })
			: Array.from({ length: count }, (_, i) =>
					shape === "rows"
						? h.div
								.key(String(i))
								.attrs(sx(list.row))
								.children(
									Skeleton(h, { shape: "circle", style: list.dot }),
									Skeleton(h, { text: "sm", style: [widths[i % widths.length], list.rowText] }),
								)
						: h.div
								.key(String(i))
								.children(Skeleton(h, { text: "sm", style: widths[i % widths.length] })),
				),
	)
}
