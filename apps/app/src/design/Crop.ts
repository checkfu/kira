import { placeBetween } from "@kira/board/Body"
import type { CanvasChange } from "@kira/board/Designs"
import { pixels, pullsOf, resized } from "./Resize.ts"
import type { Began, Edge, Sized } from "./Resize.ts"
import type { Layer } from "./StageTypes.ts"
import { along } from "./Turn.ts"

// Cropping a picture: a handle pulled with ⌘ held cuts the picture where it would have sized it.
// A cropped picture is a frame that cuts off what is past its edges, with the picture alone in it,
// placed by its offsets: plain HTML, so it reads back the same from anywhere. The picture keeps
// its size and its place under the cut, so pulled out again the crop shows what it had hidden.

type Change = typeof CanvasChange.Type
type Styles = Layer["styles"]

/** A picture and the frame that crops it, and where the picture lies in it, in pixels. */
export interface Crop {
	readonly frame: Layer
	readonly picture: Layer
	readonly left: number
	readonly top: number
	readonly width: number
	readonly height: number
}

/** An offset in pixels, either side of nothing; undefined for any other length. */
const offset = (value: string | undefined) => {
	const read = /^(-?\d+(?:\.\d+)?)px$/u.exec(value ?? "")
	return read === null ? undefined : Number(read[1])
}

/**
 * The crop this frame is: a frame in another frame that cuts off what is past its edges and
 * holds one picture, placed and sized in pixels. Undefined for any other layer. A frame that
 * stands on the page is a screen, whatever it holds.
 */
export const cropOf = (
	layers: ReadonlyArray<Layer>,
	frame: Layer | undefined,
): Crop | undefined => {
	if (
		frame === undefined ||
		frame.kind !== "frame" ||
		frame.parent === null ||
		frame.master !== null ||
		frame.styles["overflow-x"] !== "hidden" ||
		frame.styles["overflow-y"] !== "hidden"
	) {
		return undefined
	}
	const held = layers.filter((each) => each.parent === frame.id && !each.deleted)
	const [picture] = held
	if (
		picture === undefined ||
		held.length > 1 ||
		picture.kind !== "image" ||
		picture.locked ||
		picture.styles["position"] !== "absolute"
	) {
		return undefined
	}
	const left = offset(picture.styles["left"])
	const top = offset(picture.styles["top"])
	const width = pixels(picture.styles["width"])
	const height = pixels(picture.styles["height"])
	return left === undefined || top === undefined || width === undefined || height === undefined
		? undefined
		: { frame, picture, left, top, width, height }
}

interface Pull {
	readonly edge: Edge
	readonly dx: number
	readonly dy: number
	readonly centre: boolean
}

/** How much of the picture is hidden past each side: how far that side may be pulled out again. */
interface Hidden {
	readonly left: number
	readonly right: number
	readonly top: number
	readonly bottom: number
}

const NOTHING: Hidden = { left: 0, right: 0, top: 0, bottom: 0 }

/** A side pulled out no further than there is picture to show. */
const within = (way: -1 | 0 | 1, by: number, near: number, far: number, centre: boolean) => {
	const room = centre ? Math.min(near, far) : way === -1 ? near : far
	const out = Math.min(way * by, Math.max(0, room))
	return way === 0 ? 0 : way * out
}

/** The box a crop is pulled to, and how far its corner went into the picture. */
const cropped = (layer: Layer, began: Began, pull: Pull, hidden: Hidden) => {
	const side = pullsOf(pull.edge)
	const own = along({ turn: began.lies }, pull.dx, pull.dy)
	const kept = along(
		{ turn: -began.lies },
		within(side.x, own.dx, hidden.left, hidden.right, pull.centre),
		within(side.y, own.dy, hidden.top, hidden.bottom, pull.centre),
	)
	const [sized] = resized([layer], [began], { ...pull, ...kept, keep: false })
	const width = pixels(sized?.styles["width"]) ?? Math.round(began.width)
	const height = pixels(sized?.styles["height"]) ?? Math.round(began.height)
	const cut = (way: -1 | 0 | 1, by: number) =>
		way === 0 ? 0 : pull.centre ? by / 2 : way === -1 ? by : 0
	return {
		sized,
		width,
		height,
		left: Math.round(cut(side.x, Math.round(began.width) - width)),
		top: Math.round(cut(side.y, Math.round(began.height) - height)),
	}
}

const sizedWith = (layer: Layer, styles: Styles): Sized => ({
	layer: layer.id,
	styles,
	was: Object.fromEntries(Object.keys(styles).map((prop) => [prop, layer.styles[prop] ?? ""])),
})

/** The crop's frame pulled, its picture staying where it is on the canvas. */
export const recropped = (crop: Crop, began: Began, pull: Pull): ReadonlyArray<Sized> => {
	const to = cropped(crop.frame, began, pull, {
		left: -crop.left,
		top: -crop.top,
		right: crop.left + crop.width - began.width,
		bottom: crop.top + crop.height - began.height,
	})
	return to.sized === undefined
		? []
		: [
				to.sized,
				sizedWith(crop.picture, {
					left: `${crop.left - to.left}px`,
					top: `${crop.top - to.top}px`,
				}),
			]
}

/** The crop's frame sized, as `sized` has it, and its picture with it: the same part is shown. */
export const scaledWith = (
	crop: Crop,
	began: Began,
	sized: ReadonlyArray<Sized>,
): ReadonlyArray<Sized> => {
	const [own] = sized
	if (own === undefined) {
		return sized
	}
	const across = (pixels(own.styles["width"]) ?? began.width) / Math.max(1, began.width)
	const down = (pixels(own.styles["height"]) ?? began.height) / Math.max(1, began.height)
	return [
		own,
		sizedWith(crop.picture, {
			left: `${Math.round(crop.left * across)}px`,
			top: `${Math.round(crop.top * down)}px`,
			width: `${Math.round(crop.width * across)}px`,
			height: `${Math.round(crop.height * down)}px`,
		}),
	]
}

/** A picture not cropped yet, shown cut while a handle is pulled: nothing of it is kept as is. */
export const cutShown = (picture: Layer, began: Began, pull: Pull): ReadonlyArray<Sized> => {
	const to = cropped(picture, began, pull, NOTHING)
	const right = Math.round(began.width) - to.width - to.left
	const bottom = Math.round(began.height) - to.height - to.top
	return [
		{
			...sizedWith(picture, {
				"clip-path": `inset(${to.top}px ${right}px ${bottom}px ${to.left}px)`,
			}),
			// until it is in the frame made for it
			parent: picture.parent,
		},
	]
}

/** What places a layer in its frame, and rounds or lifts its edges: the crop's from now on. */
const THE_CROPS: ReadonlyArray<string> = [
	"position",
	"left",
	"top",
	"right",
	"bottom",
	"z-index",
	"order",
	"align-self",
	"justify-self",
	"flex-grow",
	"flex-shrink",
	"flex-basis",
	"grid-column-start",
	"grid-column-end",
	"grid-row-start",
	"grid-row-end",
	"margin-top",
	"margin-right",
	"margin-bottom",
	"margin-left",
	"rotate",
	"box-shadow",
	"border-top-left-radius",
	"border-top-right-radius",
	"border-bottom-right-radius",
	"border-bottom-left-radius",
]

/** Sizes of the picture's own that would go by the crop's frame, once it is in it. */
const LIMITS = ["min-width", "max-width", "min-height", "max-height", "aspect-ratio"]

/**
 * The changes that crop a picture: a frame where it was, as large as what is left of it, and the
 * picture in it at the size it is drawn at. One edit, so one undo takes it back.
 */
export const cropChanges = (
	picture: Layer,
	began: Began,
	pull: Pull,
	id: string,
): ReadonlyArray<Change> => {
	if (picture.parent === null) {
		return []
	}
	const to = cropped(picture, began, pull, NOTHING)
	const width = Math.round(began.width)
	const height = Math.round(began.height)
	if (to.width === width && to.height === height) {
		return []
	}
	const placed = picture.styles["position"] === "absolute"
	const held = Object.fromEntries(
		THE_CROPS.flatMap((prop) => {
			const value = picture.styles[prop]
			return value === undefined ? [] : [[prop, value]]
		}),
	)
	const at = Object.fromEntries(
		["left", "top"].flatMap((prop) => {
			const value = to.sized?.styles[prop]
			return value === undefined ? [] : [[prop, value]]
		}),
	)
	const inside: Styles = {
		position: "absolute",
		left: `${0 - to.left}px`,
		top: `${0 - to.top}px`,
		width: `${width}px`,
		height: `${height}px`,
	}
	const gone = [...THE_CROPS, ...LIMITS].filter(
		(prop) => inside[prop] === undefined && picture.styles[prop] !== undefined,
	)
	return [
		{
			_tag: "AddLayer",
			layer: id,
			kind: "frame",
			home: { parent: picture.parent },
			place: picture.place,
			name: picture.name,
			styles: {
				"flex-shrink": "0",
				...held,
				...at,
				...(placed ? {} : { position: "relative" }),
				"box-sizing": "border-box",
				width: `${to.width}px`,
				height: `${to.height}px`,
				"overflow-x": "hidden",
				"overflow-y": "hidden",
			},
		},
		{
			_tag: "MoveLayer",
			layer: picture.id,
			home: { parent: id },
			place: placeBetween("", null),
		},
		...Object.entries(inside).map(([prop, value]) => ({
			_tag: "SetStyle" as const,
			layer: picture.id,
			prop,
			value,
		})),
		...gone.map((prop) => ({
			_tag: "SetStyle" as const,
			layer: picture.id,
			prop,
			value: null,
		})),
	]
}

/** Where a picture starts along one side so that it leaves none of its frame bare, if it is large enough. */
const overRoom = (at: number, size: number, room: number | undefined) =>
	room === undefined || size < room ? at : Math.min(0, Math.max(room - size, at))

/**
 * Where a picture carried inside its crop goes: as far as it still covers the crop, so no edge of
 * it is pulled into sight. One smaller than its crop stays where it is let go.
 */
export const covering = (crop: Crop, to: { readonly left: number; readonly top: number }) => {
	return {
		left: overRoom(to.left, crop.width, pixels(crop.frame.styles["width"])),
		top: overRoom(to.top, crop.height, pixels(crop.frame.styles["height"])),
	}
}
