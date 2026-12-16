import { isAbsolute } from "./Flow.ts"
import type { Layer } from "./StageTypes.ts"

// A size fixed on a layer its frame lays out is the size it is drawn. A flex frame with too little
// room shrinks its layers along its main axis whatever width they say, unless they say not to.

/** The axis a frame lays its layers along: a row unless it says column. */
export const mainAxisOf = (parent: Layer | undefined): "width" | "height" =>
	parent !== undefined &&
	(parent.styles["display"] ?? "") === "flex" &&
	(parent.styles["flex-direction"] ?? "row").startsWith("column")
		? "height"
		: "width"

/** Whether the frame a layer is in lays its layers out as a flex box. */
export const inFlex = (parent: Layer | undefined) => (parent?.styles["display"] ?? "") === "flex"

const shrunkAlong = (layer: Layer, parent: Layer | undefined, axis: "width" | "height") =>
	inFlex(parent) && mainAxisOf(parent) === axis && !isAbsolute(layer.styles)

/** What keeps a layer at the size fixed on it along an axis, each to set. */
export const keptSize = (
	layer: Layer,
	parent: Layer | undefined,
	axis: "width" | "height",
): ReadonlyArray<readonly [string, string]> =>
	shrunkAlong(layer, parent, axis) ? [["flex-shrink", "0"]] : []

/** What lets a layer shrink again once its size is no longer fixed along an axis. */
export const looseSize = (
	layer: Layer,
	parent: Layer | undefined,
	axis: "width" | "height",
): ReadonlyArray<readonly [string, string]> =>
	shrunkAlong(layer, parent, axis) && layer.styles["flex-shrink"] === "0"
		? [["flex-shrink", ""]]
		: []

/**
 * Where a frame that fits its layers keeps the size it has while it holds none. An empty frame is
 * drawn with its size contained (Export.ts, and the stage), which is when CSS reads it.
 */
export const EMPTY_SIZE = {
	width: "contain-intrinsic-width",
	height: "contain-intrinsic-height",
} as const

const ENDS = { width: ["left", "right"], height: ["top", "bottom"] } as const

/** What a fitting frame with nothing in it keeps of the size it is drawn, to set. */
export const emptySize = (
	layer: Layer,
	axis: "width" | "height",
	drawn: number,
): ReadonlyArray<readonly [string, string]> => {
	// the size CSS keeps is the content's: what is around it is added to it
	const around = ENDS[axis]
		.flatMap((side) => [`padding-${side}`, `border-${side}-width`])
		.reduce((sum, prop) => sum + (Number.parseFloat(layer.styles[prop] ?? "") || 0), 0)
	return [[EMPTY_SIZE[axis], `${Math.max(0, Math.round(drawn - around))}px`]]
}

/** What lets go of the size a frame kept while it was empty, if it kept one. */
export const noEmptySize = (
	layer: Layer,
	axis: "width" | "height",
): ReadonlyArray<readonly [string, string]> =>
	(layer.styles[EMPTY_SIZE[axis]] ?? "") === "" ? [] : [[EMPTY_SIZE[axis], ""]]
