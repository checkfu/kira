import { Data, Schema } from "effect"
import { toScreen, toWorld } from "./Camera.ts"
import type { Camera } from "./Camera.ts"
import {
	center,
	containsBox,
	containsPoint,
	intersects,
	nearSegment,
	rotatePoint,
} from "@kira/board/SketchGeometry"
import type { Box, Point } from "@kira/board/SketchGeometry"
import { turnOver, unturned } from "@kira/board/SketchTurn"
import { insideRing, isLoop, lineThrough } from "./Line.ts"
import { hitsOutlines, outlinesOf } from "./Path.ts"
import {
	ancestorsOf,
	connectorRoute,
	isConnector,
	isHidden,
	isLocked,
	boundsOf,
	namedSide,
	boxKept,
	onBoard,
	selectionBounds,
} from "./Scene.ts"
import type { HandleName, SceneIndex, Shape } from "./Scene.ts"
import type { SpacingHandle } from "./Spacing.ts"
import type { CanvasTool } from "./Viewport.core.ts"

// What a point on the canvas lands on, from the scene alone: the shape under a pointer or a finger,
// the selection handle under it, and what a marquee takes. No host is involved, so the browser, a
// phone and a test pick exactly the same thing.

/** Whether a top-level frame acts as a board: its children are picked directly. */
export const isBoard = (shape: Shape) =>
	(shape.kind === "frame" || shape.kind === "component") && (shape.parent ?? null) === null

/** A point of the board as a shape has it: its own turn undone, and that of everything it is in. */
export const local = (index: SceneIndex, shape: Shape, point: Point): Point =>
	rotatePoint(unturned(turnOver(index, shape), point), center(shape), -(shape.rotation ?? 0))

const nearPolyline = (p: Point, points: ReadonlyArray<Point>, r: number) => {
	const [only, ...more] = points
	if (only !== undefined && more.length === 0) {
		return Math.hypot(p.x - only.x, p.y - only.y) <= r
	}
	for (const [i, q] of more.entries()) {
		if (nearSegment(p, points[i] ?? q, q, r)) {
			return true
		}
	}
	return false
}

/** The points a connector's line runs through, where they are seen on the board. */
export const connectorLine = (index: SceneIndex, shape: Shape): ReadonlyArray<Point> =>
	onBoard(index, shape, lineKept(index, shape))

/** The points a connector's line runs through, as the line is kept: before the turn of what it is in. */
export const lineKept = (index: SceneIndex, shape: Shape): ReadonlyArray<Point> => {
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

/**
 * A box, an ellipse or a diamond with no color in it and nothing it holds: there is nothing to it
 * but its line. Words, a sticky or a picture it holds make it a box with an inside of its own.
 */
const isBare = (index: SceneIndex, shape: Shape) =>
	(shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond") &&
	!(shape.fills ?? []).some((f) => f.visible !== false) &&
	!(index.children.get(shape.id) ?? []).some(
		(c) => c.kind === "text" || c.kind === "sticky" || c.kind === "image",
	)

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
	/** how far from a thin line still hits it, in screen pixels (`HIT` for a mouse, `HIT_COARSE` for a finger): the same at every zoom */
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
	const reach = (options.slop ?? HIT) / options.zoom
	const visit = (parent: string | null): string | null => {
		const kids = index.children.get(parent) ?? []
		for (const shape of kids.toReversed()) {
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
			: s.hidden !== true && containsPoint(s, local(index, s, point))
				? (index.children.get(s.id) ?? [])
				: [],
	)
	for (const shape of top.toReversed()) {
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
			return (chain[at - 1] ?? leaf).id
		}
		if (at === 0) {
			return null
		}
	}
	const root = chain.at(-1) ?? leaf
	if (isBoard(root)) {
		if (chain.length > 1) {
			const child = chain.at(-2) ?? leaf
			// a component set is a board whose components are boards of their own
			if (root.componentSet === true && chain.length > 2) {
				return (chain.at(-3) ?? child).id
			}
			return child.id
		}
		return (index.children.get(root.id) ?? []).length === 0 ? root.id : null
	}
	return root.id
}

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
): HandleName | "rotate" | "link" | null => {
	const reach = options.reach ?? 6
	const at = handlePoints(camera, b, rotation)
	const near = (p: Point, r: number) => Math.hypot(screen.x - p.x, screen.y - p.y) <= r
	const corners = ["nw", "ne", "se", "sw"] as const
	if (options.resizable) {
		// a box too small on the screen to have a corner apart from its middle keeps itself for
		// moving: its corners are taken from outside it alone, as its sides are
		const small = Math.min(distance(at.nw, at.ne), distance(at.ne, at.se)) <= reach * 4
		const inside =
			small && containsPoint(b, rotatePoint(toWorld(camera, screen), center(b), -rotation))
		const hit = inside ? undefined : corners.find((name) => near(at[name], reach))
		if (hit !== undefined) {
			return hit
		}
		const edges: ReadonlyArray<readonly [HandleName, Point, Point]> = [
			["n", at.nw, at.ne],
			["e", at.ne, at.se],
			["s", at.se, at.sw],
			["w", at.sw, at.nw],
		]
		// a side is taken hold of by its outside half alone: from a reach outside the edge to a
		// pixel inside it, and only when the side is wide enough on screen — a narrow side keeps
		// itself for moving, and a press inside the box moves, never resizes
		const edge = edges.find(([name, a, z]) => {
			const len = distance(a, z)
			if (len <= reach * 4) {
				return false
			}
			const ux = (z.x - a.x) / len
			const uy = (z.y - a.y) / len
			// along the edge, between its ends
			const t = (screen.x - a.x) * ux + (screen.y - a.y) * uy
			if (t < 0 || t > len) {
				return false
			}
			// out from the edge, whose corners run clockwise: past a pixel inside it is the box's
			// own inside
			const d = (screen.x - a.x) * uy - (screen.y - a.y) * ux
			return d <= reach && d > -1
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
// ——— What a press lands on ———

/** How far a press reaches, in screen pixels, the same at every zoom: a mouse or a pen less, a finger more. */
export const HIT = 6
export const HIT_COARSE = 12

/** The handles a press can take hold of, by the names they are drawn with. */
export type PressedHandle =
	| HandleName
	| "rotate"
	| "link"
	| SpacingHandle
	| `point-${number}`
	| `mid-${number}`
	| "end-from"
	| "end-to"

/** The handles a selection shows, said from the scene: what is drawn is what a press takes. */
export interface SelectionHandles {
	/** the box whose corners, edges and turn are drawn, turned as drawn; none while a line is in hand */
	readonly box: {
		readonly b: Box
		readonly rotation: number
		readonly resizable: boolean
		readonly rotatable: boolean
	} | null
	/** the prototype's link, where it is drawn */
	readonly link: Point | null
	/** the paddings and gaps a drag sets, each with the middle of its bar and which way it runs */
	readonly spacing: ReadonlyArray<{
		readonly handle: SpacingHandle
		readonly at: Point
		readonly axis: "h" | "v"
	}>
	/** the line in hand: its points (a line being edited), the middles of its runs, and its ends */
	readonly line: {
		readonly points: ReadonlyArray<Point>
		readonly mids: ReadonlyArray<{ readonly run: number; readonly at: Point }>
		readonly ends: readonly [Point, Point] | null
		/** how far across the line is on the screen, its longer side: a loop's ends meet, and it is not short */
		readonly span: number
	}
}

/**
 * What a press at a screen point lands on. One decider for every path that asks: a press, a hover,
 * a menu, an eraser, an arrow's end (I6).
 */
export type Aim = Data.TaggedEnum<{
	/** a handle of the picked selection */
	Handle: { handle: PressedHandle }
	/** inside what is picked: the press moves the selection, whatever lies under it */
	Selection: {
		ids: ReadonlyArray<string>
		/** the shape the press was found on, whose root the press would carry */
		leaf: string | null
	}
	/** a shape by its line, its inside or its name */
	Shape: { id: string; title: boolean; leaf: string }
	/** an empty shape that holds others: its click is its own, and a drag in it draws a box */
	Container: { id: string; scope: string | null }
	/** the canvas itself: a selection box */
	Canvas: { scope: string | null; leaf: string | null }
}>
export const Aim = Data.taggedEnum<Aim>()

export interface AimInput {
	readonly tool: CanvasTool
	/** a mouse or a pen reaches `HIT`, a finger `HIT_COARSE` */
	readonly fine: boolean
	readonly selection: ReadonlyArray<string>
	readonly scope: string | null
	/** Mod, or whoever looks closely: what is under is picked, not what holds it */
	readonly deep: boolean
	/** a whiteboard looks through an empty shape's middle, and takes a frame by its line */
	readonly sketch: boolean
	readonly edit: boolean
	/** the second press of a double, which opens what it is on */
	readonly double: boolean
	/** Shift, which adds to a pick and never moves what is picked by pressing it */
	readonly shift: boolean
	/** the handles drawn over the scene, or none for the tools that draw */
	readonly handles: SelectionHandles | null
}

/**
 * The smallest empty shape the point is inside, by its true outline (an ellipse's curve, a
 * diamond's sides, a turned box's turn): the one a press means when it lands in a room of
 * several, whose middle is looked through. The topmost of equals.
 */
export const bareAt = (index: SceneIndex, point: Point): Shape | null => {
	let smallest: Shape | null = null
	const visit = (parent: string | null) => {
		for (const shape of index.children.get(parent) ?? []) {
			if (shape.hidden === true) {
				continue
			}
			visit(shape.id)
			if (
				isBare(index, shape) &&
				hitsShape(index, shape, point, 0) &&
				!clippedAt(index, shape, point) &&
				(smallest === null || shape.w * shape.h <= smallest.w * smallest.h)
			) {
				smallest = shape
			}
		}
	}
	visit(null)
	return smallest
}

/**
 * Whether an empty shape holds anything: a shape of its parent's whose bounds reach into it, past
 * its own line. One that holds nothing behaves like a filled one (a press picks it, a drag moves
 * it); one that holds things is a container drawn round them, and its inside stays theirs.
 */
export const enclosesNothing = (index: SceneIndex, shape: Shape): boolean => {
	const band = (shape.strokeWidth ?? 2) / 2 + 1
	const inside = {
		x: shape.x + band,
		y: shape.y + band,
		w: shape.w - band * 2,
		h: shape.h - band * 2,
	}
	for (const each of index.children.get(shape.parent ?? null) ?? []) {
		if (each.id !== shape.id && each.hidden !== true && intersects(boxKept(index, each), inside)) {
			return false
		}
	}
	return true
}

/** Where a frame's name is written, on screen: a press there picks the frame, as the words do. */
export const frameTitleAt = (index: SceneIndex, camera: Camera, screen: Point): string | null => {
	const tops = index.children.get(null) ?? []
	for (const f of tops.toReversed()) {
		if (!((f.kind === "frame" || f.kind === "component") && f.hidden !== true)) {
			continue
		}
		// too short a side writes its name nowhere, and a name is as long as the side
		const side = namedSide(f)
		const long = side.length * camera.zoom
		if (long < 24) {
			continue
		}
		const at = toScreen(camera, side.at)
		const p = rotatePoint(screen, at, -side.turn)
		if (p.x >= at.x && p.x <= at.x + long && p.y >= at.y - 20 && p.y <= at.y) {
			return f.id
		}
	}
	return null
}

/**
 * What a press at a screen point is on, from the scene alone. In order: the handles drawn over
 * it; the frame's name; inside what is already picked, which moves the selection whatever lies
 * under it; shapes by their geometry — an empty shape by its line, its middle looked through to
 * what it holds; and, when nothing is there but empty middles, an empty shape that holds nothing
 * behaves like a filled one, and one that holds things keeps them in reach and takes a click for
 * itself.
 */
export const aim = (index: SceneIndex, camera: Camera, screen: Point, input: AimInput): Aim => {
	// the reach in screen pixels, which shapeAt turns into the world's; `reach` is the same in the world
	const slop = input.fine ? HIT : HIT_COARSE
	const reach = slop / camera.zoom
	const world = toWorld(camera, screen)
	const h = input.handles
	if (h !== null) {
		const on = handleUnder(h, camera, screen, input.fine)
		if (on !== null) {
			return Aim.Handle({ handle: on })
		}
	}
	if (input.tool === "select" || input.tool === "comment") {
		const title = frameTitleAt(index, camera, screen)
		if (title !== null) {
			return Aim.Shape({ id: title, title: true, leaf: title })
		}
	}
	const found = shapeAt(index, world, { zoom: camera.zoom, slop, outline: input.sketch })
	// inside what is picked: the press moves the selection, whatever lies under it. A picked
	// frame keeps its room for the marquee (what is in it stays in reach), and a press on one of
	// its own reaches into it; anything else a selected shape's box covers — an empty middle, a
	// member of a picked group, a shape drawn under — moves the selection
	// a second press of a double is no different at its first move: what was picked moves, and
	// what a double opens opens only when the press comes to rest
	if (input.tool === "select" && !input.deep && !input.shift && input.selection.length > 0) {
		const root = found !== null ? pickTarget(index, found, input.scope, false) : null
		if (root !== null) {
			const held = [root, ...ancestorsOf(index, root).map((a) => a.id)].find((id) =>
				input.selection.includes(id),
			)
			const shape = held === undefined ? undefined : index.byId.get(held)
			if (held !== undefined && shape !== undefined && !isBoard(shape)) {
				return Aim.Selection({ ids: input.selection, leaf: found })
			}
		}
		const covered = input.selection.some((id) => {
			const s = index.byId.get(id)
			return s !== undefined && !isBoard(s) && containsPoint(boundsOf(index, s), world)
		})
		if (covered) {
			return Aim.Selection({ ids: input.selection, leaf: found })
		}
		if (input.selection.length > 1) {
			const bounds = selectionBounds(index, input.selection)
			if (bounds !== null && containsPoint(bounds, world)) {
				return Aim.Selection({ ids: input.selection, leaf: found })
			}
		}
	}
	const shape = found === null ? undefined : index.byId.get(found)
	if (found !== null && shape !== undefined) {
		// a frame is its line: the room inside it marquees, taken up by nothing
		if (input.sketch && isBoard(shape) && onOutline(index, shape, world, reach)) {
			return Aim.Shape({ id: found, title: false, leaf: found })
		}
		const root = pickTarget(index, found, input.scope, input.deep)
		if (root === null) {
			return Aim.Canvas({
				scope: input.sketch && isBoard(shape) && !isLocked(index, shape) ? found : input.scope,
				leaf: found,
			})
		}
		return Aim.Shape({ id: root, title: false, leaf: found })
	}
	const seen = bareAt(index, world)
	if (seen !== null) {
		// a double press opens it, and what is already picked moves from its middle
		if (input.double || (input.tool === "select" && input.selection.includes(seen.id))) {
			const root = pickTarget(index, seen.id, input.scope, input.deep) ?? seen.id
			return Aim.Shape({ id: root, title: false, leaf: seen.id })
		}
		if (input.tool === "select" && input.edit && !isLocked(index, seen)) {
			// an empty shape that holds nothing takes a press like a filled one; one that holds
			// things keeps them in reach, and a click on it picks it when the drag comes to nothing
			if (enclosesNothing(index, seen)) {
				const root = pickTarget(index, seen.id, input.scope, input.deep) ?? seen.id
				return Aim.Shape({ id: root, title: false, leaf: seen.id })
			}
			return Aim.Container({ id: seen.id, scope: input.scope })
		}
	}
	return Aim.Canvas({ scope: input.scope, leaf: null })
}

/**
 * The handle a press on the screen takes, in the order they are drawn: a line's points over its
 * middles over its ends, a box's corners over its edges, the link over them all, and the frame's
 * paddings and gaps under the box. `aim` asks it first, and the cursor asks it the same way.
 */
export const handleUnder = (
	h: SelectionHandles,
	camera: Camera,
	screen: Point,
	fine: boolean,
): PressedHandle | null => {
	const near = (p: Point, r: number) => Math.hypot(screen.x - p.x, screen.y - p.y) <= r
	const inRect = (p: Point, across: number, along: number) =>
		Math.abs(screen.x - p.x) <= across && Math.abs(screen.y - p.y) <= along
	// a line being edited: its points are drawn over its middles
	if (h.line.points.length > 0) {
		const point = h.line.points.findIndex((p) => near(p, 5))
		if (point >= 0) {
			return `point-${point}`
		}
		const mid = h.line.mids.find(({ at }) => near(at, 9))
		if (mid !== undefined) {
			return `mid-${mid.run}`
		}
		return null
	}
	if (h.line.ends !== null) {
		// a line too short on the screen to have ends apart from its middle keeps itself for moving
		const short = h.line.span <= (fine ? HIT : HIT_COARSE) * 4
		const end = short ? -1 : h.line.ends.findIndex((p) => near(p, 4.5))
		if (end >= 0) {
			return end === 0 ? "end-from" : "end-to"
		}
		const mid = h.line.mids.find(({ at }) => near(at, 9))
		if (mid !== undefined) {
			return `mid-${mid.run}`
		}
	}
	// a finger takes the corner it is nearest to, though more than one is within its reach
	if (!fine && h.box !== null) {
		const at = handlePoints(camera, h.box.b, h.box.rotation)
		const corner = (["nw", "ne", "se", "sw"] as const)
			.flatMap((name) => {
				const far = Math.hypot(screen.x - at[name].x, screen.y - at[name].y)
				return far <= 14 ? [{ name, far }] : []
			})
			.sort((a, b) => a.far - b.far)[0]
		if (corner !== undefined) {
			return corner.name
		}
	}
	if (h.box !== null) {
		const on = handleAt(camera, h.box.b, h.box.rotation, screen, {
			resizable: h.box.resizable,
			rotatable: h.box.rotatable,
			// how far from a handle still grabs it: a mouse's few pixels, a finger's more
			reach: fine ? 6 : 14,
		})
		if (on !== null) {
			return on
		}
	}
	if (h.link !== null && near(h.link, 8)) {
		return "link"
	}
	for (const each of h.spacing) {
		const across = each.axis === "v" ? 6 : 12
		const along = each.axis === "v" ? 12 : 6
		if (inRect(each.at, across, along)) {
			return each.handle
		}
	}
	return null
}
