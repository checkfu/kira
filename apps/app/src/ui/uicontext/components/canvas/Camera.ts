import { Schema } from "effect"
import type { Box, Point } from "@kira/board/SketchGeometry"

// The camera of an infinite canvas, as plain data: the world point at the viewport's top-left corner
// and a zoom factor. A screen point s and a world point w relate by s = (w - camera) * zoom. Every
// pan and zoom is a pure function from one camera to the next, so the viewport's `update` stays pure
// and a test can check that zooming keeps the point under the cursor still.

export const Camera = /* @__PURE__ */ Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	zoom: Schema.Finite,
})
export type Camera = typeof Camera.Type

export const MIN_ZOOM = 0.02
export const MAX_ZOOM = 256
/** The stops the zoom buttons and Mod +/- step through. */
export const ZOOM_STEPS = [
	0.02, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 8, 16, 32, 64, 128, 256,
] as const

export const initialCamera: Camera = { x: 0, y: 0, zoom: 1 }

export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))

export const toWorld = (camera: Camera, screen: Point): Point => ({
	x: camera.x + screen.x / camera.zoom,
	y: camera.y + screen.y / camera.zoom,
})

export const toScreen = (camera: Camera, world: Point): Point => ({
	x: (world.x - camera.x) * camera.zoom,
	y: (world.y - camera.y) * camera.zoom,
})

export const boxToScreen = (camera: Camera, b: Box): Box => ({
	x: (b.x - camera.x) * camera.zoom,
	y: (b.y - camera.y) * camera.zoom,
	w: b.w * camera.zoom,
	h: b.h * camera.zoom,
})

/** Moves the view by a screen distance: dragging right by 10px shows what was 10px to the left. */
export const panBy = (camera: Camera, dx: number, dy: number): Camera => ({
	...camera,
	x: camera.x - dx / camera.zoom,
	y: camera.y - dy / camera.zoom,
})

/** Zooms to `zoom` keeping the world point under the screen point `anchor` where it is. */
export const zoomAt = (camera: Camera, anchor: Point, zoom: number): Camera => {
	const next = clampZoom(zoom)
	const world = toWorld(camera, anchor)
	return { x: world.x - anchor.x / next, y: world.y - anchor.y / next, zoom: next }
}

/** A wheel or pinch delta as a zoom factor: smooth, and the same speed in and out. */
export const wheelZoom = (camera: Camera, anchor: Point, deltaY: number): Camera =>
	zoomAt(camera, anchor, camera.zoom * Math.exp(-Math.max(-40, Math.min(40, deltaY)) * 0.01))

/** The next zoom stop above (1) or below (-1) the current zoom. */
export const stepZoom = (zoom: number, direction: 1 | -1) => {
	if (direction === 1) {
		return ZOOM_STEPS.find((step) => step > zoom * 1.001) ?? MAX_ZOOM
	}
	return [...ZOOM_STEPS].reverse().find((step) => step < zoom / 1.001) ?? MIN_ZOOM
}

/** Screen pixels along each side that something floats over: a toolbar, a prompt, rulers. */
export interface Insets {
	readonly top?: number | undefined
	readonly right?: number | undefined
	readonly bottom?: number | undefined
	readonly left?: number | undefined
}

/**
 * The camera that shows `bounds` centred in a viewport, with `padding` screen pixels around it, in
 * the part of the viewport `insets` leave clear.
 */
export const fitBounds = (
	bounds: Box,
	viewport: { readonly w: number; readonly h: number },
	options: {
		readonly padding?: number
		readonly maxZoom?: number
		readonly insets?: Insets | undefined
	} = {},
): Camera => {
	const padding = options.padding ?? 64
	const { top = 0, right = 0, bottom = 0, left = 0 } = options.insets ?? {}
	// insets that leave too little room are ignored: a short viewport fits as before
	const clear = viewport.w - left - right > 2 * padding && viewport.h - top - bottom > 2 * padding
	const area = clear
		? { x: left, y: top, w: viewport.w - left - right, h: viewport.h - top - bottom }
		: { x: 0, y: 0, ...viewport }
	const w = Math.max(1, area.w - padding * 2),
		h = Math.max(1, area.h - padding * 2)
	const zoom = clampZoom(
		Math.min(options.maxZoom ?? 1, w / Math.max(1, bounds.w), h / Math.max(1, bounds.h)),
	)
	return {
		zoom,
		x: bounds.x + bounds.w / 2 - (area.x + area.w / 2) / zoom,
		y: bounds.y + bounds.h / 2 - (area.y + area.h / 2) / zoom,
	}
}

/**
 * The camera that fills a narrow viewport with the content's width, from its top: on a phone a
 * wide board fitted whole is a sliver between empty bands, so people scroll down instead. Past
 * `minZoom` it stops shrinking and starts at the content's top-left corner instead, so the words
 * stay readable and the rest is a pan away.
 */
export const fitWidth = (
	bounds: Box,
	viewport: { readonly w: number; readonly h: number },
	options: {
		readonly padding?: number
		readonly maxZoom?: number
		readonly minZoom?: number
		readonly top?: number
	} = {},
): Camera => {
	const padding = options.padding ?? 16
	const whole = Math.min(
		options.maxZoom ?? 1,
		Math.max(1, viewport.w - padding * 2) / Math.max(1, bounds.w),
	)
	const zoom = clampZoom(Math.max(whole, options.minZoom ?? 0))
	const x =
		whole >= (options.minZoom ?? 0)
			? bounds.x + bounds.w / 2 - viewport.w / 2 / zoom
			: bounds.x - padding / zoom
	return { zoom, x, y: bounds.y - ((options.top ?? 0) + padding * 2) / zoom }
}

/**
 * The camera that brings `bounds` into view the least it can: none when it's already in view, the
 * same zoom moved to centre it when it fits, else zoomed out just enough. Picking a layer from a list
 * shouldn't throw the canvas around.
 */
export const bringIntoView = (
	camera: Camera,
	bounds: Box,
	viewport: { readonly w: number; readonly h: number },
	insets: Insets = {},
): Camera | null => {
	const { top = 0, right = 0, bottom = 0, left = 0 } = insets
	const area = {
		x: left,
		y: top,
		w: Math.max(1, viewport.w - left - right),
		h: Math.max(1, viewport.h - top - bottom),
	}
	const seen = {
		x: camera.x + area.x / camera.zoom,
		y: camera.y + area.y / camera.zoom,
		w: area.w / camera.zoom,
		h: area.h / camera.zoom,
	}
	if (
		bounds.x >= seen.x &&
		bounds.y >= seen.y &&
		bounds.x + bounds.w <= seen.x + seen.w &&
		bounds.y + bounds.h <= seen.y + seen.h
	) {
		return null
	}
	const padding = 32
	if (
		bounds.w * camera.zoom <= area.w - padding * 2 &&
		bounds.h * camera.zoom <= area.h - padding * 2
	) {
		return {
			...camera,
			x: bounds.x + bounds.w / 2 - (area.x + area.w / 2) / camera.zoom,
			y: bounds.y + bounds.h / 2 - (area.y + area.h / 2) / camera.zoom,
		}
	}
	return fitBounds(bounds, viewport, { padding, maxZoom: camera.zoom, insets })
}

/** Keeps the zoom and puts `point` in the middle of the viewport. */
export const centerOn = (
	camera: Camera,
	point: Point,
	viewport: { readonly w: number; readonly h: number },
): Camera => ({
	...camera,
	x: point.x - viewport.w / 2 / camera.zoom,
	y: point.y - viewport.h / 2 / camera.zoom,
})

/** The world area the viewport shows. */
export const visibleBounds = (
	camera: Camera,
	viewport: { readonly w: number; readonly h: number },
): Box => ({ x: camera.x, y: camera.y, w: viewport.w / camera.zoom, h: viewport.h / camera.zoom })

/** "100%", "33%", "1,600%": how the zoom control reads. */
export const zoomLabel = (zoom: number) =>
	`${new Intl.NumberFormat("en-US").format(Math.round(zoom * 100))}%`

/**
 * The dotted background's spacing on screen: the world grid doubles as you zoom out, so dots stay
 * between 12 and 48 screen pixels apart instead of turning into noise. `least` is the closest they
 * come in world units: a grid that is snapped to shows no dot between its own lines.
 */
export const gridSpacing = (zoom: number, base = 16, least = 1) => {
	let world = base
	while (world * zoom < 12) {
		world *= 2
	}
	while (world * zoom > 48 && world > least) {
		world /= 2
	}
	return world * zoom
}
