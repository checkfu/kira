import type { Point } from "@kira/board/SketchGeometry"
import type { ArrowHead, Shape } from "./Scene.ts"
import { routePath, squarePoints } from "./Sketch.ts"

// What an arrow ends in. A head is drawn in the line's color at the line's width: filled, or its
// outline alone. The line stops short of one that is seen through, so nothing runs across it.

const r2 = (n: number) => Math.round(n * 100) / 100

export interface Head {
	readonly d: string
	/** filled with the line's color */
	readonly filled: boolean
	/** how far short of its end the line stops */
	readonly back: number
}

const wing = (size: number, angle: number) =>
	[size * Math.cos(angle), size * Math.sin(angle)] as const

/** The head at `tip`, on a line that comes from `from`. */
export const headOf = (head: ArrowHead, from: Point, tip: Point, width: number): Head => {
	const run = Math.hypot(tip.x - from.x, tip.y - from.y) || 1
	const ux = (from.x - tip.x) / run,
		uy = (from.y - tip.y) / run
	/** The place `back` along the line from its tip, and `side` off it. */
	const at = (back: number, side = 0) =>
		`${r2(tip.x + ux * back - uy * side)} ${r2(tip.y + uy * back + ux * side)}`
	const full = 8 + width * 2.2
	// one the line stops short of is no longer than half of it, so some line is left
	const s = Math.min(full, run / 2)
	const bar = (back: number, half = s * 0.5) => `M${at(back, half)} L${at(back, -half)}`
	const ring = (near: number, r: number) =>
		`M${at(near)} A${r2(r)} ${r2(r)} 0 1 0 ${at(near + r * 2)} A${r2(r)} ${r2(r)} 0 1 0 ${at(near)} Z`
	const foot = `M${at(0, s * 0.5)} L${at(s * 0.9)} L${at(0, -s * 0.5)}`
	switch (head) {
		case "none":
			return { d: "", filled: false, back: 0 }
		case "arrow": {
			const [back, side] = wing(full, Math.PI / 7)
			return { d: `M${at(back, side)} L${at(0)} L${at(back, -side)}`, filled: false, back: 0 }
		}
		case "triangle": {
			const [back, side] = wing(full, Math.PI / 8)
			return { d: `M${at(back, side)} L${at(0)} L${at(back, -side)} Z`, filled: true, back: 0 }
		}
		case "triangle-outline": {
			const [back, side] = wing(s, Math.PI / 8)
			return { d: `M${at(back, side)} L${at(0)} L${at(back, -side)} Z`, filled: false, back }
		}
		case "dot":
			return { d: ring(0, 2.5 + width), filled: true, back: 0 }
		case "circle-outline": {
			const r = Math.min(3 + width, run / 4)
			return { d: ring(0, r), filled: false, back: r * 2 }
		}
		case "diamond":
		case "diamond-outline": {
			const filled = head === "diamond"
			return {
				d: `M${at(0)} L${at(s * 0.55, s * 0.36)} L${at(s * 1.1)} L${at(s * 0.55, -s * 0.36)} Z`,
				filled,
				back: filled ? 0 : s * 1.1,
			}
		}
		case "bar":
			return { d: bar(0, full * 0.6), filled: false, back: 0 }
		case "one":
			return { d: bar(s * 0.5), filled: false, back: 0 }
		case "many":
			return { d: foot, filled: false, back: 0 }
		case "one-or-many":
			return { d: `${foot} ${bar(s * 1.2)}`, filled: false, back: 0 }
		case "exactly-one":
			return { d: `${bar(s * 0.4)} ${bar(s * 0.85)}`, filled: false, back: 0 }
		// the line goes on from the ring to the tip
		case "zero-or-one":
			return {
				d: `M${at(0)} L${at(s * 0.65)} ${bar(s * 0.35)} ${ring(s * 0.65, s * 0.3)}`,
				filled: false,
				back: s * 1.25,
			}
		case "zero-or-many":
			return {
				d: `M${at(0)} L${at(s * 0.9)} ${foot} ${ring(s * 0.9, s * 0.3)}`,
				filled: false,
				back: s * 1.5,
			}
	}
}

const along = (p: Point, toward: Point, by: number): Point => {
	const run = Math.hypot(toward.x - p.x, toward.y - p.y)
	return by === 0 || run === 0
		? p
		: { x: p.x + ((toward.x - p.x) * by) / run, y: p.y + ((toward.y - p.y) * by) / run }
}

/**
 * A line as it is drawn from `a` to `b`: the whole way it goes, its heads, and the part of it that is
 * inked, which stops short of a head seen through.
 */
export const headedLine = (
	s: Shape,
	a: Point,
	b: Point,
	via: ReadonlyArray<Point> | undefined,
	width: number,
) => {
	const path = routePath(a, b, s.route, via)
	const start = headOf(s.startHead ?? "none", path.after, a, width)
	const end = headOf(s.endHead ?? (s.kind === "arrow" ? "arrow" : "none"), path.before, b, width)
	const whole = { a, b, route: s.route, via }
	const cut = { a: along(a, path.after, start.back), b: along(b, path.before, end.back) }
	return {
		path,
		heads: [start, end].filter((head) => head.d !== ""),
		ink:
			start.back === 0 && end.back === 0
				? whole
				: // an elbow keeps the corners it has: worked out again from where it is cut, they would move
					s.route === "elbow"
					? { ...cut, route: s.route, via: squarePoints(a, b, via).slice(1, -1) }
					: { ...whole, ...cut },
	}
}
