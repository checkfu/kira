import type { Holding } from "./Flow.ts"
import { isAbsolute } from "./Flow.ts"
import type { Layer } from "./StageTypes.ts"

// The space in a flex frame, to drag on the canvas: between its layers, and inside each edge. Where
// each is comes from where the stage drew the layers; what each is, from the frame's own styles.

type Styles = Layer["styles"]

export const SPACINGS = ["gap", "top", "right", "bottom", "left"] as const
export type Spacing = (typeof SPACINGS)[number]

/** A space of the frame, in its own pixels from its corner. */
export interface Zone {
	readonly spacing: Spacing
	readonly key: string
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
	/** the way it grows: a gap between side-by-side layers grows across */
	readonly across: boolean
}

const isColumn = (own: Styles) => (own["flex-direction"] ?? "row").startsWith("column")

const propOf = (own: Styles, spacing: Spacing): string =>
	spacing === "gap" ? (isColumn(own) ? "row-gap" : "column-gap") : `padding-${spacing}`

/** A space's value in pixels, 0 when it is not said; none for one said another way, such as 5%. */
export const spacingOf = (own: Styles, spacing: Spacing): number | null => {
	const said = own[propOf(own, spacing)] ?? ""
	if (said === "" || said === "0" || said === "normal") {
		return 0
	}
	const px = /^(\d+(?:\.\d+)?)px$/u.exec(said)
	return px === null ? null : Number(px[1])
}

/** The spaces of a flex frame that can be dragged. */
export const zonesOf = (
	frame: Layer,
	layers: ReadonlyArray<Layer>,
	held: Holding,
): ReadonlyArray<Zone> => {
	const own = frame.styles
	if (held.frame !== frame.id || !(own["display"] ?? "").endsWith("flex")) {
		return []
	}
	const column = isColumn(own)
	// what is measured is from inside the border
	const edge = {
		x: (held.width - held.inner.width) / 2,
		y: (held.height - held.inner.height) / 2,
	}
	const padding = (side: Exclude<Spacing, "gap">) => spacingOf(own, side) ?? 0
	const inner = {
		x: edge.x + padding("left"),
		y: edge.y + padding("top"),
		width: Math.max(0, held.inner.width - padding("left") - padding("right")),
		height: Math.max(0, held.inner.height - padding("top") - padding("bottom")),
	}
	const flow = held.spots
		.filter((spot) => {
			const layer = layers.find((each) => each.id === spot.layer)
			return layer !== undefined && !layer.hidden && !isAbsolute(layer.styles)
		})
		.toSorted((a, b) => (column ? a.top - b.top : a.left - b.left))
	// spread out, the space between them is what is left over, not the gap
	const spread = (own["justify-content"] ?? "").startsWith("space-")
	const gaps =
		spread || (own["flex-wrap"] ?? "nowrap") !== "nowrap"
			? []
			: flow.slice(1).flatMap((next, index): ReadonlyArray<Zone> => {
					const before = flow[index]
					if (before === undefined) {
						return []
					}
					const zone = { spacing: "gap" as const, key: `gap:${index}`, across: !column }
					return [
						column
							? {
									...zone,
									x: inner.x,
									y: edge.y + before.top + before.height,
									width: inner.width,
									height: Math.max(0, next.top - before.top - before.height),
								}
							: {
									...zone,
									x: edge.x + before.left + before.width,
									y: inner.y,
									width: Math.max(0, next.left - before.left - before.width),
									height: inner.height,
								},
					]
				})
	const right = edge.x + held.inner.width
	const bottom = edge.y + held.inner.height
	const sides: ReadonlyArray<Zone> = [
		{
			spacing: "top",
			key: "top",
			across: false,
			x: inner.x,
			y: edge.y,
			width: inner.width,
			height: padding("top"),
		},
		{
			spacing: "right",
			key: "right",
			across: true,
			x: right - padding("right"),
			y: inner.y,
			width: padding("right"),
			height: inner.height,
		},
		{
			spacing: "bottom",
			key: "bottom",
			across: false,
			x: inner.x,
			y: bottom - padding("bottom"),
			width: inner.width,
			height: padding("bottom"),
		},
		{
			spacing: "left",
			key: "left",
			across: true,
			x: edge.x,
			y: inner.y,
			width: padding("left"),
			height: inner.height,
		},
	]
	return [...gaps, ...sides].filter((zone) => spacingOf(own, zone.spacing) !== null)
}

const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" } as const

/** The spaces a drag sets: the one pressed, with alt the opposite one too, with shift all four. */
const setBy = (
	spacing: Spacing,
	keys: { readonly alt: boolean; readonly shift: boolean },
): ReadonlyArray<Spacing> =>
	spacing === "gap"
		? ["gap"]
		: keys.shift
			? ["top", "right", "bottom", "left"]
			: keys.alt
				? [spacing, OPPOSITE[spacing]]
				: [spacing]

/** How far a pull grows a space: a gap along the frame, a padding in from its edge. */
const growth = (own: Styles, spacing: Spacing, dx: number, dy: number): number => {
	switch (spacing) {
		case "gap":
			return isColumn(own) ? dy : dx
		case "top":
			return dy
		case "bottom":
			return -dy
		case "left":
			return dx
		case "right":
			return -dx
	}
}

/** How near another space's value a pull is drawn to it, in the stage's pixels. */
const REACH = 2

/** A space as it was pulled to, and the styles that make it so. */
interface Spaced {
	readonly value: number
	readonly styles: Styles
}

/**
 * What a frame's styles are with a space pulled so far, in the frame's own pixels: whole, never
 * under nothing, and the same as another of its spaces when it comes near.
 */
export const spacedTo = (
	own: Styles,
	spacing: Spacing,
	pull: {
		readonly dx: number
		readonly dy: number
		readonly alt: boolean
		readonly shift: boolean
		readonly zoom: number
	},
): Spaced => {
	const going = setBy(spacing, pull)
	const raw = (spacingOf(own, spacing) ?? 0) + growth(own, spacing, pull.dx, pull.dy)
	const near = SPACINGS.flatMap((each) => {
		const value = going.includes(each) ? null : spacingOf(own, each)
		return value !== null && value > 0 && Math.abs(value - raw) * pull.zoom <= REACH ? [value] : []
	}).toSorted((a, b) => Math.abs(a - raw) - Math.abs(b - raw))[0]
	const value = near ?? Math.max(0, Math.round(raw))
	return {
		value,
		styles: Object.fromEntries(
			going.flatMap((each) =>
				// the frame has one row or column, so one gap: the panel then says one number
				(each === "gap" ? ["row-gap", "column-gap"] : [propOf(own, each)]).map(
					(prop) => [prop, `${value}px`] as const,
				),
			),
		),
	}
}
