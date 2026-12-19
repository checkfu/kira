// Picked shapes combined into one drawing: rectangles, ellipses and other frames by their rounded
// outline, drawings by their paths, each where the stage measured it in the frame that holds them.
// The result takes the look of the bottom one and the place of the top one, and the shapes go, in
// one change, so one undo brings them back.
import { placeBetween } from "@kira/board/Body"
import type { CanvasChange } from "@kira/board/Designs"
import { lookOf, viewBoxOf } from "./Drawing.ts"
import type { Spot } from "./Flow.ts"
import { besideOf } from "./Layers.ts"
import { boundsOf, combined, pathOfRings, ringsOfPath, roundedBox } from "./PathOps.ts"
import type { Operation, Point, Radii, Ring, Shape } from "./PathOps.ts"
import type { Layer } from "./StageTypes.ts"

type Change = typeof CanvasChange.Type

/** Why picked layers could not be combined. */
export type Refusal =
	/** fewer than two shapes picked in one frame */
	| "fewer"
	/** a text, a picture, a shader, an instance or a drawing whose paths can't be read is picked */
	| "notShape"
	/** a picked shape is turned or transformed: where its outline is can't be read off its box */
	| "turned"
	/** the stage has not measured where they are yet */
	| "unmeasured"
	/** they make nothing: an intersection of shapes that do not meet, or a shape taken from itself */
	| "empty"

export type Combining =
	| { readonly _tag: "Combined"; readonly changes: ReadonlyArray<Change> }
	| { readonly _tag: "Refused"; readonly why: Refusal }

/** What each refusal says to the person. */
export const NOT_COMBINED: Readonly<Record<Refusal, string>> = {
	fewer: "Pick two or more shapes in one frame to combine them.",
	notShape: "Only rectangles, ellipses, frames and paths can be combined.",
	turned: "A turned shape can't be combined yet: set its rotation to 0 first.",
	unmeasured: "The shapes aren't drawn yet: try again in a moment.",
	empty: "Those shapes make nothing together.",
}

/** The name the result takes. */
const COMBINED_NAME: Readonly<Record<Operation, string>> = {
	union: "Union",
	subtract: "Subtract",
	intersect: "Intersect",
	exclude: "Exclude",
}

const FALLBACK_FILL = "#d4d4d8"
/** A fill a drawing's attribute can hold: a color svg reads as it is, never a token or a gradient. */
const PLAIN_COLOR = /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\([\d\s.,%/-]+\)|[a-zA-Z]+)$/u
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"] as const
const TURNS = ["rotate", "transform", "scale", "translate"] as const
/** What in a drawing other than paths would draw something the paths do not say. */
const OTHER_MARKS =
	/<(?:rect|circle|ellipse|line|polyline|polygon|text|image|use)\b|\stransform\s*=/u
const PATH_D = /<path\b[^>]*?\sd\s*=\s*("([^"]*)"|'([^']*)')/gu

/** A length in pixels, or a share in percent of `of`. */
const lengthOf = (part: string, of: number) =>
	part.endsWith("%") ? (Number.parseFloat(part) / 100) * of : Number.parseFloat(part)

/** A corner's radius across and down, from a box `width` by `height`. */
const radiusOf = (value: string | undefined, width: number, height: number): Point => {
	const [across = "0", down = across] = (value ?? "0").trim().split(/\s+/u)
	const x = lengthOf(across, width)
	const y = lengthOf(down, height)
	return { x: Number.isFinite(x) ? Math.max(0, x) : 0, y: Number.isFinite(y) ? Math.max(0, y) : 0 }
}

const moved = (rings: ReadonlyArray<Ring>, by: Point): Shape =>
	rings.map((ring) => ring.map((p) => ({ x: p.x + by.x, y: p.y + by.y })))

/** A drawing's paths as rings in its layer's box, as its svg fits its viewBox into that box. */
const drawnRings = (content: string, width: number, height: number) => {
	const box = viewBoxOf(content)
	if (box === undefined || OTHER_MARKS.test(content)) {
		return undefined
	}
	const paths = [...content.matchAll(PATH_D)].map((each) => each[2] ?? each[3] ?? "")
	const read = paths.map(ringsOfPath)
	if (paths.length === 0 || read.some((rings) => rings === undefined)) {
		return undefined
	}
	const stretched = /\spreserveAspectRatio\s*=\s*["']none["']/u.test(content)
	const across = width / box.width
	const down = height / box.height
	const scale = Math.min(across, down)
	const sx = stretched ? across : scale
	const sy = stretched ? down : scale
	const ox = stretched ? 0 : (width - box.width * scale) / 2
	const oy = stretched ? 0 : (height - box.height * scale) / 2
	return read.flatMap((rings) =>
		(rings ?? []).map((ring) =>
			ring.map((p) => ({ x: ox + (p.x - box.x) * sx, y: oy + (p.y - box.y) * sy })),
		),
	)
}

/** A shape's outline in its frame, or why it has none. */
const outlineOf = (layer: Layer, spot: Spot): Shape | Refusal => {
	if (layer.master !== null || (layer.kind !== "frame" && layer.kind !== "vector")) {
		return "notShape"
	}
	if (
		TURNS.some(
			(prop) =>
				(layer.styles[prop] ?? "none").trim() !== "none" && (layer.styles[prop] ?? "") !== "",
		)
	) {
		return "turned"
	}
	const at = { x: spot.left, y: spot.top }
	if (layer.kind === "frame") {
		const corner = (at: (typeof CORNERS)[number]) =>
			radiusOf(layer.styles[`border-${at}-radius`], spot.width, spot.height)
		const radii: Radii = [
			corner(CORNERS[0]),
			corner(CORNERS[1]),
			corner(CORNERS[2]),
			corner(CORNERS[3]),
		]
		return moved([roundedBox(spot.width, spot.height, radii)], at)
	}
	const rings = drawnRings(layer.content, spot.width, spot.height)
	return rings === undefined ? "notShape" : moved(rings, at)
}

/** The look the result takes from the bottom shape: its fill, and a drawing's stroke. */
const lookFrom = (layer: Layer) => {
	if (layer.kind === "vector") {
		const look = lookOf(layer.content)
		return {
			fill: look?.fill ?? "",
			stroke: look?.stroke ?? "",
			strokeWidth: look?.["stroke-width"] ?? "",
		}
	}
	const background = (layer.styles["background-color"] ?? "").trim()
	return {
		fill: PLAIN_COLOR.test(background) ? background : FALLBACK_FILL,
		stroke: "",
		strokeWidth: "",
	}
}

const escapeAttr = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;")

/** A number to a hundredth, never "-0". */
const n = (value: number) => String(Math.round(value * 100) / 100 || 0)

/** To a hundredth, as a length in pixels. */
const px = (value: number) => `${Math.round(value * 100) / 100 || 0}px`

/**
 * The changes that combine the picked layers beside the first of them, bottom to top, into one
 * drawing named `id`: or why they can't be. Locked layers stay out of it.
 */
export const combining = (
	layers: ReadonlyArray<Layer>,
	picked: ReadonlyArray<string>,
	spots: ReadonlyArray<Spot>,
	operation: Operation,
	id: string,
): Combining => {
	const first = layers.find((each) => each.id === picked[0])
	const beside = first === undefined ? [] : besideOf(layers, first)
	const members = beside.filter((each) => picked.includes(each.id) && !each.locked)
	const bottom = members[0]
	const top = members.at(-1)
	if (first === undefined || bottom === undefined || top === undefined || members.length < 2) {
		return { _tag: "Refused", why: "fewer" }
	}
	const shapes: Array<Shape> = []
	for (const layer of members) {
		const spot = spots.find((each) => each.layer === layer.id)
		if (spot === undefined) {
			return { _tag: "Refused", why: "unmeasured" }
		}
		const outline = outlineOf(layer, spot)
		if (typeof outline === "string") {
			return { _tag: "Refused", why: outline }
		}
		shapes.push(outline)
	}
	const rings = combined(shapes, operation)
	const look = lookFrom(bottom)
	const stroked = look.stroke !== "" && look.stroke !== "none"
	const pad = stroked
		? (Number.parseFloat(look.strokeWidth === "" ? "1" : look.strokeWidth) || 0) / 2
		: 0
	const bounds = boundsOf(rings)
	if (bounds === undefined || bounds.width <= 0 || bounds.height <= 0) {
		return { _tag: "Refused", why: "empty" }
	}
	const corner = { x: bounds.x - pad, y: bounds.y - pad }
	const width = bounds.width + 2 * pad
	const height = bounds.height + 2 * pad
	const attrs = [
		`fill="${escapeAttr(look.fill === "" ? "#000000" : look.fill)}"`,
		...(stroked ? [`stroke="${escapeAttr(look.stroke)}"`] : []),
		...(stroked && look.strokeWidth !== ""
			? [`stroke-width="${escapeAttr(look.strokeWidth)}"`]
			: []),
	].join(" ")
	const content =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(height)}" ${attrs}>` +
		`<path d="${pathOfRings(rings, corner)}"/></svg>`
	const above = beside[beside.findIndex((each) => each.id === top.id) + 1]
	const onPage = first.parent === null
	return {
		_tag: "Combined",
		changes: [
			{
				_tag: "AddLayer",
				layer: id,
				kind: "vector",
				home: onPage ? { page: first.page ?? "" } : { parent: first.parent ?? "" },
				place: placeBetween(top.place, above?.place ?? null),
				name: COMBINED_NAME[operation],
				content,
				styles: {
					...(onPage ? {} : { position: "absolute" }),
					left: px(corner.x),
					top: px(corner.y),
					width: px(width),
					height: px(height),
					"flex-shrink": "0",
				},
			},
			...members.map((layer): Change => ({
				_tag: "SetLayer",
				layer: layer.id,
				slot: "deleted",
				value: "1",
			})),
		],
	}
}
