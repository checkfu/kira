import { inDrawing, pathIn } from "./PathEdit.ts"
import { placedPoints } from "./PathHandles.ts"
import type { Box, Lies, Place } from "./PathHandles.ts"
import { CLOSE_REACH, incoming } from "./Pen.ts"
import type { PenPoint } from "./Pen.ts"
import { along } from "./Turn.ts"

// The pen going on with a path already drawn: the open path whose end was pressed, its points as
// they lie on the canvas, and those points back in the drawing's own units once it is kept.

/** Points where they lie on the canvas, as points in the drawing's own units. */
export const drawnPoints = (
	points: ReadonlyArray<PenPoint>,
	drawn: Box,
	{ box, lie }: Lies,
): ReadonlyArray<PenPoint> => {
	const reach = (by: Place) => {
		const { dx, dy } = along(lie, by.x, by.y)
		return {
			x: lie.width === 0 ? 0 : (dx * drawn.width) / lie.width,
			y: lie.height === 0 ? 0 : (dy * drawn.height) / lie.height,
		}
	}
	return points.flatMap((point) => {
		const at = inDrawing(lie, box, drawn, point.x, point.y)
		const out = reach({ x: point.hx, y: point.hy })
		const into = reach(incoming(point))
		return at === undefined
			? []
			: [
					{
						...at,
						hx: out.x,
						hy: out.y,
						...(point.ix === undefined ? {} : { ix: into.x, iy: into.y }),
					},
				]
	})
}

/** A path read from its other end: what it came in by it goes out by. */
const reversed = (points: ReadonlyArray<PenPoint>): ReadonlyArray<PenPoint> =>
	points.toReversed().map((point) => {
		const out = incoming(point)
		return {
			x: point.x,
			y: point.y,
			hx: out.x,
			hy: out.y,
			...(point.ix === undefined ? {} : { ix: point.hx, iy: point.hy }),
		}
	})

/**
 * The open path with an end within reach of a press, to be gone on with from there: its points
 * as they are drawn, that end last. `zoom`: how many of the stage's pixels one of these is.
 */
export const endUnder = <D extends Lies & { readonly layer: string }>(
	press: Place,
	drawings: ReadonlyArray<D>,
	contentOf: (layer: string) => string | undefined,
	zoom: number,
): { readonly drawing: D; readonly points: ReadonlyArray<PenPoint> } | undefined => {
	const near = (point: PenPoint | undefined) =>
		point !== undefined && Math.hypot(point.x - press.x, point.y - press.y) * zoom <= CLOSE_REACH
	for (const drawing of drawings) {
		const read = pathIn(contentOf(drawing.layer) ?? "")
		if (read === undefined || read.closed) {
			continue
		}
		const points = placedPoints(read.points, read.box, drawing)
		if (near(points.at(-1))) {
			return { drawing, points }
		}
		if (near(points[0])) {
			return { drawing, points: reversed(points) }
		}
	}
	return undefined
}
