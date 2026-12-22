import { placeBetween } from "@kira/board/Body"
import { copiedOverrides } from "@kira/board/InstanceEdits"
import { engineLayer } from "@kira/board/Designs"
import type { CanvasChange } from "@kira/board/Designs"
import { byPlace, dropped } from "./Layers.ts"
import type { Layer, Where } from "./StageTypes.ts"
import { nudged } from "./DesignPageRead.ts"
import { around } from "./Walk.ts"

// Copies of layers made by carrying them with alt held: the one carried stays, and another is put
// where it is let go, with all that is in it. An instance's copy is an instance, with its own
// words; a component's is a plain frame, as a duplicate's is. One edit makes them, so one undo
// takes them back.

type Change = typeof CanvasChange.Type
type Home = { readonly page: string } | { readonly parent: string }

/** The page assigns fresh op IDs to every change in a copy. */
export const overridesForCopy = (source: Layer, id: string): ReadonlyArray<Change> =>
	copiedOverrides(engineLayer(source), id).map(({ id: _, ...change }) => change)

/** Where a copy goes: in what, at which place among its layers, and at which offsets if it has any. */
export interface Spot {
	readonly home: Home
	readonly place: string
	readonly styles?: Readonly<Record<string, string>>
}

/** The change that adds copies, the copies asked for, and each copied layer's copy. */
export interface Copies {
	readonly changes: ReadonlyArray<Change>
	readonly made: ReadonlyArray<string>
	readonly ids: ReadonlyMap<string, string>
}

/**
 * The changes that put a copy of each layer at its spot. `stem` begins the copies' ids: it must be
 * new to the design. `made` are the copies themselves, in the order of `asked`;
 * `ids` is the copy of each layer copied, those inside them too.
 */
export const copiesOf = (
	layers: ReadonlyArray<Layer>,
	asked: ReadonlyArray<{ readonly layer: Layer; readonly spot: Spot }>,
	stem: string,
): Copies => {
	const changes: Array<Change> = []
	const ids = new Map<string, string>()
	let count = 0
	const copy = (layer: Layer, spot: Spot): string => {
		const id = `${stem}-${count}`
		count += 1
		ids.set(layer.id, id)
		changes.push({
			_tag: "AddLayer",
			layer: id,
			kind: layer.kind,
			home: spot.home,
			place: spot.place,
			name: layer.name,
			content: layer.content,
			...(layer.runs !== undefined && { runs: layer.runs }),
			styles: { ...layer.styles, ...spot.styles },
		})
		for (const [slot, value] of [
			["master", layer.master ?? ""],
			["textStyle", layer.textStyle ?? ""],
			["link", layer.link ?? ""],
			["guides", layer.guides ?? ""],
			["exportSettings", layer.exportSettings ?? ""],
			["hidden", layer.hidden ? "1" : ""],
		] as const) {
			if (value !== "") {
				changes.push({ _tag: "SetLayer", layer: id, slot, value })
			}
		}
		if (layer.master !== null) {
			changes.push(...overridesForCopy(layer, id))
		}
		// an instance holds no layers of its own: its component's are drawn in it
		if (layer.master === null) {
			for (const each of layers
				.filter((one) => one.parent === layer.id && !one.deleted)
				.toSorted(byPlace)) {
				copy(each, { home: { parent: id }, place: each.place })
			}
		}
		return id
	}
	const made = asked.map(({ layer, spot }) => copy(layer, spot))
	return { changes, made, ids }
}

/** Whether a layer is in one of those carried with it: its copy then comes with that one's. */
export const heldIn = (
	layers: ReadonlyArray<Layer>,
	layer: Layer,
	going: ReadonlyArray<{ readonly layer: string }>,
): boolean =>
	around(layers, layer)
		.slice(1)
		.some((each) => going.some((one) => one.layer === each.id))

/** The place straight after a layer, among those beside it. */
export const after = (layers: ReadonlyArray<Layer>, layer: Layer): Spot => {
	const next = layers
		.filter((each) => !each.deleted && each.parent === layer.parent && each.page === layer.page)
		.toSorted(byPlace)
		.find((each) => each.place > layer.place)
	return {
		home: layer.parent === null ? { page: layer.page ?? "" } : { parent: layer.parent },
		place: placeBetween(layer.place, next?.place ?? null),
	}
}

/**
 * Where a copy of a layer let go over another goes: where the layer would be moved to, with the
 * layer itself still standing among the rest. Let go over the layer itself, or over what is in
 * it, the copy goes straight after it.
 */
export const copiedTo = (
	layers: ReadonlyArray<Layer>,
	layer: Layer,
	over: string,
	where: Where,
): Spot | undefined => {
	const target = layers.find((each) => each.id === over)
	if (target !== undefined && around(layers, target).some((each) => each.id === layer.id)) {
		return after(layers, layer)
	}
	// a stand-in no layer can be named as: what is moved is passed over in finding its place
	const copy = { ...layer, id: "" }
	return dropped([...layers, copy], copy.id, over, where)
}

/** How far down and to the right a duplicate of a layer placed by offsets lands, in pixels. */
export const DUPLICATE_OFFSET = { x: 10, y: 10 }

/**
 * Duplicates of layers that stand beside each other: each goes straight after the one it copies,
 * and one placed by offsets ten pixels down and to the right of it. A locked one stays where it is.
 */
export const duplicatesOf = (
	layers: ReadonlyArray<Layer>,
	beside: ReadonlyArray<Layer>,
	stem: string,
): Copies => {
	const moved = nudged(beside, DUPLICATE_OFFSET)
	return copiesOf(
		layers,
		beside.map((layer) => ({
			layer,
			spot: {
				...after(layers, layer),
				styles: Object.fromEntries(
					moved.flatMap((change) =>
						change.layer === layer.id && change.value !== null ? [[change.prop, change.value]] : [],
					),
				),
			},
		})),
		stem,
	)
}
