import type { Layer } from "./Stage.ts"
import type { MenuEntry, MenuEvents } from "../ui/uicontext/components/Menu.core.ts"
import { labelOf } from "./Layers.ts"

// The list ⌘-right-click opens on the canvas: every layer under the pointer, the front one first,
// to pick one that others cover. Opened from the keyboard there is no pointer: then it lists the
// picked layer with what holds it and what is in it.

/** The layers to list when none were pointed at: what is in the picked one, it, and what holds it. */
const around = (layers: ReadonlyArray<Layer>, selected: string | undefined) => {
	const found = layers.filter((each) => each.parent === selected && selected !== undefined)
	let each = layers.find((layer) => layer.id === selected)
	while (each !== undefined) {
		const above: string | null = each.parent
		found.push(each)
		each = layers.find((layer) => layer.id === above)
	}
	return found
}

export const choices = (
	layers: ReadonlyArray<Layer>,
	under: ReadonlyArray<string>,
	selected: string | undefined,
): ReadonlyArray<MenuEntry> => {
	const pointed = under.flatMap((id) => layers.find((layer) => layer.id === id) ?? [])
	const listed = (pointed.length > 0 ? pointed : around(layers, selected)).filter(
		(layer) => !layer.deleted,
	)
	return listed.length === 0
		? [{ _tag: "Item", value: "none", label: "No layer here", disabled: true }]
		: listed.map((layer) => ({ _tag: "Item", value: layer.id, label: labelOf(layer) }))
}

/** The layer an item picks. */
export const chosen = (event: typeof MenuEvents.Type): string | undefined =>
	event._tag === "RequestedPick" ? event.value : undefined
