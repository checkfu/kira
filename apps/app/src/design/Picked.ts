import { ownerOf, pathOf } from "@kira/board/Instances"
import type { Change } from "./DesignPageRead.ts"

// What is picked: a layer of the file, or a layer an instance draws (its id holds the path it is
// drawn at). One is said by the id itself, and said as the tagged kind below, so every handler
// takes the case it can act on and leaves the other, with no flag to keep in step.

/** A part of an instance's drawing: the drawn id, the instance that draws it, and the path. */
export interface PickedPart {
	readonly _tag: "part"
	readonly id: string
	readonly instance: string
	readonly path: string
}

/** A layer the file keeps, picked by its own id. */
export interface PickedKept {
	readonly _tag: "kept"
	readonly id: string
}

/** What is picked, said as one of the two. */
export type Picked = PickedKept | PickedPart

/** What the picked id is: a part when the instance that draws it is someone else. */
export const pickedOf = (selected: string | null | undefined): Picked | undefined => {
	if (selected === null || selected === undefined || selected === "") {
		return undefined
	}
	const instance = ownerOf(selected)
	return instance === selected
		? { _tag: "kept", id: selected }
		: { _tag: "part", id: selected, instance, path: pathOf(selected, instance) }
}

/** What restyled says: the edits to send, and whether one of them a part does not take. */
export interface Restyled {
	readonly changes: ReadonlyArray<Change>
	readonly refused: boolean
}

/**
 * The edits a style change makes: a kept layer takes them on itself; a part takes them as its
 * instance's change, at the path the part is drawn at. Content and hiding go over the part's
 * drawing the same way. An edit a part does not take (its name, its links, moving it) is said
 * in `refused`, so the caller can say why nothing happened.
 */
export const restyled = (picked: Picked, changes: ReadonlyArray<Change>): Restyled => {
	if (picked._tag === "kept") {
		const kept: Restyled = { changes, refused: false }
		return kept
	}
	const names = (change: Change) => "layer" in change && change.layer === picked.id
	const translated: Array<Change> = []
	for (const change of changes) {
		if (change._tag === "SetStyle") {
			translated.push({
				_tag: "SetPartStyle",
				layer: picked.instance,
				part: picked.path,
				prop: change.prop,
				value: change.value,
				...(change.strict !== undefined && { strict: change.strict }),
				...(change.before !== undefined && { before: change.before }),
			})
			continue
		}
		if (change._tag === "SetLayer" && (change.slot === "content" || change.slot === "hidden")) {
			translated.push({
				_tag: "SetPartLayer",
				layer: picked.instance,
				part: picked.path,
				slot: change.slot,
				value: change.value,
				...(change.runs !== undefined && { runs: change.runs }),
				...(change.beforeRuns !== undefined && { beforeRuns: change.beforeRuns }),
			})
			continue
		}
	}
	const refused = changes.some((change) => names(change)) && translated.length === 0
	const said: Restyled = { changes: translated, refused }
	return said
}
