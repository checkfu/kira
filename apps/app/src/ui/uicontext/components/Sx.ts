import * as stylex from "@stylexjs/stylex"
import type { CompiledStyles, StyleXStyles, Theme, VarGroup } from "@stylexjs/stylex"

/**
 * What `sx` takes: styles, themes and dynamic styles, `false`, `null` or `undefined`, and lists of
 * them, nested. `cond && styles.x` needs `cond` to be a boolean: `""` or `0` would leak through.
 */
export type Style =
	| StyleInput
	| StyleXStyles
	| Theme<VarGroup<Record<never, never>>>
	// a style with a condition inside a pseudo-element: StyleX compiles it, and its other types leave it out
	| CompiledStyles
	| ReadonlyArray<Style>

type StyleInput = Parameters<typeof stylex.attrs>[number]

export type SxAttrs = {
	readonly class: string | undefined
	readonly style: string | undefined
	/**
	 * Development only: where each applied style was declared, `package:path:line`, `;`-separated.
	 * StyleX's compiler writes it when `debug` is on, which it is by default in development.
	 */
	readonly "data-style-src"?: string | undefined
}

/** The custom property behind a StyleX var, for a mount that writes it: `var(--x1a2b)` → `--x1a2b`. */
export const varName = (variable: string) => /var\((--[^,)\s]+)/u.exec(variable)?.[1] ?? variable

/** Apply StyleX styles and themes to Effect UI's HTML builder. Later styles take precedence. */
export const sx = (...styles: ReadonlyArray<Style>): SxAttrs => {
	// every Style is a StyleInput at run time; the types differ only in how themes are written
	const {
		class: className,
		style,
		"data-style-src": source,
	} = stylex.attrs(...(styles as ReadonlyArray<StyleInput>))
	return source === undefined
		? { class: className, style }
		: { class: className, style, "data-style-src": source }
}

/**
 * Out of sight, still read by a screen reader: a label a picture or a layout already says, or a
 * count a badge shows. One style for every piece, so they all hide text the same way.
 *
 *   h.span.attrs(sx(visuallyHidden)).children(t(h, "table.selectRow"))
 */
export const visuallyHidden = stylex.create({
	// the one style that hides text this way
	text: {
		position: "absolute",
		width: 1,
		height: 1,
		overflow: "hidden",
		clipPath: "inset(50%)",
		whiteSpace: "nowrap",
	},
}).text

/**
 * A status region stays in the page while it has nothing to say, so a screen reader hears its first
 * message too. Put this first in its `sx`: empty, the region takes no room and leaves no gap.
 *
 *   h.p.attrs({ role: "status", ...sx(liveRegion.quiet, styles.saved) }).children(saved ? t(h, "form.saved") : null)
 */
export const liveRegion = stylex.create({
	quiet: {
		position: { default: null, ":empty": "absolute" },
		clipPath: { default: null, ":empty": "inset(50%)" },
	},
})
