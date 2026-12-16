import type { Html } from "effect/ui/html"
import type { Alignment, Spread } from "./Align.ts"
import type { Orientation } from "./Orient.ts"

// The inspector's small pictures of what a button does to a layer: each on a 24 by 24 grid, drawn
// in the line the app's other icons have.

/** Lining up: the line the layers come to, and two of them on it. */
export const ALIGN_PATHS = {
	left: "M4 4v16M8 7h12v3H8zM8 14h7v3H8z",
	center: "M12 4v16M6 7h12v3H6zM8 14h8v3H8z",
	right: "M20 4v16M4 7h12v3H4zM9 14h7v3H9z",
	top: "M4 4h16M7 8h3v12H7zM14 8h3v7h-3z",
	middle: "M4 12h16M7 6h3v12H7zM14 8h3v8h-3z",
	bottom: "M4 20h16M7 4h3v12H7zM14 9h3v7h-3z",
	across: "M4 4v16M20 4v16M10 7h4v10h-4z",
	down: "M4 4h16M4 20h16M7 10h10v4H7z",
} as const satisfies Record<Alignment | Spread, string>

/** Four boxes set in rows: tidying layers up. */
export const TIDY_PATH = "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z"

/** Turning and flipping. */
export const ORIENT_PATHS = {
	quarter: "M20 12a8 8 0 1 1-2.3-5.7L20 8.5M20 4v4.5h-4.5",
	across: "M12 3v18M9 7L3 17h6zM15 7l6 10h-6z",
	down: "M3 12h18M7 9l10-6v6zM7 15l10 6v-6z",
} as const satisfies Record<Orientation, string>

/** Two links of a chain: a layer's sides held to its shape. */
export const KEEP_PATH =
	"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"

/** Two arrows, one each way: the same from the other end. */
export const REVERSE_PATH = "M4 8h16M16 4l4 4-4 4M20 16H4M8 12l-4 4 4 4"

/** One of them, for the button that says its name. */
export const InspectorIcon = <M>(h: Html.H<M>, path: string) =>
	h.svg
		.attrs({
			width: "14",
			height: "14",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(h.path.attrs({ d: path }))

/** Six dots: what a row is carried by. */
export const GripIcon = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			width: "8",
			height: "14",
			viewBox: "0 0 8 14",
			fill: "currentColor",
			"aria-hidden": "true",
		})
		.children(
			h.path.attrs({
				d: "M1 2h2v2H1zM5 2h2v2H5zM1 6h2v2H1zM5 6h2v2H5zM1 10h2v2H1zM5 10h2v2H5z",
			}),
		)
