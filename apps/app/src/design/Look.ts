import { PicturesHtml } from "@kira/board/CanvasHtml"
import { LOOK_SIDE } from "@kira/board/Looks"
import type { LayerDrawn, LookRegion } from "@kira/board/Looks"
import { pixelsOf } from "./ExportSettings.ts"
import { DRAWN_RULES, DRAWN_WORDS, facesOf, filled } from "./Export.ts"
import type { HeldFont } from "./Export.ts"

/**
 * A layer drawn away from the stage: for an agent to see (see @kira/board/Looks), or as a picture a
 * person saves or copies. Its whole top frame is laid out, and the picture is cut to the layer: its
 * size and place, and the type it doesn't set, come from what holds it. It is measured and drawn
 * from one markup, in a root of its own, so the cut falls where the picture is.
 */

/** How wide the ground is that a frame is laid on: wider than any, so a frame is its own width. */
const GROUND = 10_000

/**
 * The rules that show one layer of a ground and nothing else, all of it laid out as it was: what
 * holds the layer is unseen, and neither fades nor cuts it. A box that cuts what it holds may be
 * narrower than that, which one that doesn't is not unless told.
 */
const aloneRules = (layer: string): string => {
	const it = `[data-layer=${JSON.stringify(layer)}]`
	const holding = `[data-layer]:has(${it})`
	return (
		` [data-ground] { visibility: hidden; } ${it} { visibility: visible; }` +
		` ${holding} { opacity: 1 !important; filter: none !important; clip-path: none !important; mix-blend-mode: normal !important; overflow: visible !important; }` +
		` ${holding}[style*="overflow"]:not([style*="min-width"]) { min-width: 0; }` +
		` ${holding}[style*="overflow"]:not([style*="min-height"]) { min-height: 0; }`
	)
}

/**
 * A frame on its ground, with what a page of a design gives its layers when they say nothing; with
 * `alone`, only that layer of it is seen.
 */
export const groundOf = (
	html: PicturesHtml,
	held: ReadonlyMap<string, string>,
	alone?: string,
): PicturesHtml =>
	PicturesHtml.make(
		`<style>${DRAWN_RULES} [data-ground] > * { flex-shrink: 0; }${alone === undefined ? "" : aloneRules(alone)}</style>` +
			`<div data-ground="" style="width: ${GROUND}px; display: flex; align-items: flex-start; ${DRAWN_WORDS}">${filled(html, held)}</div>`,
	)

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

/**
 * A layer's box in whole pixels of a picture at this scale: where a page draws it, and so that the
 * picture is no wider or narrower than its cut, which would blur it.
 */
export const onPixels = (layer: Rect, scale: number): Rect => {
	const whole = (value: number) => Math.round(value * scale) / scale
	const pixels = pixelsOf(layer, scale)
	return {
		x: whole(layer.x),
		y: whole(layer.y),
		width: pixels.width / scale,
		height: pixels.height / scale,
	}
}

/** The scale a cut is drawn at: the one asked, or less, so neither side passes LOOK_SIDE. */
export const scaleOf = (cut: Rect, scale: number): number =>
	Math.min(scale, LOOK_SIDE / Math.max(cut.width, cut.height))

/** The cut as an SVG of its size, holding the ground it is cut from. */
export const lookPicture = (
	ground: PicturesHtml,
	cut: Rect,
	fonts: ReadonlyArray<HeldFont>,
): string =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="${cut.width}" height="${cut.height}" viewBox="${cut.x} ${cut.y} ${cut.width} ${cut.height}">` +
	`<foreignObject width="${GROUND}" height="${Math.ceil(Math.max(1, cut.y + cut.height))}" style="overflow: visible">` +
	`<div xmlns="http://www.w3.org/1999/xhtml">${facesOf(fonts)}${ground}</div>` +
	`</foreignObject></svg>`

/** Lays a ground out in this page, out of sight, for as long as `read` reads it. */
const laidOut = async <A>(ground: PicturesHtml, read: (root: ShadowRoot) => A): Promise<A> => {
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
		return read(root)
	} finally {
		host.remove()
	}
}

/** The layers laid out, by id. */
const layersOn = (root: ShadowRoot): ReadonlyMap<string, Element> =>
	new Map(
		[...root.querySelectorAll("[data-layer]")].map((each) => [
			each.getAttribute("data-layer") ?? "",
			each,
		]),
	)

/** Where an element is from another's top left corner. */
const from = (base: Element, element: Element): Rect => {
	const at = base.getBoundingClientRect()
	const box = element.getBoundingClientRect()
	return { x: box.x - at.x, y: box.y - at.y, width: box.width, height: box.height }
}

/** Where a layer is on its ground; undefined when it is not there. */
export const measured = (ground: PicturesHtml, layer: string): Promise<Rect | undefined> =>
	laidOut(ground, (root) => {
		const base = root.querySelector("[data-ground]")
		const element = layersOn(root).get(layer)
		return base === null || element === undefined ? undefined : from(base, element)
	})

/** The top frame an element is in: itself, when it is one. */
const topOf = (element: Element): Element => {
	let at = element
	for (
		let above = at.parentElement?.closest("[data-layer]");
		above !== null && above !== undefined;
		above = at.parentElement?.closest("[data-layer]")
	) {
		at = above
	}
	return at
}

/**
 * Where each of these layers is in its top frame, with these styles as computed: those that are
 * drawn, so one that is hidden, or in one that is, is left out.
 */
export const layoutOf = (
	ground: PicturesHtml,
	layers: ReadonlyArray<string>,
	styles: ReadonlyArray<string>,
): Promise<ReadonlyArray<LayerDrawn>> =>
	laidOut(ground, (root) => {
		const laid = layersOn(root)
		return layers.flatMap((id) => {
			const element = laid.get(id)
			if (element === undefined || element.getClientRects().length === 0) {
				return []
			}
			const computed = getComputedStyle(element)
			return [
				{
					id,
					...from(topOf(element), element),
					computed: Object.fromEntries(
						styles.map((prop) => [prop, computed.getPropertyValue(prop)] as const),
					),
				},
			]
		})
	})
