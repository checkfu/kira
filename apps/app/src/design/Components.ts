import { placeBetween } from "@kira/board/Body"
import type { CanvasChange } from "@kira/board/Designs"
import { DRAWN_APART, TAKEN } from "@kira/board/Canvas"
import { drawnLayers, wordsOf, withWords } from "@kira/board/Instances"
import { DUPLICATE_OFFSET } from "./Copies.ts"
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

/**
 * The edit that gives an instance its own words for one of its component's texts. None gives the
 * component's back: "", or only blank, which is what a text emptied on the canvas says it holds.
 */
export const worded = (instance: Layer, text: Layer, words: string): ReadonlyArray<Change> => {
	const content = withWords(
		instance.content,
		text.id,
		words.trim() === "" || words === text.content ? null : words,
	)
	return content === instance.content
		? []
		: [{ _tag: "SetLayer", layer: instance.id, slot: "content", value: content }]
}

/** The gap between a component and the instance made beside it. */
const INSTANCE_GAP = 24

/** How far right of a layer an instance stands clear of it: its width and the gap; a little off when it has no width in pixels. */
const clear = (layer: Layer) => {
	const width = /^(\d+(?:\.\d+)?)px$/u.exec(layer.styles.width ?? "")?.[1]
	return width === undefined ? DUPLICATE_OFFSET : { x: Number(width) + INSTANCE_GAP, y: 0 }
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
	// off, as a duplicate is, and one of a component clear of it, to its right
	const moved = Object.fromEntries(
		nudged([beside], copied ? DUPLICATE_OFFSET : clear(beside)).flatMap((change) =>
			change.value === null ? [] : [[change.prop, change.value]],
		),
	)
	const styles = { ...(copied ? beside.styles : {}), ...moved }
	return [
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
 * The edit that makes an instance a plain frame again, holding layers of its own: the
 * component's styles it did not set itself, and a copy of each of the component's layers with
 * the instance's words in. An instance inside the component stays an instance. `stem` names
 * the copies: it must be new to the file.
 */
export const detached = (
	layers: ReadonlyArray<Layer>,
	instance: Layer,
	stem: string,
): ReadonlyArray<Change> => {
	const component = live(layers).find((layer) => layer.id === instance.master)
	if (component === undefined) {
		return [{ _tag: "SetLayer", layer: instance.id, slot: "master", value: "" }]
	}
	const words = wordsOf(instance.content)
	const copies: Array<Change> = []
	const copy = (from: string, into: string) => {
		for (const layer of live(layers)
			.filter((each) => each.parent === from)
			.toSorted(byPlace)) {
			const id = `${stem}${copies.length}`
			copies.push({
				_tag: "AddLayer",
				layer: id,
				kind: layer.kind,
				home: { parent: into },
				place: layer.place,
				name: layer.name,
				// the instance's own words are drawn plain, as the instance drew them
				content: words.get(layer.id) ?? layer.content,
				...(!words.has(layer.id) && layer.runs !== undefined && { runs: layer.runs }),
				styles: layer.styles,
			})
			if (layer.master === null) {
				copy(layer.id, id)
			} else {
				copies.push({ _tag: "SetLayer", layer: id, slot: "master", value: layer.master })
			}
		}
	}
	// the master goes first: an instance holds no layers of its own
	const plain: ReadonlyArray<Change> = [
		{ _tag: "SetLayer", layer: instance.id, slot: "master", value: "" },
		{ _tag: "SetLayer", layer: instance.id, slot: "content", value: "" },
		...Object.entries(component.styles)
			.filter(([prop]) => !(prop in instance.styles))
			.map(([prop, value]) => ({
				_tag: "SetStyle" as const,
				layer: instance.id,
				prop,
				value,
			})),
	]
	copy(component.id, instance.id)
	return [...plain, ...copies]
}
