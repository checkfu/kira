import { boxFromPoints } from "@kira/board/SketchGeometry"
import type { Point } from "@kira/board/SketchGeometry"
import { boxAround, lineThrough } from "./Line.ts"
import { textWidth, wrapLines } from "./Measure.ts"
import type { ConnectorRoute, Shape } from "./Scene.ts"

// The words on an arrow or a line. They sit at its middle, and the line is left out where they are:
// cut, not painted over, so what is behind them shows, whatever its color, in a picture as well.

/** How much of its line a label may take before it goes on to another line of words. */
const SHARE = 0.7
/** The room kept between the words and the line: to each side, and above and below. */
const ASIDE = 6,
	ABOVE = 3
/** How far round a line its inked part can reach, with its heads and the hand that draws it. */
const REACH = 200

export interface ArrowLabel {
	readonly lines: ReadonlyArray<string>
	/** the widest of them */
	readonly wide: number
	/** from one line of words to the next */
	readonly leading: number
	/** what is cut out of the line */
	readonly x: number
	readonly y: number
	readonly w: number
	readonly h: number
	/** everywhere but there, as a path to clip the line to */
	readonly rest: string
}

const lengthOf = ({ a, b, via }: ConnectorRoute, route: Shape["route"]) => {
	// an elbow with nothing said of its way goes across and down
	if (route === "elbow" && via === undefined) {
		return Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
	}
	const points = lineThrough(a, via ?? [], b, route)
	return points.slice(1).reduce((sum, p, i) => {
		const q = points[i] ?? p
		return sum + Math.hypot(p.x - q.x, p.y - q.y)
	}, 0)
}

const hundredths = (n: number) => Math.round(n * 100) / 100

/** The label `text` makes on a connector that goes this way and has its middle at `mid`. */
export const arrowLabel = (
	shape: Shape,
	way: ConnectorRoute,
	mid: Point,
	text: string,
): ArrowLabel => {
	const size = shape.font?.size ?? 16,
		leading = size * 1.25
	const font = { family: shape.font?.family ?? "Inter", size, weight: 400, letterSpacing: 0 }
	// on a short line a word stays whole, unless it is a very long one
	const word = Math.min(
		size * 11,
		Math.max(...text.split(/\s+/u).map((each) => textWidth(each, font))),
	)
	const lines = wrapLines(text, Math.max(lengthOf(way, shape.route) * SHARE, word), font)
	const wide = Math.max(...lines.map((line) => textWidth(line, font)))
	const w = wide + ASIDE * 2,
		h = lines.length * leading + ABOVE * 2
	const x = mid.x - w / 2,
		y = mid.y - h / 2
	const all =
		way.via === undefined
			? boxFromPoints(way.a, way.b)
			: boxAround(lineThrough(way.a, way.via, way.b, shape.route))
	const left = hundredths(Math.min(all.x, x) - REACH),
		top = hundredths(Math.min(all.y, y) - REACH)
	const right = hundredths(Math.max(all.x + all.w, x + w) + REACH),
		bottom = hundredths(Math.max(all.y + all.h, y + h) + REACH)
	return {
		lines,
		wide,
		leading,
		x,
		y,
		w,
		h,
		// the hole is drawn the other way round, so it is one by either rule for what is inside a path
		rest: `M${left} ${top} H${right} V${bottom} H${left} Z M${hundredths(x)} ${hundredths(y)} V${hundredths(y + h)} H${hundredths(x + w)} V${hundredths(y)} Z`,
	}
}
