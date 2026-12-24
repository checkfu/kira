import { motionsNamed } from "@kira/board/Motion"
import { BORDER_SIDES, borderProps } from "./InspectorBorder.ts"
import { linesOf } from "./Clamp.ts"
import { constraintOf, onlyCenters } from "./Constraints.ts"
import type { Axis } from "./Constraints.ts"
import { FILL_PROPS } from "./Fills.ts"
import { EMPTY_SIZE, inFlex, mainAxisOf } from "./FixedSize.ts"
import { isAbsolute } from "./Flow.ts"
import { axesOf, featuresOf } from "./Fonts.ts"
import type { Carried } from "./Fonts.ts"
import { sizingOf } from "./Layers.ts"
import type { Layer } from "./StageTypes.ts"

// Which of a layer's styles a control of the inspector shows, and when: a gap is shown while the
// frame stacks its layers, an offset while the layer is placed by one. What no control shows is
// listed under Other styles, so every style a layer was given is somewhere, and in one place; what
// the canvas sets by itself is in neither. A control added to the inspector adds its properties here.

const SIDES = ["top", "right", "bottom", "left"] as const

export const PADDING = SIDES.map((side) => `padding-${side}`)
export const RADIUS = ["top-left", "top-right", "bottom-right", "bottom-left"].map(
	(corner) => `border-${corner}-radius`,
)
export const OVERFLOW = ["overflow-x", "overflow-y"]
export const LIMIT_PROPS = ["min-width", "min-height", "max-width", "max-height"]
export const OUTLINE = ["outline-width", "outline-style", "outline-color", "outline-offset"]
export const TRANSITION = [
	"transition-property",
	"transition-duration",
	"transition-timing-function",
	"transition-delay",
]
export const ANIMATION = [
	"animation-name",
	"animation-duration",
	"animation-timing-function",
	"animation-delay",
	"animation-iteration-count",
	"animation-direction",
	"animation-fill-mode",
]
export const UNDERLINE = [
	"text-decoration-line",
	"text-decoration-style",
	"text-decoration-thickness",
	"text-decoration-color",
	"text-decoration-skip-ink",
	"text-underline-offset",
]
export const TEXT_STROKE = ["-webkit-text-stroke-width", "-webkit-text-stroke-color", "paint-order"]

export const isFlex = (layer: Layer): boolean =>
	layer.kind === "frame" &&
	(layer.styles["display"] === "flex" || layer.styles["display"] === "inline-flex")
export const isGrid = (layer: Layer): boolean =>
	layer.kind === "frame" &&
	(layer.styles["display"] === "grid" || layer.styles["display"] === "inline-grid")
const isFrame = (layer: Layer) => layer.kind === "frame"
const isText = (layer: Layer) => layer.kind === "text"
const isCut = (layer: Layer) => isText(layer) && linesOf(layer.styles) !== null

const keepsFar = (layer: Layer, axis: Axis) =>
	!["start", "center"].includes(constraintOf(layer.styles, axis))

const movedBy = (layer: Layer) =>
	["left", "top", "right", "bottom", "z-index"].some((prop) => (layer.styles[prop] ?? "") !== "")

interface Owner {
	readonly props: ReadonlyArray<string>
	/** when its control is shown; always, when not said */
	readonly when?: (
		layer: Layer,
		parent: Layer | undefined,
		/** the font its words are drawn in, when the design carries it */
		font: Carried | undefined,
	) => boolean
}

export const OWNERS: ReadonlyArray<Owner> = [
	{ props: TRANSITION },
	{
		props: ANIMATION,
		when: (layer) => motionsNamed(layer.styles["animation-name"]).length > 0,
	},
	{ props: ["width", "height", ...LIMIT_PROPS, "rotate", "align-self", "flex-grow"] },
	// the switch is for absolute or not. A frame is made relative for the layers placed in it, which
	// is the canvas's own doing; one moved by it, or placed another way, has it as a style of its own
	{
		props: ["position"],
		when: (layer) =>
			isAbsolute(layer.styles) ||
			layer.styles["position"] === "static" ||
			(layer.styles["position"] === "relative" && !movedBy(layer)),
	},
	// a size fixed in a flex frame keeps it from shrinking: the sizing says so
	{
		props: ["flex-shrink"],
		when: (layer, parent) =>
			inFlex(parent) &&
			layer.styles["flex-shrink"] === "0" &&
			sizingOf(layer, parent, mainAxisOf(parent)) === "fixed",
	},
	// the size an empty frame that fits has for now: the sizing's own
	{ props: Object.values(EMPTY_SIZE) },
	{ props: ["left", "top"], when: (layer) => isAbsolute(layer.styles) },
	// the far edge is shown while the layer keeps to it
	{ props: ["right"], when: (layer) => isAbsolute(layer.styles) && keepsFar(layer, "x") },
	{ props: ["bottom"], when: (layer) => isAbsolute(layer.styles) && keepsFar(layer, "y") },
	// half its own size back is how a layer is kept to the middle: the constraint says so
	{ props: ["translate"], when: (layer) => isAbsolute(layer.styles) && onlyCenters(layer.styles) },
	{
		props: ["grid-column-end", "grid-row-end"],
		when: (_, parent) => parent !== undefined && isGrid(parent),
	},
	{ props: ["display", ...PADDING], when: isFrame },
	{ props: ["flex-direction", "flex-wrap"], when: isFlex },
	{
		props: ["align-items", "justify-content", "row-gap", "column-gap"],
		when: (layer) => isFlex(layer) || isGrid(layer),
	},
	{ props: ["grid-template-columns", "grid-template-rows", "grid-auto-flow"], when: isGrid },
	{ props: OVERFLOW },
	{ props: ["display", "-webkit-line-clamp", "-webkit-box-orient"], when: isCut },
	{ props: RADIUS },
	{ props: ["opacity", "mix-blend-mode", "filter", "backdrop-filter", "box-shadow"] },
	{ props: FILL_PROPS },
	{ props: ["color", "text-shadow"], when: isText },
	// a text's fills cut to its letters; cut any other way it is a style of its own
	{
		props: ["background-clip"],
		when: (layer) => isText(layer) && layer.styles["background-clip"] === "text",
	},
	{ props: ["object-fit", "object-position"], when: (layer) => layer.kind === "image" },
	{
		props: [
			"font-family",
			"font-size",
			"font-weight",
			"font-style",
			"line-height",
			"letter-spacing",
			"text-align",
			"text-transform",
			"text-wrap",
		],
		when: isText,
	},
	{
		props: ["font-variation-settings"],
		when: (layer, _, font) => isText(layer) && axesOf(font).length > 0,
	},
	{
		props: ["font-feature-settings"],
		when: (layer, _, font) => isText(layer) && featuresOf(font).length > 0,
	},
	{ props: [...UNDERLINE, ...TEXT_STROKE, ...OUTLINE] },
	{
		props: BORDER_SIDES.flatMap((side) => [
			...borderProps(side, "width"),
			...borderProps(side, "style"),
			...borderProps(side, "color"),
		]),
	},
]

/** The styles a layer has that no control shows, by name. */
export const otherStyles = (
	layer: Layer,
	parent: Layer | undefined,
	font?: Carried,
): ReadonlyArray<readonly [prop: string, value: string]> => {
	const owned = new Set(
		OWNERS.flatMap(({ props, when }) =>
			when === undefined || when(layer, parent, font) ? props : [],
		),
	)
	return Object.entries(layer.styles)
		.filter(([prop, value]) => value !== "" && !owned.has(prop))
		.toSorted(([one], [other]) => (one < other ? -1 : 1))
}
