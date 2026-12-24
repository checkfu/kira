import { buttonOf, changedIn, inKey, isPlain, shownIn } from "@kira/board/States"
import { contentIn } from "@kira/board/Control"
import type { State } from "@kira/board/States"
import type { Layer } from "./StageTypes.ts"

// Showing the picked layer as it looks in a state, on the canvas and in the inspector, and what is
// styled there meanwhile kept for that state. Nothing on the canvas changes state by itself: the
// pointer over it is the editor's.

/** The state a layer is shown in: over once another layer is picked. */
export interface Showing {
	readonly layer: string
	readonly state: State
}

export const stateOf = (
	showing: Showing | null | undefined,
	layer: string | null | undefined,
): State | undefined => (showing?.layer === layer ? showing?.state : undefined)

/**
 * Where a layer stands and how it is laid out is the same in every state: it would move under a
 * pointer. So is how it goes from one to another, or it would ease in and snap back.
 */
const LAID =
	/^(?:position|display|left|top|right|bottom|order|(?:min-|max-)?(?:width|height)|aspect-ratio|(?:row|column)-gap|(?:padding|margin|flex|grid|align|justify|overflow|contain|transition)-.*|color-scheme)$/u

/** The names these styles are kept by while a state is shown; one named for a state already keeps its name. */
export const keyedIn = (
	state: State | undefined,
	props: ReadonlyArray<string>,
): ReadonlyArray<string> =>
	state === undefined
		? props
		: props.map((prop) => (LAID.test(prop) || !isPlain(prop) ? prop : inKey({ state }, prop)))

/** The layers as drawn, the picked one in the state shown, with all that shares its state. */
export const drawnIn = (
	layers: ReadonlyArray<Layer>,
	showing: Showing | null | undefined,
): ReadonlyArray<Layer> => {
	const picked = layers.find((each) => each.id === showing?.layer)
	if (showing === null || showing === undefined || picked === undefined) {
		return layers
	}
	const byId = new Map(layers.map((each) => [each.id, each]))
	const from = (layer: Layer) => (buttonOf(layer, (id) => byId.get(id)) ?? layer).id
	const shared = from(picked)
	return layers.map((layer) =>
		from(layer) === shared
			? {
					...layer,
					content:
						layer.kind === "control" ? contentIn(layer.content, showing.state) : layer.content,
					styles: Object.fromEntries(shownIn(Object.entries(layer.styles), showing.state)),
				}
			: layer,
	)
}

/** What a layer changes in a state, as the inspector lists it. */
export const changesIn = (
	layer: Layer,
	state: State,
): ReadonlyArray<readonly [prop: string, value: string]> => [
	...changedIn(Object.entries(layer.styles), state),
]
