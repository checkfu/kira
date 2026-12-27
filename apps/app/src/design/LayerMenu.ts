import type { FlatEntry, MenuEntry, MenuEvents } from "../ui/uicontext/components/Menu.core.ts"
import { DRAWN_APART } from "@kira/board/Canvas"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { laysOut } from "./Flow.ts"
import { canUngroup } from "./Layers.ts"
import { keysOf, pressOf } from "./Keys.ts"
import type { DesignAction } from "./Keys.ts"
import type { Layer } from "./StageTypes.ts"

// The design's right-click menu, on the canvas and on the list's rows: for the layers picked, or
// for the canvas when none are. What has a key sends that key, so the two do the same, and shows
// it. An item that does nothing here is there and dimmed, so each keeps its place.

/** What the menu is about. */
export interface OnLayers {
	/** the layer picked, none for the canvas itself */
	readonly selected: Layer | undefined
	/** the design's kept layers, for walking a parent chain */
	readonly layers?: ReadonlyArray<Layer> | undefined
	/** how many are picked with it, itself among them */
	readonly count: number
	/** a look was copied, to put on others */
	readonly look: boolean
	/** the picked layer is drawn, so a picture can be made of it */
	readonly drawn: boolean
	/** every layer picked is a plain frame, so they can be combined as variants */
	readonly combine?: boolean | undefined
	/** every layer picked is a shape or a drawing, so they can be combined into one drawing */
	readonly shapes?: boolean | undefined
}

type Message = typeof DesignPageMessage.Type

interface Item {
	readonly label: string
	readonly shortcut?: string | undefined
	readonly off?: boolean
	readonly danger?: boolean
	/** why the item is dimmed, said under it: a dimmed item always says why */
	readonly why?: string
	readonly sends: Message
}

type Part = Item | "line" | { readonly label: string; readonly parts: ReadonlyArray<Item> }

/** An item that does what a key on the canvas does, by that key. */
const keyed = (label: string, action: DesignAction, off = false): Item => ({
	label,
	shortcut: keysOf(action),
	off,
	sends: DesignPageMessage.PressedStageKey(pressOf(action)),
})

const PASTE: Item = {
	label: "Paste",
	shortcut: "mod+v",
	sends: DesignPageMessage.ClickedPaste(),
}

const ON_CANVAS: ReadonlyArray<Part> = [
	PASTE,
	keyed("Paste on top", "pasteOnTop"),
	keyed("Select all", "selectAll"),
	"line",
	keyed("Zoom in", "zoomIn"),
	keyed("Zoom out", "zoomOut"),
	keyed("Zoom to 100%", "zoomReset"),
	keyed("Fit every frame", "fitAll"),
]

/** A picture kept with the design, at its address here. */
const PICTURE = /^\/api\/files\/[\w-]+$/u

/** Whether a frame's parent chain reaches a component: only there is a frame a slot. */
const insideComponent = (layer: Layer, layers: ReadonlyArray<Layer>): boolean => {
	if (layer.master !== null || layer.component) {
		return layer.master === null
	}
	const parent = layers.find((each) => each.id === layer.parent)
	return parent !== undefined && insideComponent(parent, layers)
}

/** What an opening offers, and what a frame inside a component offers to become one. */
const slotItems = (layer: Layer, layers: ReadonlyArray<Layer> | undefined): ReadonlyArray<Item> => {
	if (layer.kind !== "frame") {
		return []
	}
	if (layer.opening) {
		return [
			{ label: "Reset slots", sends: DesignPageMessage.ClickedResetSlots({ path: null }) },
			{
				label: "Stop being a slot",
				sends: DesignPageMessage.ToggledFlag({ layer: layer.id, slot: "opening" }),
			},
		]
	}
	return layer.parent !== null && insideComponent(layer, layers ?? [])
		? [
				{
					label: "Make slot",
					sends: DesignPageMessage.ToggledFlag({ layer: layer.id, slot: "opening" }),
				},
			]
		: []
}

/** The props a layer of a component can be: a text's words, showing and hiding, what an
 * instance it is draws, a picture's address. */
const propItems = (layer: Layer): ReadonlyArray<Part> => {
	const one = (kind: "text" | "toggle" | "swap" | "picture", label: string): Item => ({
		label,
		sends: DesignPageMessage.ClickedMakeProp({ layer: layer.id, kind }),
	})
	const props: Array<Item> = [
		...(layer.kind === "text" ? [one("text", "Make text prop")] : []),
		one("toggle", "Make toggle prop"),
		...(layer.master !== null ? [one("swap", "Make swap prop")] : []),
		...(layer.kind === "image" && PICTURE.test(layer.content)
			? [one("picture", "Make picture prop")]
			: []),
	]
	return props.length > 0 ? [{ label: "Make prop", parts: props }] : []
}

/** What an instance or a component offers: those that do not apply are left out, not dimmed. */
const componentItems = (
	layer: Layer,
	layers: ReadonlyArray<Layer> | undefined,
): ReadonlyArray<Item> => [
	...(layer.master === null
		? [
				{
					...keyed(
						layer.component ? "Stop being a component" : "Make component",
						"toggleComponent",
						layer.kind !== "frame",
					),
					why: "Only a frame can be a component: put it in a frame first.",
				},
			]
		: []),
	...(layer.component || layer.master !== null
		? [{ label: "Create instance", sends: DesignPageMessage.AddedInstance() }]
		: []),
	...(layer.master === null
		? []
		: [
				keyed("Detach instance", "detachInstance"),
				{
					label: "Push changes to component",
					off: layer.locked,
					sends: DesignPageMessage.PushedToComponent(),
				},
				{ label: "Go to component", sends: DesignPageMessage.WentToComponent() },
				// each only where it has something to give back
				...(Object.keys(layer.parts ?? {}).length > 0
					? [{ label: "Reset instance", sends: DesignPageMessage.ClickedResetInstance() }]
					: []),
				...(layers?.some((each) => each.parent?.startsWith(`${layer.id}${DRAWN_APART}`) === true)
					? [
							{
								label: "Reset slots",
								sends: DesignPageMessage.ClickedResetSlots({ path: null }),
							},
						]
					: []),
			]),
]

const onLayer = (
	layer: Layer,
	{ count, look, drawn, layers, combine, shapes }: OnLayers,
): ReadonlyArray<Part> => [
	{ label: "Copy", shortcut: "mod+c", sends: DesignPageMessage.ClickedCopy() },
	PASTE,
	keyed("Paste on top", "pasteOnTop"),
	keyed("Paste to replace", "pasteInstead", layer.locked && count === 1),
	{ label: "Duplicate", shortcut: "mod+d", sends: DesignPageMessage.ClickedDuplicate() },
	{ ...keyed("Delete", "delete", layer.locked && count === 1), danger: true },
	"line",
	keyed("Play in place", "play"),
	"line",
	{
		label: "Copy as",
		parts: [
			keyed("PNG", "copyPng", !drawn),
			{
				label: "SVG",
				off: layer.kind !== "vector" && !drawn,
				sends: DesignPageMessage.ClickedCopyCode({ as: "svg" }),
			},
			{ label: "HTML", sends: DesignPageMessage.ClickedCopyHtml() },
			keyed("Tailwind", "copyTailwind"),
			keyed("React", "copyReact"),
		],
	},
	"line",
	keyed("Copy styles", "copyStyles"),
	keyed("Paste styles", "pasteStyles", !look),
	"line",
	keyed("Wrap in frame", "wrap"),
	laysOut(layer.styles) && count === 1 && layer.master === null
		? keyed("Remove flex", "removeFlex", layer.locked)
		: keyed("Add flex", "addFlex", layer.locked),
	keyed("Ungroup", "ungroup", !canUngroup(layer, layers ?? [])),
	...(shapes === true && count >= 2
		? [
				{
					label: "Combine shapes",
					parts: [
						keyed("Union", "union"),
						keyed("Subtract", "subtract"),
						keyed("Intersect", "intersect"),
						keyed("Exclude", "exclude"),
					],
				},
			]
		: []),
	"line",
	...slotItems(layer, layers),
	...(insideComponent(layer, layers ?? []) && layer.component === false ? propItems(layer) : []),
	...componentItems(layer, layers),
	...(combine === true &&
	count >= 2 &&
	layer.kind === "frame" &&
	layer.master === null &&
	layer.component === false
		? [{ label: "Combine as variants", sends: DesignPageMessage.CombinedVariants() }]
		: []),
	"line",
	keyed("Bring to front", "toFront", layer.locked),
	keyed("Send to back", "toBack", layer.locked),
	keyed("Bring forward", "forward", layer.locked),
	keyed("Send backward", "back", layer.locked),
	"line",
	keyed(layer.hidden ? "Show" : "Hide", "toggleHidden"),
	keyed(layer.locked ? "Unlock" : "Lock", "toggleLocked"),
	...(layer.kind === "image" && PICTURE.test(layer.content)
		? ([
				"line",
				{ label: "Open image in new tab", sends: DesignPageMessage.ClickedOpenImage() },
			] as const)
		: []),
]

const partsOf = (on: OnLayers): ReadonlyArray<Part> =>
	on.selected === undefined ? ON_CANVAS : onLayer(on.selected, on)

// an item's words name it: no two items of one menu say the same
const entry = (item: Item): FlatEntry => ({
	_tag: "Item",
	value: item.label,
	label: item.label,
	disabled: item.off === true,
	...(item.off === true && item.why !== undefined && { description: item.why }),
	...(item.shortcut !== undefined && { shortcut: item.shortcut }),
	...(item.danger === true && { tone: "danger" as const }),
})

/** The menu's entries, as it draws them. */
export const layerEntries = (on: OnLayers): ReadonlyArray<MenuEntry> =>
	partsOf(on).map((part) =>
		part === "line"
			? { _tag: "Separator" }
			: "parts" in part
				? {
						_tag: "Submenu",
						value: part.label,
						label: part.label,
						entries: part.parts.map(entry),
					}
				: entry(part),
	)

/** What a pick in the menu sends. */
export const layerPicked = (event: typeof MenuEvents.Type, on: OnLayers): Message | undefined =>
	event._tag !== "RequestedPick"
		? undefined
		: partsOf(on)
				.flatMap((part) => (part === "line" ? [] : "parts" in part ? part.parts : [part]))
				.find((item) => item.label === event.value && item.off !== true)?.sends
