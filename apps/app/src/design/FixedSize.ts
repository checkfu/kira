import { isAbsolute } from "./Flow.ts"
import type { Layer } from "./Stage.ts"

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
