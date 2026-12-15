import type { Guide, GuidePattern } from "@kira/board/LayerGuides"
import { TRACKS_MOST } from "@kira/board/LayerGuides"
import { defaultGrid } from "../ui/uicontext/components/canvas/LayoutGrid.ts"

// Layout guides: columns, rows or a square grid on a frame. They are drawn over the frame while
// designing, and what is carried or sized in it meets their lines; they are no part of the design
// as it is drawn, so nothing exported shows them. The whiteboard's grids have the same shape
// (canvas/LayoutGrid.ts); these add where tracks of their own size sit.

/** Where a frame is on the stage, in the stage's pixels. */
interface Placed {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

/** One column or row: where it starts along the frame, and how wide it is. */
export interface Track {
	readonly at: number
	readonly size: number
}

/**
 * The columns or rows of a guide along `length` of the frame, in the frame's own pixels. Stretched,
 * they share what the margins and gutters leave; else each has the guide's size and the row of them
 * sits at the start, middle or end. None for a square grid, or when they do not fit.
 */
export const guideTracks = (guide: Guide, length: number): ReadonlyArray<Track> => {
	if (guide.pattern === "grid") {
		return []
	}
	const count = Math.max(1, Math.round(guide.count))
	const between = guide.gutter * (count - 1)
	const align = guide.align ?? "stretch"
	const size = align === "stretch" ? (length - guide.margin * 2 - between) / count : guide.size
	const total = size * count + between
	if (!(size > 0) || total > length) {
		return []
	}
	const first =
		align === "end"
			? length - guide.margin - total
			: align === "center"
				? (length - total) / 2
				: guide.margin
	return Array.from({ length: count }, (_, each) => ({
		at: first + each * (size + guide.gutter),
		size,
	}))
}

/** A square grid finer than this many lines a side is too dense to draw or to meet. */
export const LINES_MOST = 400

/** A square grid's lines along `length`: every `size`, the frame's own edges left out. */
export const squareLines = (size: number, length: number): ReadonlyArray<number> => {
	if (!(size > 0) || length / size > LINES_MOST) {
		return []
	}
	return Array.from(
		{ length: Math.floor(length / size) - (length % size === 0 ? 1 : 0) },
		(_, each) => (each + 1) * size,
	)
}

const edgesOf = (tracks: ReadonlyArray<Track>) =>
	tracks.flatMap((each) => [each.at, each.at + each.size])

/** Where upright lines are, and level ones. */
interface Offered {
	readonly xs: ReadonlyArray<number>
	readonly ys: ReadonlyArray<number>
}

/**
 * The xs and ys, in the stage's pixels, that a frame's guides offer to what is carried or sized
 * in it: each column's and row's edges, and a square grid's lines. `scale` is how many stage
 * pixels one of the frame's own is.
 */
export const guideLines = (frame: Placed, scale: number, guides: ReadonlyArray<Guide>): Offered => {
	const across = frame.width / scale
	const down = frame.height / scale
	const along = (starts: ReadonlyArray<number>, from: number) =>
		starts.map((each) => from + each * scale)
	const shown = guides.filter((each) => each.visible !== false)
	return {
		xs: shown.flatMap((guide) =>
			along(
				guide.pattern === "columns"
					? edgesOf(guideTracks(guide, across))
					: guide.pattern === "grid"
						? squareLines(guide.size, across)
						: [],
				frame.x,
			),
		),
		ys: shown.flatMap((guide) =>
			along(
				guide.pattern === "rows"
					? edgesOf(guideTracks(guide, down))
					: guide.pattern === "grid"
						? squareLines(guide.size, down)
						: [],
				frame.y,
			),
		),
	}
}

/** A first guide of a kind: columns that suit the frame's width, rows and a grid plainer. */
export const newGuide = (id: string, pattern: GuidePattern, width: number): Guide => {
	const columns = defaultGrid(id, { w: width })
	return pattern === "columns"
		? columns
		: pattern === "rows"
			? { ...columns, pattern, count: 6, gutter: 16, margin: 24 }
			: { ...columns, pattern, size: 8 }
}

/** A guide with one number changed, kept in range: whole, a track at least, no negative space. */
export const withField = (
	guide: Guide,
	field: "count" | "gutter" | "margin" | "size",
	value: number,
): Guide => {
	if (!Number.isFinite(value)) {
		return guide
	}
	const whole = Math.round(value)
	return field === "count"
		? { ...guide, count: Math.max(1, Math.min(TRACKS_MOST, whole)) }
		: field === "size"
			? { ...guide, size: Math.max(1, Math.min(10_000, whole)) }
			: { ...guide, [field]: Math.max(0, Math.min(10_000, whole)) }
}
