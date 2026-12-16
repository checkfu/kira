import { arranged } from "./Stage.ts"
import type { Layer } from "./StageTypes.ts"

/** The layers of a page that are locked, those inside its frames too: what unlocking all frees. */
export const lockedOn = (
	layers: ReadonlyArray<Layer>,
	page: string | undefined,
): ReadonlyArray<string> => {
	const { tops, inside } = arranged(layers, page)
	const walk = (each: Layer): ReadonlyArray<string> => [
		...(each.locked && !each.deleted ? [each.id] : []),
		...inside(each.id).flatMap(walk),
	]
	return tops.flatMap(walk)
}
