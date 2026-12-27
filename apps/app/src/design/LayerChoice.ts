import type { Layer } from "./StageTypes.ts"
import type { MenuEntry, MenuEvents } from "../ui/uicontext/components/Menu.core.ts"

// The list ⌘-right-click opens on the canvas: every layer under the pointer, the front one first,
// to pick one that others cover.

export const choices = (
	layers: ReadonlyArray<Layer>,
	under: ReadonlyArray<string>,
	label: (layer: Layer) => string,
): ReadonlyArray<MenuEntry> => {
	const byId = new Map(layers.map((layer) => [layer.id, layer]))
	const listed = under.flatMap((id): ReadonlyArray<MenuEntry> => {
		const layer = byId.get(id)
		return layer === undefined || layer.deleted
			? []
			: [{ _tag: "Item", value: id, label: label(layer) }]
	})
	return listed.length === 0
		? [{ _tag: "Item", value: "none", label: "No layer here", disabled: true }]
		: listed
}

/** The layer an item picks. */
export const chosen = (event: typeof MenuEvents.Type): string | undefined =>
	event._tag === "RequestedPick" ? event.value : undefined
