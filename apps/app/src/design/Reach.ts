import { ownerOf } from "@kira/board/Instances"
import { Effect, Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"

// Which layer a press on the canvas picks. Layers lie in layers, and the one at the very bottom is
// seldom the one meant: a press picks from the outside in, a double-click goes one level deeper,
// and ⌘ goes straight to the deepest. A person who would rather always have the deepest says so.

/** A layer under the pointer. `top`: a frame that stands on the page itself. */
export interface Reached {
	readonly layer: string
	readonly top: boolean
}

/** What is picked now: the selected layer and those beside it, and the layers that hold the first. */
export interface PickedNow {
	readonly layers: ReadonlyArray<string>
	readonly above: ReadonlyArray<string>
}

/**
 * The layer a press picks, of those under it from the outermost in. One picked already stays
 * picked, so it can be carried. Else it is one beside what is picked, or beside the nearest frame
 * around that which is under the pointer too. With nothing picked near, it is what stands straight
 * in the page's frame, or the frame itself where nothing else is (its name, its empty part).
 */
export const pressed = (
	under: ReadonlyArray<Reached>,
	picked: PickedNow,
	deepest: boolean,
): string | null => {
	const last = under.at(-1)
	if (last === undefined) {
		return null
	}
	if (deepest) {
		return last.layer
	}
	// a frame on the page is picked to be gone into: a press on what is in it picks that
	const held = under.findLast((each) => !each.top && picked.layers.includes(each.layer))
	if (held !== undefined) {
		return held.layer
	}
	const around = under.findLastIndex((each) => picked.above.includes(each.layer))
	return around === -1
		? (under.find((each) => !each.top) ?? last).layer
		: (under[around + 1] ?? last).layer
}

/** What a double-click does: goes a level in, or opens the layer it is already on. */
export const doublePressed = (
	under: ReadonlyArray<Reached>,
	selected: string | null,
	deepest: boolean,
): { readonly layer: string; readonly opens: boolean } | null => {
	const last = under.at(-1)
	if (last === undefined) {
		return null
	}
	const at = under.findIndex((each) => each.layer === selected)
	const next = at === -1 || deepest ? last : (under[at + 1] ?? last)
	return { layer: next.layer, opens: next.layer === selected }
}

/** The layers at a point of the stage, from the outermost in, each with the element it is drawn as. */
export const layersUnder = (
	point: Element | null,
): ReadonlyArray<Reached & { readonly element: Element }> => {
	const found: Array<Reached & { readonly element: Element }> = []
	let each = point?.closest("[data-plane] [data-layer]") ?? null
	while (each !== null) {
		const above = each.parentElement?.closest("[data-layer]") ?? null
		const id = each.getAttribute("data-layer") ?? ""
		// a locked layer is not picked here, and what an instance draws is the instance's
		if (id === ownerOf(id) && !each.hasAttribute("data-locked")) {
			found.unshift({ layer: id, top: above === null, element: each })
		}
		each = above
	}
	return found
}

/** Every layer drawn at a point, the front one first: those another covers too. */
export const layersAt = (x: number, y: number): ReadonlyArray<string> => [
	...new Set(
		document
			.elementsFromPoint(x, y)
			.filter((each) => each.matches("[data-plane] [data-layer]"))
			.map((each) => ownerOf(each.getAttribute("data-layer") ?? "")),
	),
]

/** What the stage has picked, read from what it is drawn with. */
export const pickedOn = (stage: HTMLElement): PickedNow => {
	const selected = stage.getAttribute("data-selected")
	const also = (stage.getAttribute("data-also") ?? "").split(" ").filter((each) => each !== "")
	const element =
		selected === null
			? null
			: stage.querySelector(`[data-plane] [data-kind][data-layer="${CSS.escape(selected)}"]`)
	return {
		layers: selected === null ? also : [selected, ...also],
		above: layersUnder(element?.parentElement ?? null).map((each) => each.layer),
	}
}

// ---- Always the deepest, for who wants it -----------------------------------------------------

const KEY = "design-deep-pick"

/** Reads whether this person's presses pick the deepest layer. A browser that refuses storage: no. */
export const readDeepPick = Effect.sync(() => {
	try {
		return localStorage.getItem(KEY) === "on"
	} catch {
		return false
	}
})

/** Keeps the choice for every design opened in this browser. */
export const KeepDeepPick = AppCommand.make(
	"design/KeepDeepPick",
	{ args: { on: Schema.Boolean } },
	({ on }) =>
		Effect.sync(() => {
			try {
				if (on) {
					localStorage.setItem(KEY, "on")
				} else {
					localStorage.removeItem(KEY)
				}
			} catch {
				// private browsing: the choice holds on this page
			}
		}),
)
