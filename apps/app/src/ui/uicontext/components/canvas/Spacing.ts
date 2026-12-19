import type { Box } from "@kira/board/SketchGeometry"
import { isHidden, patch } from "./Scene.ts"
import type { CanvasChange, SceneIndex, Shape } from "./Scene.ts"

// An auto-layout frame's spacing, to drag on the canvas: the gap between its children and its four
// paddings. Host-free: the canvas finds the zones to draw and press, and turns a drag into a value.

export type SpacingHandle = "gap" | "pad-top" | "pad-right" | "pad-bottom" | "pad-left"

const handles: ReadonlySet<string> = new Set([
	"gap",
	"pad-top",
	"pad-right",
	"pad-bottom",
	"pad-left",
])

/** Whether a pressed handle's name is a spacing handle. */
export const isSpacingHandle = (name: string | null): name is SpacingHandle =>
	name !== null && handles.has(name)

/** The world areas of a frame's spacing: one per gap between visible children, and one per padding. */
export const spacingZones = (
	index: SceneIndex,
	frame: Shape,
): ReadonlyArray<{ readonly handle: SpacingHandle; readonly box: Box }> => {
	const layout = frame.layout
	if (layout === undefined) {
		return []
	}
	const [top, right, bottom, left] = layout.padding
	const kids = (index.children.get(frame.id) ?? []).filter((k) => !isHidden(index, k))
	const row = layout.direction === "row"
	const inner = {
		x: frame.x + left,
		y: frame.y + top,
		w: frame.w - left - right,
		h: frame.h - top - bottom,
	}
	const gaps = kids.slice(1).map((k, i) => {
		const a = kids[i] ?? k
		return row
			? {
					handle: "gap" as const,
					box: { x: a.x + a.w, y: inner.y, w: k.x - (a.x + a.w), h: inner.h },
				}
			: {
					handle: "gap" as const,
					box: { x: inner.x, y: a.y + a.h, w: inner.w, h: k.y - (a.y + a.h) },
				}
	})
	return [
		...gaps,
		{ handle: "pad-top", box: { x: inner.x, y: frame.y, w: inner.w, h: top } },
		{
			handle: "pad-bottom",
			box: { x: inner.x, y: frame.y + frame.h - bottom, w: inner.w, h: bottom },
		},
		{ handle: "pad-left", box: { x: frame.x, y: inner.y, w: left, h: inner.h } },
		{
			handle: "pad-right",
			box: { x: frame.x + frame.w - right, y: inner.y, w: right, h: inner.h },
		},
	]
}

/** What a spacing handle sets now. */
export const spacingValue = (frame: Shape, handle: SpacingHandle): number => {
	const layout = frame.layout
	if (layout === undefined) {
		return 0
	}
	switch (handle) {
		case "gap":
			return layout.gap
		case "pad-top":
			return layout.padding[0]
		case "pad-right":
			return layout.padding[1]
		case "pad-bottom":
			return layout.padding[2]
		case "pad-left":
			return layout.padding[3]
	}
}

/** How far a drag changes a value: a gap grows along the layout, a padding grows into the frame. */
export const spacingDelta = (
	frame: Shape,
	handle: SpacingHandle,
	dx: number,
	dy: number,
): number => {
	switch (handle) {
		case "gap":
			return frame.layout?.direction === "column" ? dy : dx
		case "pad-top":
			return dy
		case "pad-bottom":
			return -dy
		case "pad-left":
			return dx
		case "pad-right":
			return -dx
	}
}

/** Which paddings a drag sets: the one pressed, it and the opposite side (Alt), or all four (Shift). */
export type SpacingSides = "one" | "pair" | "all"

export const spacingSides = (
	handle: SpacingHandle,
	keys: { readonly alt: boolean; readonly shift: boolean },
): SpacingSides => (handle === "gap" ? "one" : keys.shift ? "all" : keys.alt ? "pair" : "one")

const order: ReadonlyArray<SpacingHandle> = ["pad-top", "pad-right", "pad-bottom", "pad-left"]

/** The handles a drag sets, by `sides`. */
export const spacingTargets = (
	handle: SpacingHandle,
	sides: SpacingSides,
): ReadonlyArray<SpacingHandle> => {
	if (handle === "gap" || sides === "one") {
		return [handle]
	}
	if (sides === "all") {
		return order
	}
	const i = order.indexOf(handle)
	return [handle, order[(i + 2) % 4] ?? handle]
}

// a pull this close on screen takes a neighbour's value; wider would make small values hard to reach
const reach = 2

/** A spacing as dragged, snapped to a value beside it when near, and that value. */
interface SnappedSpacing {
	readonly value: number
	readonly hit: number | null
}

/**
 * The whole value a drag gives, pulled to another padding or the gap when it comes within a couple
 * of screen pixels of it. `hit` is the value it was pulled to, or null.
 */
export const snapSpacing = (
	frame: Shape,
	handle: SpacingHandle,
	sides: SpacingSides,
	raw: number,
	zoom: number,
): SnappedSpacing => {
	const value = Math.max(0, Math.round(raw))
	const layout = frame.layout
	if (layout === undefined) {
		return { value, hit: null }
	}
	const moving = new Set(spacingTargets(handle, sides))
	const others = (["gap", ...order] as const).flatMap((h) =>
		!moving.has(h) && (h !== "gap" || hasGap(layout)) ? [spacingValue(frame, h)] : [],
	)
	let best: number | null = null
	for (const c of others) {
		if (
			Math.abs(c - raw) * zoom <= reach &&
			(best === null || Math.abs(c - raw) < Math.abs(best - raw))
		) {
			best = c
		}
	}
	return best === null ? { value, hit: null } : { value: best, hit: best }
}

const hasGap = (layout: NonNullable<Shape["layout"]>) => layout.gap > 0

/** The change that sets a spacing value, whole and not below zero, on the sides `sides` names. */
export const spacingChange = (
	frame: Shape,
	handle: SpacingHandle,
	value: number,
	sides: SpacingSides = "one",
): CanvasChange => {
	const layout = frame.layout
	if (layout === undefined) {
		return patch([])
	}
	const v = Math.max(0, Math.round(value))
	if (handle === "gap") {
		return patch([{ id: frame.id, patch: { layout: { ...layout, gap: v } } }])
	}
	const set = new Set(spacingTargets(handle, sides))
	const [t, r, b, l] = layout.padding
	const at = (i: number, n: number) => {
		const side = order[i]
		return side !== undefined && set.has(side) ? v : n
	}
	const padding = [at(0, t), at(1, r), at(2, b), at(3, l)] as const
	return patch([{ id: frame.id, patch: { layout: { ...layout, padding } } }])
}

/** Which way a zone's pill lies: across a gap or padding that grows sideways it stands up ("v"). */
export const spacingBar = (frame: Shape, handle: SpacingHandle): "h" | "v" =>
	handle === "gap"
		? frame.layout?.direction === "column"
			? "h"
			: "v"
		: handle === "pad-top" || handle === "pad-bottom"
			? "h"
			: "v"

/** The readout's label key and value while a spacing drag is under way. */
export const spacingLabel = (handle: SpacingHandle, sides: SpacingSides) =>
	handle === "gap"
		? ("viewport.gapValue" as const)
		: sides === "pair"
			? handle === "pad-left" || handle === "pad-right"
				? ("viewport.paddingAcross" as const)
				: ("viewport.paddingDown" as const)
			: ("viewport.paddingValue" as const)
