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
	fonts: new Map((canvas?.fonts ?? []).map((font) => [font.family, font])),
	textStyles: new Map((canvas?.textStyles ?? []).map((style) => [style.name, style])),
	seen: new Set(),
})

/** A layer as HTML; with `tokens`, defining the file's tokens, to be read outside it. */
export const layerHtml = (canvas: EngineCanvas, id: string, tokens = false): string => {
	const layer = canvas.layers.get(id)
	return layer === undefined ? "" : writeLayer(canvas, layer, { tokens })
}

/** A layer and the frames it is in, from its top frame down to it. */
const lineOf = (layers: ReadonlyArray<Layer>, layer: Layer): ReadonlyArray<Layer> => {
	const line: Array<Layer> = []
	let at: Layer | undefined = layer
	for (let step = 0; at !== undefined && step < layers.length; step++) {
		line.unshift(at)
		const parent: Layer["parent"] = at.parent
		at = parent === null ? undefined : layers.find((each) => each.id === parent)
	}
	return line
}

/** Which of two lines of layers comes first in a page's HTML: by their places, top frame down. */
const byLine = (one: ReadonlyArray<Layer>, other: ReadonlyArray<Layer>): number => {
	for (let at = 0; at < Math.min(one.length, other.length); at++) {
		const [mine, theirs] = [one[at], other[at]]
		if (mine !== undefined && theirs !== undefined && mine.id !== theirs.id) {
			return byPlace(mine, theirs)
		}
	}
	return one.length - other.length
}

/**
 * The layers picked as HTML, one after another in the order they stand on the page: what a copy
 * of several puts on the clipboard, and a paste reads back as each of them. A layer inside
 * another one picked goes with it, not again on its own.
 */
export const pickedHtml = (
	canvas: EngineCanvas,
	layers: ReadonlyArray<Layer>,
	picked: ReadonlyArray<string>,
): string =>
	picked
		.flatMap((id) => {
			const layer = layers.find((each) => each.id === id)
			return layer === undefined ? [] : [lineOf(layers, layer)]
		})
		.filter((line) => !line.slice(0, -1).some((each) => picked.includes(each.id)))
		.toSorted(byLine)
		.flatMap((line) => {
			const html = layerHtml(canvas, line.at(-1)?.id ?? "")
			return html === "" ? [] : [html]
		})
		.join("\n")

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

const pixels = (value: string | undefined) => {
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

/** A text drawn with the words typed on it, while it still holds the words it held. */
export const writtenBy =
	(written: { readonly layer: string; readonly content: string; readonly was: string } | null) =>
	(layer: Layer): Layer =>
		written !== null && layer.id === written.layer && layer.content === written.was
			? { ...layer, content: written.content }
			: layer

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
					styles: { ...layer.styles, ...draggedSize(layer.styles, sizing.width, sizing.height) },
				}
			: layer

/**
 * What a person is doing to a layer while they drag, before anything is kept: the styles it is
 * drawn with for now. Their page tells the others with its point; it is never stored.
 */
export interface Gesture {
	readonly layer: string
	readonly styles: Readonly<Record<string, string>>
}

/** A layer drawn as the others' gestures on it have it, for as long as they last. */
export const gesturedBy =
	(gestures: ReadonlyArray<Gesture>) =>
	(layer: Layer): Layer => {
		const on = gestures.filter((gesture) => gesture.layer === layer.id)
		return on.length === 0
			? layer
			: {
					...layer,
					styles: Object.fromEntries([
						...Object.entries(layer.styles),
						...on.flatMap((gesture) => Object.entries(gesture.styles)),
					]),
				}
	}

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
 * Whether a layer carried on the canvas and let go is where it was: let go over nothing, over
 * itself, or over the empty part of the frame it is already the last stacked layer of. A frame that stacks its
 * layers keeps their order, so a carry like that moves nothing.
 */
export const stays = (
	layers: ReadonlyArray<Layer>,
	id: string,
	over: string | null,
	where: Where,
): boolean => {
	const layer = layers.find((each) => each.id === id)
	if (layer === undefined || over === null || over === id) {
		return true
	}
	if (over !== layer.parent || where !== "inside") {
		return false
	}
	// the last of those the frame lays out: one placed by its offsets is not in the stack
	const { inside } = arranged(layers, layer.page ?? undefined)
	const stacked = inside(over).filter(
		(each) => each.styles["position"] !== "absolute" && each.styles["position"] !== "fixed",
	)
	return stacked.at(-1)?.id === id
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

/**
 * What mod+A picks, as a click would: every layer beside the selected one in its frame, or every
 * frame on the page with nothing selected; none locked or hidden, which a click does not pick.
 */
export const allBeside = (
	layers: ReadonlyArray<Layer>,
	selected: Layer | undefined,
	page: string | undefined,
): ReadonlyArray<string> =>
	(selected === undefined
		? arranged(
				layers.filter((each) => !each.deleted),
				page,
			).tops
		: besideOf(layers, selected)
	).flatMap((each) => (each.locked || each.hidden ? [] : [each.id]))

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

/** How a layer is sized along one axis: as it is written, as it fits its content, or as its frame allows. */
export type Sizing = "fixed" | "hug" | "fill"

/** The axis a frame lays its layers along: a row unless it says column. */
const mainAxisOf = (parent: Layer | undefined): "width" | "height" =>
	parent !== undefined &&
	(parent.styles["display"] ?? "") === "flex" &&
	(parent.styles["flex-direction"] ?? "row").startsWith("column")
		? "height"
		: "width"

/** Whether the frame a layer is in lays its layers out as a flex box. */
const inFlex = (parent: Layer | undefined) => (parent?.styles["display"] ?? "") === "flex"

/** How a layer is sized along an axis, read from its CSS; null when it is left as CSS has it. */
export const sizingOf = (
	layer: Layer,
	parent: Layer | undefined,
	axis: "width" | "height",
): Sizing | null => {
	const value = layer.styles[axis] ?? ""
	const main = mainAxisOf(parent) === axis
	if (inFlex(parent) && main && Number(layer.styles["flex-grow"] ?? "0") > 0) {
		return "fill"
	}
	if (inFlex(parent) && !main && layer.styles["align-self"] === "stretch" && value === "") {
		return "fill"
	}
	if (value === "100%") {
		return "fill"
	}
	if (value === "fit-content" || value === "max-content") {
		return "hug"
	}
	return /^\d+(?:\.\d+)?px$/u.test(value) ? "fixed" : null
}

/**
 * The styles that size a layer along an axis as asked, each to set ("" clears it): fixed at
 * the size it is drawn now, hugging its content, or filling its frame. Along the frame's main
 * axis a filling layer grows into the space its siblings leave; across it, it stretches.
 */
export const sizedAs = (
	layer: Layer,
	parent: Layer | undefined,
	axis: "width" | "height",
	sizing: Sizing,
	drawn: number | null,
): ReadonlyArray<readonly [string, string]> => {
	const main = mainAxisOf(parent) === axis
	const flex = inFlex(parent)
	// what filling set before is undone by the other two
	const unfilled: ReadonlyArray<readonly [string, string]> = flex
		? main
			? [
					["flex-grow", ""],
					["flex-basis", ""],
				]
			: [
					[
						"align-self",
						layer.styles["align-self"] === "stretch" ? "" : (layer.styles["align-self"] ?? ""),
					],
				]
		: []
	switch (sizing) {
		case "fixed": {
			const now = layer.styles[axis] ?? ""
			const px = /^\d+(?:\.\d+)?px$/u.test(now)
				? now
				: drawn === null
					? ""
					: `${Math.round(drawn)}px`
			return px === "" ? [] : [[axis, px], ...unfilled]
		}
		case "hug":
			return [[axis, "fit-content"], ...unfilled]
		case "fill":
			return !flex
				? [[axis, "100%"]]
				: main
					? [
							[axis, ""],
							["flex-grow", "1"],
							["flex-basis", "0"],
						]
					: [
							[axis, ""],
							["align-self", "stretch"],
						]
	}
}
