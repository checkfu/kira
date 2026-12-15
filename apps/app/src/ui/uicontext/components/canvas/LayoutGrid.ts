import { Schema } from "effect"
import { toScreen } from "./Camera.ts"
import type { Camera } from "./Camera.ts"
import type { Box, Point } from "./Geometry.ts"
import type { SnapLine } from "./Snap.ts"

// Layout grids, host-free: columns, rows or a square grid kept on a frame, drawn over it while
// editing and snapped to while moving and resizing what it holds. They aren't part of the design:
// export leaves them out.
//
//   { id: "g1", pattern: "columns", count: 12, gutter: 24, margin: 40, size: 8 }

export const GridPattern = /* @__PURE__ */ Schema.Literals(["columns", "rows", "grid"])
export type GridPattern = typeof GridPattern.Type

export const LayoutGrid = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	pattern: GridPattern,
	/** how many columns or rows */
	count: Schema.Number,
	/** the space between columns or rows */
	gutter: Schema.Number,
	/** the space before the first and after the last */
	margin: Schema.Number,
	/** a square grid's cell */
	size: Schema.Number,
	visible: Schema.optional(Schema.Boolean),
})
export type LayoutGrid = typeof LayoutGrid.Type

/** The color grids draw in, translucent over the design. */
export const GRID_COLOR = "#FF3B30"
export const GRID_FILL_OPACITY = 0.1
export const GRID_LINE_OPACITY = 0.2

/** A first grid that suits the frame's width: 12 columns on a desktop frame, 8 on a tablet, 4 on a phone. */
export const defaultGrid = (id: string, frame: { readonly w: number }): LayoutGrid =>
	frame.w >= 1024
		? { id, pattern: "columns", count: 12, gutter: 24, margin: 40, size: 8 }
		: frame.w >= 600
			? { id, pattern: "columns", count: 8, gutter: 16, margin: 24, size: 8 }
			: { id, pattern: "columns", count: 4, gutter: 16, margin: 16, size: 8 }

/** A grid with one field changed, kept sensible: at least one column, no negative space. */
export const setGridField = (
	grid: LayoutGrid,
	field: "count" | "gutter" | "margin" | "size",
	value: number,
): LayoutGrid => {
	const v = Number.isFinite(value) ? Math.round(value) : grid[field]
	return {
		...grid,
		[field]:
			field === "count" || field === "size"
				? Math.max(1, Math.min(field === "count" ? 100 : 1000, v))
				: Math.max(0, v),
	}
}

/** The columns or rows of a grid in world units, unturned; none when they don't fit. */
export const gridBands = (frame: Box, grid: LayoutGrid): ReadonlyArray<Box> => {
	if (grid.pattern === "grid") {
		return []
	}
	const across = grid.pattern === "columns"
	const length = across ? frame.w : frame.h
	const count = Math.max(1, Math.round(grid.count))
	const band = (length - grid.margin * 2 - grid.gutter * (count - 1)) / count
	if (!(band > 0)) {
		return []
	}
	return Array.from({ length: count }, (_, i) => {
		const at = (across ? frame.x : frame.y) + grid.margin + i * (band + grid.gutter)
		return across
			? { x: at, y: frame.y, w: band, h: frame.h }
			: { x: frame.x, y: at, w: frame.w, h: band }
	})
}

// a square grid finer than this many lines a side is too dense to snap to or to draw
const MAX_LINES = 400

/** A square grid's lines inside the frame, on each axis, in world units. */
const squareLines = (frame: Box, size: number, axis: "x" | "y"): ReadonlyArray<number> => {
	const start = axis === "x" ? frame.x : frame.y
	const length = axis === "x" ? frame.w : frame.h
	if (!(size > 0) || length / size > MAX_LINES) {
		return []
	}
	return Array.from(
		{ length: Math.floor(length / size) - (length % size === 0 ? 1 : 0) },
		(_, i) => start + (i + 1) * size,
	)
}

/** The lines moving and resizing snap to inside a frame: each column's and row's edges, and a square grid's lines. */
export const gridSnapLines = (
	frame: Box,
	grids: ReadonlyArray<LayoutGrid>,
): ReadonlyArray<SnapLine> =>
	grids
		.filter((g) => g.visible !== false)
		.flatMap((g): ReadonlyArray<SnapLine> => {
			if (g.pattern === "grid") {
				return (["x", "y"] as const).flatMap((axis) =>
					squareLines(frame, g.size, axis).map((at) => ({ axis, at })),
				)
			}
			const axis = g.pattern === "columns" ? "x" : "y"
			return gridBands(frame, g).flatMap((b) =>
				(axis === "x" ? [b.x, b.x + b.w] : [b.y, b.y + b.h]).map((at) => ({ axis, at })),
			)
		})

const turn = (p: Point, c: Point, degrees: number): Point => {
	if (degrees === 0) {
		return p
	}
	const r = (degrees * Math.PI) / 180,
		cos = Math.cos(r),
		sin = Math.sin(r)
	return {
		x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin,
		y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos,
	}
}
const num = (n: number) => Math.round(n * 10) / 10

/**
 * A frame's grids as screen paths: `bands` to fill (columns and rows), `lines` to stroke (a square
 * grid). A square grid too fine to see at this zoom draws nothing.
 */
export const gridPaths = (
	camera: Camera,
	frame: Box & { readonly rotation?: number | undefined },
	grids: ReadonlyArray<LayoutGrid>,
): { readonly bands: string; readonly lines: string } => {
	const c = { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 }
	const at = (p: Point) => {
		const s = toScreen(camera, turn(p, c, frame.rotation ?? 0))
		return `${num(s.x)},${num(s.y)}`
	}
	let bands = "",
		lines = ""
	for (const g of grids) {
		if (g.visible === false) {
			continue
		}
		if (g.pattern !== "grid") {
			for (const b of gridBands(frame, g)) {
				bands += `M${at({ x: b.x, y: b.y })}L${at({ x: b.x + b.w, y: b.y })}L${at({ x: b.x + b.w, y: b.y + b.h })}L${at({ x: b.x, y: b.y + b.h })}Z`
			}
			continue
		}
		if (g.size * camera.zoom < 4) {
			continue
		}
		for (const x of squareLines(frame, g.size, "x")) {
			lines += `M${at({ x, y: frame.y })}L${at({ x, y: frame.y + frame.h })}`
		}
		for (const y of squareLines(frame, g.size, "y")) {
			lines += `M${at({ x: frame.x, y })}L${at({ x: frame.x + frame.w, y })}`
		}
	}
	return { bands, lines }
}
