import { Schema } from "effect"
import { ConnectorEnd as End } from "@kira/board/SketchBinding"
import {
	box,
	boxFromPoints,
	center,
	rotatedBounds,
	rotatePoint,
	union,
} from "@kira/board/SketchGeometry"
import type { Box, Point } from "@kira/board/SketchGeometry"
import { keptOnMove, movedBy, turnedGroupOver, turnsTakenOff } from "@kira/board/SketchPlace"
import { seen, turned, turnIn, turnOver, wayUnturned } from "@kira/board/SketchTurn"
import {
	connectorEnds,
	connectorRoute,
	connectorVia,
	isConnector,
} from "@kira/board/SketchConnectors"
import { fitLabels } from "./Labels.ts"
import { boxAround, lineThrough } from "./Line.ts"
import { LayoutGrid } from "./LayoutGrid.ts"
import { fitTexts } from "./TextBox.ts"

// The shape model every canvas shares: whiteboards, diagrams and design editors. A scene is a flat,
// ordered array of shapes. `parent` makes the tree (frames and groups hold shapes), and array order
// is paint order: later shapes sit on top of earlier siblings. Positions are absolute world
// coordinates, kept as if nothing a shape is in were turned; `seen` (SketchTurn) says where that
// puts it on the board. A frame's children move with it because `moveChanges` moves descendants too.
//
// Apps own the scene. Components emit `CanvasChange`s, and the app applies them with
// `applyChanges` (and keeps them in a `History` for undo), or sends them to a server first. Every
// operation here is pure.

export const ShapeKind = /* @__PURE__ */ Schema.Literals([
	"frame",
	"group",
	"rect",
	"ellipse",
	"text",
	"sticky",
	"line",
	"arrow",
	"draw",
	"image",
	"component",
	"instance",
	"diamond",
	"path",
])
export type ShapeKind = typeof ShapeKind.Type

/** A point of a vector path, from the shape's corner, with its curve handles as offsets from it. */
export const PathNode = /* @__PURE__ */ Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	in: Schema.optional(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
	out: Schema.optional(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
})
export type PathNode = typeof PathNode.Type

/** A vector path: its nodes in order, and whether the last joins back to the first. */
export const VectorPath = /* @__PURE__ */ Schema.Struct({
	nodes: Schema.Array(PathNode),
	closed: Schema.Boolean,
})
export type VectorPath = typeof VectorPath.Type

/** How a compound path fills where its outlines overlap: `evenodd` cuts holes; `nonzero` fills unless one runs against another. */
export const FillRule = /* @__PURE__ */ Schema.Literals(["nonzero", "evenodd"])
export type FillRule = typeof FillRule.Type

/**
 * A gradient and its stops from 0 to 1. Linear (the default) runs at its angle as CSS reads it (0 up, 90 right);
 * radial spreads from the box's centre to the ellipse inside it; angular turns about the centre, starting at its angle.
 */
export const Gradient = /* @__PURE__ */ Schema.Struct({
	kind: Schema.optional(Schema.Literals(["linear", "radial", "angular"])),
	angle: Schema.Finite,
	stops: Schema.Array(Schema.Struct({ color: Schema.String, at: Schema.Finite })),
})
export type Gradient = typeof Gradient.Type

/**
 * A fill or stroke: a color, a gradient, or a picture. `token` names the variable a color comes from
 * ("color/accent"). A gradient's `color` is its first stop, and a picture's a color like it, for
 * whatever draws only flat colors.
 */
export const Paint = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	color: Schema.String,
	gradient: Schema.optional(Gradient),
	/** a picture's address: it covers the layer's box, cropped to it, over the fills below */
	image: Schema.optional(Schema.String),
	opacity: Schema.optional(Schema.Finite),
	visible: Schema.optional(Schema.Boolean),
	token: Schema.optional(Schema.String),
})
export type Paint = typeof Paint.Type

export const EffectKind = /* @__PURE__ */ Schema.Literals(["drop-shadow", "inner-shadow", "blur"])
export type EffectKind = typeof EffectKind.Type
export const ShapeEffect = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	kind: EffectKind,
	x: Schema.Finite,
	y: Schema.Finite,
	blur: Schema.Finite,
	spread: Schema.Finite,
	color: Schema.String,
	visible: Schema.optional(Schema.Boolean),
})
export type ShapeEffect = typeof ShapeEffect.Type

export const TextAlign = /* @__PURE__ */ Schema.Literals(["left", "center", "right"])
export const VerticalAlign = /* @__PURE__ */ Schema.Literals(["top", "middle", "bottom"])
export type VerticalAlign = typeof VerticalAlign.Type
export const TextStyle = /* @__PURE__ */ Schema.Struct({
	family: Schema.String,
	size: Schema.Finite,
	weight: Schema.Finite,
	/** a multiple of the size: 1.4 */
	lineHeight: Schema.Finite,
	/** pixels */
	letterSpacing: Schema.Finite,
	align: TextAlign,
	italic: Schema.optional(Schema.Boolean),
	decoration: Schema.optional(Schema.Literals(["none", "underline", "strike"])),
	/** where words inside a whiteboard's shape sit, up and down: the middle when not set */
	valign: Schema.optional(VerticalAlign),
})
export type TextStyle = typeof TextStyle.Type

/** How a whiteboard's text gets its box: as wide as its words, or a width its words wrap to. */
export const TextBox = /* @__PURE__ */ Schema.Literals(["hug", "wrap"])
export type TextBox = typeof TextBox.Type

export const Sizing = /* @__PURE__ */ Schema.Literals(["fixed", "hug", "fill"])
export type Sizing = typeof Sizing.Type
export const LayoutAlign = /* @__PURE__ */ Schema.Literals(["start", "center", "end"])
export type LayoutAlign = typeof LayoutAlign.Type
/** Auto layout: a frame that places its children in a row or a column. */
export const Layout = /* @__PURE__ */ Schema.Struct({
	direction: Schema.Literals(["row", "column"]),
	gap: Schema.Finite,
	/** top, right, bottom, left */
	padding: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite]),
	/** along the cross axis, then the main axis */
	alignX: LayoutAlign,
	alignY: LayoutAlign,
})
export type Layout = typeof Layout.Type

/**
 * How a layer follows its frame when the frame resizes, on one axis: keep its distance to the start
 * (left or top, the default), to the end, to both (it stretches), to the centre, or scale with it.
 */
export const Constraint = /* @__PURE__ */ Schema.Literals([
	"start",
	"end",
	"both",
	"center",
	"scale",
])
export type Constraint = typeof Constraint.Type
export const Constraints = /* @__PURE__ */ Schema.Struct({ x: Constraint, y: Constraint })
export type Constraints = typeof Constraints.Type

export const Dash = /* @__PURE__ */ Schema.Literals(["solid", "dashed", "dotted"])
export type Dash = typeof Dash.Type

/** How a shape's fill is laid: a flat color, or hand-drawn hatching in it. */
export const FillStyle = /* @__PURE__ */ Schema.Literals(["solid", "hachure", "cross-hatch"])
export type FillStyle = typeof FillStyle.Type

/** What a line or arrow ends in. */
export const ArrowHead = /* @__PURE__ */ Schema.Literals([
	// "dot" is a filled circle: what it was called when the first boards were drawn
	"none",
	"arrow",
	"triangle",
	"triangle-outline",
	"dot",
	"circle-outline",
	"diamond",
	"diamond-outline",
	"bar",
	"one",
	"many",
	"one-or-many",
	"exactly-one",
	"zero-or-one",
	"zero-or-many",
])
export type ArrowHead = typeof ArrowHead.Type

/** The part of a picture that shows, as fractions of the whole of it: how far in from its left and top, and how much (Crop.ts). */
export const Crop = /* @__PURE__ */ Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	w: Schema.Finite,
	h: Schema.Finite,
})
export type Crop = typeof Crop.Type

const shapeFields = {
	id: Schema.String,
	kind: ShapeKind,
	/** the layer name: "Onboarding / 1 Welcome", "Rectangle 4" */
	name: Schema.String,
	parent: Schema.optional(Schema.NullOr(Schema.String)),
	x: Schema.Finite,
	y: Schema.Finite,
	w: Schema.Finite,
	h: Schema.Finite,
	/** degrees, clockwise */
	rotation: Schema.optional(Schema.Finite),
	hidden: Schema.optional(Schema.Boolean),
	locked: Schema.optional(Schema.Boolean),
	opacity: Schema.optional(Schema.Finite),
	radius: Schema.optional(Schema.Finite),
	fills: Schema.optional(Schema.Array(Paint)),
	strokes: Schema.optional(Schema.Array(Paint)),
	strokeWidth: Schema.optional(Schema.Finite),
	dash: Schema.optional(Dash),
	effects: Schema.optional(Schema.Array(ShapeEffect)),
	/** a frame hides what falls outside it */
	clip: Schema.optional(Schema.Boolean),
	layout: Schema.optional(Layout),
	/** a frame's columns, rows or square grid: drawn while editing, snapped to, never exported */
	grids: Schema.optional(Schema.Array(LayoutGrid)),
	/** fields whose value comes from a design token, by field: { radius: "radius/md", text: "text/body" } */
	bindings: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	/** how this shape sizes inside an auto-layout frame, or around its children */
	sizingW: Schema.optional(Sizing),
	sizingH: Schema.optional(Sizing),
	/** how it follows its frame when the frame resizes; left and top when absent */
	constraints: Schema.optional(Constraints),
	/** on a whiteboard, how hand-drawn its strokes are: 0 none, 1 some (when not set), 2 a lot */
	roughness: Schema.optional(Schema.Finite),
	text: Schema.optional(Schema.String),
	font: Schema.optional(TextStyle),
	/** a whiteboard text's way to its box; one kept without it keeps the box it has */
	textBox: Schema.optional(TextBox),
	/** a freehand stroke's points, or those a line or arrow passes between its ends, relative to x and y */
	points: Schema.optional(Schema.Array(Schema.Tuple([Schema.Finite, Schema.Finite]))),
	/** how hard a stylus pressed at each of a freehand stroke's points, 0 to 1; without it the width follows the speed */
	pressures: Schema.optional(Schema.Array(Schema.Finite)),
	/** a `path` layer's nodes and curves */
	path: Schema.optional(VectorPath),
	/** a compound `path` layer's other outlines, in the same units: a letter's counter, a ring's hole */
	subpaths: Schema.optional(Schema.Array(VectorPath)),
	/** how a compound path fills where its outlines overlap; nonzero by default */
	fillRule: Schema.optional(FillRule),
	/** a highlighter stroke: wide and translucent, drawn under ink */
	highlight: Schema.optional(Schema.Boolean),
	/** a line or arrow's ends in world units, and the shapes they're attached to */
	from: Schema.optional(End),
	to: Schema.optional(End),
	route: Schema.optional(Schema.Literals(["straight", "elbow", "curved"])),
	/** a connector's ends: an arrow ends in an arrowhead and starts plain unless these say otherwise */
	startHead: Schema.optional(ArrowHead),
	endHead: Schema.optional(ArrowHead),
	/** solid unless set: hatching draws the fill as lines */
	fillStyle: Schema.optional(FillStyle),
	/** an image's address */
	src: Schema.optional(Schema.String),
	/** the part of an image its box shows; the whole of it without */
	crop: Schema.optional(Crop),
	/** where a press of the mark on this shape goes: an http or https address (ShapeLink.ts) */
	link: Schema.optional(Schema.String),
	/** the canvas a shape on the clipboard was copied from, for the app that keeps where its words are from */
	copiedFrom: Schema.optional(Schema.String),
	/** an image the app is still storing: `src` is a local preview until `storeImages` gives its address */
	uploading: Schema.optional(Schema.Boolean),
	/** an instance's main component */
	component: Schema.optional(Schema.String),
	/** a component's variant properties: { variant: "primary", size: "md" } */
	variant: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	/** a frame that holds the variants of one component */
	componentSet: Schema.optional(Schema.Boolean),
}
export const Shape = /* @__PURE__ */ Schema.Struct(shapeFields)
export type Shape = typeof Shape.Type

const { id: _id, kind: _kind, name, x, y, w, h, ...optionalFields } = shapeFields
/** Any shape field but the id and kind; a patch sets the fields it names. */
export const ShapePatch = /* @__PURE__ */ Schema.Struct({
	...optionalFields,
	name: Schema.optionalKey(name),
	x: Schema.optionalKey(x),
	y: Schema.optionalKey(y),
	w: Schema.optionalKey(w),
	h: Schema.optionalKey(h),
})
export type ShapePatch = typeof ShapePatch.Type

/** One change to a scene. A list of them is one undo step. */
export const CanvasChange = /* @__PURE__ */ Schema.Union([
	/** add shapes on top of their parent's children, in order */
	Schema.TaggedStruct("Create", { shapes: Schema.Array(Shape) }),
	Schema.TaggedStruct("Patch", {
		patches: Schema.Array(Schema.Struct({ id: Schema.String, patch: ShapePatch })),
	}),
	/** remove shapes and everything inside them */
	Schema.TaggedStruct("Remove", { ids: Schema.Array(Schema.String) }),
	/** move shapes into `parent` (null: the page), before `before` or on top */
	Schema.TaggedStruct("Reparent", {
		ids: Schema.Array(Schema.String),
		parent: Schema.NullOr(Schema.String),
		before: Schema.NullOr(Schema.String),
	}),
])
export type CanvasChange = typeof CanvasChange.Type

export const create = (shapes: ReadonlyArray<Shape>): CanvasChange => ({ _tag: "Create", shapes })
export const patch = (
	patches: ReadonlyArray<{ readonly id: string; readonly patch: ShapePatch }>,
): CanvasChange => ({ _tag: "Patch", patches })
/** A shape made where it is on the board, inside `parent`, whatever turns what it goes into. */
export const createIn = (
	index: SceneIndex,
	shape: Shape,
	parent: string | null,
): ReadonlyArray<CanvasChange> =>
	turnIn(index, parent) === null
		? [create([parent === null ? shape : { ...shape, parent }])]
		: [create([shape]), reparent([shape.id], parent)]
export const remove = (ids: ReadonlyArray<string>): CanvasChange => ({ _tag: "Remove", ids })
export const reparent = (
	ids: ReadonlyArray<string>,
	parent: string | null,
	before: string | null = null,
): CanvasChange => ({ _tag: "Reparent", ids, parent, before })

// --- the tree -------------------------------------------------------------------------------------

export interface SceneIndex {
	readonly byId: ReadonlyMap<string, Shape>
	/** each parent's children in paint order; `null` holds the page's top level */
	readonly children: ReadonlyMap<string | null, ReadonlyArray<Shape>>
}

const parentOf = (shape: Shape) => shape.parent ?? null

export const indexScene = (shapes: ReadonlyArray<Shape>): SceneIndex => {
	const byId = new Map<string, Shape>()
	for (const shape of shapes) {
		byId.set(shape.id, shape)
	}
	const children = new Map<string | null, Array<Shape>>()
	for (const shape of shapes) {
		const own = parentOf(shape)
		const parent = own !== null && byId.has(own) ? own : null
		const list = children.get(parent)
		if (list === undefined) {
			children.set(parent, [shape])
		} else {
			list.push(shape)
		}
	}
	return { byId, children }
}

/** The shape's parents, nearest first. */
export const ancestorsOf = (index: SceneIndex, id: string): ReadonlyArray<Shape> => {
	const out: Array<Shape> = []
	let parent = index.byId.get(id)?.parent ?? null
	while (parent !== null) {
		const shape = index.byId.get(parent)
		if (shape === undefined || out.includes(shape)) {
			break
		}
		out.push(shape)
		parent = shape.parent ?? null
	}
	return out
}

/** Everything inside the shape, in paint order. */
export const descendantsOf = (index: SceneIndex, id: string): ReadonlyArray<Shape> => {
	const out: Array<Shape> = []
	const walk = (parent: string) => {
		for (const child of index.children.get(parent) ?? []) {
			out.push(child)
			walk(child.id)
		}
	}
	walk(id)
	return out
}

export const isInside = (index: SceneIndex, id: string, container: string) =>
	ancestorsOf(index, id).some((a) => a.id === container)

/** Drops ids whose ancestor is also listed: moving a frame already moves what's in it. */
/** The shape of each of `ids` the scene has; an id it has no shape for is left out. */
export const shapesOf = (index: SceneIndex, ids: Iterable<string>): ReadonlyArray<Shape> =>
	[...ids].flatMap((id) => index.byId.get(id) ?? [])

/** Whether the scene has the shape `id` and it can be changed. */
export const unlocked = (index: SceneIndex) => (id: string) => {
	const s = index.byId.get(id)
	return s !== undefined && !isLocked(index, s)
}

export const topmost = (index: SceneIndex, ids: ReadonlyArray<string>) => {
	const set = new Set(ids)
	return ids.filter(
		(id) => index.byId.has(id) && !ancestorsOf(index, id).some((a) => set.has(a.id)),
	)
}

/** Hidden, or inside something hidden. */
export const isHidden = (index: SceneIndex, shape: Shape) =>
	shape.hidden === true || ancestorsOf(index, shape.id).some((a) => a.hidden === true)
/** Locked, or inside something locked: it can't be selected on the canvas or moved. */
export const isLocked = (index: SceneIndex, shape: Shape) =>
	shape.locked === true || ancestorsOf(index, shape.id).some((a) => a.locked === true)

export const isContainer = (shape: Shape) =>
	shape.kind === "frame" ||
	shape.kind === "group" ||
	shape.kind === "component" ||
	shape.kind === "instance"
// --- bounds ---------------------------------------------------------------------------------------

export {
	connectorEnds,
	connectorRoute,
	connectorVia,
	isConnector,
} from "@kira/board/SketchConnectors"
export type { ConnectorRoute } from "@kira/board/SketchConnectors"

/** A line's points where they are seen on the board. */
export const onBoard = (
	index: SceneIndex,
	line: Shape,
	points: ReadonlyArray<Point>,
): ReadonlyArray<Point> => {
	const over = turnOver(index, line)
	return over === null ? points : points.map((p) => turned(over, p))
}

/** The box a shape covers on the board, as it is seen: turned, and with what it is in. */
export const boundsOf = (index: SceneIndex, shape: Shape): Box => {
	if (!isConnector(shape)) {
		return boxKept(index, seen(index, shape))
	}
	if (turnOver(index, shape) === null) {
		return boxKept(index, shape)
	}
	const { a, b, via } = connectorRoute(index, shape)
	return boxAround(onBoard(index, shape, lineThrough(a, via ?? [], b, shape.route)))
}

/**
 * The side of a frame its name is written along: the one seen on top, so the name stands by the
 * frame however it is turned and never upside down. Where it begins, how it slants (at most 45
 * degrees either way), and how long it is.
 */
export interface NamedSide {
	readonly at: Point
	readonly turn: number
	readonly length: number
}

/** The side of a frame, as it is seen, that its name is written along. */
export const namedSide = (f: Pick<Shape, "x" | "y" | "w" | "h" | "rotation">): NamedSide => {
	const rotation = f.rotation ?? 0
	const quarters = Math.round(rotation / 90)
	const side = ((quarters % 4) + 4) % 4
	// the corner that has come to the top left
	const corner = {
		x: side === 2 || side === 3 ? f.x + f.w : f.x,
		y: side === 1 || side === 2 ? f.y + f.h : f.y,
	}
	return {
		at: rotatePoint(corner, center(box(f.x, f.y, f.w, f.h)), rotation),
		turn: rotation - quarters * 90,
		length: side % 2 === 0 ? f.w : f.h,
	}
}

/** The box round what stands along a side, from `from` to `to` over it. */
export const overSide = ({ at, turn, length }: NamedSide, from: number, to: number): Box =>
	boxAround(
		[
			{ x: 0, y: -from },
			{ x: length, y: -from },
			{ x: 0, y: -to },
			{ x: length, y: -to },
		].map((p) => rotatePoint({ x: at.x + p.x, y: at.y + p.y }, at, turn)),
	)

/** The box a shape covers as it is kept: with its own turn, before that of what it is in. */
export const boxKept = (index: SceneIndex, shape: Shape): Box => {
	if (isConnector(shape)) {
		const { a, b, via } = connectorRoute(index, shape)
		return via === undefined ? boxFromPoints(a, b) : boxAround(lineThrough(a, via, b, shape.route))
	}
	return rotatedBounds(box(shape.x, shape.y, shape.w, shape.h), shape.rotation ?? 0)
}

export const selectionBounds = (index: SceneIndex, ids: ReadonlyArray<string>): Box | null =>
	union(
		ids.flatMap((id) => {
			const shape = index.byId.get(id)
			return shape === undefined ? [] : [boundsOf(index, shape)]
		}),
	)

// --- applying changes -----------------------------------------------------------------------------

const applyOne = (shapes: ReadonlyArray<Shape>, change: CanvasChange): ReadonlyArray<Shape> => {
	switch (change._tag) {
		case "Create": {
			const ids = new Set(change.shapes.map((s) => s.id))
			return [...shapes.filter((s) => !ids.has(s.id)), ...change.shapes]
		}
		case "Patch": {
			const patches = new Map<string, ShapePatch>()
			for (const p of change.patches) {
				patches.set(p.id, { ...patches.get(p.id), ...p.patch })
			}
			return shapes.map((s) => {
				const p = patches.get(s.id)
				return p === undefined ? s : { ...s, ...p }
			})
		}
		case "Remove": {
			const index = indexScene(shapes)
			const gone = new Set(
				change.ids.flatMap((id) => [id, ...descendantsOf(index, id).map((d) => d.id)]),
			)
			return shapes.flatMap((s) => {
				if (gone.has(s.id)) {
					return []
				}
				// a connector attached to a removed shape keeps its last end, unattached
				if (!isConnector(s)) {
					return s
				}
				const fromGone = s.from?.shape !== undefined && gone.has(s.from.shape)
				const toGone = s.to?.shape !== undefined && gone.has(s.to.shape)
				if (!fromGone && !toGone) {
					return s
				}
				const [a, b] = connectorEnds(index, s)
				return {
					...s,
					from: fromGone ? { x: a.x, y: a.y } : s.from,
					to: toGone ? { x: b.x, y: b.y } : s.to,
				}
			})
		}
		case "Reparent": {
			const index = indexScene(shapes)
			// never into itself or its own descendants
			const ids = change.ids.filter(
				(id) =>
					id !== change.parent && (change.parent === null || !isInside(index, change.parent, id)),
			)
			const moving = new Set(ids)
			// each is seen where it was, whatever turns the one it leaves or the one it goes into
			const kept = keptOnMove(index.byId, ids, change.parent)
			const placed = (s: Shape) => ({ ...s, ...kept.get(s.id) })
			const moved = shapesOf(index, ids).map((s) => ({ ...placed(s), parent: change.parent }))
			const rest = shapes.flatMap((s) => (moving.has(s.id) ? [] : [kept.has(s.id) ? placed(s) : s]))
			const at = change.before === null ? -1 : rest.findIndex((s) => s.id === change.before)
			if (at >= 0) {
				return [...rest.slice(0, at), ...moved, ...rest.slice(at)]
			}
			// on top: after the last shape of the new parent's subtree
			const after = rest.reduce(
				(last, s, i) =>
					parentOf(s) === change.parent || (change.parent !== null && s.id === change.parent)
						? i
						: last,
				-1,
			)
			const end =
				after < 0
					? rest.length
					: (() => {
							const restIndex = indexScene(rest)
							const lastSibling = rest[after]
							if (lastSibling === undefined) {
								return rest.length
							}
							const lastId = (descendantsOf(restIndex, lastSibling.id).at(-1) ?? lastSibling).id
							return rest.findIndex((s) => s.id === lastId) + 1
						})()
			return [...rest.slice(0, end), ...moved, ...rest.slice(end)]
		}
	}
}

/** The scene after the changes, with auto layout and group bounds brought up to date. */
export const applyChanges = (
	shapes: ReadonlyArray<Shape>,
	changes: ReadonlyArray<CanvasChange>,
): ReadonlyArray<Shape> => edited(shapes, changes).now

/** The turned groups something was changed in, or taken out of: the outermost of each, before and after. */
const turnsMet = (
	before: ReadonlyArray<Shape>,
	after: ReadonlyArray<Shape>,
): ReadonlySet<string> => {
	const met = new Set<string>()
	const turnedIn = (s: Shape) => s.kind === "group" && (s.rotation ?? 0) !== 0
	if (!before.some(turnedIn) && !after.some(turnedIn)) {
		return met
	}
	const was = indexScene(before).byId
	const now = indexScene(after).byId
	const meet = (id: string) => {
		for (const byId of [was, now]) {
			const group = turnedGroupOver(byId, id)
			if (group !== undefined) {
				met.add(group)
			}
		}
	}
	for (const s of after) {
		if (was.get(s.id) !== s) {
			meet(s.id)
		}
	}
	for (const s of before) {
		if (!now.has(s.id)) {
			meet(s.id)
		}
	}
	return met
}

/** A scene with the turn taken off some groups, and all in them seen where it was. */
export const withoutTurns = (
	shapes: ReadonlyArray<Shape>,
	groups: Iterable<string>,
): ReadonlyArray<Shape> => {
	const places = turnsTakenOff(indexScene(shapes).byId, groups)
	return places.size === 0
		? shapes
		: shapes.map((s) => (places.has(s.id) ? { ...s, ...places.get(s.id) } : s))
}

/**
 * A scene after changes, and the one to go back to. A group keeps no turn of its own: the first
 * change in a turned one takes the turn off, and going back leaves it off. Both scenes show what
 * they always showed.
 */
export const edited = (
	shapes: ReadonlyArray<Shape>,
	changes: ReadonlyArray<CanvasChange>,
): {
	readonly was: ReadonlyArray<Shape>
	readonly now: ReadonlyArray<Shape>
	/** the groups whose turn was taken off */
	readonly level: ReadonlySet<string>
} => {
	const after = changes.reduce(applyOne, shapes)
	const level = turnsMet(shapes, after)
	return level.size === 0
		? { was: shapes, now: settle(after), level }
		: { was: settle(withoutTurns(shapes, level)), now: settle(withoutTurns(after, level)), level }
}

/** Fits each text to its words, each shape to the words it holds and each group around its children, and lays out each auto-layout frame. */
export const settle = (shapes: ReadonlyArray<Shape>): ReadonlyArray<Shape> =>
	fitGroups(layoutFrames(fitLabels(fitTexts(shapes))))

const fitGroups = (shapes: ReadonlyArray<Shape>): ReadonlyArray<Shape> => {
	const groups = shapes.filter((s) => s.kind === "group")
	if (groups.length === 0) {
		return shapes
	}
	// one index, with each fitted group written back into it: every change to a page with hundreds
	// of groups runs this, so it never indexes the page again per group
	const index = indexScene(shapes)
	const depth = new Map(groups.map((g) => [g.id, ancestorsOf(index, g.id).length]))
	// deepest first, so a group inside a group is fitted before its parent reads it
	const ordered = [...groups].sort((a, b) => (depth.get(b.id) ?? 0) - (depth.get(a.id) ?? 0))
	const now = new Map(index.byId)
	for (const group of ordered) {
		// an index of its own for each: what is worked out from one is kept with it (`reachesOf`)
		const live: SceneIndex = { byId: now, children: index.children }
		const kids = (index.children.get(group.id) ?? []).flatMap((k) => {
			const shape = now.get(k.id)
			return shape === undefined ? [] : [shape]
		})
		const bounds = union(kids.map((k) => boxKept(live, k)))
		if (bounds === null) {
			now.delete(group.id)
		} else if ((group.rotation ?? 0) === 0) {
			// a turned one turns about the middle of its box: it stands until its turn is taken off
			now.set(group.id, { ...(now.get(group.id) ?? group), ...bounds })
		}
	}
	return shapes.flatMap((s) => {
		if (s.kind !== "group") {
			return [s]
		}
		const fitted = now.get(s.id)
		return fitted === undefined ? [] : [fitted]
	})
}

const alignOffset = (align: LayoutAlign, free: number) =>
	align === "start" ? 0 : align === "center" ? free / 2 : free

/** Places the children of every auto-layout frame, innermost first, and sizes hugging frames. */
const layoutFrames = (shapes: ReadonlyArray<Shape>): ReadonlyArray<Shape> => {
	if (!shapes.some((s) => s.layout !== undefined)) {
		return shapes
	}
	const index = indexScene(shapes)
	const frames = shapes
		.filter((s) => s.layout !== undefined)
		.sort((a, b) => ancestorsOf(index, b.id).length - ancestorsOf(index, a.id).length)
	const moved = new Map<string, Shape>(shapes.map((s) => [s.id, s]))
	const shift = (id: string, dx: number, dy: number) => {
		if (dx === 0 && dy === 0) {
			return
		}
		const ids = [id, ...descendantsOf(index, id).map((s) => s.id)]
		for (const d of ids.flatMap((each) => moved.get(each) ?? [])) {
			moved.set(d.id, {
				...d,
				x: d.x + dx,
				y: d.y + dy,
				...(d.from && { from: { ...d.from, x: d.from.x + dx, y: d.from.y + dy } }),
				...(d.to && { to: { ...d.to, x: d.to.x + dx, y: d.to.y + dy } }),
			})
		}
	}
	for (const f of frames) {
		const frame = moved.get(f.id) ?? f
		const layout = frame.layout
		if (layout === undefined) {
			continue
		}
		const [pt, pr, pb, pl] = layout.padding
		const row = layout.direction === "row"
		const kids = (index.children.get(frame.id) ?? [])
			.map((k) => moved.get(k.id) ?? k)
			.filter((k) => k.hidden !== true)
		const main = (k: Shape) => (row ? k.w : k.h)
		const gaps = layout.gap * Math.max(0, kids.length - 1)
		// fill children share what fixed and hugging ones leave
		const fillMain = kids.filter((k) => (row ? k.sizingW : k.sizingH) === "fill")
		const fixedMain = kids.filter((k) => !fillMain.includes(k)).reduce((sum, k) => sum + main(k), 0)
		const hugW = frame.sizingW === "hug",
			hugH = frame.sizingH === "hug"
		const innerMain = row ? frame.w - pl - pr : frame.h - pt - pb
		const fillSize =
			fillMain.length === 0
				? 0
				: Math.max(0, Math.floor((innerMain - fixedMain - gaps) / fillMain.length))
		const sized = kids.map((k) => {
			const w =
				row && k.sizingW === "fill"
					? fillSize
					: !row && k.sizingW === "fill"
						? frame.w - pl - pr
						: k.w
			const h =
				!row && k.sizingH === "fill"
					? fillSize
					: row && k.sizingH === "fill"
						? frame.h - pt - pb
						: k.h
			return { ...k, w, h }
		})
		const total = sized.reduce((sum, k) => sum + main(k), 0) + gaps
		const cross = sized.reduce((m, k) => Math.max(m, row ? k.h : k.w), 0)
		const w = hugW ? (row ? total : cross) + pl + pr : frame.w
		const h = hugH ? (row ? cross : total) + pt + pb : frame.h
		moved.set(frame.id, { ...frame, w, h })
		const freeMain = (row ? w - pl - pr : h - pt - pb) - total
		let cursor =
			(row ? frame.x + pl : frame.y + pt) +
			alignOffset(row ? layout.alignX : layout.alignY, freeMain)
		for (const k of sized) {
			const freeCross = (row ? h - pt - pb : w - pl - pr) - (row ? k.h : k.w)
			const crossAt =
				(row ? frame.y + pt : frame.x + pl) +
				alignOffset(row ? layout.alignY : layout.alignX, freeCross)
			const x = Math.round(row ? cursor : crossAt)
			const y = Math.round(row ? crossAt : cursor)
			const before = moved.get(k.id) ?? k
			moved.set(k.id, { ...before, w: k.w, h: k.h })
			shift(k.id, x - before.x, y - before.y)
			cursor += main(k) + layout.gap
		}
	}
	return shapes.map((s) => moved.get(s.id) ?? s)
}

// --- moving and sizing ----------------------------------------------------------------------------

/**
 * Whether a connector stays while the shapes `moving` go: each end is on a shape that stays, and it
 * has no places of its own between them, which would go.
 */
const heldInPlace = (index: SceneIndex, s: Shape, moving: ReadonlySet<string>) =>
	isConnector(s) &&
	connectorVia(s) === undefined &&
	[s.from?.shape, s.to?.shape].every(
		(on) => on !== undefined && index.byId.has(on) && !moving.has(on),
	)

/**
 * Moves shapes and everything inside them. Attached connector ends follow their shapes, so a
 * connector held at both ends is left out.
 */
export const moveChanges = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
	dx: number,
	dy: number,
): CanvasChange => {
	const index = indexScene(shapes)
	const roots = topmost(index, ids).filter(unlocked(index))
	const trees = shapesOf(index, roots).map((s) => {
		const by = wayUnturned(turnOver(index, s), { x: dx, y: dy })
		return { by, all: [s, ...descendantsOf(index, s.id)] }
	})
	const moving = new Set(trees.flatMap(({ all }) => all.map((s) => s.id)))
	return patch(
		trees.flatMap(({ by, all }) =>
			all.flatMap((s) =>
				heldInPlace(index, s, moving) ? [] : [{ id: s.id, patch: movedBy(s, by.x, by.y, moving) }],
			),
		),
	)
}

/** The fields that say where a shape is. */
const PLACE = ["x", "y", "w", "h", "rotation", "points", "path", "subpaths", "from", "to"] as const

/**
 * What `work` changes of the shapes `ids`, asked in places on the board: where any of them is in
 * something turned, `work` is given the scene with it taken out and put on the board as it is seen,
 * and what it answers is put back.
 */
export const onTheBoard = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
	work: (shapes: ReadonlyArray<Shape>) => ReadonlyArray<CanvasChange>,
): ReadonlyArray<CanvasChange> => {
	const index = indexScene(shapes)
	const inside = shapesOf(index, topmost(index, ids)).filter((s) => turnOver(index, s) !== null)
	if (inside.length === 0) {
		return work(shapes)
	}
	const out = applyOne(
		shapes,
		reparent(
			inside.map((s) => s.id),
			null,
		),
	)
	const changes = work(out)
	const back = inside.reduce(
		(scene, s) => applyOne(scene, reparent([s.id], s.parent ?? null)),
		changes.reduce(applyOne, out),
	)
	const after = indexScene(back)
	const taken = inside.flatMap((s) => [s, ...descendantsOf(index, s.id)])
	const lifted = new Set(taken.map((s) => s.id))
	return [
		...changes.flatMap((change) =>
			change._tag !== "Patch"
				? [change]
				: [patch(change.patches.filter(({ id }) => !lifted.has(id)))],
		),
		patch(
			taken.flatMap((s) => {
				const now = after.byId.get(s.id)
				return now === undefined
					? []
					: [
							{
								id: s.id,
								patch: Object.fromEntries(
									PLACE.flatMap((field) =>
										now[field] === undefined ? [] : [[field, now[field]] as const],
									),
								),
							},
						]
			}),
		),
	]
}

/** Where a layer lands on one axis when its frame goes from `p0` to `p1`. */
const constrain = (
	c: Constraint,
	start: number,
	size: number,
	p0: number,
	s0: number,
	p1: number,
	s1: number,
): readonly [number, number] => {
	const before = start - p0
	const after = p0 + s0 - (start + size)
	switch (c) {
		case "start":
			return [p1 + before, size]
		case "end":
			return [p1 + s1 - after - size, size]
		case "both":
			return [p1 + before, Math.max(1, s1 - before - after)]
		case "center":
			return [p1 + s1 / 2 + (start + size / 2 - (p0 + s0 / 2)) - size / 2, size]
		case "scale": {
			const k = s0 === 0 ? 1 : s1 / s0
			return [p1 + before * k, Math.max(1, size * k)]
		}
	}
}

/**
 * Maps every listed shape and its contents from one box to another: resizing a selection. The
 * listed shapes scale with the selection's box. Inside a frame, each layer follows its constraints
 * (left and top by default), so resizing a screen doesn't stretch its contents; inside a group,
 * layers scale with it.
 */
export const resizeChanges = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
	from: Box,
	to: Box,
): CanvasChange => {
	const index = indexScene(shapes)
	const sx = from.w === 0 ? 1 : to.w / from.w
	const sy = from.h === 0 ? 1 : to.h / from.h
	// every edge lands on a whole pixel, so scaled contents stay crisp and read as integers
	const mapX = (x: number) => Math.round(to.x + (x - from.x) * sx)
	const mapY = (y: number) => Math.round(to.y + (y - from.y) * sy)
	const roots = topmost(index, ids)
	const all = new Set(roots.flatMap((id) => [id, ...descendantsOf(index, id).map((d) => d.id)]))
	const boxes = new Map<string, Box>()
	for (const s of shapesOf(index, roots)) {
		const id = s.id
		const x = Math.min(mapX(s.x), mapX(s.x + s.w)),
			y = Math.min(mapY(s.y), mapY(s.y + s.h))
		boxes.set(id, {
			x,
			y,
			w: Math.max(1, Math.abs(mapX(s.x + s.w) - mapX(s.x))),
			h: Math.max(1, Math.abs(mapY(s.y + s.h) - mapY(s.y))),
		})
	}
	const place = (parent: Shape) => {
		const p1 = boxes.get(parent.id)
		if (p1 === undefined) {
			return
		}
		const framed =
			parent.kind === "frame" || parent.kind === "component" || parent.kind === "instance"
		for (const c of index.children.get(parent.id) ?? []) {
			const k = framed
				? (c.constraints ?? { x: "start", y: "start" })
				: ({ x: "scale", y: "scale" } as const)
			const [x, w] = constrain(k.x, c.x, c.w, parent.x, parent.w, p1.x, p1.w)
			const [y, h] = constrain(k.y, c.y, c.h, parent.y, parent.h, p1.y, p1.h)
			boxes.set(c.id, {
				x: Math.round(x),
				y: Math.round(y),
				w: Math.max(1, Math.round(w)),
				h: Math.max(1, Math.round(h)),
			})
			place(c)
		}
	}
	for (const s of shapesOf(index, roots)) {
		place(s)
	}
	return patch(
		[...all].flatMap((id) => {
			const s = index.byId.get(id)
			const b = boxes.get(id)
			if (s === undefined || b === undefined) {
				return []
			}
			const kx = s.w === 0 ? 1 : b.w / s.w,
				ky = s.h === 0 ? 1 : b.h / s.h
			const end = (p: NonNullable<Shape["from"]>) =>
				p.shape !== undefined && !all.has(p.shape)
					? p
					: { ...p, x: Math.round(b.x + (p.x - s.x) * kx), y: Math.round(b.y + (p.y - s.y) * ky) }
			return {
				id,
				patch: {
					...b,
					...(s.points && { points: s.points.map(([px, py]) => [px * kx, py * ky] as const) }),
					...(s.path && { path: scalePath(s.path, kx, ky) }),
					...(s.subpaths && { subpaths: s.subpaths.map((p) => scalePath(p, kx, ky)) }),
					...(s.from && { from: end(s.from) }),
					...(s.to && { to: end(s.to) }),
				},
			}
		}),
	)
}

export const HandleName = /* @__PURE__ */ Schema.Literals([
	"n",
	"s",
	"e",
	"w",
	"ne",
	"nw",
	"se",
	"sw",
])
export type HandleName = typeof HandleName.Type
export const handles: ReadonlyArray<HandleName> = ["nw", "n", "ne", "e", "se", "s", "sw", "w"]

/**
 * The box after dragging `handle` by (dx, dy). `keepRatio` (Shift) keeps the proportions,
 * `fromCenter` (Alt) grows both sides. Dragging past the opposite edge flips the box.
 */
export const resizeBox = (
	b: Box,
	handle: HandleName,
	dx: number,
	dy: number,
	options: { readonly keepRatio?: boolean; readonly fromCenter?: boolean } = {},
): Box => {
	let x0 = b.x,
		y0 = b.y,
		x1 = b.x + b.w,
		y1 = b.y + b.h
	if (handle.includes("w")) {
		x0 += dx
	}
	if (handle.includes("e")) {
		x1 += dx
	}
	if (handle.includes("n")) {
		y0 += dy
	}
	if (handle.includes("s")) {
		y1 += dy
	}
	if (options.fromCenter === true) {
		if (handle.includes("w")) {
			x1 -= dx
		}
		if (handle.includes("e")) {
			x0 -= dx
		}
		if (handle.includes("n")) {
			y1 -= dy
		}
		if (handle.includes("s")) {
			y0 -= dy
		}
	}
	let next = boxFromPoints({ x: x0, y: y0 }, { x: x1, y: y1 })
	if (options.keepRatio === true && b.w > 0 && b.h > 0) {
		const ratio = b.w / b.h
		const horizontal = handle === "e" || handle === "w"
		const vertical = handle === "n" || handle === "s"
		const w = vertical ? next.h * ratio : horizontal ? next.w : Math.max(next.w, next.h * ratio)
		const h = horizontal ? next.w / ratio : vertical ? next.h : w / ratio
		const ax = handle.includes("w")
			? next.x + next.w - w
			: handle.includes("e")
				? next.x
				: next.x + (next.w - w) / 2
		const ay = handle.includes("n")
			? next.y + next.h - h
			: handle.includes("s")
				? next.y
				: next.y + (next.h - h) / 2
		next =
			options.fromCenter === true
				? { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h }
				: { x: ax, y: ay, w, h }
	}
	return next
}

// --- arranging ------------------------------------------------------------------------------------

export const AlignEdge = /* @__PURE__ */ Schema.Literals([
	"left",
	"hcenter",
	"right",
	"top",
	"vcenter",
	"bottom",
])
export type AlignEdge = typeof AlignEdge.Type

/**
 * Aligns shapes to each other's edge or centre. One shape aligns to its parent frame instead, as
 * design tools do.
 */
export const alignChanges = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
	edge: AlignEdge,
): ReadonlyArray<CanvasChange> => {
	const index = indexScene(shapes)
	const roots = topmost(index, ids).filter(unlocked(index))
	const parent =
		roots.length === 1 ? index.byId.get(index.byId.get(roots[0] ?? "")?.parent ?? "") : undefined
	const target =
		roots.length === 1
			? parent === undefined
				? null
				: box(parent.x, parent.y, parent.w, parent.h)
			: selectionBounds(index, roots)
	if (target === null) {
		return []
	}
	return roots.flatMap((id) => {
		const s = index.byId.get(id)
		if (s === undefined) {
			return []
		}
		// one in its frame is aligned as the frame has it, along the frame's own sides
		const over = roots.length === 1 ? turnOver(index, s) : null
		const b = roots.length === 1 ? boxKept(index, s) : boundsOf(index, s)
		const dx =
			edge === "left"
				? target.x - b.x
				: edge === "right"
					? target.x + target.w - (b.x + b.w)
					: edge === "hcenter"
						? target.x + target.w / 2 - (b.x + b.w / 2)
						: 0
		const dy =
			edge === "top"
				? target.y - b.y
				: edge === "bottom"
					? target.y + target.h - (b.y + b.h)
					: edge === "vcenter"
						? target.y + target.h / 2 - (b.y + b.h / 2)
						: 0
		// whole pixels: centring an odd width on an even one lands half a pixel off
		const by = rotatePoint(
			{ x: Math.round(dx), y: Math.round(dy) },
			{ x: 0, y: 0 },
			over?.degrees ?? 0,
		)
		return moveChanges(shapes, [id], by.x, by.y)
	})
}

/** Spaces three or more shapes evenly between the outermost two. */
export const distributeChanges = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
	axis: "x" | "y",
): ReadonlyArray<CanvasChange> => {
	const index = indexScene(shapes)
	const items = shapesOf(index, topmost(index, ids)).map((s) => ({
		id: s.id,
		b: boundsOf(index, s),
	}))
	if (items.length < 3) {
		return []
	}
	const pos = (b: Box) => (axis === "x" ? b.x : b.y)
	const size = (b: Box) => (axis === "x" ? b.w : b.h)
	const sorted = [...items].sort((a, b) => pos(a.b) - pos(b.b))
	const first = sorted[0]?.b,
		last = sorted.at(-1)?.b
	if (first === undefined || last === undefined) {
		return []
	}
	const span = pos(last) + size(last) - pos(first)
	const gap = (span - sorted.reduce((sum, i) => sum + size(i.b), 0)) / (sorted.length - 1)
	let cursor = pos(first)
	return sorted.map((item) => {
		const delta = Math.round(cursor) - pos(item.b)
		cursor += size(item.b) + gap
		return moveChanges(shapes, [item.id], axis === "x" ? delta : 0, axis === "y" ? delta : 0)
	})
}

// --- commands -------------------------------------------------------------------------------------

export const CanvasCommand = /* @__PURE__ */ Schema.Literals([
	"delete",
	"duplicate",
	"group",
	"ungroup",
	"frame",
	"forward",
	"backward",
	"front",
	"back",
	"hide",
	"lock",
	"flip-x",
	"flip-y",
])
export type CanvasCommand = typeof CanvasCommand.Type

export interface CommandResult {
	readonly changes: ReadonlyArray<CanvasChange>
	/** what's selected afterwards */
	readonly selection: ReadonlyArray<string>
}

/**
 * What a command does to a scene and its selection. `newId` makes ids for new shapes; pass one
 * derived from a nonce and a counter so `update` stays pure.
 */
export const runCommand = (
	shapes: ReadonlyArray<Shape>,
	selection: ReadonlyArray<string>,
	command: CanvasCommand,
	newId: (n: number) => string,
): CommandResult => {
	const index = indexScene(shapes)
	const ids = topmost(index, selection)
	const none = { changes: [], selection } as const
	if (ids.length === 0) {
		return none
	}
	const siblingsOf = (id: string) => index.children.get(index.byId.get(id)?.parent ?? null) ?? []
	switch (command) {
		case "delete":
			return {
				changes: [remove(ids.filter(unlocked(index)))],
				selection: [],
			}
		case "duplicate": {
			let n = 0
			const copies: Array<Shape> = []
			const map = new Map<string, string>()
			const rootsOut: Array<string> = []
			for (const id of ids) {
				for (const s of [...shapesOf(index, [id]), ...descendantsOf(index, id)]) {
					map.set(s.id, newId(n++))
				}
			}
			for (const id of ids) {
				for (const s of [...shapesOf(index, [id]), ...descendantsOf(index, id)]) {
					copies.push({
						...s,
						id: map.get(s.id) ?? s.id,
						parent:
							s.id === id ? (s.parent ?? null) : (map.get(s.parent ?? "") ?? s.parent ?? null),
						...(s.from && {
							from: {
								...s.from,
								...(s.from.shape !== undefined && { shape: map.get(s.from.shape) ?? s.from.shape }),
							},
						}),
						...(s.to && {
							to: {
								...s.to,
								...(s.to.shape !== undefined && { shape: map.get(s.to.shape) ?? s.to.shape }),
							},
						}),
					})
				}
				rootsOut.push(map.get(id) ?? id)
			}
			return { changes: [create(copies)], selection: rootsOut }
		}
		case "group":
		case "frame": {
			const parent = index.byId.get(ids[0] ?? "")?.parent ?? null
			const sameParent = ids.filter((id) => (index.byId.get(id)?.parent ?? null) === parent)
			const bounds = selectionBounds(index, sameParent)
			const firstId = sameParent[0]
			if (bounds === null || firstId === undefined) {
				return none
			}
			const id = newId(0)
			// the new container takes the place of the topmost shape it holds
			const order = siblingsOf(firstId).map((s) => s.id)
			const top = [...sameParent].sort((a, b) => order.indexOf(b) - order.indexOf(a))[0] ?? firstId
			const after = order[order.indexOf(top) + 1] ?? null
			const container: Shape =
				command === "group"
					? { id, kind: "group", name: "Group", parent, ...bounds }
					: {
							id,
							kind: "frame",
							name: "Frame",
							parent,
							...bounds,
							fills: [{ id: `${id}-fill`, color: "#FFFFFF" }],
							clip: true,
						}
			const sorted = [...sameParent].sort((a, b) => order.indexOf(a) - order.indexOf(b))
			return {
				changes: [create([container]), reparent([id], parent, after), reparent(sorted, id, null)],
				selection: [id],
			}
		}
		case "ungroup": {
			const containers = ids.filter((id) => {
				const k = index.byId.get(id)?.kind
				return k === "group" || k === "frame"
			})
			if (containers.length === 0) {
				return none
			}
			const changes: Array<CanvasChange> = []
			const freed: Array<string> = []
			for (const id of containers) {
				const s = index.byId.get(id)
				if (s === undefined) {
					continue
				}
				const kids = (index.children.get(id) ?? []).map((k) => k.id)
				changes.push(reparent(kids, s.parent ?? null, id), remove([id]))
				freed.push(...kids)
			}
			return { changes, selection: [...ids.filter((id) => !containers.includes(id)), ...freed] }
		}
		case "forward":
		case "backward":
		case "front":
		case "back": {
			const changes: Array<CanvasChange> = []
			for (const id of command === "forward" || command === "front" ? [...ids].reverse() : ids) {
				const s = index.byId.get(id)
				if (s === undefined) {
					continue
				}
				const siblings = siblingsOf(id).map((x) => x.id)
				const at = siblings.indexOf(id)
				const parent = s.parent ?? null
				if (command === "front") {
					changes.push(reparent([id], parent, null))
				} else if (command === "back") {
					changes.push(
						reparent(
							[id],
							parent,
							siblings[0] === id ? (siblings[1] ?? null) : (siblings[0] ?? null),
						),
					)
				} else if (command === "forward") {
					if (at >= siblings.length - 1) {
						continue
					}
					changes.push(reparent([id], parent, siblings[at + 2] ?? null))
				} else {
					if (at <= 0) {
						continue
					}
					changes.push(reparent([id], parent, siblings[at - 1]))
				}
			}
			return { changes, selection }
		}
		case "hide": {
			const hide = ids.some((id) => index.byId.get(id)?.hidden !== true)
			return { changes: [patch(ids.map((id) => ({ id, patch: { hidden: hide } })))], selection }
		}
		case "lock": {
			const lock = ids.some((id) => index.byId.get(id)?.locked !== true)
			return {
				changes: [patch(ids.map((id) => ({ id, patch: { locked: lock } })))],
				selection: lock ? [] : selection,
			}
		}
		case "flip-x":
		case "flip-y": {
			return {
				changes: onTheBoard(shapes, ids, (scene) => flipChanges(scene, ids, command)),
				selection,
			}
		}
	}
}

/** The shapes turned over, left to right or top to bottom, about the middle of them all. */
const flipChanges = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
	command: "flip-x" | "flip-y",
): ReadonlyArray<CanvasChange> => {
	const index = indexScene(shapes)
	const bounds = selectionBounds(index, ids)
	if (bounds === null) {
		return []
	}
	// a connector is drawn from its ends, so they turn over with its box
	// and an end's place on a shape that turns over too goes to its other side
	const turning = new Set(ids.flatMap((id) => [id, ...descendantsOf(index, id).map((d) => d.id)]))
	const over = (end: Shape["from"]) =>
		end === undefined
			? undefined
			: {
					...end,
					...(end.fixed !== undefined &&
						end.shape !== undefined &&
						turning.has(end.shape) && {
							fixed:
								command === "flip-x"
									? ([1 - end.fixed[0], end.fixed[1]] as const)
									: ([end.fixed[0], 1 - end.fixed[1]] as const),
						}),
					...(command === "flip-x"
						? { x: 2 * bounds.x + bounds.w - end.x }
						: { y: 2 * bounds.y + bounds.h - end.y }),
				}
	return [
		patch(
			ids
				.flatMap((id) => [...shapesOf(index, [id]), ...descendantsOf(index, id)])
				.map((s) => {
					const x = command === "flip-x" ? bounds.x + (bounds.x + bounds.w - (s.x + s.w)) : s.x
					const y = command === "flip-y" ? bounds.y + (bounds.y + bounds.h - (s.y + s.h)) : s.y
					const points = s.points?.map(
						([px, py]) =>
							[command === "flip-x" ? s.w - px : px, command === "flip-y" ? s.h - py : py] as const,
					)
					return {
						id: s.id,
						patch: {
							x,
							y,
							...(points && { points }),
							...(s.from && { from: over(s.from) }),
							...(s.to && { to: over(s.to) }),
							...(s.rotation !== undefined && { rotation: -s.rotation }),
						},
					}
				}),
		),
	]
}

// --- authoring ----------------------------------------------------------------------------------

/**
 * Children written relative to their frame, placed in world units: handy for seed data.
 *
 *   inFrame(home, [{ id: "title", kind: "text", name: "Title", x: 24, y: 72, w: 200, h: 40, text: "Today" }])
 */
export const inFrame = (frame: Shape, children: ReadonlyArray<Shape>): ReadonlyArray<Shape> => [
	frame,
	...children.map((c) => ({
		...c,
		parent: c.parent ?? frame.id,
		x: c.x + frame.x,
		y: c.y + frame.y,
	})),
]

// --- names ----------------------------------------------------------------------------------------

const kindNames: Record<ShapeKind, string> = {
	frame: "Frame",
	group: "Group",
	rect: "Rectangle",
	ellipse: "Ellipse",
	text: "Text",
	sticky: "Sticky",
	line: "Line",
	arrow: "Arrow",
	draw: "Drawing",
	image: "Image",
	component: "Component",
	instance: "Instance",
	diamond: "Diamond",
	path: "Vector",
}

/** A path stretched by `kx` across and `ky` down, handles with it. */
export const scalePath = (path: VectorPath, kx: number, ky: number): VectorPath => ({
	...path,
	nodes: path.nodes.map((n) => ({
		x: n.x * kx,
		y: n.y * ky,
		...(n.in && { in: { x: n.in.x * kx, y: n.in.y * ky } }),
		...(n.out && { out: { x: n.out.x * kx, y: n.out.y * ky } }),
	})),
})

/** "Rectangle 4": the next free numbered name for a kind. */
/** A text layer's name from what it says: its first line, cut short. */
export const textName = (text: string) => {
	const line = (text.trim().split("\n")[0] ?? "").trim()
	return line.length > 40 ? `${line.slice(0, 39).trimEnd()}…` : line
}

/** Whether a text layer's name still follows what it says: the name it was made with, or its text's. */
export const namedByText = (s: Shape) =>
	s.kind === "text" &&
	(new RegExp(`^${kindNames.text} \\d+$`, "u").test(s.name) || s.name === textName(s.text ?? ""))

export const nextName = (shapes: ReadonlyArray<Shape>, kind: ShapeKind) => {
	const base = kindNames[kind]
	let n = 1
	for (const s of shapes) {
		const m = new RegExp(`^${base} (\\d+)$`, "u").exec(s.name)
		if (m !== null) {
			n = Math.max(n, Number(m[1]) + 1)
		}
	}
	return `${base} ${n}`
}

/** A prototype link: tapping `from` goes to the frame `to`. */
export const CanvasWire = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	from: Schema.String,
	to: Schema.String,
	/** "On tap → Smart animate" */
	label: Schema.optional(Schema.String),
})
export type CanvasWire = typeof CanvasWire.Type
