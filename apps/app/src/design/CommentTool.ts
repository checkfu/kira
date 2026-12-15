import type { Canvas } from "@kira/board/Canvas"
import type { Spot } from "@kira/board/Messages"
import { labelOf } from "./Layers.ts"
import type { CommentAt, Mode as ModeType } from "./Mode.ts"
import { Mode } from "./Mode.ts"

// The comment tool: where a click puts a comment, and what it is then about. A click on a layer
// pins it to the layer. A click on empty canvas, or on the empty part of a frame, pins it to that
// point of the page, about no layer.

type Layer = Canvas["layers"] extends ReadonlyMap<string, infer L> ? L : never
interface Camera {
	readonly x: number
	readonly y: number
	readonly zoom: number
}

/** The place a click on the stage picks; `layer` is the deepest one under it. */
export const commentAt = (
	click: { readonly x: number; readonly y: number; readonly layer: Layer | undefined },
	page: { readonly id: string; readonly name: string },
	camera: Camera,
): CommentAt => {
	const { layer } = click
	// a component's copy is one thing: there is no empty part of it to point at
	const pinned = layer !== undefined && (layer.kind !== "frame" || layer.master !== null)
	const words = layer === undefined ? page.name : labelOf(layer)
	return {
		layer: pinned ? layer.id : null,
		quote: (words.trim() === "" ? "This page" : words).slice(0, 500),
		page: page.id,
		x: Math.round(click.x / camera.zoom + camera.x),
		y: Math.round(click.y / camera.zoom + camera.y),
	}
}

/** What the comment written there is about, as its message keeps it. */
export const spotAt = (at: CommentAt, layers: ReadonlyArray<Layer>): Spot => ({
	quote: at.quote,
	at: Math.max(
		0,
		layers.findIndex((each) => each.id === at.layer),
	),
	...(at.layer === null ? {} : { item: at.layer }),
	place: { page: at.page, x: at.x, y: at.y },
})

/** The place picked and not yet commented on; null when none is. */
export const commentingAt = (mode: ModeType): CommentAt | null =>
	mode._tag === "Commenting" ? mode.at : null

/** The mode once that place is let go, or commented on: the tool stays in hand for the next. */
export const placeLeft = (mode: ModeType): ModeType =>
	mode._tag === "Commenting" ? Mode.Commenting({ at: null }) : mode

/** How wide the box is, and the room it is given to open in. */
export const BOX_WIDTH = 300
const BOX_HEIGHT = 170
const APART = 14
const EDGE = 8

/** Where the box opens for a place: beside it, and whole within the stage wherever the place is. */
export const boxPlace = (
	at: { readonly x: number; readonly y: number },
	camera: Camera,
	view: { readonly width: number; readonly height: number } | null,
) => {
	const x = (at.x - camera.x) * camera.zoom
	const y = (at.y - camera.y) * camera.zoom
	const within = (wanted: number, size: number, room: number | undefined) =>
		room === undefined ? wanted : Math.max(EDGE, Math.min(wanted, room - size - EDGE))
	return {
		pin: { x, y },
		left: within(x + APART, BOX_WIDTH, view?.width),
		top: within(y, BOX_HEIGHT, view?.height),
	}
}
