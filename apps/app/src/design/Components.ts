import { placeBetween } from "@kira/board/Body"
import { DRAWN_APART, empty, TAKEN } from "@kira/board/Canvas"
import type { Canvas, Op } from "@kira/board/Canvas"
import type { CanvasChange } from "@kira/board/Designs"
import { detached as sharedDetached, reworded } from "@kira/board/InstanceEdits"
import { engineLayer } from "@kira/board/Designs"
import { drawnLayers, ownerOf, pathOf, wordsOf, withWords } from "@kira/board/Instances"
import type { Rich } from "@kira/board/Runs"
import type { Tokened } from "@kira/board/TokenKinds"
import { changing, frameWidth, stylesAt, topsOf } from "@kira/board/Widths"
import { DUPLICATE_OFFSET, overridesForCopy } from "./Copies.ts"
import { pixels } from "./Resize.ts"
import { nudged } from "./DesignPageRead.ts"
import type { Layer } from "./StageTypes.ts"

// Components on the design page: what is drawn for an instance, and the edits that make one,
// put words in one, or detach one into layers of its own. Plain functions of the layers.

type Change = typeof CanvasChange.Type

/** The layers as the canvas draws them: each instance filled with its component's layers. */
export const drawn = (layers: ReadonlyArray<Layer>): ReadonlyArray<Layer> =>
	drawnLayers<Layer["styles"], Layer>(
		layers,
		(component, own) => ({ ...component, ...own }),
		(under, change) => {
			if (change === undefined) {
				return under
			}
			const drawn = { ...under, ...change }
			for (const prop of Object.keys(drawn)) {
				if (drawn[prop] === TAKEN) {
					delete drawn[prop]
				}
			}
			return drawn
		},
	)

/** Layers already drawn, each as it is at the width of its top frame. */
export const atWidths = (
	layers: ReadonlyArray<Layer>,
	tokens: ReadonlyArray<Tokened>,
): ReadonlyArray<Layer> => {
	const topOf = topsOf(layers)
	const widths = new Map(
		layers.flatMap((layer) =>
			layer.parent === null ? [[layer.id, frameWidth(layer.styles["width"], tokens)] as const] : [],
		),
	)
	return layers.map((layer) => {
		const styles = Object.entries(layer.styles)
		if (!changing(styles)) {
			return layer
		}
		const top = topOf(layer.id)
		const at = stylesAt(styles, widths.get(top), tokens, top === layer.id)
		return at === undefined ? layer : { ...layer, styles: Object.fromEntries(at) }
	})
}

/** The kept layer a part drawn in an instance is a copy of; a kept layer's id is its own. */
export const keptPart = (id: string): string => id.split(DRAWN_APART).at(-1) ?? id

const live = (layers: ReadonlyArray<Layer>) => layers.filter((layer) => !layer.deleted)

const byPlace = (one: Layer, other: Layer) =>
	one.place < other.place ? -1 : one.place > other.place ? 1 : 0

/**
 * The texts of a component an instance may put its own words in: those in the component
 * itself or in its frames, not those in instances inside it, which have words of their own.
 */
export const textsOf = (layers: ReadonlyArray<Layer>, component: string): ReadonlyArray<Layer> => {
	const inside = (frame: string): ReadonlyArray<Layer> =>
		live(layers)
			.filter((layer) => layer.parent === frame)
			.toSorted(byPlace)
			.flatMap((layer) =>
				layer.kind === "text"
					? [layer]
					: layer.kind === "frame" && layer.master === null
						? inside(layer.id)
						: [],
			)
	return inside(component)
}

/** The file's canvas as the page holds it: the layers as the engine reads them. */
export const canvasOfLayers = (layers: ReadonlyArray<Layer>): Canvas => ({
	...empty,
	layers: new Map(layers.map((each) => [each.id, engineLayer(each)])),
})

/**
 * The edit that gives an instance its own words for one of its component's texts. None gives the
 * component's back: "", or only blank, which is what a text emptied on the canvas says it holds.
 * Words the instance held the old way (in its content) leave in the same edit, so the instance
 * holds its words for the text in one place.
 */
export const worded = (instance: Layer, text: Layer, words: string): ReadonlyArray<Change> => {
	const drawnId = `${instance.id}${DRAWN_APART}${text.id}`
	if (words.trim() === "" || words === text.content) {
		const ops: Array<Change> = [
			{
				_tag: "SetPartLayer",
				layer: instance.id,
				part: text.id,
				slot: "content",
				value: null,
			},
		]
		if (wordsOf(instance.content).has(text.id)) {
			ops.push({
				_tag: "SetLayer",
				layer: instance.id,
				slot: "content",
				value: withWords(instance.content, text.id, null),
			})
		}
		return ops
	}
	// what is sent is the change, without the engine's name for it: the board names each
	return sent(reworded(canvasOfLayers([instance]), drawnId, words))
}

/** The engine's ops as the page sends them: the change alone, the board names each. */
const sent = (ops: ReadonlyArray<Op>): ReadonlyArray<Change> =>
	ops.map((op) => {
		const { id: _, ...change } = op
		return change
	})

/**
 * The edit that gives a drawn text its words at any depth: the instance's change to the part
 * the path names, `icon~glyph` for a text in an instance inside it. Words the instance held
 * the old way for the text leave in the same edit.
 */
export const wordedAt = (
	layers: ReadonlyArray<Layer>,
	drawnId: string,
	words: string,
	runs?: Rich["runs"],
): ReadonlyArray<Change> => {
	const said = words.trim() === "" ? "" : words
	const ops = sent(reworded(canvasOfLayers(layers), drawnId, said, runs))
	if (said !== "" || ops.some((change) => change._tag === "SetLayer")) {
		return ops
	}
	// the component's words again: the change at this path is taken back
	return [
		{
			_tag: "SetPartLayer",
			layer: ownerOf(drawnId),
			part: pathOf(drawnId, ownerOf(drawnId)),
			slot: "content",
			value: null,
		},
	]
}

/** The gap between a component and the instance made beside it. */
const INSTANCE_GAP = 24

const clear = (layer: Layer, layers: ReadonlyArray<Layer>) => {
	const width = pixels(layer.styles.width)
	if (width === undefined) {
		return DUPLICATE_OFFSET
	}
	const right = { x: width + INSTANCE_GAP, y: 0 }
	const parent =
		layer.parent === null ? undefined : layers.find((each) => each.id === layer.parent)?.styles
	if (!parent || !["hidden", "clip"].includes(parent["overflow-x"] ?? parent.overflow ?? "")) {
		return right
	}
	const left = pixels(layer.styles.left)
	const top = pixels(layer.styles.top)
	const height = pixels(layer.styles.height)
	const wide = pixels(parent.width)
	const tall = pixels(parent.height)
	if (left === undefined || wide === undefined || left + right.x + width <= wide) {
		return right
	}
	if (top !== undefined && height !== undefined && tall !== undefined && left + width <= wide) {
		const down = height + INSTANCE_GAP
		if (top + down + height <= tall) {
			return { x: 0, y: down }
		}
		if (top >= down) {
			return { x: 0, y: -down }
		}
	}
	return left >= right.x ? { x: -right.x, y: 0 } : right
}

/**
 * The edit that makes a new instance beside a layer, as one undo: of the component, when it
 * is one, or a copy of the instance, with its own styles and words, when it is that. `fresh`
 * names it: the client chooses a new layer's id, and the engine refuses one already there.
 */
export const instanced = (
	layers: ReadonlyArray<Layer>,
	beside: Layer,
	fresh: string,
): ReadonlyArray<Change> => {
	const home = beside.parent === null ? { page: beside.page ?? "" } : { parent: beside.parent }
	const next = live(layers)
		.filter((layer) => layer.parent === beside.parent && layer.page === beside.page)
		.toSorted(byPlace)
		.find((layer) => layer.place > beside.place)
	const copied = beside.master !== null
	// not over what it is made from, where it would lie out of sight: a copy of an instance a little
	// off, as a duplicate is, and one of a component clear of it
	const moved = Object.fromEntries(
		nudged([beside], copied ? DUPLICATE_OFFSET : clear(beside, layers)).flatMap((change) =>
			change.value === null ? [] : [[change.prop, change.value]],
		),
	)
	const styles = { ...(copied ? beside.styles : {}), ...moved }
	const changes: Array<Change> = [
		{
			_tag: "AddLayer",
			layer: fresh,
			kind: "frame",
			home,
			place: placeBetween(beside.place, next?.place ?? null),
			name: beside.name === "" ? "Instance" : beside.name,
			...(copied ? { content: beside.content } : {}),
			...(Object.keys(styles).length === 0 ? {} : { styles }),
		},
		{ _tag: "SetLayer", layer: fresh, slot: "master", value: beside.master ?? beside.id },
	]
	if (copied) {
		if (beside.exportSettings) {
			changes.push({
				_tag: "SetLayer",
				layer: fresh,
				slot: "exportSettings",
				value: beside.exportSettings,
			})
		}
		changes.push(...overridesForCopy(beside, fresh))
	}
	return changes
}

/** The design's components, in their order. */
export const componentsOf = (layers: ReadonlyArray<Layer>): ReadonlyArray<Layer> =>
	live(layers)
		.filter((layer) => layer.component)
		.toSorted(byPlace)

/** Whether a layer is the one given or somewhere inside it. */
const inside = (layers: ReadonlyArray<Layer>, layer: Layer, outer: string): boolean => {
	const up = (id: string | null, steps: number): boolean =>
		id !== null &&
		steps > 0 &&
		(id === outer || up(layers.find((each) => each.id === id)?.parent ?? null, steps - 1))
	return up(layer.id, layers.length)
}

/**
 * The edit that puts a new instance of a component last in a frame, which lays it out, or else
 * last on a page at a spot. A component is never put inside itself: its instance goes on the page.
 */
export const inserted = (
	layers: ReadonlyArray<Layer>,
	component: Layer,
	fresh: string,
	where: {
		readonly page: string
		/** the canvas point its top left goes at, on the page */
		readonly spot: { readonly x: number; readonly y: number } | undefined
		readonly into?: Layer | undefined
	},
): ReadonlyArray<Change> => {
	const into =
		where.into === undefined || inside(layers, where.into, component.id) ? undefined : where.into
	const last = live(layers)
		.filter((layer) =>
			into === undefined
				? layer.parent === null && layer.page === where.page
				: layer.parent === into.id,
		)
		.toSorted(byPlace)
		.at(-1)
	const styles =
		into !== undefined || where.spot === undefined
			? undefined
			: { left: `${Math.round(where.spot.x)}px`, top: `${Math.round(where.spot.y)}px` }
	return [
		{
			_tag: "AddLayer",
			layer: fresh,
			kind: "frame",
			home: into === undefined ? { page: where.page } : { parent: into.id },
			place: placeBetween(last?.place ?? "", null),
			name: component.name === "" ? "Instance" : component.name,
			...(styles === undefined ? {} : { styles }),
		},
		{ _tag: "SetLayer", layer: fresh, slot: "master", value: component.id },
	]
}

/**
 * The edit that makes an instance a plain frame that looks exactly as it did: what its component
 * draws is kept as layers of its own, with the instance's changes drawn in, and what it set
 * itself stays. An instance inside the component stays an instance. `stem` names the new layers:
 * it must be new to the file (InstanceEdits shares it with the door).
 */
export const detached = (
	layers: ReadonlyArray<Layer>,
	instance: Layer,
	stem: string,
): ReadonlyArray<Change> => sent(sharedDetached(canvasOfLayers(layers), instance.id, stem))
