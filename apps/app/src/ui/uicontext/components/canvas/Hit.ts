import { Schema } from "effect"
import { toScreen, toWorld } from "./Camera.ts"
import type { Camera } from "./Camera.ts"
import {
	center,
	containsBox,
	containsPoint,
	intersects,
	nearSegment,
	rotatePoint,
} from "./Geometry.ts"
import type { Box, Point } from "./Geometry.ts"
import { hitsOutlines, outlinesOf } from "./Path.ts"
import { insideRing, isLoop, lineThrough } from "./Line.ts"
import { ancestorsOf, connectorRoute, isConnector, isHidden, isLocked, boundsOf } from "./Scene.ts"
import type { HandleName, SceneIndex, Shape } from "./Scene.ts"

// What a point on the canvas lands on, from the scene alone: the shape under a pointer or a finger,
// the selection handle under it, and what a marquee takes. No host is involved, so the browser, a
// phone and a test pick exactly the same thing.

/** Whether a top-level frame acts as a board: its children are picked directly. */
export const isBoard = (shape: Shape) =>
	(shape.kind === "frame" || shape.kind === "component") && (shape.parent ?? null) === null

/** A point in a shape's own frame: its turn undone, and every turned parent's before it. */
const local = (index: SceneIndex, shape: Shape, point: Point): Point =>
	[...ancestorsOf(index, shape.id)]
		.reverse()
		.concat(shape)
		.reduce((p, s) => {
			const turn = s.rotation ?? 0
			return turn === 0 || isConnector(s) ? p : rotatePoint(p, center(s), -turn)
		}, point)

const nearPolyline = (p: Point, points: ReadonlyArray<Point>, r: number) => {
	if (points.length === 1) {
		return Math.hypot(p.x - points[0]!.x, p.y - points[0]!.y) <= r
	}
	for (let i = 1; i < points.length; i++) {
		if (nearSegment(p, points[i - 1]!, points[i]!, r)) {
			return true
		}
	}
	return false
}

/** The points a connector's line runs through, in world units. */
export const connectorLine = (index: SceneIndex, shape: Shape): ReadonlyArray<Point> => {
	const { a, b, via } = connectorRoute(index, shape)
	if (via !== undefined) {
		return lineThrough(a, via, b, shape.route)
	}
	if (shape.route === "elbow") {
		if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
			const mx = (a.x + b.x) / 2
			return [a, { x: mx, y: a.y }, { x: mx, y: b.y }, b]
		}
		const my = (a.y + b.y) / 2
		return [a, { x: a.x, y: my }, { x: b.x, y: my }, b]
	}
	return [a, b]
}

/**
 * Whether a world point lands on a shape itself, not counting what it holds. A line, an arrow or a
 * stroke of ink takes points within `reach` world units of it, so a thin line stays easy to hit.
 */
export const hitsShape = (
	index: SceneIndex,
	shape: Shape,
	point: Point,
	reach: number,
): boolean => {
	if (isConnector(shape)) {
		const line = connectorLine(index, shape)
		if (nearPolyline(point, line, Math.max(reach, (shape.strokeWidth ?? 2) / 2))) {
			return true
		}
		return (
			isLoop(shape) &&
			(shape.fills ?? []).some((f) => f.visible !== false) &&
			insideRing(point, line)
		)
	}
	const p = local(index, shape, point)
	if (shape.kind === "draw") {
		const width = (shape.strokeWidth ?? 2) * (shape.highlight === true ? 4 : 1)
		return nearPolyline(
			p,
			(shape.points ?? []).map(([x, y]) => ({ x: shape.x + x, y: shape.y + y })),
			Math.max(reach, width / 2),
		)
	}
	if (shape.kind === "path" && shape.path !== undefined) {
		const filled = (shape.fills ?? []).some((f) => f.visible !== false)
		return hitsOutlines(
			outlinesOf(shape),
			{ x: p.x - shape.x, y: p.y - shape.y },
			Math.max(reach, (shape.strokeWidth ?? 1) / 2),
			filled,
			shape.fillRule,
		)
	}
	const rx = shape.w / 2,
		ry = shape.h / 2
	const dx = p.x - (shape.x + rx),
		dy = p.y - (shape.y + ry)
	if (shape.kind === "ellipse") {
		return (
			rx > 0 &&
			ry > 0 &&
			(dx * dx) / ((rx + reach) * (rx + reach)) + (dy * dy) / ((ry + reach) * (ry + reach)) <= 1
		)
	}
	if (shape.kind === "diamond") {
		return Math.abs(dx) / (rx + reach) + Math.abs(dy) / (ry + reach) <= 1
	}
	return containsPoint({ x: shape.x, y: shape.y, w: shape.w, h: shape.h }, p)
}

/** A box, an ellipse or a diamond with no color and no words in it: there is nothing to it but its line. */
const isBare = (index: SceneIndex, shape: Shape) =>
	(shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond") &&
	!(shape.fills ?? []).some((f) => f.visible !== false) &&
	!(index.children.get(shape.id) ?? []).some((c) => c.kind === "text")

/** Whether a world point is on a box's, an ellipse's or a diamond's line, or within `reach` of it on either side. */
export const onOutline = (
	index: SceneIndex,
	shape: Shape,
	point: Point,
	reach: number,
): boolean => {
	const p = local(index, shape, point)
	// the line is drawn inside the shape's box: its middle is half its width in
	const half = (shape.strokeWidth ?? 2) / 2
	const rx = Math.max(1, shape.w / 2 - half),
		ry = Math.max(1, shape.h / 2 - half)
	const c = center(shape),
		near = reach + half
	if (shape.kind === "ellipse") {
		const around = Array.from({ length: 65 }, (_, i) => ({
			x: c.x + rx * Math.cos((i / 32) * Math.PI),
			y: c.y + ry * Math.sin((i / 32) * Math.PI),
		}))
		return nearPolyline(p, around, near)
	}
	if (shape.kind === "diamond") {
		const top = { x: c.x, y: c.y - ry }
		return nearPolyline(
			p,
			[top, { x: c.x + rx, y: c.y }, { x: c.x, y: c.y + ry }, { x: c.x - rx, y: c.y }, top],
			near,
		)
	}
	// how far from a rounded box's edge, less than nothing inside it
	const r = Math.min(shape.radius ?? 0, Math.min(shape.w, shape.h) / 4)
	const qx = Math.abs(p.x - c.x) - rx + r,
		qy = Math.abs(p.y - c.y) - ry + r
	return (
		Math.abs(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r) <=
		near
	)
}

/** Whether a clipping frame around the shape cuts the point off. */
const clippedAt = (index: SceneIndex, shape: Shape, point: Point) =>
	ancestorsOf(index, shape.id).some(
		(a) =>
			a.clip === true && !containsPoint({ x: a.x, y: a.y, w: a.w, h: a.h }, local(index, a, point)),
	)

export interface HitOptions {
	/** the camera's zoom: how far a screen pixel reaches in the world */
	readonly zoom: number
	/** how far from a thin line still hits it, in screen pixels: 4 for a mouse, 12 for a finger */
	readonly slop?: number
	/** a shape with no color and no words is found on its line only, so what it goes round can be reached */
	readonly outline?: boolean
}

/**
 * The deepest shape under a world point, the one drawn on top: what a press lands on before the
 * selection rules apply (`pickTarget`). Hidden shapes and what a clipping frame hides are skipped;
 * locked shapes are found, so the rules can refuse them.
 */
export const shapeAt = (index: SceneIndex, point: Point, options: HitOptions): string | null => {
	const reach = (options.slop ?? 4) / options.zoom
	const visit = (parent: string | null): string | null => {
		const kids = index.children.get(parent) ?? []
		for (let i = kids.length - 1; i >= 0; i--) {
			const shape = kids[i]!
			if (shape.hidden === true) {
				continue
			}
			const inner = visit(shape.id)
			if (inner !== null) {
				return inner
			}
			const hit =
				options.outline === true && isBare(index, shape)
					? onOutline(index, shape, point, reach)
					: hitsShape(index, shape, point, reach) ||
						(options.outline === true && isBoard(shape) && onOutline(index, shape, point, reach))
			if (hit && !clippedAt(index, shape, point)) {
				return shape.id
			}
		}
		return null
	}
	return visit(null)
}

/**
 * What a pointer is on, given the shape the browser found under it: the inside of a shape with no
 * color and no words is looked through, to what it goes round; its line is found from just beside
 * it. With nothing under it a shape already picked still counts, so it can be dragged by its middle.
 * A frame's line is found from beside it too (`onFrame`).
 */
export const aimedAt = (
	index: SceneIndex,
	seen: string | null,
	point: Point,
	options: HitOptions & { readonly picked: ReadonlyArray<string> },
): string | null => {
	const shape = seen === null ? undefined : index.byId.get(seen)
	if (
		shape !== undefined &&
		(!isBare(index, shape) || onOutline(index, shape, point, (options.slop ?? 4) / options.zoom))
	) {
		return seen
	}
	const under = shapeAt(index, point, { ...options, outline: true })
	if (shape !== undefined) {
		return under ?? (options.picked.includes(shape.id) ? shape.id : null)
	}
	const found = under === null ? undefined : index.byId.get(under)
	return found !== undefined && (isBare(index, found) || isBoard(found)) ? found.id : seen
}

/** Whether a point is on a frame's line: it picks the frame, where the room inside it picks nothing. */
export const onFrame = (
	index: SceneIndex,
	id: string | null,
	point: Point,
	options: HitOptions,
): boolean => {
	const shape = id === null ? undefined : index.byId.get(id)
	return (
		shape !== undefined &&
		isBoard(shape) &&
		!isLocked(index, shape) &&
		onOutline(index, shape, point, (options.slop ?? 4) / options.zoom)
	)
}

/** How near a shape a design's arrow attaches to it, in screen pixels: it need not land inside. */
export const ATTACH_PX = 8

/**
 * The shape an arrow's end at a world point attaches to though it missed it: the topmost shape of
 * the page, or of the board under the point, within `reach` of it. Not another arrow or a stroke of
 * ink, nothing hidden or locked, and not a board.
 */
export const attachNear = (index: SceneIndex, point: Point, reach: number): string | null => {
	const top = (index.children.get(null) ?? []).flatMap((s) =>
		!isBoard(s)
			? [s]
			: s.hidden !== true && containsPoint(s, point)
				? (index.children.get(s.id) ?? [])
				: [],
	)
	for (let i = top.length - 1; i >= 0; i--) {
		const shape = top[i]!
		if (
			shape.hidden === true ||
			isConnector(shape) ||
			shape.kind === "draw" ||
			isBoard(shape) ||
			isLocked(index, shape)
		) {
			continue
		}
		if (
			hitsShape(
				index,
				{
					...shape,
					x: shape.x - reach,
					y: shape.y - reach,
					w: shape.w + reach * 2,
					h: shape.h + reach * 2,
				},
				point,
				0,
			)
		) {
			return shape.id
		}
	}
	return null
}

/**
 * The shape a click on `leafId` selects: inside the entered container, its child; Mod picks the leaf;
 * otherwise the topmost shape, or a board's child. A board's empty area picks nothing.
 */
export const pickTarget = (
	index: SceneIndex,
	leafId: string | null,
	scope: string | null,
	deep: boolean,
): string | null => {
	if (leafId === null) {
		return null
	}
	const leaf = index.byId.get(leafId)
	if (leaf === undefined || isLocked(index, leaf)) {
		return null
	}
	const chain = [leaf, ...ancestorsOf(index, leaf.id)]
	if (deep) {
		return leaf.id
	}
	if (scope !== null) {
		const at = chain.findIndex((s) => s.id === scope)
		if (at > 0) {
			return chain[at - 1]!.id
		}
		if (at === 0) {
			return null
		}
	}
	const root = chain.at(-1)!
	if (isBoard(root)) {
		if (chain.length > 1) {
			const child = chain.at(-2)!
			// a component set is a board whose components are boards of their own
			if (root.componentSet === true && chain.length > 2) {
				return chain.at(-3)!.id
			}
			return child.id
		}
		return (index.children.get(root.id) ?? []).length === 0 ? root.id : null
	}
	return root.id
}

/** What a press at a world point selects, by the same rules as a click: `shapeAt`, then `pickTarget`. */
export const pickAt = (
	index: SceneIndex,
	point: Point,
	options: HitOptions & { readonly scope?: string | null; readonly deep?: boolean },
) => pickTarget(index, shapeAt(index, point, options), options.scope ?? null, options.deep ?? false)

/** The shapes a marquee in `scope` can select: the scope's children, or the page's (boards open up). */
export const marqueeCandidates = (index: SceneIndex, scope: string | null): ReadonlyArray<Shape> =>
	(index.children.get(scope) ?? []).filter((s) => !isHidden(index, s) && !isLocked(index, s))

/** What a marquee takes: what it touches, or only what is wholly inside it. */
export const MarqueeTakes = /* @__PURE__ */ Schema.Literals(["touched", "enclosed"])
export type MarqueeTakes = typeof MarqueeTakes.Type

/** What a marquee over `area` (world units) selects in `scope`. */
export const shapesIn = (
	index: SceneIndex,
	area: Box,
	scope: string | null = null,
	takes: MarqueeTakes = "touched",
): ReadonlyArray<Shape> =>
	marqueeCandidates(index, scope).filter((s) =>
		takes === "enclosed"
			? containsBox(area, boundsOf(index, s))
			: intersects(boundsOf(index, s), area),
	)

/** A selection box's corners on screen, clockwise from the top left, turned with it. */
export const cornersOnScreen = (
	camera: Camera,
	b: Box,
	rotation: number,
): readonly [Point, Point, Point, Point] => {
	const c = center(b)
	const at = (p: Point) => toScreen(camera, rotatePoint(p, c, rotation))
	return [
		at({ x: b.x, y: b.y }),
		at({ x: b.x + b.w, y: b.y }),
		at({ x: b.x + b.w, y: b.y + b.h }),
		at({ x: b.x, y: b.y + b.h }),
	]
}

const midpoint = (a: Point, z: Point) => ({ x: (a.x + z.x) / 2, y: (a.y + z.y) / 2 })

/** Where each of a selection box's eight handles is on screen. */
export const handlePoints = (
	camera: Camera,
	b: Box,
	rotation: number,
): Readonly<Record<HandleName, Point>> => {
	const [nw, ne, se, sw] = cornersOnScreen(camera, b, rotation)
	return {
		nw,
		ne,
		se,
		sw,
		n: midpoint(nw, ne),
		e: midpoint(ne, se),
		s: midpoint(se, sw),
		w: midpoint(sw, nw),
	}
}

/** How far above the box's top edge its turn handle's middle is, in screen pixels. */
export const TURN_PX = 16

/** Where the turn handle is on screen: straight out from the middle of the box's top edge, turned with it. */
export const turnPoint = (camera: Camera, b: Box, rotation: number): Point => {
	const { n } = handlePoints(camera, b, rotation)
	const out = rotatePoint({ x: 0, y: -TURN_PX }, { x: 0, y: 0 }, rotation)
	return { x: n.x + out.x, y: n.y + out.y }
}

export interface HandleOptions {
	readonly resizable: boolean
	readonly rotatable: boolean
	/** how far from a handle still grabs it, in screen pixels: 6 for a mouse, 22 for a finger */
	readonly reach?: number
}

const distance = (a: Point, z: Point) => Math.hypot(z.x - a.x, z.y - a.y)

/**
 * The selection handle under a screen point: a corner, then an edge, then the turn handle above the
 * box or the rotate zone just beyond a corner. Null when the point misses them all, so the press falls to the shapes.
 */
export const handleAt = (
	camera: Camera,
	b: Box,
	rotation: number,
	screen: Point,
	options: HandleOptions,
): HandleName | "rotate" | null => {
	const reach = options.reach ?? 6
	const at = handlePoints(camera, b, rotation)
	const near = (p: Point, r: number) => Math.hypot(screen.x - p.x, screen.y - p.y) <= r
	const corners = ["nw", "ne", "se", "sw"] as const
	if (options.resizable) {
		const hit = corners.find((name) => near(at[name], reach))
		if (hit !== undefined) {
			return hit
		}
		const edges: ReadonlyArray<readonly [HandleName, Point, Point]> = [
			["n", at.nw, at.ne],
			["e", at.ne, at.se],
			["s", at.se, at.sw],
			["w", at.sw, at.nw],
		]
		// a small box keeps its edges for moving: only a box wide enough on screen gives them up, and a
		// thin one takes a press inside it as a move, not a resize from the edge
		const inside = containsPoint(b, rotatePoint(toWorld(camera, screen), center(b), -rotation))
		const edge = edges.find(([name, a, z]) => {
			const across = name === "n" || name === "s" ? distance(at.ne, at.se) : distance(at.nw, at.ne)
			return (
				distance(a, z) > reach * 4 &&
				(!inside || across > reach * 4) &&
				nearSegment(screen, a, z, reach / 2 + 2)
			)
		})
		if (edge !== undefined) {
			return edge[0]
		}
	}
	if (options.rotatable && near(turnPoint(camera, b, rotation), reach)) {
		return "rotate"
	}
	// the rotate zones lie outside the box: a press inside it moves
	if (
		options.rotatable &&
		!containsPoint(b, rotatePoint(toWorld(camera, screen), center(b), -rotation))
	) {
		const c = toScreen(camera, center(b))
		const turn = corners.find((name) => {
			const p = at[name]
			const len = Math.hypot(p.x - c.x, p.y - c.y) || 1
			return near(
				{ x: p.x + ((p.x - c.x) / len) * (reach + 4), y: p.y + ((p.y - c.y) / len) * (reach + 4) },
				reach + 4,
			)
		})
		if (turn !== undefined) {
			return "rotate"
		}
	}
	return null
}
