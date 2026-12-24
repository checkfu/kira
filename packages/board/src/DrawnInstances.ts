import type { OptionChange, Op } from "./Canvas.ts"
import type { Drawn } from "./CanvasHtml.ts"

// What a drawing says of its components and their instances, as edits (Designs.ts `draw`).

/** The edit that puts a flag on a layer. */
export const flagged = (layer: string, slot: "hidden" | "component" | "opening"): Op => ({
	_tag: "SetLayer",
	id: `${slot}:${layer}`,
	layer,
	slot,
	value: "1",
})

/**
 * The layers from one inside another down to the one a step of a path names: by the id it was
 * written with, else by its name. A path names every layer on the way; a drawing may leave out
 * the frames between.
 */
export const stepsTo = (inside: Drawn, step: string): ReadonlyArray<Drawn> | undefined => {
	const all: Array<ReadonlyArray<Drawn>> = []
	const visit = (layer: Drawn, way: ReadonlyArray<Drawn>): void => {
		for (const each of layer.inside) {
			const here = [...way, each]
			all.push(here)
			// what an instance holds is its component's, and its own step of a path
			if (each.instance === undefined) {
				visit(each, here)
			}
		}
	}
	visit(inside, [])
	// the nearest: one component shown twice in another has the same ids in both
	const near = all.toSorted((one, other) => one.length - other.length)
	return (
		near.find((way) => way.at(-1)?.was === step) ?? near.find((way) => way.at(-1)?.name === step)
	)
}

/** The edits that change what an instance's component draws, each part by its path. */
export const partOps = (
	layer: string,
	changes: ReadonlyArray<readonly [part: string, change: typeof OptionChange.Type]>,
): ReadonlyArray<Op> =>
	changes.flatMap(([part, change]): ReadonlyArray<Op> => [
		...(change.master === undefined
			? []
			: [
					{
						_tag: "SetPartLayer" as const,
						id: `part:${layer}:${part}:master`,
						layer,
						part,
						slot: "master" as const,
						value: change.master,
					},
				]),
		...Object.entries(change.styles ?? {}).map(([prop, value]): Op => ({
			_tag: "SetPartStyle",
			id: `part:${layer}:${part}:${prop}`,
			layer,
			part,
			prop,
			value,
		})),
		...(change.content === undefined
			? []
			: [
					{
						_tag: "SetPartLayer" as const,
						id: `part:${layer}:${part}:content`,
						layer,
						part,
						slot: "content" as const,
						value: change.content,
						...(change.runs !== undefined && { runs: change.runs }),
					},
				]),
		...(change.hidden === undefined
			? []
			: [
					{
						_tag: "SetPartLayer" as const,
						id: `part:${layer}:${part}:hidden`,
						layer,
						part,
						slot: "hidden" as const,
						value: change.hidden ? "1" : "",
					},
				]),
		...Object.entries(change.given ?? {}).map(([prop, value]): Op => ({
			_tag: "SetGiven",
			id: `part:${layer}:${part}:given:${prop}`,
			layer,
			part,
			prop,
			value,
		})),
	])
