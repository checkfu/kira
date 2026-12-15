import type { Layer } from "./Stage.ts"
import { around } from "./Walk.ts"
import type { MenuEntry, MenuEvents } from "../ui/uicontext/components/Menu.core.ts"
import { labelOf } from "./Layers.ts"

// The list ⌘-right-click opens on the canvas: every layer under the pointer, the front one first,
// to pick one that others cover. Opened from the keyboard there is no pointer: then it lists the
// picked layer with what holds it and what is in it.

export const choices = (
	layers: ReadonlyArray<Layer>,
	under: ReadonlyArray<string>,
	selected: string | undefined,
): ReadonlyArray<MenuEntry> => {
	const pointed = under.flatMap((id) => layers.find((layer) => layer.id === id) ?? [])
	const picked = layers.find((layer) => layer.id === selected)
	const near =
		picked === undefined
			? []
			: [...layers.filter((each) => each.parent === picked.id), ...around(layers, picked)]
	const listed = (pointed.length > 0 ? pointed : near).filter((layer) => !layer.deleted)
	return listed.length === 0
		? [{ _tag: "Item", value: "none", label: "No layer here", disabled: true }]
		: listed.map((layer) => ({ _tag: "Item", value: layer.id, label: labelOf(layer) }))
}

/** The layer an item picks. */
export const chosen = (event: typeof MenuEvents.Type): string | undefined =>
	event._tag === "RequestedPick" ? event.value : undefined
