import type { OptionChange, Op } from "./Canvas.ts"
import type { Drawn } from "./CanvasHtml.ts"

// What a drawing says of its components and their instances, as edits (Designs.ts `draw`).

/** The edit that puts a flag on a layer. */
export const flagged = (layer: string, slot: "hidden" | "component"): Op => ({
	_tag: "SetLayer",
	id: `${slot}:${layer}`,
	layer,
	slot,
	value: "1",
})

/** The layer inside another that a step of a path names: by the id it was written with, else its name. */
export const stepIn = (inside: Drawn, step: string): Drawn | undefined => {
	const all: Array<Drawn> = []
	const visit = (layer: Drawn): void => {
		for (const each of layer.inside) {
			all.push(each)
			// what an instance holds is its component's, and its own step of a path
			if (each.instance === undefined) {
				visit(each)
			}
		}
	}
	visit(inside)
	return all.find((each) => each.was === step) ?? all.find((each) => each.name === step)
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
