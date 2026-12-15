import { gridPaths, gridSnapLines } from "../ui/uicontext/components/canvas/LayoutGrid.ts"
import type { LayoutGrid } from "../ui/uicontext/components/canvas/LayoutGrid.ts"

// Layout guides: columns, rows or a square grid on a frame. They are drawn over the frame while
// designing and what is carried or sized meets their lines; they are no part of the design, so
// nothing exported shows them.

/** Where a frame is on the stage, in the stage's pixels. */
interface Placed {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

/**
 * The xs and ys, in the stage's pixels, that a frame's guides offer to what is carried or sized
 * in it. `scale` is how many stage pixels one of the frame's own is.
 */
export const guideLines = (
	frame: Placed,
	scale: number,
	grids: ReadonlyArray<LayoutGrid>,
): { readonly xs: ReadonlyArray<number>; readonly ys: ReadonlyArray<number> } => {
	const own = { x: 0, y: 0, w: frame.width / scale, h: frame.height / scale }
	const lines = gridSnapLines(own, grids)
	return {
		xs: lines.flatMap((line) => (line.axis === "x" ? [frame.x + line.at * scale] : [])),
		ys: lines.flatMap((line) => (line.axis === "y" ? [frame.y + line.at * scale] : [])),
	}
}

/** What to fill and what to stroke to draw a frame's guides, as paths in the frame's own pixels. */
export const guidePaths = (
	frame: { readonly width: number; readonly height: number },
	grids: ReadonlyArray<LayoutGrid>,
) => gridPaths({ x: 0, y: 0, zoom: 1 }, { x: 0, y: 0, w: frame.width, h: frame.height }, grids)
