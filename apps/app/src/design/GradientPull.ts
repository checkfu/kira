import type { Gradient, GradientShape, GradientStop, Percents } from "./Gradient.ts"
import { stopMoved } from "./GradientStops.ts"
import { SNAP_REACH } from "./Snap.ts"

// Where a gradient's handles are on the layer it fills, and what carrying one makes of it. In the
// layer's own pixels from its top left corner, before any turn: x to the right, y down.

interface Point {
	readonly x: number
	readonly y: number
}

export interface Size {
	readonly width: number
	readonly height: number
}

/** A handle, by what it carries. */
export type Pull =
	/** the first and the last stop of a linear one: each turns it and sets how far it reaches */
	| "start"
	| "end"
	/** a stop between those, which slides along the line: its index */
	| `stop:${number}`
	| "center"
	| "radius-x"
	| "radius-y"
	| "reach"
	/** where a conic one starts */
	| "angle"

const isStop = (pull: string): pull is `stop:${number}` => /^stop:\d+$/u.test(pull)
const PULLS = ["start", "end", "center", "radius-x", "radius-y", "reach", "angle"] as const

/** A handle's name as its element holds it, read back. */
export const pullOf = (name: string | undefined): Pull | undefined =>
	name !== undefined && isStop(name) ? name : PULLS.find((pull) => pull === name)

export interface Handles {
	/** what is drawn between the handles */
	readonly lines: ReadonlyArray<{ readonly from: Point; readonly to: Point }>
	readonly ellipse: { readonly center: Point; readonly radius: Point } | null
	readonly pulls: ReadonlyArray<{
		readonly pull: Pull
		readonly at: Point
		readonly color?: string
	}>
}

const tenth = (value: number) => Math.round(value * 10) / 10

/** The way an angle runs, as CSS has it: 0 up, 90 to the right. */
const wayOf = (angle: number): Point => {
	const turn = (angle * Math.PI) / 180
	return { x: Math.sin(turn), y: -Math.cos(turn) }
}

const angleTo = (from: Point, to: Point): number =>
	tenth(((((Math.atan2(to.x - from.x, from.y - to.y) * 180) / Math.PI) % 360) + 360) % 360) % 360

/** A linear gradient's line: through the middle, as long as its corners' colors need. */
const lineOf = (angle: number, size: Size) => {
	const way = wayOf(angle)
	const middle = { x: size.width / 2, y: size.height / 2 }
	const length = Math.abs(size.width * way.x) + Math.abs(size.height * way.y)
	return {
		/** the place of a percentage along it */
		at: (percent: number): Point => {
			const far = (percent / 100 - 0.5) * length
			return { x: middle.x + way.x * far, y: middle.y + way.y * far }
		},
		/** how far along it the nearest place to a point is, in percent */
		along: (point: Point): number =>
			(((point.x - middle.x) * way.x + (point.y - middle.y) * way.y) / Math.max(1, length) + 0.5) *
			100,
	}
}

const placed = (at: Percents, size: Size): Point => ({
	x: (at.x / 100) * size.width,
	y: (at.y / 100) * size.height,
})

/** How far from its center a conic gradient's angle is carried: inside the layer, clear of the center. */
const armOf = (size: Size): number => Math.max(24, Math.min(size.width, size.height) * 0.35)

/** How far a circle reaches on a layer of this size, in its pixels. */
const reachOf = (shape: Extract<GradientShape, { readonly _tag: "Circle" }>, size: Size) => {
	if (typeof shape.reach === "number") {
		return shape.reach
	}
	const at = placed(shape.center, size)
	const across = [Math.abs(at.x), Math.abs(size.width - at.x)]
	const down = [Math.abs(at.y), Math.abs(size.height - at.y)]
	switch (shape.reach) {
		case "farthest-corner":
			return Math.hypot(Math.max(...across), Math.max(...down))
		case "closest-corner":
			return Math.hypot(Math.min(...across), Math.min(...down))
		case "farthest-side":
			return Math.max(...across, ...down)
		case "closest-side":
			return Math.min(...across, ...down)
	}
}

/** A gradient's handles on a layer of this size. */
export const handlesOf = ({ shape, stops }: Gradient, size: Size): Handles => {
	if (shape._tag === "Linear") {
		const line = lineOf(shape.angle, size)
		const last = stops.length - 1
		const from = line.at(stops[0]?.at ?? 0)
		const to = line.at(stops[last]?.at ?? 100)
		return {
			lines: [{ from, to }],
			ellipse: null,
			pulls: stops.map((stop, index) => ({
				pull: index === 0 ? "start" : index === last ? "end" : (`stop:${index}` as const),
				at: line.at(stop.at),
				color: stop.color,
			})),
		}
	}
	const center = placed(shape.center, size)
	if (shape._tag === "Conic") {
		const way = wayOf(shape.angle)
		const arm = armOf(size)
		const at = { x: center.x + way.x * arm, y: center.y + way.y * arm }
		return {
			lines: [{ from: center, to: at }],
			ellipse: null,
			pulls: [
				{ pull: "center", at: center },
				{ pull: "angle", at },
			],
		}
	}
	if (shape._tag === "Circle") {
		const far = reachOf(shape, size)
		const at = { x: center.x + far, y: center.y }
		return {
			lines: [{ from: center, to: at }],
			ellipse: { center, radius: { x: far, y: far } },
			pulls: [
				{ pull: "center", at: center },
				{ pull: "reach", at },
			],
		}
	}
	const radius = placed(shape.radius, size)
	const across = { x: center.x + radius.x, y: center.y }
	const down = { x: center.x, y: center.y + radius.y }
	return {
		lines: [
			{ from: center, to: across },
			{ from: center, to: down },
		],
		ellipse: { center, radius },
		pulls: [
			{ pull: "center", at: center },
			{ pull: "radius-x", at: across },
			{ pull: "radius-y", at: down },
		],
	}
}

const near = (value: number, length: number) =>
	[0, length / 2, length].find((line) => Math.abs(line - value) <= SNAP_REACH) ?? value

/** A point on the layer's edges, middle or corners when it is near one, each way by itself. */
const snappedTo = (point: Point, size: Size): Point => {
	return { x: near(point.x, size.width), y: near(point.y, size.height) }
}

/** The stops stretched so the first and the last are at these places, the rest keeping their share. */
const stretched = (
	stops: ReadonlyArray<GradientStop>,
	first: number,
	last: number,
): ReadonlyArray<GradientStop> => {
	const from = stops[0]?.at ?? 0
	const length = (stops.at(-1)?.at ?? 100) - from
	return stops.map((stop, index) => ({
		...stop,
		at: tenth(
			first +
				(last - first) *
					(length === 0 ? index / Math.max(1, stops.length - 1) : (stop.at - from) / length),
		),
	}))
}

/** The least a radial gradient reaches, in percent: less is a hard edge no one can take hold of. */
const LEAST_REACH = 1

const reach = (far: number, length: number) =>
	Math.max(LEAST_REACH, tenth((Math.abs(far) / Math.max(1, length)) * 100))

/** The gradient with one of its handles carried to a point; the same one when that says nothing. */
export const pulled = (gradient: Gradient, pull: Pull, to: Point, size: Size): Gradient => {
	const { shape, stops } = gradient
	const point = snappedTo(to, size)
	if (shape._tag === "Linear") {
		const line = lineOf(shape.angle, size)
		if (isStop(pull)) {
			return stopMoved(gradient, Number(pull.slice("stop:".length)), line.along(to))
		}
		if (pull !== "start" && pull !== "end") {
			return gradient
		}
		// the other end stays where it is, and the line is drawn from it to the point
		const other = line.at(pull === "start" ? (stops.at(-1)?.at ?? 100) : (stops[0]?.at ?? 0))
		if (Math.hypot(point.x - other.x, point.y - other.y) < 1) {
			return gradient
		}
		const [from, until] = pull === "start" ? [point, other] : [other, point]
		const angle = angleTo(from, until)
		const turned = lineOf(angle, size)
		return {
			...gradient,
			shape: { ...shape, angle },
			stops: stretched(stops, turned.along(from), turned.along(until)),
		}
	}
	if (pull === "center") {
		return {
			...gradient,
			shape: {
				...shape,
				center: {
					x: tenth((point.x / Math.max(1, size.width)) * 100),
					y: tenth((point.y / Math.max(1, size.height)) * 100),
				},
			},
		}
	}
	const center = placed(shape.center, size)
	if (shape._tag === "Conic") {
		return pull === "angle" && Math.hypot(to.x - center.x, to.y - center.y) >= 1
			? { ...gradient, shape: { ...shape, angle: angleTo(center, point) } }
			: gradient
	}
	if (shape._tag === "Circle") {
		return pull === "reach"
			? {
					...gradient,
					shape: {
						...shape,
						reach: Math.max(1, tenth(Math.hypot(point.x - center.x, point.y - center.y))),
					},
				}
			: gradient
	}
	return pull === "radius-x"
		? {
				...gradient,
				shape: { ...shape, radius: { ...shape.radius, x: reach(point.x - center.x, size.width) } },
			}
		: pull === "radius-y"
			? {
					...gradient,
					shape: {
						...shape,
						radius: { ...shape.radius, y: reach(point.y - center.y, size.height) },
					},
				}
			: gradient
}
