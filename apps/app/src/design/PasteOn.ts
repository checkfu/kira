import { copiedFromIn } from "@kira/board/CopiedWords"
import { placeBetween } from "@kira/board/Body"
import type { CanvasChange } from "@kira/board/Designs"
import { Schema } from "effect"
import { after, copiesOf, heldIn } from "./Copies.ts"
import { pageOf } from "./Layers.ts"
import type { Layer } from "./Stage.ts"

// Layers copied in this design put back on it in a place that is known: right over the ones
// copied, or where the layers picked are, which go. One edit does each, so one undo takes it back.
// What the clipboard names is copied as it is now, not as it was when it was copied.

/** The ways to paste beside the plain one. */
export const PasteWay = Schema.Literals(["onTop", "instead"])
export type PasteWay = typeof PasteWay.Type

type Change = typeof CanvasChange.Type

/** Each layer a copy wrote begins a line of its own; those inside one are further in. */
const OUTERMOST = /^<(?:div|img)(?: data-copied-from="[^"]*")? data-layer="([^"]+)"/gmu

/** The layers of this design that some copied HTML was made of, in their order; none from elsewhere. */
export const copiedHere = (
	html: string,
	design: string,
	layers: ReadonlyArray<Layer>,
): ReadonlyArray<Layer> =>
	copiedFromIn(html).includes(design)
		? [...html.matchAll(OUTERMOST)].flatMap((found) => {
				const layer = layers.find((each) => each.id === found[1])
				return layer === undefined ? [] : [layer]
			})
		: []

/** What says where a layer is, when it is placed by offsets. */
const PLACING = ["position", "left", "top", "right", "bottom"] as const

const placedLike = (layer: Layer, target: Layer): Layer => ({
	...layer,
	styles: {
		...Object.fromEntries(
			Object.entries(layer.styles).filter(([prop]) => !PLACING.some((each) => each === prop)),
		),
		...Object.fromEntries(
			PLACING.flatMap((prop) => {
				const value = target.styles[prop]
				return value === undefined ? [] : [[prop, value]]
			}),
		),
	},
})

interface Pasted {
	readonly changes: ReadonlyArray<Change>
	/** the copies, to be picked */
	readonly made: ReadonlyArray<string>
}

/**
 * Copies of these layers right over them: in the same frame, at the same offsets. A frame of
 * another page goes to the same spot on the page shown; undefined when one was in a frame that is
 * gone, or that is on another page.
 */
export const onTop = (
	layers: ReadonlyArray<Layer>,
	copied: ReadonlyArray<Layer>,
	page: string | undefined,
	stem: string,
): Pasted | undefined => {
	const spots = copied.flatMap((layer) => {
		if (layer.parent === null) {
			const there = { ...layer, page: page ?? layer.page }
			return [{ layer, spot: after(layers, there) }]
		}
		const parent = layers.find((each) => each.id === layer.parent)
		return parent === undefined || parent.deleted || pageOf(layers, parent) !== page
			? []
			: [{ layer, spot: after(layers, layer) }]
	})
	return spots.length < copied.length ? undefined : copiesOf(layers, spots, stem)
}

/** Copies of these layers where each of `targets` is, which is taken away. */
export const instead = (
	layers: ReadonlyArray<Layer>,
	copied: ReadonlyArray<Layer>,
	targets: ReadonlyArray<Layer>,
	stem: string,
): Pasted => {
	const going = targets
		.filter(
			(target) =>
				!target.locked &&
				!heldIn(
					layers,
					target,
					targets.map((each) => ({ layer: each.id })),
				),
		)
		.map((target) => {
			const spot = after(layers, target)
			const next =
				layers
					.filter(
						(each) => !each.deleted && each.parent === target.parent && each.page === target.page,
					)
					.map((each) => each.place)
					.filter((place) => place > target.place)
					.toSorted()
					.at(0) ?? null
			// several in one's place stand one after another there, in their order
			const places = copied
				.slice(1)
				.reduce<ReadonlyArray<string>>(
					(made) => [...made, placeBetween(made.at(-1) ?? spot.place, next)],
					[spot.place],
				)
			return { target, spots: places.map((place) => ({ home: spot.home, place })) }
		})
	const made = copiesOf(
		layers,
		going.flatMap(({ target, spots }) =>
			copied.flatMap((layer, at) => {
				const spot = spots[at]
				return spot === undefined ? [] : [{ layer: placedLike(layer, target), spot }]
			}),
		),
		stem,
	)
	return {
		changes: [
			...made.changes,
			...going.map(({ target }) => ({
				_tag: "SetLayer" as const,
				layer: target.id,
				slot: "deleted" as const,
				value: "1",
			})),
		],
		made: made.made,
	}
}
