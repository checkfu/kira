import { LOOK_SIDE } from "@kira/board/Looks"
import type { LookRegion } from "@kira/board/Looks"
import { DRAWN_RULES, facesOf, filled } from "./Export.ts"
import type { HeldFont } from "./Export.ts"

/**
 * A layer drawn for an agent to see (see @kira/board/Looks). Its whole top frame is laid out, and
 * the picture is cut to the layer: its size and place come from what holds it. It is measured
 * and drawn from one markup, in a root of its own, so the cut falls where the picture is.
 */

/** How wide the ground is that a frame is laid on: wider than any, so a frame is its own width. */
const GROUND = 10_000

/** A frame on its ground, with what a page of a design gives its layers when they say nothing. */
export const groundOf = (html: string, held: ReadonlyMap<string, string>): string =>
	`<style>${DRAWN_RULES}</style>` +
	`<div data-ground="" style="width: ${GROUND}px; display: flex; align-items: flex-start; font: 14px/1.5 Inter, system-ui, sans-serif; color: #111111; text-align: left">${filled(html, held)}</div>`

/** A rectangle on the ground. */
export interface Rect {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

/** The part of a layer asked for, kept within it; undefined when nothing of it is there. */
export const cutOf = (layer: Rect, region: LookRegion | null): Rect | undefined => {
	const x = region?.x ?? 0
	const y = region?.y ?? 0
	const width = Math.min(region?.width ?? layer.width, layer.width - x)
	const height = Math.min(region?.height ?? layer.height, layer.height - y)
	return width >= 1 && height >= 1 ? { x: layer.x + x, y: layer.y + y, width, height } : undefined
}

/** The scale a cut is drawn at: the one asked, or less, so neither side passes LOOK_SIDE. */
export const scaleOf = (cut: Rect, scale: number): number =>
	Math.min(scale, LOOK_SIDE / Math.max(cut.width, cut.height))

/** The cut as an SVG of its size, holding the ground it is cut from. */
export const lookPicture = (ground: string, cut: Rect, fonts: ReadonlyArray<HeldFont>): string =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="${cut.width}" height="${cut.height}" viewBox="${cut.x} ${cut.y} ${cut.width} ${cut.height}">` +
	`<foreignObject width="${GROUND}" height="${Math.ceil(Math.max(1, cut.y + cut.height))}" style="overflow: visible">` +
	`<div xmlns="http://www.w3.org/1999/xhtml">${facesOf(fonts)}${ground}</div>` +
	`</foreignObject></svg>`

/** Where a layer is on its ground, laid out in this page out of sight; undefined when it is not drawn. */
export const measured = async (ground: string, layer: string): Promise<Rect | undefined> => {
	const host = document.createElement("div")
	host.setAttribute("aria-hidden", "true")
	host.style.cssText =
		"all: initial; position: fixed; top: 0; left: -20000px; visibility: hidden; pointer-events: none"
	// a root of its own: none of the app's rules reach it, as none reach the picture
	const root = host.attachShadow({ mode: "open" })
	root.innerHTML = ground
	document.body.append(host)
	try {
		// a picture with no size of its own takes its file's
		await Promise.all(
			[...root.querySelectorAll("img")].map((image) => image.decode().catch(() => undefined)),
		)
		const base = root.querySelector("[data-ground]")?.getBoundingClientRect()
		const box = [...root.querySelectorAll("[data-layer]")]
			.find((each) => each.getAttribute("data-layer") === layer)
			?.getBoundingClientRect()
		return base === undefined || box === undefined
			? undefined
			: { x: box.x - base.x, y: box.y - base.y, width: box.width, height: box.height }
	} finally {
		host.remove()
	}
}
