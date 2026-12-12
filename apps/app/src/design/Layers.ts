import { placeBetween } from "@kira/board/Body"
import type { Canvas as EngineCanvas } from "@kira/board/Canvas"
import { layerHtml as writeLayer } from "@kira/board/CanvasHtml"
import type { CanvasChange, CanvasEdited } from "@kira/board/Designs"
import { arranged } from "./Stage.ts"
import type { Layer, Where } from "./Stage.ts"

// What the design page works out from a design's layers: plain functions of them, kept apart
// from the screen so each is read, and tested, on its own.

/** A page or a layer: what has a place among others. */
interface Placed {
	readonly id: string
	readonly place: string
}

/** Where a layer stands: straight on a page, or in a frame. */
type Home = { readonly page: string } | { readonly parent: string }

/** Pages, or layers, in their order. */
export const byPlace = (one: Placed, other: Placed) =>
	one.place < other.place ? -1 : one.place > other.place ? 1 : one.id < other.id ? -1 : 1

/** What a row calls its layer: its name, a nameless text's words, or its kind. */
export const labelOf = (layer: Layer) =>
	layer.name === ""
		? layer.kind === "text" && layer.content !== ""
			? layer.content
			: layer.kind
		: layer.name

/** How many colors a picker offers from the design itself. */
const COLORS_OFFERED = 24

/**
 * The colors a design uses for fills, words and borders, the most used first: what its pickers
 * offer, so the same color is used again and not one near it.
 */
export const colorsIn = (layers: ReadonlyArray<Layer>): ReadonlyArray<string> => {
	const counts = new Map<string, number>()
	for (const layer of layers) {
		if (layer.deleted) {
			continue
		}
		for (const [prop, value] of Object.entries(layer.styles)) {
			if (
				(prop === "color" || prop.endsWith("-color")) &&
				/^#[0-9a-f]{6}([0-9a-f]{2})?$/iu.test(value)
			) {
				const color = value.toLowerCase()
				counts.set(color, (counts.get(color) ?? 0) + 1)
			}
		}
	}
	return [...counts]
		.toSorted(([a, one], [b, other]) => other - one || (a < b ? -1 : 1))
		.slice(0, COLORS_OFFERED)
		.map(([color]) => color)
}

/** The page a layer is on: its own, or the page of the top layer holding it. */
export const pageOf = (layers: ReadonlyArray<Layer>, layer: Layer): string | undefined => {
	let at: Layer | undefined = layer
	for (let step = 0; at !== undefined && step < layers.length; step++) {
		if (at.parent === null) {
			return at.page ?? undefined
		}
		const parent: string = at.parent
		at = layers.find((each) => each.id === parent)
	}
	return undefined
}

/** The canvas as the engine holds it, to write a layer out as HTML. */
export const engineCanvas = (canvas: CanvasEdited | undefined): EngineCanvas => ({
	pages: new Map((canvas?.pages ?? []).map((page) => [page.id, page])),
	layers: new Map(
		(canvas?.layers ?? []).map((layer) => [
			layer.id,
			{ ...layer, styles: new Map(Object.entries(layer.styles)) },
		]),
	),
	tokens: new Map((canvas?.tokens ?? []).map((token) => [token.name, token])),
	seen: new Set(),
})

/** A layer as HTML; with `tokens`, defining the file's tokens, to be read outside it. */
export const layerHtml = (canvas: EngineCanvas, id: string, tokens = false): string => {
	const layer = canvas.layers.get(id)
	return layer === undefined ? "" : writeLayer(canvas, layer, { tokens })
}

/** The name of the next new token of a kind: color-1, color-2, ... */
export const nextToken = (
	tokens: ReadonlyArray<{ readonly name: string }>,
	kind: string,
): string => {
	let at = 1
	while (tokens.some((token) => token.name === `${kind}-${at}`)) {
		at += 1
	}
	return `${kind}-${at}`
}

/** The token a value names, when it is only that: `var(--brand)` names brand. */
export const tokenIn = (value: string): string | undefined =>
	/^var\(--([a-z][a-z0-9-]*)\)$/u.exec(value.trim())?.[1]

/** A layer drawn at the size its handle is being dragged to, while it still holds what it held. */
export const sizedBy =
	(
		sizing: {
			readonly layer: string
			readonly width: number | null
			readonly height: number | null
			readonly was: { readonly width: string; readonly height: string }
		} | null,
	) =>
	(layer: Layer): Layer =>
		sizing !== null &&
		layer.id === sizing.layer &&
		(layer.styles.width ?? "") === sizing.was.width &&
		(layer.styles.height ?? "") === sizing.was.height
			? {
					...layer,
					styles: {
						...layer.styles,
						...(sizing.width === null ? {} : { width: `${sizing.width}px` }),
						...(sizing.height === null ? {} : { height: `${sizing.height}px` }),
					},
				}
			: layer

/** The layers picked: the one the inspector shows, and the others with it. */
export interface Picked {
	readonly selected: string | null
	readonly also: ReadonlyArray<string>
}

/**
 * The selection after a press with shift: the layer joins the others selected, or leaves them;
 * the first one picked stays the one the inspector shows, until it is the one let go.
 */
export const widened = (
	selected: string | null,
	also: ReadonlyArray<string>,
	layer: string,
): Picked => {
	if (selected === null) {
		return { selected: layer, also: [] }
	}
	if (layer === selected) {
		const [next = null, ...rest] = also
		return { selected: next, also: rest }
	}
	return also.includes(layer)
		? { selected, also: also.filter((each) => each !== layer) }
		: { selected, also: [...also, layer] }
}

/**
 * Where a layer let go over another goes: its new home and place, or nothing when it cannot go
 * there (onto itself or into what is in it). Only a frame stands on a page by itself, so
 * anything else dropped beside a top frame goes inside it.
 */
export const dropped = (
	layers: ReadonlyArray<Layer>,
	id: string,
	over: string,
	where: Where,
): { readonly home: Home; readonly place: string } | undefined => {
	const byId = new Map(layers.map((each) => [each.id, each]))
	const layer = byId.get(id)
	const target = byId.get(over)
	if (layer === undefined || target === undefined) {
		return undefined
	}
	for (let at: Layer | undefined = target; at !== undefined;) {
		if (at.id === id) {
			return undefined
		}
		at = at.parent === null ? undefined : byId.get(at.parent)
	}
	const { tops, inside } = arranged(layers, target.page ?? undefined)
	if (where === "inside" || (target.parent === null && layer.kind !== "frame")) {
		if (target.kind !== "frame") {
			return undefined
		}
		const last = inside(target.id).findLast((each) => each.id !== id)
		return { home: { parent: target.id }, place: placeBetween(last?.place ?? "", null) }
	}
	const beside = (target.parent === null ? tops : inside(target.parent)).filter(
		(each) => each.id !== id,
	)
	const at = beside.findIndex((each) => each.id === target.id)
	const home: Home =
		target.parent === null ? { page: target.page ?? "" } : { parent: target.parent }
	return {
		home,
		place:
			where === "before"
				? placeBetween(beside[at - 1]?.place ?? "", target.place)
				: placeBetween(target.place, beside[at + 1]?.place ?? null),
	}
}

/** The frames a layer could go into: every frame but itself and those in it, named by their path. */
export const framesFor = (layer: Layer, layers: ReadonlyArray<Layer>) => {
	const byId = new Map(layers.map((each) => [each.id, each]))
	const within = (each: Layer): boolean => {
		for (let at: Layer | undefined = each; at !== undefined;) {
			if (at.id === layer.id) {
				return true
			}
			at = at.parent === null ? undefined : byId.get(at.parent)
		}
		return false
	}
	const named = (each: Layer): string => {
		const own = each.name === "" ? "Frame" : each.name
		const parent = each.parent === null ? undefined : byId.get(each.parent)
		return parent === undefined ? own : `${named(parent)} / ${own}`
	}
	return layers.flatMap((each) =>
		each.kind === "frame" && !within(each) ? [{ id: each.id, name: named(each) }] : [],
	)
}

/** The layers beside a layer, in their order: the top frames of its page, or its frame's. */
const besideOf = (layers: ReadonlyArray<Layer>, layer: Layer): ReadonlyArray<Layer> => {
	const { tops, inside } = arranged(
		layers.filter((each) => !each.deleted),
		layer.page ?? undefined,
	)
	return layer.parent === null ? tops : inside(layer.parent)
}

/** A group being made: a new frame where the first of its layers stood, and their places in it. */
export interface Grouping {
	readonly home: Home
	readonly place: string
	readonly direction: string
	readonly members: ReadonlyArray<{ readonly layer: string; readonly place: string }>
}

/**
 * The picked layers put in a frame of their own: those beside the first one picked, in their
 * order, but not a locked one. The frame stands where the first of them stood, and lays them
 * out the way their frame did: a column, or a row for frames straight on a page.
 */
export const grouped = (
	layers: ReadonlyArray<Layer>,
	picked: ReadonlyArray<string>,
): Grouping | undefined => {
	const first = layers.find((each) => each.id === picked[0])
	if (first === undefined) {
		return undefined
	}
	const beside = besideOf(layers, first)
	const members = beside.filter((each) => picked.includes(each.id) && !each.locked)
	const [lead] = members
	if (lead === undefined) {
		return undefined
	}
	const at = beside.findIndex((each) => each.id === lead.id)
	const parent = first.parent === null ? undefined : layers.find((each) => each.id === first.parent)
	let place = ""
	return {
		home: first.parent === null ? { page: first.page ?? "" } : { parent: first.parent },
		place: placeBetween(beside[at - 1]?.place ?? "", lead.place),
		direction: parent === undefined ? "row" : (parent.styles["flex-direction"] ?? "column"),
		members: members.map((each) => {
			place = placeBetween(place, null)
			return { layer: each.id, place }
		}),
	}
}

/**
 * A frame taken apart: what it held goes where it stood, in its order, and the frame goes. A
 * locked frame, or one holding nothing, stays.
 */
export const ungrouped = (
	layers: ReadonlyArray<Layer>,
	frame: string,
): ReadonlyArray<typeof CanvasChange.Type> => {
	const layer = layers.find((each) => each.id === frame)
	if (layer === undefined || layer.kind !== "frame" || layer.locked) {
		return []
	}
	const { tops, inside } = arranged(
		layers.filter((each) => !each.deleted),
		layer.page ?? undefined,
	)
	const held = inside(layer.id)
	if (held.length === 0) {
		return []
	}
	const beside = layer.parent === null ? tops : inside(layer.parent)
	const next = beside[beside.findIndex((each) => each.id === layer.id) + 1]
	const home: Home = layer.parent === null ? { page: layer.page ?? "" } : { parent: layer.parent }
	let place = layer.place
	return [
		...held.map((each) => {
			place = placeBetween(place, next?.place ?? null)
			return { _tag: "MoveLayer" as const, layer: each.id, home, place }
		}),
		{ _tag: "SetLayer" as const, layer: layer.id, slot: "deleted" as const, value: "1" },
	]
}

/** The top frame a layer is in: itself when it stands on a page. */
export const topOf = (layers: ReadonlyArray<Layer>, layer: Layer): Layer | undefined => {
	let at: Layer | undefined = layer
	for (let step = 0; at !== undefined && step < layers.length; step++) {
		if (at.parent === null) {
			return at
		}
		const parent: string = at.parent
		at = layers.find((each) => each.id === parent)
	}
	return undefined
}
