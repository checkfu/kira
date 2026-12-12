import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { EMPTY_ART_GRID, emptyArt, type EmptyArtName } from "./EmptyArt.core.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, icon, leading, space, typography } from "./tokens.stylex.ts"

// Empty State: nothing here yet, why, and the one thing to do about it. Its own module, so a piece
// that shows one doesn't load ErrorBanner and its agent contract (States.ts re-exports both).

const styles = stylex.create({
	empty: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		gap: space.sm,
		paddingBlock: space.xxl,
		paddingInline: space.xl,
		textAlign: "center",
	},
	// inside a table, a list or a panel: smaller type, and it fills the space it's given
	// standing for a whole page: a little above the middle of the window, the same on every page.
	// Its own height, not the parent's, so it does not depend on how the page lays out its column.
	emptyPage: { minBlockSize: "64vh", paddingBlock: 0, paddingBlockEnd: "8vh", boxSizing: "border-box" },
	emptyCompact: { flexGrow: 1, gap: space.xs, paddingInline: space.xxl },
	emptyArt: { display: "grid", placeItems: "center", inlineSize: 120, marginBlockEnd: space.xs },
	emptyArtCompact: { inlineSize: 84, marginBlockEnd: 0 },
	artSvg: { display: "block", inlineSize: "100%", blockSize: "auto", overflow: "visible" },
	outline: { fill: "none", stroke: color.muted, strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" },
	surface: { fill: color.hover, stroke: "none" },
	accent: { fill: color.accent, stroke: "none" },
	accentLine: { fill: "none", stroke: color.accent, strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" },
	onAccent: { fill: "none", stroke: color.accentFg, strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" },
	// a line icon at twice the icon size, in the faint text color
	emptyIcon: { display: "grid", placeItems: "center", minBlockSize: `calc(${icon.size} * 2)`, fontSize: `calc(${icon.size} * 2)`, color: color.faint, lineHeight: leading.solid, marginBlockEnd: space.xs },
	emptyTitle: { margin: 0, fontFamily: typography.controlFamily, fontSize: typography.controlSize, fontWeight: typography.controlWeight, lineHeight: typography.controlLineHeight, letterSpacing: typography.controlTracking, color: color.fg },
	emptyHint: { margin: 0, maxWidth: "48ch", fontFamily: typography.bodyFamily, fontSize: typography.bodySize, lineHeight: typography.bodyLineHeight, color: color.muted },
	emptyActions: { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: space.md, marginTop: space.sm },
})


export interface EmptyStateOptions<C, A = never> {
	/** what isn't here, plainly: "No connectors yet" */
	readonly title: string
	/** why, or what will appear here: "Connected apps show here. Agents use only the ones you connect." */
	readonly hint?: string
	/** one character or symbol, decorative */
	readonly icon?: string
	/**
	 * a drawing over the title, decorative: one of the kit's (`tray`, `views`, `statuses`, `drafts`,
	 * `docs`, `review`), in the theme's colors, or the app's own
	 */
	readonly art?: EmptyArtName | A
	/** the one thing to do about it: usually a single Button */
	readonly actions?: C
	/** the title's heading level, when the empty state stands for a whole page or section; a paragraph by default */
	readonly headingLevel?: 2 | 3
	/** `compact` inside a table, a list or a panel; `comfortable`, for a page or section, by default */
	readonly density?: "comfortable" | "compact"
	/** `page` when it stands for a whole page: it sits in the middle of the page, the same on every page */
	readonly placement?: "page"
	/** @deprecated Use `headingLevel`. */
	readonly heading?: "h2" | "h3" | "p"
	/** @deprecated Use `density`. */
	readonly variant?: "page" | "compact"
	/** StyleX styles applied after the empty state's own. */
	readonly style?: Style
}

/** One of the kit's empty-state drawings, in the theme's colors. EmptyState's `art` draws it. */
export const EmptyArt = <M>(h: Html.H<M>, name: EmptyArtName) =>
	h.svg
		.attrs({ viewBox: `0 0 ${EMPTY_ART_GRID.width} ${EMPTY_ART_GRID.height}`, "aria-hidden": "true", "data-empty-art": name, ...sx(styles.artSvg) })
		.children(...emptyArt[name].map((shape, i) => h.path.key(String(i)).attrs({ d: shape.d, ...sx(styles[shape.tone]) })))

/** A purposeful empty state: what isn't here, why, and what to do. Also the "not found" page of an object. */
export const EmptyState = <M, C extends View.Input<M, unknown> = never, A extends View.Input<M, unknown> = never>(h: Html.H<M>, options: EmptyStateOptions<C, A>) => {
	const level = options.headingLevel ?? (options.heading === "h2" ? 2 : options.heading === "h3" ? 3 : undefined)
	const title = level === 2 ? h.h2 : level === 3 ? h.h3 : h.p
	const compact = (options.density ?? (options.variant === "compact" ? "compact" : "comfortable")) === "compact"
	return h.div
		.attrs(sx(styles.empty, compact && styles.emptyCompact, options.placement === "page" && styles.emptyPage, options.style))
		.children(
			options.art !== undefined &&
				h.div
					.attrs({ "aria-hidden": "true", ...sx(styles.emptyArt, compact && styles.emptyArtCompact) })
					.children(typeof options.art === "string" ? EmptyArt(h, options.art as EmptyArtName) : (options.art as A)),
			options.icon !== undefined &&
				h.span.attrs({ "aria-hidden": "true", ...sx(styles.emptyIcon) }).children(options.icon),
			title.attrs(sx(styles.emptyTitle)).children(options.title),
			options.hint !== undefined && h.p.attrs(sx(styles.emptyHint)).children(options.hint),
			options.actions !== undefined && h.div.attrs(sx(styles.emptyActions)).children(options.actions),
		)
}

