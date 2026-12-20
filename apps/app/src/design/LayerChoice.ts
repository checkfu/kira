import type { Layer } from "./StageTypes.ts"
import type { MenuEntry, MenuEvents } from "../ui/uicontext/components/Menu.core.ts"
import { labelOf } from "./LayerLabels.ts"

// The list ⌘-right-click opens on the canvas: every layer under the pointer, the front one first,
// to pick one that others cover.

export const choices = (
	layers: ReadonlyArray<Layer>,
	under: ReadonlyArray<string>,
): ReadonlyArray<MenuEntry> => {
	const pointed = under.flatMap((id) => layers.find((layer) => layer.id === id) ?? [])
	const listed = pointed.filter((layer) => !layer.deleted)
	return listed.length === 0
		? [{ _tag: "Item", value: "none", label: "No layer here", disabled: true }]
		: listed.map((layer) => ({ _tag: "Item", value: layer.id, label: labelOf(layer) }))
}

/** The layer an item picks. */
export const chosen = (event: typeof MenuEvents.Type): string | undefined =>
	event._tag === "RequestedPick" ? event.value : undefined
