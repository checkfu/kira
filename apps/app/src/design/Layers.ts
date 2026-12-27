import { constraintOf } from "./Constraints.ts"
import { emptySize, inFlex, keptSize, looseSize, mainAxisOf, noEmptySize } from "./FixedSize.ts"
import { isAbsolute } from "./Flow.ts"
import { sameRuns } from "@kira/board/Runs"
import type { Rich } from "@kira/board/Runs"
import { placeBetween, placesBetween } from "@kira/board/Body"
import type { Canvas as EngineCanvas } from "@kira/board/Canvas"
import { engineLayer } from "@kira/board/Designs"
import { aloneHtml as writeAlone, layerHtml as writeLayer } from "@kira/board/CanvasHtml"
import type { CanvasChange, CanvasEdited } from "@kira/board/Designs"
import { parseColor } from "../ui/uicontext/components/canvas/CssColor.ts"
import { arranged } from "./Stage.ts"
import type { Layer, Where } from "./StageTypes.ts"
import { labelOf } from "./LayerLabels.ts"

// What the design page works out from a design's layers: plain functions of them, kept apart
// from the screen so each is read, and tested, on its own.

/** A page or a layer: what has a place among others. */
export interface Placed {
	readonly id: string
	readonly place: string
}

/** Where a layer stands: straight on a page, or in a frame. */
type Home = { readonly page: string } | { readonly parent: string }

/** Pages, or layers, in their order. */
export const byPlace = (one: Placed, other: Placed) =>
	one.place < other.place ? -1 : one.place > other.place ? 1 : one.id < other.id ? -1 : 1

/** The page a design shows: the one asked for once it is read, and the first until then. */
export const pageShown = <Page extends Placed>(
	pages: ReadonlyArray<Page>,
	asked: string | null,
): Page | undefined => {
	const sorted = [...pages].sort(byPlace)
	return sorted.find((each) => each.id === asked) ?? sorted[0]
}

/**
 * What an instance's change at this path calls the part: the name or words of the layer of the
 * component it is, never the layer's id.
 */
export const partLabel = (layers: ReadonlyArray<Layer>, path: string): string => {
	const id = path.split("~").at(-1) ?? path
	const found = layers.find((each) => each.id === id)
	return found === undefined ? id : labelOf(found)
}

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
				// written out, not a name such as `transparent`
				/^#|\(/u.test(value) &&
				parseColor(value) !== null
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
	layers: new Map((canvas?.layers ?? []).map((layer) => [layer.id, engineLayer(layer)])),
	tokens: new Map((canvas?.tokens ?? []).map((token) => [token.name, token])),
	fonts: new Map((canvas?.fonts ?? []).map((font) => [font.family, font])),
	textStyles: new Map((canvas?.textStyles ?? []).map((style) => [style.name, style])),
	motions: new Map((canvas?.motions ?? []).map((motion) => [motion.name, motion])),
	seen: new Set(),
})

/** A layer as HTML as it is in the design, to be put back in one. */
const layerHtml = (canvas: EngineCanvas, id: string): string => {
	const layer = canvas.layers.get(id)
	return layer === undefined ? "" : writeLayer(canvas, layer)
}

/** A layer as HTML to be read outside the design, where it looks the same: at `size`, for a file, or as a page. */
export const aloneHtml = (
	canvas: EngineCanvas,
	id: string,
	shown?: Parameters<typeof writeAlone>[2],
): string => {
	const layer = canvas.layers.get(id)
	return layer === undefined ? "" : writeAlone(canvas, layer, shown)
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

/** A text drawn with the words typed on it, while it still holds the words it held. */
export const writtenBy =
	(
		written:
			| (Rich & { readonly layer: string; readonly was: string; readonly wasRuns?: Rich["runs"] })
			| null,
	) =>
	(layer: Layer): Layer =>
		written !== null &&
		layer.id === written.layer &&
		layer.content === written.was &&
		sameRuns(layer.runs, written.wasRuns)
			? { ...layer, content: written.content, runs: written.runs }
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
		// what an instance draws is its component's: nothing is kept in it to go into
		if (target.kind !== "frame" || target.master !== null) {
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

/**
 * Where several layers carried together go, in the order to move them: as `dropped` says for
 * each, keeping the order they stand in. One held in another of them goes with that one, and the
 * one they are let go over stays. Nothing when any of them cannot go there.
 */
export const droppedTogether = (
	layers: ReadonlyArray<Layer>,
	ids: ReadonlySet<string>,
	over: string,
	where: Where,
): ReadonlyArray<{ readonly layer: string; readonly home: Home; readonly place: string }> => {
	const target = layers.find((each) => each.id === over)
	if (target === undefined) {
		return []
	}
	const { tops, inside } = arranged(layers, topOf(layers, target)?.page ?? undefined)
	const outermost = (held: ReadonlyArray<Layer>): ReadonlyArray<Layer> =>
		held.flatMap((each) =>
			ids.has(each.id) && each.id !== over ? [each] : outermost(inside(each.id)),
		)
	const going = outermost(tops)
	// each goes straight after the target, so the last goes first; one put inside goes to the end
	const reversed = (each: Layer) =>
		where === "after" && (target.parent !== null || each.kind === "frame")
	const moves: Array<{ layer: string; home: Home; place: string }> = []
	let now = layers
	for (const { id } of [
		...going.filter((each) => !reversed(each)),
		...going.filter(reversed).toReversed(),
	]) {
		const move = dropped(now, id, over, where)
		if (move === undefined) {
			return []
		}
		moves.push({ layer: id, ...move })
		now = now.map((each) =>
			each.id === id
				? {
						...each,
						place: move.place,
						...("parent" in move.home
							? { parent: move.home.parent, page: null }
							: { parent: null, page: move.home.page }),
					}
				: each,
		)
	}
	return moves
}

/** The frames these could all go into: every frame but them and those in them, named by path. */
export const framesFor = (going: ReadonlySet<string>, layers: ReadonlyArray<Layer>) => {
	const byId = new Map(layers.map((each) => [each.id, each]))
	const within = (each: Layer): boolean => {
		for (let at: Layer | undefined = each; at !== undefined;) {
			if (going.has(at.id)) {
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
		// an instance is drawn as its component's: it holds nothing of its own to go into
		each.kind === "frame" && each.master === null && !within(each)
			? [{ id: each.id, name: named(each) }]
			: [],
	)
}

/** The layers beside a layer, in their order: the top frames of its page, or its frame's. */
export const besideOf = (layers: ReadonlyArray<Layer>, layer: Layer): ReadonlyArray<Layer> => {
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
	const places = placesBetween("", null, members.length)
	return {
		home: first.parent === null ? { page: first.page ?? "" } : { parent: first.parent },
		place: placeBetween(beside[at - 1]?.place ?? "", lead.place),
		direction: parent === undefined ? "row" : (parent.styles["flex-direction"] ?? "column"),
		members: members.map((each, index) => ({ layer: each.id, place: places[index] ?? "" })),
	}
}

/** Only frames can stand on a page. Ungroup has to move every child before the frame can go. */
export const canUngroup = (layer: Layer, layers: ReadonlyArray<Layer>): boolean => {
	if (layer.kind !== "frame" || layer.locked || layer.master !== null) {
		return false
	}
	const held = layers.filter((each) => each.parent === layer.id && !each.deleted)
	return held.length > 0 && (layer.parent !== null || held.every((each) => each.kind === "frame"))
}

/** What the frame held goes where it stood, in its order, and the frame goes. */
export const ungrouped = (
	layers: ReadonlyArray<Layer>,
	frame: string,
): ReadonlyArray<typeof CanvasChange.Type> => {
	const layer = layers.find((each) => each.id === frame)
	if (layer === undefined || !canUngroup(layer, layers)) {
		return []
	}
	const { tops, inside } = arranged(
		layers.filter((each) => !each.deleted),
		layer.page ?? undefined,
	)
	const held = inside(layer.id)
	const beside = layer.parent === null ? tops : inside(layer.parent)
	const next = beside[beside.findIndex((each) => each.id === layer.id) + 1]
	const home: Home = layer.parent === null ? { page: layer.page ?? "" } : { parent: layer.parent }
	const places = placesBetween(layer.place, next?.place ?? null, held.length)
	return [
		...held.map((each, index) => ({
			_tag: "MoveLayer" as const,
			layer: each.id,
			home,
			place: places[index] ?? "",
			strict: true,
			before: { home: { parent: layer.id }, place: each.place },
		})),
		{ _tag: "Ungroup", layer: layer.id, home, place: layer.place },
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

/**
 * How a layer is sized along one axis: as it is written, as it fits its content, as its frame
 * allows, or as a share of its frame.
 */
export const SIZINGS = ["fixed", "fit", "fill", "relative"] as const
export type Sizing = (typeof SIZINGS)[number]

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
	const kept = isAbsolute(layer.styles)
		? constraintOf(layer.styles, axis === "width" ? "x" : "y")
		: null
	// reaching from edge to edge of its frame, whether or not its size is written too. In a frame that
	// lays it out, filling is growing or stretching, and all of it in percent is a share: SEEN, a
	// layer made Relative while it filled its frame was said to fill it still
	if (
		(value === "100%" && (!inFlex(parent) || isAbsolute(layer.styles))) ||
		kept === "inset" ||
		kept === "stretch"
	) {
		return "fill"
	}
	if (value === "fit-content" || value === "max-content") {
		return "fit"
	}
	if (/^\d+(?:\.\d+)?%$/u.test(value)) {
		return "relative"
	}
	return /^\d+(?:\.\d+)?px$/u.test(value) || tokenIn(value) !== undefined ? "fixed" : null
}

/** The least width filling a row sets: as it writes it, so one typed, "0px", is told from it. */
const NO_LEAST = "0"

/** Whether a least width is the one filling a row set, and not one a person gave. */
export const isFillsLeast = (layer: Layer): boolean =>
	layer.styles["min-width"] === NO_LEAST && Number(layer.styles["flex-grow"] ?? "0") > 0

/** What filling its frame along an axis set on a layer, each to take off: "" clears it. */
export const unfilled = (
	layer: Layer,
	parent: Layer | undefined,
	axis: "width" | "height",
): ReadonlyArray<readonly [string, string]> => {
	if (isAbsolute(layer.styles)) {
		const kept = constraintOf(layer.styles, axis === "width" ? "x" : "y")
		// kept to both edges, it goes on from the near one
		return kept === "inset" || kept === "stretch"
			? [[axis === "width" ? "right" : "bottom", ""]]
			: []
	}
	if (!inFlex(parent)) {
		return []
	}
	return mainAxisOf(parent) === axis
		? [
				["flex-grow", ""],
				["flex-basis", ""],
				...(axis === "width" && isFillsLeast(layer) ? [["min-width", ""] as const] : []),
			]
		: [
				[
					"align-self",
					layer.styles["align-self"] === "stretch" ? "" : (layer.styles["align-self"] ?? ""),
				],
			]
}

/** What a layer drawn with no size is fixed at: one that can be seen, and taken hold of. */
const SEEN_SIZE = 100

/**
 * The styles that size a layer along an axis as asked, each to set ("" clears it): fixed at
 * the size it is drawn now, fitting its content, filling its frame, or the share of `room` it
 * takes now. Along the frame's main axis a filling layer grows into the space its siblings
 * leave; across it, it stretches. A frame with nothing in it, `empty`, fits at the size it has
 * until it holds a layer.
 */
export const sizedAs = (
	layer: Layer,
	parent: Layer | undefined,
	axis: "width" | "height",
	sizing: Sizing,
	drawn: number | null,
	room: number | null = null,
	empty = false,
): ReadonlyArray<readonly [string, string]> => {
	const main = mainAxisOf(parent) === axis
	const flex = inFlex(parent) && !isAbsolute(layer.styles)
	const off = unfilled(layer, parent, axis)
	const forgets = noEmptySize(layer, axis)
	const loose = [...looseSize(layer, parent, axis), ...forgets]
	// CSS keeps a layer as wide as its longest words unless told otherwise, so cards that fill a row
	// ran out of it. Not down a column: one that fits what it holds would give such a layer no height
	const shares =
		axis === "width" && (layer.styles["min-width"] ?? "") === ""
			? [["min-width", NO_LEAST] as const]
			: []
	switch (sizing) {
		case "fixed": {
			const now = layer.styles[axis] ?? ""
			const px = /^\d+(?:\.\d+)?px$/u.test(now)
				? now
				: drawn === null
					? ""
					: `${Math.round(drawn) || SEEN_SIZE}px`
			return px === "" ? [] : [[axis, px], ...off, ...keptSize(layer, parent, axis), ...forgets]
		}
		case "fit":
			return empty && drawn !== null && Math.round(drawn) > 0
				? [
						[axis, "fit-content"],
						...off,
						...looseSize(layer, parent, axis),
						...emptySize(layer, axis, drawn),
					]
				: [[axis, "fit-content"], ...off, ...loose]
		case "relative":
			return drawn === null || room === null || room <= 0
				? []
				: [[axis, `${Math.round((drawn / room) * 10_000) / 100}%`], ...off, ...loose]
		case "fill":
			return !flex
				? [[axis, "100%"], ...off, ...forgets]
				: main
					? [[axis, ""], ["flex-grow", "1"], ["flex-basis", "0"], ...shares, ...loose]
					: [[axis, ""], ["align-self", "stretch"], ...forgets]
	}
}
