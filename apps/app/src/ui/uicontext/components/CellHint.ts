import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import { color, corner, elevation, font, motion, space, weight, family } from "./tokens.stylex.ts"
import { hintHost } from "./hint.stylex.ts"

// CellHint: why a focusable cell, card or bar can't be changed (or a note about its value), where
// keyboard and touch reach it. A `title` shows only to a mouse that rests on the element, so the
// reason is also text inside the element: its accessible description (`aria-describedby`), and a
// small tooltip below it while it has focus (a tap focuses it too) or the pointer rests on it.
//
//   h.div.attrs({ tabindex: "0", "aria-describedby": hint, ...sx(...cellHintHost, styles.cell) })
//     .children(value, reason !== undefined && CellHint(h, hint, reason))
//
// The tooltip is `position: fixed` and anchored to its host, so a scroller or a clipped cell around
// it doesn't cut it off, and it flips above the host near the bottom of the window. A host names
// itself an anchor only while its hint can show: hundreds of named anchors at rest, one per cell,
// make every layout of the page walk them all.

const ANCHOR = "--uic-cell-hint"

const styles = stylex.create({
	host: {
		anchorName: {
			default: null,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": ANCHOR },
			":focus": ANCHOR,
		},
	},
	hint: {
		position: "fixed",
		positionAnchor: ANCHOR,
		// anchor() insets: StyleX's types don't take two-keyword position-area values yet
		inset: "auto",
		top: "anchor(bottom)",
		insetInlineStart: "anchor(self-start)",
		positionTryFallbacks: "flip-block, flip-inline, flip-block flip-inline",
		zIndex: 60,
		boxSizing: "border-box",
		width: "max-content",
		maxWidth: "min(280px, calc(100vw - 16px))",
		marginBlock: space.xs,
		paddingBlock: space.xs,
		paddingInline: space.md,
		borderRadius: corner.control,
		backgroundColor: color.fg,
		color: color.app,
		boxShadow: elevation.raised,
		fontFamily: family.sans,
		fontSize: font.xs,
		fontWeight: weight.medium,
		fontStyle: "normal",
		lineHeight: 1.4,
		letterSpacing: "normal",
		textAlign: "start",
		textTransform: "none",
		textDecoration: "none",
		whiteSpace: "normal",
		overflowWrap: "break-word",
		pointerEvents: "none",
		// hidden until its host has focus (keyboard or a tap), or a pointer rests on it a moment
		visibility: {
			default: "hidden",
			[stylex.when.ancestor(":focus", hintHost)]: "visible",
			[stylex.when.ancestor(":hover", hintHost)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": "visible",
			},
		},
		opacity: {
			default: 0,
			[stylex.when.ancestor(":focus", hintHost)]: 1,
			[stylex.when.ancestor(":hover", hintHost)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
		},
		transitionProperty: "opacity, visibility",
		// it leaves at once, as its host stops being an anchor
		transitionDuration: {
			default: "0ms",
			[stylex.when.ancestor(":hover", hintHost)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": motion.base,
			},
			[stylex.when.ancestor(":focus", hintHost)]: motion.base,
		},
		transitionDelay: {
			default: "0ms",
			[stylex.when.ancestor(":hover", hintHost)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": {
					default: "500ms",
					[stylex.when.ancestor(":focus", hintHost)]: "0ms",
				},
			},
			[stylex.when.ancestor(":focus", hintHost)]: "0ms",
		},
	},
})

/** Styles for the element a `CellHint` belongs to: spread them into `sx(...)`, beside its own. */
export const cellHintHost = [hintHost, styles.host] as const

/**
 * The hint, placed inside its host. `id` is what the host's `aria-describedby` names. It is hidden from
 * the accessibility tree as content, so it isn't part of the host's name, and is read as its description.
 */
export const CellHint = <M>(h: Html.H<M>, id: string, text: string) =>
	h.span.attrs({ id, "aria-hidden": "true", ...sx(styles.hint) }).children(text)

/** A valid id for one cell's hint: a prefix from `h.id`, then the parts that name the cell. */
export const cellHintId = (prefix: string, ...parts: ReadonlyArray<string>) =>
	`${prefix}-${parts.map((p) => p.replaceAll(/[^a-zA-Z0-9_-]/gu, "_")).join("-")}`
