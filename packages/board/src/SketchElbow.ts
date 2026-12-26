import { box, center, containsBox } from "./SketchGeometry.ts"
import type { Box, Point } from "./SketchGeometry.ts"

// The way an elbow goes from one shape to another: square at every corner, leaving each shape
// straight out of the side it is on, and round both of them, and round any other shape that stands
// in its way. Only the few shapes near the two it joins are looked at, so a board full of shapes
// costs no more than these.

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

/** The other shapes of a board that may reach into a box: all that do, and any others. */
export type Around = (within: Box) => ReadonlyArray<Box>

/** How far an elbow keeps from the shapes it goes round, when there is the room. */
const CLEAR = 40
/** How far an elbow keeps from a shape it goes round, when it can: less where that is not room. */
const AROUND = 16
/** The most shapes in the way that one elbow goes round: the nearest. Each adds lines to look along. */
const MOST_AROUND = 6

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
	blocks: ReadonlyArray<Box>,
): ReadonlyArray<Point> | null => {
	const edged = [...rooms, ...blocks]
	const xs = inOrder([a.x, b.x, middle.x, ...edged.flatMap((r) => [r.x, r.x + r.w])])
	const ys = inOrder([a.y, b.y, middle.y, ...edged.flatMap((r) => [r.y, r.y + r.h])])
	const at = (n: number): Point => ({
		x: xs[n % xs.length] ?? 0,
		y: ys[Math.floor(n / xs.length)] ?? 0,
	})
	const find = (p: Point) =>
		ys.indexOf(inOrder([p.y])[0] ?? p.y) * xs.length + xs.indexOf(inOrder([p.x])[0] ?? p.x)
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
			if (
				done[each] === 0 &&
				(cost[each] ?? Infinity) < (state < 0 ? Infinity : (cost[state] ?? Infinity))
			) {
				state = each
			}
		}
		if (state < 0) {
			return null
		}
		if (state === goal) {
			const way: Array<Point> = []
			for (let each = state; each >= 0; each = before[each] ?? -1) {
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
		for (const [side, name] of SIDES.entries()) {
			// never back the way it came
			if (side === (going + 2) % 4) {
				continue
			}
			const out = OUT[name]
			// a turn on the spot, or a step straight on
			const turns = side !== going
			const c = column + (turns ? 0 : out.x),
				r = row + (turns ? 0 : out.y)
			if (c < 0 || r < 0 || c >= xs.length || r >= ys.length) {
				continue
			}
			const q = { x: xs[c] ?? 0, y: ys[r] ?? 0 }
			const half = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
			if (
				!turns &&
				(within(rooms[0], half) ||
					within(rooms[1], half) ||
					blocks.some((each) => within(each, half)))
			) {
				continue
			}
			// of two ways as good, the one that turns in the middle
			const aside = out.x === 0 ? Math.abs(p.x - middle.x) : Math.abs(p.y - middle.y)
			const sum =
				(cost[state] ?? Infinity) +
				(turns ? CORNER + aside * 0.001 : Math.abs(q.x - p.x) + Math.abs(q.y - p.y))
			const to = (r * xs.length + c) * 4 + side
			if (sum >= (cost[to] ?? Infinity)) {
				continue
			}
			cost[to] = sum
			before[to] = state
		}
	}
}

const inLine = (p: Point, q: Point, r: Point) =>
	(Math.abs(p.x - q.x) < 0.01 && Math.abs(q.x - r.x) < 0.01) ||
	(Math.abs(p.y - q.y) < 0.01 && Math.abs(q.y - r.y) < 0.01)

/** Only the corners: no place twice, and none in the middle of a run. */
export const corners = (points: ReadonlyArray<Point>): ReadonlyArray<Point> => {
	const apart = points.filter((p, i) => {
		const q = points[i - 1]
		return q === undefined || Math.abs(p.x - q.x) > 0.01 || Math.abs(p.y - q.y) > 0.01
	})
	return apart.filter((p, i) => {
		const before = apart[i - 1],
			after = apart[i + 1]
		return before === undefined || after === undefined || !inLine(before, p, after)
	})
}

// two shapes very near each other leave an end less than its gap
const most = (a: Box, b: Box, side: Side) => {
	const room = roomAt(a, b, side)
	return room > 0 ? room * 0.4 : Infinity
}

/**
 * The shapes in the way of an elbow, each with the room it is given: those near the two it joins, the
 * nearest first and not many. A shape that holds either end, or lies over one, is not in the way of
 * going from it. Its room is kept where an end is not in it: then the shape alone.
 */
const inTheWay = (
	from: Box,
	to: Box,
	around: Around,
	ends: readonly [Point, Point],
): ReadonlyArray<Box> => {
	const left = Math.min(from.x, to.x) - CLEAR,
		top = Math.min(from.y, to.y) - CLEAR
	const right = Math.max(from.x + from.w, to.x + to.w) + CLEAR,
		bottom = Math.max(from.y + from.h, to.y + to.h) + CLEAR
	const middle = { x: (left + right) / 2, y: (top + bottom) / 2 }
	return around(box(left, top, right - left, bottom - top))
		.filter(
			(each) =>
				each.w > 0 &&
				each.h > 0 &&
				each.x < right &&
				each.x + each.w > left &&
				each.y < bottom &&
				each.y + each.h > top &&
				!containsBox(each, from) &&
				!containsBox(each, to) &&
				// a shape over one of the two ends cannot be gone round
				!ends.some((end) => within(each, end)),
		)
		.toSorted((p, q) => {
			const [c, d] = [center(p), center(q)]
			return Math.hypot(c.x - middle.x, c.y - middle.y) - Math.hypot(d.x - middle.x, d.y - middle.y)
		})
		.slice(0, MOST_AROUND)
		.map((each) => {
			const room = {
				x: each.x - AROUND,
				y: each.y - AROUND,
				w: each.w + 2 * AROUND,
				h: each.h + 2 * AROUND,
			}
			return ends.some((end) => within(room, end)) ? each : room
		})
}

/**
 * The whole way of an elbow, its two ends first and last. `around` gives the other shapes that may
 * reach into a box, and may give more: the way keeps clear of the ones in its way, and is the way between the two alone where none
 * can be gone round.
 */
export const elbowWay = (
	from: ElbowEnd,
	to: ElbowEnd,
	around: Around = () => [],
): ReadonlyArray<Point> => {
	const leaves = from.side ?? facingSide(from.body, to.body),
		enters = to.side ?? facingSide(to.body, from.body)
	const a = from.meet(leaves, most(from.body, to.body, leaves)),
		b = to.meet(enters, most(to.body, from.body, enters))
	const rooms = [cleared(from.body, to.body), cleared(to.body, from.body)] as const
	const start = outTo(rooms[0], a, leaves),
		end = outTo(rooms[1], b, enters)
	const [left, right] = from.body.x <= to.body.x ? [from.body, to.body] : [to.body, from.body]
	const [above, below] = from.body.y <= to.body.y ? [from.body, to.body] : [to.body, from.body]
	// the middle of the room between them, where a way that turns once on each side turns
	const middle = { x: (left.x + left.w + right.x) / 2, y: (above.y + above.h + below.y) / 2 }
	const arrives = SIDES[(SIDES.indexOf(enters) + 2) % 4] ?? enters
	const blocks = inTheWay(from.body, to.body, around, [start, end])
	const way =
		(blocks.length === 0 ? null : wayRound(start, end, leaves, arrives, rooms, middle, blocks)) ??
		wayRound(start, end, leaves, arrives, rooms, middle, [])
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

// An elbow with turns of its own: a person moved a run of it, and it stays there. Its way is its
// corners in order, every run square to the next, so a run is told by how far across it is.

/** Which way a run goes; null when its two ends are one place, or it is not square. */
const axisOf = (p: Point, q: Point): "across" | "down" | null => {
	const dx = Math.abs(p.x - q.x),
		dy = Math.abs(p.y - q.y)
	return dy < 0.5 && dx >= 0.5 ? "across" : dx < 0.5 && dy >= 0.5 ? "down" : null
}

/** The side a shape is left by for its elbow's own first turn, read off the run after it; null when that does not say. */
export const sideToward = (body: Box, via: ReadonlyArray<Point>): Side | null => {
	const [first, second] = via
	if (first === undefined || second === undefined) {
		return null
	}
	const after = axisOf(first, second),
		c = center(body)
	return after === "down"
		? first.x >= c.x
			? "e"
			: "w"
		: after === "across"
			? first.y >= c.y
				? "s"
				: "n"
			: null
}

/** The corner next to an end, slid along the run after it until it is square to that end. */
const slid = (end: Point, corner: Point, next: Point): Point => {
	const after = axisOf(corner, next)
	return after === "down"
		? { x: corner.x, y: end.y }
		: after === "across"
			? { x: end.x, y: corner.y }
			: corner
}

/** An elbow's own turns as its two ends have them now: the runs between stay, and reach as far as the ends went. */
export const turnsBetween = (
	a: Point,
	via: ReadonlyArray<Point>,
	b: Point,
): ReadonlyArray<Point> => {
	const [v0, v1] = via
	if (v0 === undefined || v1 === undefined) {
		return via
	}
	const led = [slid(a, v0, v1), ...via.slice(1)]
	const last = led.length - 1
	// its place along is the end's; the way its run goes is read before the first corner slid
	const end = slid(b, via[last] ?? b, via[last - 1] ?? b)
	return [...led.slice(0, last), end]
}

/** The corners of an elbow with one of its runs moved to where `to` is across it. An end's own run leaves a short way out first. */
export const runMoved = (
	way: ReadonlyArray<Point>,
	run: number,
	to: Point,
): ReadonlyArray<Point> => {
	const p = way[run],
		q = way[run + 1]
	if (p === undefined || q === undefined) {
		return way.slice(1, -1)
	}
	const level = axisOf(p, q) === "across"
	const across = (each: Point): Point => (level ? { x: each.x, y: to.y } : { x: to.x, y: each.y })
	const long = Math.hypot(q.x - p.x, q.y - p.y)
	const stub = (from: Point, toward: Point): Point => {
		const out = long === 0 ? 0 : Math.min(CLEAR, long / 3) / long
		return { x: from.x + (toward.x - from.x) * out, y: from.y + (toward.y - from.y) * out }
	}
	const starts = run === 0 ? [stub(p, q)] : [],
		ends = run === way.length - 2 ? [stub(q, p)] : []
	return [
		...way.slice(1, run),
		...starts,
		across(starts[0] ?? p),
		across(ends[0] ?? q),
		...ends,
		...way.slice(run + 2, -1),
	]
}

const alike = (a: ReadonlyArray<Point>, b: ReadonlyArray<Point>) =>
	a.length === b.length &&
	a.every((p, i) => {
		const q = b[i]
		return q !== undefined && Math.abs(p.x - q.x) < 1 && Math.abs(p.y - q.y) < 1
	})

/**
 * The corners of an elbow with one of its runs let go, against the way it finds by itself (`free`).
 * Nothing is left of its own once that is the same way. A run out of an end goes with the short way
 * to it. One that can't be taken out alone takes the rest with it.
 */
export const runFreed = (
	way: ReadonlyArray<Point>,
	run: number,
	free: ReadonlyArray<Point>,
): ReadonlyArray<Point> => {
	const a = way[0],
		b = way.at(-1)
	if (a === undefined || b === undefined) {
		return way
	}
	const long = (i: number) => {
		const p = way[i],
			q = way[i + 1]
		return p === undefined || q === undefined ? 0 : Math.hypot(q.x - p.x, q.y - p.y)
	}
	const left = (): ReadonlyArray<Point> => {
		const own = free[run]
		if (free.length === 2 || own === undefined) {
			return []
		}
		if (way.length === free.length) {
			return runMoved(way, run, own)
		}
		// with six corners a run out of either end is the third: the short way out says which end it is
		const last = way.length - 4
		const first = run === 2 && (last !== 2 || long(0) <= long(way.length - 2))
		return first ? way.slice(3, -1) : run === last ? way.slice(1, -3) : []
	}
	const turns = corners([a, ...left(), b]).slice(1, -1)
	return turns.length < 2 || alike(turnsBetween(a, turns, b), free.slice(1, -1)) ? [] : turns
}
