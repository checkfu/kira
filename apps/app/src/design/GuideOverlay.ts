import * as stylex from "@stylexjs/stylex"
import { guidesIn } from "@kira/board/LayerGuides"
import type { Guide } from "@kira/board/LayerGuides"
import type { Html } from "effect/ui/html"
import {
	GRID_COLOR,
	GRID_FILL_OPACITY,
	GRID_LINE_OPACITY,
} from "../ui/uicontext/components/canvas/LayoutGrid.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { guideTracks, squareLines } from "./Guides.ts"

// A frame's layout guides drawn over it, in the stage's pixels: the columns and rows as bands, a
// square grid as lines. They are for the editor alone: nothing here is in the design's own HTML.

/** A layer that may hold guides, and sit in a frame. */
interface Held {
	readonly id: string
	readonly parent: string | null
	readonly guides?: string | null | undefined
}

/**
 * The frame whose guides are shown while `selected` is picked: that layer if it has some, else the
 * nearest frame around it that does. None when guides are hidden or nothing picked has any.
 */
export const guidedFrame = (
	layers: ReadonlyArray<Held>,
	selected: string | null,
	hidden: boolean,
): Held | undefined => {
	let at = selected === null ? undefined : layers.find((each) => each.id === selected)
	const seen = new Set<string>()
	while (at !== undefined && !hidden && !seen.has(at.id)) {
		seen.add(at.id)
		if (guidesIn(at.guides ?? null).length > 0) {
			return at
		}
		const parent = at.parent
		at = parent === null ? undefined : layers.find((each) => each.id === parent)
	}
	return undefined
}

const fill = `color-mix(in srgb, ${GRID_COLOR} ${GRID_FILL_OPACITY * 100}%, transparent)`
const line = `color-mix(in srgb, ${GRID_COLOR} ${GRID_LINE_OPACITY * 100}%, transparent)`

const styles = stylex.create({
	over: { position: "absolute", pointerEvents: "none", overflow: "hidden" },
	band: { position: "absolute" },
	squares: { position: "absolute", inset: 0 },
})

/** Where a frame lies on the stage, in the stage's pixels. */
interface Placed {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

const drawn = <M>(h: Html.H<M>, guide: Guide, across: number, down: number, zoom: number) => {
	if (guide.visible === false) {
		return []
	}
	if (guide.pattern === "grid") {
		const cell = guide.size * zoom
		return cell < 4 ||
			squareLines(guide.size, across).length === 0 ||
			squareLines(guide.size, down).length === 0
			? []
			: [
					h.div
						.key(`${guide.id}:grid`)
						.attrs(sx(styles.squares))
						.style({
							"background-image": `linear-gradient(to right, ${line} 1px, transparent 1px), linear-gradient(to bottom, ${line} 1px, transparent 1px)`,
							"background-size": `${cell}px ${cell}px`,
						}),
				]
	}
	const along = guide.pattern === "columns"
	return guideTracks(guide, along ? across : down).map((track, at) =>
		h.div
			.key(`${guide.id}:${at}`)
			.attrs(sx(styles.band))
			.style({
				"background-color": fill,
				...(along
					? {
							left: `${track.at * zoom}px`,
							top: "0",
							width: `${track.size * zoom}px`,
							height: "100%",
						}
					: {
							top: `${track.at * zoom}px`,
							left: "0",
							height: `${track.size * zoom}px`,
							width: "100%",
						}),
			}),
	)
}

/** The guides of the frame whose box is `box`, over it; nothing while it has none or is not measured. */
export const GuideOverlay = <M>(
	h: Html.H<M>,
	options: {
		readonly box: Placed | null | undefined
		readonly guides: string | null
		readonly zoom: number
	},
) => {
	const { box, zoom } = options
	const guides = guidesIn(options.guides)
	return (
		box !== null &&
		box !== undefined &&
		guides.length > 0 &&
		zoom > 0 &&
		h.div
			.key("layout-guides")
			.attrs({ "aria-hidden": "true", "data-layout-guides": "", ...sx(styles.over) })
			.style({
				left: `${box.x}px`,
				top: `${box.y}px`,
				width: `${box.width}px`,
				height: `${box.height}px`,
			})
			.children(
				guides.flatMap((guide) => drawn(h, guide, box.width / zoom, box.height / zoom, zoom)),
			)
	)
}
