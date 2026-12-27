import { ownerOf } from "@kira/board/Instances"

// The box drawn around layers to pick them. It picks from one place: the frames on the page, or
// what stands straight in one frame. Only what is whole inside the box is picked, so a box may
// start and end over a layer that is not meant.

/** A layer a press landed on, from the outermost in. */
export interface Landed {
	readonly layer: string
	/** it stands on the page itself */
	readonly top: boolean
	/** it is a frame with layers of its own to sweep */
	readonly holds: boolean
}

/** Where a box picks from: a frame, or with none the page. */
export interface SweepHome {
	readonly frame: string | null
}

/**
 * Where a drag from here sweeps, or nothing when it carries the layer pressed. ⌘ always sweeps,
 * over a layer too. Without it, a page's frame is swept from its empty part, until it is picked:
 * then a drag carries it, as a drag of its name always does.
 */
export const sweepHome = (
	landed: ReadonlyArray<Landed>,
	how: {
		readonly always: boolean
		readonly adds: boolean
		readonly picked: ReadonlyArray<string>
	},
): SweepHome | null => {
	const last = landed.at(-1)
	if (last === undefined) {
		return { frame: null }
	}
	if (how.always) {
		return { frame: landed.findLast((each) => each.holds)?.layer ?? null }
	}
	return last.top && last.holds && (how.adds || !how.picked.includes(last.layer))
		? { frame: last.layer }
		: null
}

interface Sides {
	readonly left: number
	readonly top: number
	readonly right: number
	readonly bottom: number
}

/** Client coordinates stay unrounded for comparison with each layer's bounding rectangle. */
export const sweepBounds = (
	start: { readonly x: number; readonly y: number },
	end: Pick<PointerEvent, "clientX" | "clientY">,
): Sides => ({
	left: Math.min(start.x, end.clientX),
	top: Math.min(start.y, end.clientY),
	right: Math.max(start.x, end.clientX),
	bottom: Math.max(start.y, end.clientY),
})

export const marqueeBox = (
	{ left, top, right, bottom }: Sides,
	stage: Pick<Sides, "left" | "top">,
) => ({
	x: Math.round(left - stage.left),
	y: Math.round(top - stage.top),
	width: Math.round(right - left),
	height: Math.round(bottom - top),
})

/** Whether a box holds all of what is drawn there. */
export const encloses = (box: Sides, drawn: Sides): boolean =>
	box.left <= drawn.left &&
	box.top <= drawn.top &&
	box.right >= drawn.right &&
	box.bottom >= drawn.bottom

/**
 * The elements a box from this home picks among: a frame's own layers, or the page's frames. One
 * locked is not picked on the canvas, and what an instance draws is its component's.
 */
export const sweepable = (stage: Element, home: SweepHome): ReadonlyArray<Element> => {
	if (home.frame === null) {
		return [
			...stage.querySelectorAll("[data-plane] > * > [data-kind][data-layer]:not([data-locked])"),
		]
	}
	const frame = stage.querySelector(
		`[data-plane] [data-kind="frame"][data-layer="${CSS.escape(home.frame)}"]`,
	)
	return frame === null ? [] : ownIn(frame)
}

const ownIn = (frame: Element): ReadonlyArray<Element> =>
	[...frame.querySelectorAll("[data-kind][data-layer]:not([data-locked])")].filter((each) => {
		const id = each.getAttribute("data-layer") ?? ""
		return id === ownerOf(id) && each.parentElement?.closest("[data-layer]") === frame
	})

/** Whether an element is a frame with layers of its own; a frame's name on the canvas is not. */
export const holdsLayers = (element: Element): boolean =>
	element.getAttribute("data-kind") === "frame" && ownIn(element).length > 0
