import { center } from "./Geometry.ts"
import type { Box, Point } from "./Geometry.ts"

// The way an elbow goes from one shape to another: square at every corner, leaving each shape
// straight out of the side it is on, and round both of them. Only the two shapes it joins are in its
// way, so a board full of shapes costs no more than these two.

export type Side = "e" | "s" | "w" | "n"
const OUT: Readonly<Record<Side, Point>> = {
	e: { x: 1, y: 0 },
	s: { x: 0, y: 1 },
	w: { x: -1, y: 0 },
	n: { x: 0, y: -1 },
}
const SIDES: ReadonlyArray<Side> = ["e", "s", "w", "n"]

/** One end of an elbow: the room its shape takes (nothing, in the open), and where the line meets it. */
export interface ElbowEnd {
	readonly body: Box
	/** the side it leaves by; left out, the one that faces the other end */
	readonly side?: Side | undefined
	/** where it meets that side, no further off than `most` */
	readonly meet: (side: Side, most: number) => Point
}

/** How far an elbow keeps from the shapes it goes round, when there is the room. */
const CLEAR = 40
/** What a corner costs against going further: the way with fewer corners wins unless it is far longer. */
const CORNER = 200

/** The side a way out points to. */
export const sideOf = (out: Point): Side =>
	Math.abs(out.x) >= Math.abs(out.y) ? (out.x >= 0 ? "e" : "w") : out.y >= 0 ? "s" : "n"

/** The room between a side of one box and the other box, out from that side; less than nothing where they overlap. */
const roomAt = (a: Box, b: Box, side: Side) =>
	side === "e"
		? b.x - (a.x + a.w)
		: side === "w"
			? a.x - (b.x + b.w)
			: side === "s"
				? b.y - (a.y + a.h)
				: a.y - (b.y + b.h)

/** The side of a box that faces another: across when there is room only across, and down when only down. */
const facingSide = (a: Box, b: Box): Side => {
	const p = center(a),
		q = center(b)
	const wide = Math.max(roomAt(a, b, "e"), roomAt(a, b, "w")) > 0,
		tall = Math.max(roomAt(a, b, "s"), roomAt(a, b, "n")) > 0
	const across = wide === tall ? Math.abs(q.x - p.x) >= Math.abs(q.y - p.y) : wide
	return across ? (q.x >= p.x ? "e" : "w") : q.y >= p.y ? "s" : "n"
}

/** A box with the room an elbow leaves round it: half of what is between the two, where that is less. */
const cleared = (a: Box, b: Box): Box => {
	const by = (side: Side) => {
		const room = roomAt(a, b, side)
		return room > 0 ? Math.min(CLEAR, room / 2) : CLEAR
	}
	return {
		x: a.x - by("w"),
		y: a.y - by("n"),
		w: a.w + by("w") + by("e"),
		h: a.h + by("n") + by("s"),
	}
}

const within = (b: Box, p: Point) =>
	p.x > b.x + 0.01 && p.x < b.x + b.w - 0.01 && p.y > b.y + 0.01 && p.y < b.y + b.h - 0.01

/** A point straight out from `p` to the edge of the room round its shape. */
const outTo = (b: Box, p: Point, side: Side): Point =>
	side === "e"
		? { x: b.x + b.w, y: p.y }
		: side === "w"
			? { x: b.x, y: p.y }
			: side === "s"
				? { x: p.x, y: b.y + b.h }
				: { x: p.x, y: b.y }

const inOrder = (values: ReadonlyArray<number>) =>
	[...new Set(values.map((v) => Math.round(v * 100) / 100))].sort((a, b) => a - b)

/** The cheapest square way from `a` to `b`, setting off to `leaves` and coming in to `arrives`, round both rooms; null when there is none. */
const wayRound = (
	a: Point,
	b: Point,
	leaves: Side,
	arrives: Side,
	rooms: readonly [Box, Box],
	middle: Point,
): ReadonlyArray<Point> | null => {
	const xs = inOrder([a.x, b.x, middle.x, ...rooms.flatMap((r) => [r.x, r.x + r.w])])
	const ys = inOrder([a.y, b.y, middle.y, ...rooms.flatMap((r) => [r.y, r.y + r.h])])
	const at = (n: number): Point => ({ x: xs[n % xs.length]!, y: ys[Math.floor(n / xs.length)]! })
	const find = (p: Point) =>
		ys.indexOf(inOrder([p.y])[0]!) * xs.length + xs.indexOf(inOrder([p.x])[0]!)
	const goal = find(b) * 4 + SIDES.indexOf(arrives),
		start = find(a) * 4 + SIDES.indexOf(leaves)
	// one state for each crossing and the way it was come to. There are never more than some two
	// hundred, so the nearest is looked for among them all; flat, as this runs on each frame of a drag
	const states = xs.length * ys.length * 4
	const cost = new Float64Array(states).fill(Infinity),
		before = new Int16Array(states).fill(-1),
		done = new Uint8Array(states)
	cost[start] = 0
	for (;;) {
		let state = -1
		for (let each = 0; each < states; each++) {
			if (done[each] === 0 && cost[each]! < (state < 0 ? Infinity : cost[state]!)) {
				state = each
			}
		}
		if (state < 0) {
			return null
		}
		if (state === goal) {
			const way: Array<Point> = []
			for (let each = state; each >= 0; each = before[each]!) {
				way.unshift(at(each >> 2))
			}
			return way
		}
		done[state] = 1
		const n = state >> 2,
			going = state % 4
		const p = at(n),
			column = n % xs.length,
			row = Math.floor(n / xs.length)
		for (let side = 0; side < 4; side++) {
			// never back the way it came
			if (side === (going + 2) % 4) {
				continue
			}
			const out = OUT[SIDES[side]!]
			// a turn on the spot, or a step straight on
			const turns = side !== going
			const c = column + (turns ? 0 : out.x),
				r = row + (turns ? 0 : out.y)
			if (c < 0 || r < 0 || c >= xs.length || r >= ys.length) {
				continue
			}
			const q = { x: xs[c]!, y: ys[r]! }
			const half = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
			if (!turns && (within(rooms[0], half) || within(rooms[1], half))) {
				continue
			}
			// of two ways as good, the one that turns in the middle
			const aside = out.x === 0 ? Math.abs(p.x - middle.x) : Math.abs(p.y - middle.y)
			const sum =
				cost[state]! + (turns ? CORNER + aside * 0.001 : Math.abs(q.x - p.x) + Math.abs(q.y - p.y))
			const to = (r * xs.length + c) * 4 + side
			if (sum >= cost[to]!) {
				continue
			}
			cost[to] = sum
			before[to] = state
		}
	}
}

/** Only the corners: no place twice, and none in the middle of a run. */
const corners = (points: ReadonlyArray<Point>): ReadonlyArray<Point> => {
	const apart = points.filter(
		(p, i) =>
			i === 0 || Math.abs(p.x - points[i - 1]!.x) > 0.01 || Math.abs(p.y - points[i - 1]!.y) > 0.01,
	)
	const level = (p: Point, q: Point, r: Point) =>
		(Math.abs(p.x - q.x) < 0.01 && Math.abs(q.x - r.x) < 0.01) ||
		(Math.abs(p.y - q.y) < 0.01 && Math.abs(q.y - r.y) < 0.01)
	return apart.filter(
		(p, i) => i === 0 || i === apart.length - 1 || !level(apart[i - 1]!, p, apart[i + 1]!),
	)
}

/** The whole way of an elbow, its two ends first and last. */
export const elbowWay = (from: ElbowEnd, to: ElbowEnd): ReadonlyArray<Point> => {
	const leaves = from.side ?? facingSide(from.body, to.body),
		enters = to.side ?? facingSide(to.body, from.body)
	// two shapes very near each other leave an end less than its gap
	const most = (a: Box, b: Box, side: Side) => {
		const room = roomAt(a, b, side)
		return room > 0 ? room * 0.4 : Infinity
	}
	const a = from.meet(leaves, most(from.body, to.body, leaves)),
		b = to.meet(enters, most(to.body, from.body, enters))
	const rooms = [cleared(from.body, to.body), cleared(to.body, from.body)] as const
	const start = outTo(rooms[0], a, leaves),
		end = outTo(rooms[1], b, enters)
	const [left, right] = from.body.x <= to.body.x ? [from.body, to.body] : [to.body, from.body]
	const [above, below] = from.body.y <= to.body.y ? [from.body, to.body] : [to.body, from.body]
	// the middle of the room between them, where a way that turns once on each side turns
	const middle = { x: (left.x + left.w + right.x) / 2, y: (above.y + above.h + below.y) / 2 }
	const arrives = SIDES[(SIDES.indexOf(enters) + 2) % 4]!
	const way = wayRound(start, end, leaves, arrives, rooms, middle)
	// two shapes over one another have no way round both: straight out of one and into the other
	return corners([
		a,
		...(way ?? [
			start,
			OUT[leaves].x === 0 ? { x: end.x, y: start.y } : { x: start.x, y: end.y },
			end,
		]),
		b,
	])
}
