import { Schema } from "effect"
import { constraintOf, heldStill, shifted } from "./Constraints.ts"
import type { Axis } from "./Constraints.ts"
import { keptSize } from "./FixedSize.ts"
import { isAbsolute } from "./Flow.ts"
import type { Layer } from "./StageTypes.ts"
import { kept } from "./Pixels.ts"
import { along } from "./Turn.ts"

// Resizing by a handle: any side or corner pulled, the other side staying where it is. With shift
// the proportions stay, with alt the middle does. A layer placed by its offsets moves with the side
// pulled; one its frame lays out only changes size. Several picked together are scaled as one.

/** The side or corner a handle pulls. */
export const Edge = Schema.Literals([
	"left",
	"right",
	"top",
	"bottom",
	"top-left",
	"top-right",
	"bottom-left",
	"bottom-right",
])
export type Edge = typeof Edge.Type

/** Which way each axis is pulled: back to its start, on to its end, or not at all. */
export interface Pulls {
	readonly x: -1 | 0 | 1
	readonly y: -1 | 0 | 1
}

/** Which way a handle pulls each axis: back to its start, on to its end, or not at all. */
export const pullsOf = (edge: Edge): Pulls => ({
	x: edge.includes("left") ? -1 : edge.includes("right") ? 1 : 0,
	y: edge.includes("top") ? -1 : edge.includes("bottom") ? 1 : 0,
})

/** A layer as a resize finds it, in the canvas's own pixels. */
export const Found = Schema.Struct({
	layer: Schema.String,
	/** its size before any turn */
	width: Schema.Finite,
	height: Schema.Finite,
	/** its own turn, not its frames' */
	turn: Schema.Finite,
	/** its left and top, when it is placed by them */
	place: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
})
export type Found = typeof Found.Type

/** The same, with where its middle is among the layers sized with it. */
export const Began = Schema.Struct({
	...Found.fields,
	middle: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }),
	/** how far it is turned in all: how a pull across the stage reads along its own sides */
	lies: Schema.Finite,
})
export type Began = typeof Began.Type

/** What a layer is drawn with while it is sized, and after until the board says so. */
export const Sized = Schema.Struct({
	layer: Schema.String,
	styles: Schema.Record(Schema.String, Schema.String),
	/** what it held in each of those: once it holds another, the board has answered */
	was: Schema.Record(Schema.String, Schema.String),
	/** what it was in, for one that is being put in another: there, the board has answered */
	parent: Schema.optional(Schema.NullOr(Schema.String)),
})
export type Sized = typeof Sized.Type

export const pixels = (value: string | undefined) => {
	const read = /^(\d+(?:\.\d+)?)px$/u.exec(value ?? "")
	return read === null ? undefined : Number(read[1])
}

/**
 * The styles a size dragged by a handle is: the width and the height dragged to, and with them
 * any least or most size of the layer's own, in pixels, that would override it, moved to the same
 * size. Without that a side dragged past the limit writes a size that changes nothing.
 */
export const draggedSize = (
	styles: Readonly<Record<string, string>>,
	width: number | null,
	height: number | null,
): Readonly<Record<string, string>> => {
	const along = (
		prop: "width" | "height",
		to: number | null,
	): ReadonlyArray<readonly [string, string]> => {
		if (to === null) {
			return []
		}
		const least = pixels(styles[`min-${prop}`])
		const most = pixels(styles[`max-${prop}`])
		return [
			[prop, `${to}px`],
			...(least !== undefined && least > to ? [[`min-${prop}`, `${to}px`] as const] : []),
			...(most !== undefined && most < to ? [[`max-${prop}`, `${to}px`] as const] : []),
		]
	}
	return Object.fromEntries([...along("width", width), ...along("height", height)])
}

interface Pull {
	readonly edge: Edge
	/** how far across the stage, in the canvas's pixels */
	readonly dx: number
	readonly dy: number
	/** with shift: the proportions stay */
	readonly keep: boolean
	/** with alt: the middle stays, and both sides move */
	readonly centre: boolean
	/** not to whole pixels: as this person chose */
	readonly fine?: boolean
	/** with ⌘: the layers placed in it stay where they are on the canvas */
	readonly still?: boolean
}

/** The box that holds them all: one layer's own, or the one around several. */
const boxOf = (began: ReadonlyArray<Began>) => {
	const left = Math.min(...began.map((each) => each.middle.x - each.width / 2))
	const top = Math.min(...began.map((each) => each.middle.y - each.height / 2))
	const right = Math.max(...began.map((each) => each.middle.x + each.width / 2))
	const bottom = Math.max(...began.map((each) => each.middle.y + each.height / 2))
	return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) }
}

/** The size the box is pulled to, and the part of it that stays where it is, 0 to 1 each way. */
const pulledTo = (
	box: { readonly width: number; readonly height: number },
	{ edge, dx, dy, keep, centre }: Pull,
) => {
	const side = pullsOf(edge)
	const twice = centre ? 2 : 1
	const across = Math.max(1, box.width + side.x * dx * twice) / box.width
	const down = Math.max(1, box.height + side.y * dy * twice) / box.height
	// the side pulled says how much; from a corner, the axis pulled further
	const one =
		side.y === 0 || (side.x !== 0 && Math.abs(across - 1) >= Math.abs(down - 1)) ? across : down
	const stays = (way: -1 | 0 | 1) => (centre || way === 0 ? 0.5 : way === -1 ? 1 : 0)
	return {
		across: keep ? one : across,
		down: keep ? one : down,
		wide: keep || side.x !== 0,
		tall: keep || side.y !== 0,
		x: stays(side.x),
		y: stays(side.y),
	}
}

/** A layer's place along an axis once its near edge went so far and it grew so much. */
const places = (
	styles: Layer["styles"],
	axis: Axis,
	from: number,
	by: number,
	grown: number,
	whole: boolean,
): Readonly<Record<string, string>> =>
	constraintOf(styles, axis) !== "start"
		? shifted(styles, axis, kept(by, whole), kept(by + grown, whole))
		: kept(by, whole) === 0
			? {}
			: { [axis === "x" ? "left" : "top"]: `${kept(from + by, whole)}px` }

/**
 * A frame on the page that was never moved stands in a row, until it has a left and a top. One
 * moved by its resize is given both: by one alone it would stay in the row.
 */
const wholePlace = (
	layer: Layer,
	place: { readonly x: number; readonly y: number },
	shift: { readonly x: number; readonly y: number },
	whole: boolean,
): Readonly<Record<string, string>> => {
	const { left = "", top = "" } = layer.styles
	return layer.parent !== null ||
		constraintOf(layer.styles, "x") !== "start" ||
		constraintOf(layer.styles, "y") !== "start" ||
		(left !== "" && top !== "") ||
		(kept(shift.x, whole) === 0 && kept(shift.y, whole) === 0)
		? {}
		: { left: `${kept(place.x, whole)}px`, top: `${kept(place.y, whole)}px` }
}

/** Sizes without those a layer has from reaching between two edges of its frame. */
const ofItsOwn = (layer: Layer, sizes: Readonly<Record<string, string>>) => {
	const reaches = (axis: Axis) => ["inset", "stretch"].includes(constraintOf(layer.styles, axis))
	const x = isAbsolute(layer.styles) && reaches("x")
	const y = isAbsolute(layer.styles) && reaches("y")
	return Object.fromEntries(
		Object.entries(sizes).filter(
			([prop]) => !(x && prop.endsWith("width")) && !(y && prop.endsWith("height")),
		),
	)
}

const sizedTo = (layer: Layer, styles: Readonly<Record<string, string>>): Sized => ({
	layer: layer.id,
	styles,
	was: Object.fromEntries(Object.keys(styles).map((prop) => [prop, layer.styles[prop] ?? ""])),
})

/** Each layer's styles when a handle is pulled so far: its size, and its place where it has one. */
export const resized = (
	layers: ReadonlyArray<Layer>,
	began: ReadonlyArray<Began>,
	pull: Pull,
): ReadonlyArray<Sized> => {
	const [one] = began
	if (one === undefined) {
		return []
	}
	// one alone is sized along its own sides, however it or its frames are turned
	const whole = pull.fine !== true
	const own = began.length === 1 ? along({ turn: one.lies }, pull.dx, pull.dy) : pull
	const box = boxOf(began)
	const to = pulledTo(box, { ...pull, dx: own.dx, dy: own.dy })
	const still = { x: box.left + box.width * to.x, y: box.top + box.height * to.y }
	return began.flatMap((each) => {
		const layer = layers.find((found) => found.id === each.layer)
		if (layer === undefined) {
			return []
		}
		const parent = layers.find((found) => found.id === layer.parent)
		const width = to.wide ? Math.max(1, kept(each.width * to.across, whole)) : each.width
		const height = to.tall ? Math.max(1, kept(each.height * to.down, whole)) : each.height
		// by how much it grew: alone, by its size as written, in whole pixels
		const alone = began.length === 1
		const grown = {
			across: alone ? width / Math.max(1, each.width) : to.across,
			down: alone ? height / Math.max(1, each.height) : to.down,
		}
		// where its middle goes, said along its frame's sides; its corner goes by what is left of
		// that once half of what it grew is taken off
		const moved = along(
			{ turn: alone ? -each.turn : 0 },
			to.wide ? (each.middle.x - still.x) * (grown.across - 1) : 0,
			to.tall ? (each.middle.y - still.y) * (grown.down - 1) : 0,
		)
		const shift = {
			x: moved.dx - (width - each.width) / 2,
			y: moved.dy - (height - each.height) / 2,
		}
		const wider = width - each.width
		const taller = height - each.height
		const styles = {
			...ofItsOwn(
				layer,
				draggedSize(layer.styles, to.wide ? width : null, to.tall ? height : null),
			),
			...Object.fromEntries([
				...(to.wide ? keptSize(layer, parent, "width") : []),
				...(to.tall ? keptSize(layer, parent, "height") : []),
			]),
			...(each.place === null
				? {}
				: {
						...wholePlace(layer, each.place, shift, whole),
						...places(layer.styles, "x", each.place.x, shift.x, wider, whole),
						...places(layer.styles, "y", each.place.y, shift.y, taller, whole),
					}),
		}
		if (pull.still !== true) {
			return [sizedTo(layer, styles)]
		}
		// its own corner, along its own sides: one its frame lays out keeps it where it was
		const corner =
			each.place === null ? { x: 0, y: 0 } : alone ? { x: -wider * to.x, y: -taller * to.y } : shift
		return [
			sizedTo(layer, styles),
			...layers.flatMap((held) => {
				if (
					held.parent !== layer.id ||
					held.locked ||
					!isAbsolute(held.styles) ||
					began.some((one) => one.layer === held.id)
				) {
					return []
				}
				const stays = {
					...heldStill(held.styles, "x", corner.x, wider),
					...heldStill(held.styles, "y", corner.y, taller),
				}
				return Object.keys(stays).length === 0 ? [] : [sizedTo(held, stays)]
			}),
		]
	})
}

/** Each layer so many pixels larger along an axis, from its size in pixels or else as it is drawn. */
export const resizedBy = (
	layers: ReadonlyArray<Layer>,
	drawn: ReadonlyArray<{ readonly layer: string; readonly width: number; readonly height: number }>,
	axis: "width" | "height",
	by: number,
): ReadonlyArray<Sized> =>
	drawn.flatMap((each) => {
		const layer = layers.find((found) => found.id === each.layer && !found.locked)
		if (layer === undefined) {
			return []
		}
		const to = Math.max(1, Math.round(pixels(layer.styles[axis]) ?? each[axis]) + by)
		const sizes = draggedSize(
			layer.styles,
			axis === "width" ? to : null,
			axis === "height" ? to : null,
		)
		const own = ofItsOwn(layer, sizes)
		// one that reaches between two edges is made larger by its far one
		const styles = Object.hasOwn(own, axis)
			? own
			: { ...own, ...shifted(layer.styles, axis === "width" ? "x" : "y", 0, by) }
		const parent = layers.find((found) => found.id === layer.parent)
		return [sizedTo(layer, { ...styles, ...Object.fromEntries(keptSize(layer, parent, axis)) })]
	})

/** A layer drawn as it is being sized, while it still holds what it held when that began. */
export const sizedBy =
	(sizing: ReadonlyArray<Sized>) =>
	(layer: Layer): Layer => {
		const mine = sizing.find((each) => each.layer === layer.id)
		return mine !== undefined &&
			(mine.parent === undefined || mine.parent === layer.parent) &&
			Object.entries(mine.was).every(([prop, value]) => (layer.styles[prop] ?? "") === value)
			? { ...layer, styles: { ...layer.styles, ...mine.styles } }
			: layer
	}

interface Box {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

/** The box around several, on the stage. */
export const boxAround = (boxes: ReadonlyArray<Box>): Box => {
	const x = Math.min(...boxes.map((each) => each.x))
	const y = Math.min(...boxes.map((each) => each.y))
	return {
		x,
		y,
		width: Math.max(...boxes.map((each) => each.x + each.width)) - x,
		height: Math.max(...boxes.map((each) => each.y + each.height)) - y,
	}
}

/**
 * How much what is picked measures, in the design's pixels, and where that is said: under the
 * middle of its foot. One layer measures its own size before any turn, several the box around them.
 */
export const sizeSaid = (
	boxes: ReadonlyArray<Box>,
	lie: { readonly width: number; readonly height: number } | null,
	zoom: number,
) => {
	const box = boxAround(boxes)
	const { width, height } = boxes.length > 1 || lie === null ? box : lie
	return {
		x: box.x + box.width / 2,
		y: box.y + box.height,
		words: `${Math.round(width / zoom)} × ${Math.round(height / zoom)}`,
	}
}
