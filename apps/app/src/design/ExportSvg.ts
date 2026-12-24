import type { Rect } from "./Look.ts"
import { partsOf, readGradient } from "./Gradient.ts"
import type { GradientShape, GradientStop } from "./Gradient.ts"
import { toHex6 } from "../ui/uicontext/components/canvas/Color.ts"
import { channelsIn, parseColor } from "../ui/uicontext/components/canvas/CssColor.ts"

/**
 * Any layer as an SVG of its own shapes and words, for apps that can't read HTML in one. It is
 * written from the layer as a browser laid it out (SvgRead.ts): this file reads no page. What an SVG
 * has no way to say is a picture in it, of that layer only, and is named (`standIns`, `notesOf`).
 */

/** A layer's styles as computed, by name. */
export type Computed = Readonly<Record<string, string>>

export interface Size {
	readonly width: number
	readonly height: number
}

/** A run of words on one line, drawn one way. */
export interface Piece {
	readonly text: string
	/** its left and right edges */
	readonly from: number
	readonly to: number
	readonly baseline: number
	/** whether it is written from the right */
	readonly fromRight: boolean
	/** the lines through or under it, as CSS names them; empty for none */
	readonly lines: string
	readonly styles: Computed
}

type Holds =
	| { readonly _tag: "Layers"; readonly layers: ReadonlyArray<Laid> }
	| {
			readonly _tag: "Words"
			readonly pieces: ReadonlyArray<Piece>
			/** the browser wrote dots where they no longer fit */
			readonly cut: boolean
	  }
	| { readonly _tag: "Picture"; readonly src: string }
	| { readonly _tag: "Drawing"; readonly markup: string }
	| { readonly _tag: "Shader" }
	| { readonly _tag: "Control" }

/** A layer as a browser laid it out, before it is turned, from the corner of the one exported. */
export interface Laid {
	readonly id: string
	readonly name: string
	readonly box: Rect
	/** how it is turned, scaled or moved from that box, as an SVG transform; undefined for not at all */
	readonly turn: string | undefined
	readonly styles: Computed
	/** what is in it, in the order it is painted */
	readonly holds: Holds
}

/** What is exported: the layer, how what holds it is turned, and the part of the plane it covers. */
export interface Exported {
	readonly layer: Laid
	readonly around: ReadonlyArray<string>
	readonly cut: Rect
	/** the size of each picture drawn, by its address */
	readonly sizes: ReadonlyMap<string, Size>
}

/** The styles a layer is written from. */
export const BOX_STYLES = [
	"background-color",
	"background-image",
	"background-size",
	"background-position",
	"background-repeat",
	"background-origin",
	"background-clip",
	"background-blend-mode",
	...["top", "right", "bottom", "left"].flatMap((side) => [
		`border-${side}-width`,
		`border-${side}-style`,
		`border-${side}-color`,
		`padding-${side}`,
	]),
	"border-top-left-radius",
	"border-top-right-radius",
	"border-bottom-right-radius",
	"border-bottom-left-radius",
	"border-image-source",
	"outline-width",
	"outline-style",
	"outline-color",
	"outline-offset",
	"box-shadow",
	"text-shadow",
	"opacity",
	"overflow-x",
	"filter",
	"backdrop-filter",
	"mix-blend-mode",
	"mask-image",
	"clip-path",
	"transform-style",
	"perspective",
	"writing-mode",
	"object-fit",
	"object-position",
] as const

/** The styles a run of words is written from. */
export const TYPE_STYLES = [
	"font-family",
	"font-size",
	"font-weight",
	"font-style",
	"font-stretch",
	"font-variation-settings",
	"font-feature-settings",
	"font-variant-caps",
	"font-variant-numeric",
	"font-variant-ligatures",
	"font-kerning",
	"letter-spacing",
	"word-spacing",
	"-webkit-text-fill-color",
	"-webkit-text-stroke-width",
	"-webkit-text-stroke-color",
	"paint-order",
] as const

const SIDES = ["top", "right", "bottom", "left"] as const

// ---- Tags ------------------------------------------------------------------------------------

interface Tag {
	readonly name: string
	readonly attrs: Readonly<Record<string, string | number | undefined>>
	/** what is in it: tags, or markup written already */
	readonly inside: ReadonlyArray<Tag | string>
}

const tag = (
	name: string,
	attrs: Tag["attrs"] = {},
	...inside: ReadonlyArray<Tag | string>
): Tag => ({ name, attrs, inside })

/** To a thousandth of a pixel, without a minus on nothing. */
const n = (value: number) => Math.round(value * 1000) / 1000 || 0

const escaped = (words: string) =>
	words
		.replaceAll(/[\p{Cc}--[\t\n\r]]/gv, "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")

const written = ({ name, attrs, inside }: Tag): string => {
	const said = Object.entries(attrs)
		.map(([key, value]) =>
			value === undefined
				? ""
				: ` ${key}="${typeof value === "number" ? n(value) : escaped(value).replaceAll('"', "&quot;")}"`,
		)
		.join("")
	return inside.length === 0
		? `<${name}${said}/>`
		: `<${name}${said}>${inside.map((each) => (typeof each === "string" ? each : written(each))).join("")}</${name}>`
}

// ---- Reading computed styles -----------------------------------------------------------------

const px = (value: string | undefined): number => {
	const read = Number.parseFloat(value ?? "")
	return Number.isFinite(read) ? read : 0
}

const said = (styles: Computed, prop: string, none = "none"): string | undefined => {
	const value = styles[prop]
	return value === undefined || value === "" || value === none ? undefined : value
}

interface Paint {
	readonly color: string
	readonly alpha: number
}

/** A color as an SVG paints it; undefined for one that paints nothing. */
const paintOf = (css: string | undefined): Paint | undefined => {
	const color = parseColor(css ?? "")
	if (color === null || color.alpha === 0) {
		return undefined
	}
	const [r, g, b] = channelsIn(color, "hex")
	return { color: toHex6({ r, g, b, a: 1 }), alpha: color.alpha }
}

const filledWith = ({ color, alpha }: Paint) => ({
	fill: color,
	"fill-opacity": alpha < 1 ? alpha : undefined,
})

/** A length of a side, in pixels; undefined for one that is worked out some other way. */
const lengthOf = (value: string, whole: number): number | undefined => {
	const read = /^(-?\d*\.?\d+(?:e-?\d+)?)(px|%)$/u.exec(value)
	return read === null ? undefined : read[2] === "%" ? (Number(read[1]) / 100) * whole : px(read[1])
}

/** The words of a value, but not those inside parentheses. */
const wordsOf = (value: string): ReadonlyArray<string> =>
	value.match(/[^\s(]*\((?:[^()]|\([^()]*\))*\)|[^\s]+/gu) ?? []

interface Shadow {
	readonly paint: Paint | undefined
	readonly x: number
	readonly y: number
	readonly blur: number
	readonly spread: number
	readonly inset: boolean
}

const shadowOf = (value: string): Shadow => {
	const words = wordsOf(value)
	const lengths = words.filter((each) => /^-?[\d.]/u.test(each)).map(px)
	const color = words.find((each) => !/^-?[\d.]/u.test(each) && each !== "inset")
	const [x = 0, y = 0, blur = 0, spread = 0] = lengths
	return { paint: paintOf(color), x, y, blur, spread, inset: words.includes("inset") }
}

const shadowsOf = (styles: Computed, prop: string): ReadonlyArray<Shadow> => {
	const value = said(styles, prop)
	return value === undefined
		? []
		: partsOf(value)
				.map(shadowOf)
				.filter((each) => each.paint !== undefined)
}

/** What a filter does, step by step; undefined when a step is one an SVG says otherwise. */
const filterOf = (
	styles: Computed,
): ReadonlyArray<{ readonly blur: number } | { readonly shadow: Shadow }> | undefined => {
	const steps = wordsOf(said(styles, "filter") ?? "").map((each) => {
		const blur = /^blur\((.*)\)$/u.exec(each)
		const shadow = /^drop-shadow\((.*)\)$/su.exec(each)
		return blur !== null
			? { blur: px(blur[1]) }
			: shadow !== null
				? { shadow: shadowOf(shadow[1] ?? "") }
				: undefined
	})
	const known = steps.flatMap((each) => (each === undefined ? [] : [each]))
	return known.length === steps.length ? known : undefined
}

// ---- Boxes -----------------------------------------------------------------------------------

type Four = readonly [number, number, number, number]
interface Corner {
	readonly x: number
	readonly y: number
}
type Corners = readonly [Corner, Corner, Corner, Corner]

const bordersOf = (styles: Computed): Four => [
	px(styles["border-top-width"]),
	px(styles["border-right-width"]),
	px(styles["border-bottom-width"]),
	px(styles["border-left-width"]),
]

const paddingOf = (styles: Computed): Four => [
	px(styles["padding-top"]),
	px(styles["padding-right"]),
	px(styles["padding-bottom"]),
	px(styles["padding-left"]),
]

const added = (one: Four, other: Four): Four => [
	one[0] + other[0],
	one[1] + other[1],
	one[2] + other[2],
	one[3] + other[3],
]

/** A box with so much taken off each side: less than nothing makes it larger. */
const inset = (box: Rect, [top, right, bottom, left]: Four): Rect => ({
	x: box.x + left,
	y: box.y + top,
	width: Math.max(0, box.width - left - right),
	height: Math.max(0, box.height - top - bottom),
})

const cornersOf = (styles: Computed, box: Size): Corners => {
	const corner = (name: string): Corner => {
		const [across = "0px", down = across] = (styles[`border-${name}-radius`] ?? "").split(" ")
		return { x: lengthOf(across, box.width) ?? 0, y: lengthOf(down, box.height) ?? 0 }
	}
	const [tl, tr, br, bl] = [
		corner("top-left"),
		corner("top-right"),
		corner("bottom-right"),
		corner("bottom-left"),
	]
	// corners that would meet are all made smaller alike
	const fits = Math.min(
		1,
		box.width / Math.max(1e-6, tl.x + tr.x, bl.x + br.x),
		box.height / Math.max(1e-6, tl.y + bl.y, tr.y + br.y),
	)
	const fit = ({ x, y }: Corner) => ({ x: x * fits, y: y * fits })
	return [fit(tl), fit(tr), fit(br), fit(bl)]
}

/** A corner brought in: a square one stays square as a shadow grows past it. */
const less = (corner: Corner, x: number, y: number): Corner =>
	corner.x === 0 || corner.y === 0
		? { x: 0, y: 0 }
		: { x: Math.max(0, corner.x - x), y: Math.max(0, corner.y - y) }

const insetCorners = ([tl, tr, br, bl]: Corners, [top, right, bottom, left]: Four): Corners => {
	return [
		less(tl, left, top),
		less(tr, right, top),
		less(br, right, bottom),
		less(bl, left, bottom),
	]
}

const isRound = (corners: Corners) => corners.some(({ x, y }) => x > 0 && y > 0)

const pathOf = (box: Rect, [tl, tr, br, bl]: Corners): string => {
	const [right, bottom] = [box.x + box.width, box.y + box.height]
	const turn = (corner: Corner, x: number, y: number) =>
		corner.x > 0 && corner.y > 0 ? `A${n(corner.x)} ${n(corner.y)} 0 0 1 ${n(x)} ${n(y)}` : ""
	return [
		`M${n(box.x + tl.x)} ${n(box.y)}`,
		`H${n(right - tr.x)}`,
		turn(tr, right, box.y + tr.y),
		`V${n(bottom - br.y)}`,
		turn(br, right - br.x, bottom),
		`H${n(box.x + bl.x)}`,
		turn(bl, box.x, bottom - bl.y),
		`V${n(box.y + tl.y)}`,
		turn(tl, box.x + tl.x, box.y),
		"Z",
	].join("")
}

/** A box as a shape: a rect while its corners are alike. */
const shape = (box: Rect, corners: Corners, attrs: Tag["attrs"]): Tag => {
	const [first] = corners
	const alike = corners.every(
		(each) => Math.abs(each.x - first.x) < 0.01 && Math.abs(each.y - first.y) < 0.01,
	)
	const round = alike && isRound(corners)
	return alike
		? tag("rect", {
				x: box.x,
				y: box.y,
				width: box.width,
				height: box.height,
				rx: round ? first.x : undefined,
				ry: round && Math.abs(first.x - first.y) >= 0.01 ? first.y : undefined,
				...attrs,
			})
		: tag("path", { d: pathOf(box, corners), ...attrs })
}

// ---- Backgrounds -----------------------------------------------------------------------------

/** One layer of a background. */
type Backing =
	| {
			readonly _tag: "Gradient"
			readonly shape: GradientShape
			readonly stops: ReadonlyArray<GradientStop>
	  }
	| {
			readonly _tag: "Tile"
			readonly src: string
			readonly at: Rect
			readonly across: boolean
			readonly down: boolean
	  }

/** The size a picture takes of a box, by the words CSS has for it. */
const fittedTo = (fit: string, size: Size, box: Size): Size | undefined => {
	const [across, down] = [box.width / size.width, box.height / size.height]
	const times = (by: number) => ({ width: size.width * by, height: size.height * by })
	switch (fit) {
		case "cover":
			return times(Math.max(across, down))
		case "contain":
			return times(Math.min(across, down))
		case "none":
		case "auto":
		case "auto auto":
			return size
		case "scale-down":
			return times(Math.min(1, across, down))
		case "fill":
			return box
		default: {
			const [first = "", second = "auto"] = fit.split(" ")
			const width = first === "auto" ? undefined : lengthOf(first, box.width)
			const height = second === "auto" ? undefined : lengthOf(second, box.height)
			if (
				(first !== "auto" && width === undefined) ||
				(second !== "auto" && height === undefined) ||
				width === 0 ||
				height === 0
			) {
				return undefined
			}
			return {
				width: width ?? ((height ?? 0) * size.width) / size.height,
				height: height ?? ((width ?? 0) * size.height) / size.width,
			}
		}
	}
}

/** Where a picture of this size sits in a box; undefined for a place worked out some other way. */
const placedIn = (at: string, size: Size, box: Rect): Rect | undefined => {
	const [across = "", down = ""] = at.split(" ")
	const x = lengthOf(across, box.width - size.width)
	const y = lengthOf(down, box.height - size.height)
	return x === undefined || y === undefined ? undefined : { ...size, x: box.x + x, y: box.y + y }
}

const HELD_URL = /^url\("(data:[^"]*)"\)$/u
const REPEATS = new Map([
	["repeat", [true, true]],
	["repeat-x", [true, false]],
	["repeat-y", [false, true]],
	["no-repeat", [false, false]],
])

/**
 * A layer's background from the bottom up; undefined when an SVG can't say some of it. A picture
 * that was not read is not there, as in every other file.
 */
const backingsOf = (
	{ styles, box }: Laid,
	sizes: Exported["sizes"],
): ReadonlyArray<Backing> | undefined => {
	const images = partsOf(said(styles, "background-image") ?? "none")
	const nth = (prop: string, index: number, none: string) => {
		const listed = partsOf(said(styles, prop, "") ?? none)
		return listed[index % listed.length] ?? none
	}
	const edges = bordersOf(styles)
	const areas = new Map([
		["border-box", box],
		["padding-box", inset(box, edges)],
		["content-box", inset(box, added(edges, paddingOf(styles)))],
	])
	const read = images.map((image, index): Backing | "none" | undefined => {
		const area = areas.get(nth("background-origin", index, "padding-box"))
		const size = nth("background-size", index, "auto")
		if (image === "none" || (image.startsWith("url(") && !HELD_URL.test(image))) {
			return "none"
		}
		const url = HELD_URL.exec(image)
		if (url === null) {
			const gradient = readGradient(image)
			const whole = size.startsWith("auto") || size === "100% 100%"
			return gradient === undefined ||
				gradient.shape._tag === "Conic" ||
				gradient.space !== null ||
				!whole
				? undefined
				: { _tag: "Gradient", shape: gradient.shape, stops: gradient.stops }
		}
		const src = url[1] ?? ""
		const own = sizes.get(src)
		if (own === undefined || area === undefined) {
			return "none"
		}
		const drawn = fittedTo(size, own, area)
		const at =
			drawn === undefined
				? undefined
				: placedIn(nth("background-position", index, "0% 0%"), drawn, area)
		const repeat = REPEATS.get(nth("background-repeat", index, "repeat"))
		return at === undefined || repeat === undefined
			? undefined
			: { _tag: "Tile", src, at, across: repeat[0] === true, down: repeat[1] === true }
	})
	return read.includes(undefined)
		? undefined
		: read.flatMap((each) => (each === "none" || each === undefined ? [] : [each])).toReversed()
}

/** Whether a layer's background is seen only through its words. */
const isInWords = ({ styles }: Laid) => styles["background-clip"] === "text"

// ---- What an SVG has no way to say -----------------------------------------------------------

const BORDER_LINES = new Set(["none", "hidden", "solid"])

/** The dashes of a border that is one line all around: an SVG's fall a little apart from CSS's. */
const dashesOf = (styles: Computed): string | undefined => {
	const [first] = bordersOf(styles)
	const alike = SIDES.every(
		(side) =>
			px(styles[`border-${side}-width`]) === first &&
			styles[`border-${side}-style`] === styles["border-top-style"] &&
			styles[`border-${side}-color`] === styles["border-top-color"],
	)
	if (!alike || first === 0) {
		return undefined
	}
	switch (styles["border-top-style"]) {
		case "dashed":
			return first < 3 ? `${n(first * 3)} ${n(first * 3)}` : `${n(first * 2)} ${n(first * 2)}`
		case "dotted":
			return first < 3 ? `${n(first)} ${n(first)}` : `0 ${n(first * 2)}`
		default:
			return undefined
	}
}

/**
 * What of a layer is a picture in the SVG: all of it with what is in it, only its own box behind what
 * is in it, or nothing.
 */
const standInOf = (layer: Laid, sizes: Exported["sizes"]): "whole" | "box" | undefined => {
	const { styles, holds } = layer
	if (
		holds._tag === "Control" ||
		(holds._tag === "Words" && holds.cut) ||
		said(styles, "mask-image") !== undefined ||
		said(styles, "clip-path") !== undefined ||
		said(styles, "perspective") !== undefined ||
		said(styles, "transform-style", "flat") !== undefined ||
		said(styles, "writing-mode", "horizontal-tb") !== undefined ||
		filterOf(styles) === undefined
	) {
		return "whole"
	}
	const backings = backingsOf(layer, sizes)
	const plain =
		backings !== undefined &&
		(!isInWords(layer) || (backings.length === 1 && backings[0]?._tag === "Gradient")) &&
		["border-box", "text"].includes(said(styles, "background-clip", "") ?? "border-box") &&
		partsOf(styles["background-blend-mode"] ?? "normal").every((each) => each === "normal") &&
		said(styles, "border-image-source") === undefined &&
		(dashesOf(styles) !== undefined ||
			SIDES.every(
				(side) =>
					px(styles[`border-${side}-width`]) === 0 ||
					BORDER_LINES.has(styles[`border-${side}-style`] ?? "solid"),
			))
	return plain ? undefined : holds._tag === "Layers" ? "box" : "whole"
}

const reach = ({ x, y, blur, spread }: Shadow) =>
	Math.max(Math.abs(x), Math.abs(y)) + 1.5 * blur + Math.max(0, spread)

/** How far outside its box a layer's shadows and blurs are seen. */
const spillOf = ({ styles }: Laid): number => {
	const steps = (filterOf(styles) ?? []).map((each) =>
		"blur" in each ? each.blur * 3 : reach({ ...each.shadow, blur: each.shadow.blur * 2 }),
	)
	return Math.ceil(
		Math.max(0, ...shadowsOf(styles, "box-shadow").map(reach)) +
			Math.max(0, ...shadowsOf(styles, "text-shadow").map(reach)) +
			steps.reduce((all, each) => all + each, 0) +
			Math.max(0, px(styles["outline-width"]) + px(styles["outline-offset"])),
	)
}

/** A layer that is a picture in the SVG, and the box of that picture. */
export interface StandIn {
	readonly id: string
	/** all of the layer, or its own box without what is in it */
	readonly of: "whole" | "box"
	/** how far past the layer's box its picture goes, on every side */
	readonly past: number
}

const within = (layer: Laid): ReadonlyArray<Laid> => [
	layer,
	...(layer.holds._tag === "Layers" ? layer.holds.layers.flatMap(within) : []),
]

/** The pictures to take before the SVG is written. */
export const standIns = ({ layer, sizes }: Pick<Exported, "layer" | "sizes">) => {
	const from = (at: Laid): ReadonlyArray<StandIn> => {
		const of = standInOf(at, sizes)
		return [
			...(of === undefined ? [] : [{ id: at.id, of, past: spillOf(at) }]),
			...(of !== "whole" && at.holds._tag === "Layers" ? at.holds.layers.flatMap(from) : []),
		]
	}
	return from(layer)
}

/** What a person is told of an SVG: the layers that aren't all in it as shapes and words, by name. */
export interface SvgNotes {
	/** those that are a picture */
	readonly pictures: ReadonlyArray<string>
	/** those that blur or mix with what is behind them, which most apps leave out */
	readonly behind: ReadonlyArray<string>
}

export const notesOf = (exported: Pick<Exported, "layer" | "sizes">): SvgNotes => {
	const stood = new Set(standIns(exported).map(({ id }) => id))
	const all = within(exported.layer)
	const named = (which: (layer: Laid) => boolean) => [
		...new Set(all.filter(which).map(({ name }) => name)),
	]
	return {
		pictures: named(({ id, holds }) => stood.has(id) || holds._tag === "Shader"),
		behind: named(
			({ styles }) =>
				said(styles, "backdrop-filter") !== undefined ||
				said(styles, "mix-blend-mode", "normal") !== undefined,
		),
	}
}

// ---- Writing ---------------------------------------------------------------------------------

/** What is defined once and used by name, as the SVG is written. */
interface Sheet {
	readonly define: (made: (id: string) => Tag) => string
}

const sheetOf = () => {
	const defs: Array<Tag> = []
	return {
		defs,
		define: (made: (id: string) => Tag) => {
			const id = `kira-${defs.length + 1}`
			defs.push(made(id))
			return `url(#${id})`
		},
	}
}

/**
 * Stops as an SVG has them: a CSS gradient fades to nothing without passing through black, so a stop
 * that is nothing has the color of the one it fades from, and of the one it fades to.
 */
const stopTags = (stops: ReadonlyArray<GradientStop>, from: number, to: number) => {
	const read = stops.map((stop, index) => ({
		at: Math.max(...stops.slice(0, index + 1).map((each) => each.at)),
		paint: paintOf(stop.color),
	}))
	const tagAt = (at: number, { color, alpha }: Paint) =>
		tag("stop", {
			offset: (at - from) / (to - from),
			"stop-color": color,
			"stop-opacity": alpha < 1 ? alpha : undefined,
		})
	return read.flatMap(({ at, paint }, index) => {
		if (paint !== undefined) {
			return [tagAt(at, paint)]
		}
		const beside = [read[index - 1]?.paint, read[index + 1]?.paint].flatMap((each) =>
			each === undefined ? [] : [each.color],
		)
		return (beside.length === 0 ? ["#000000"] : [...new Set(beside)]).map((color) =>
			tagAt(at, { color, alpha: 0 }),
		)
	})
}

const reachOf = (
	how: Extract<GradientShape, { _tag: "Circle" }>["reach"],
	x: number,
	y: number,
	box: Size,
): number => {
	if (typeof how === "number") {
		return how
	}
	const across = [Math.abs(x), Math.abs(box.width - x)] as const
	const down = [Math.abs(y), Math.abs(box.height - y)] as const
	switch (how) {
		case "closest-side":
			return Math.min(...across, ...down)
		case "farthest-side":
			return Math.max(...across, ...down)
		case "closest-corner":
			return Math.hypot(Math.min(...across), Math.min(...down))
		case "farthest-corner":
			return Math.hypot(Math.max(...across), Math.max(...down))
	}
}

const gradientTag = (
	{ shape: how, stops }: Extract<Backing, { _tag: "Gradient" }>,
	box: Rect,
	id: string,
): Tag => {
	const from = Math.min(0, stops[0]?.at ?? 0)
	const to = Math.max(100, ...stops.map((each) => each.at))
	const units = { id, gradientUnits: "userSpaceOnUse" }
	if (how._tag === "Linear") {
		const angle = (how.angle * Math.PI) / 180
		const [x, y] = [Math.sin(angle), -Math.cos(angle)]
		const long = Math.abs(box.width * x) + Math.abs(box.height * y)
		const at = (percent: number) => (percent / 100 - 0.5) * long
		const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2]
		return tag(
			"linearGradient",
			{
				...units,
				x1: cx + x * at(from),
				y1: cy + y * at(from),
				x2: cx + x * at(to),
				y2: cy + y * at(to),
			},
			...stopTags(stops, from, to),
		)
	}
	const [x, y] = [(how.center.x / 100) * box.width, (how.center.y / 100) * box.height]
	const [rx, ry] =
		how._tag === "Radial"
			? [(how.radius.x / 100) * box.width, (how.radius.y / 100) * box.height]
			: how._tag === "Circle"
				? [reachOf(how.reach, x, y, box), reachOf(how.reach, x, y, box)]
				: [0, 0]
	const r = Math.max(rx, 0.001) * (to / 100)
	return tag(
		"radialGradient",
		{
			...units,
			cx: 0,
			cy: 0,
			r,
			gradientTransform: `translate(${n(box.x + x)} ${n(box.y + y)}) scale(1 ${n(Math.max(ry, 0.001) / Math.max(rx, 0.001))})`,
		},
		...stopTags(stops, 0, to),
	)
}

/** Room around a box that a filter draws in. */
const roomFor = (box: Rect, past: number) => {
	const room = inset(box, [-past, -past, -past, -past])
	return {
		filterUnits: "userSpaceOnUse",
		x: Math.floor(room.x),
		y: Math.floor(room.y),
		width: Math.ceil(room.width) + 1,
		height: Math.ceil(room.height) + 1,
		"color-interpolation-filters": "sRGB",
	}
}

const blurred = (sheet: Sheet, box: Rect, blur: number) =>
	blur === 0
		? undefined
		: sheet.define((id) =>
				tag(
					"filter",
					{ id, ...roomFor(box, blur * 1.5 + 1) },
					tag("feGaussianBlur", { stdDeviation: blur / 2 }),
				),
			)

const clipTo = (sheet: Sheet, box: Rect, corners: Corners) =>
	sheet.define((id) => tag("clipPath", { id }, shape(box, corners, {})))

/** A box's outer shape with the inner one cut out of it. */
const ring = (outer: string, inner: string, attrs: Tag["attrs"]) =>
	tag("path", { d: `${outer}${inner}`, "fill-rule": "evenodd", ...attrs })

const evenly = (by: number): Four => [by, by, by, by]
const SQUARE: Corners = [
	{ x: 0, y: 0 },
	{ x: 0, y: 0 },
	{ x: 0, y: 0 },
	{ x: 0, y: 0 },
]

/** The shadows a box throws: none is seen through it. */
const outerShadows = (sheet: Sheet, box: Rect, corners: Corners, styles: Computed) =>
	shadowsOf(styles, "box-shadow")
		.filter((each) => !each.inset)
		.toReversed()
		.flatMap(({ paint, x, y, blur, spread }) => {
			if (paint === undefined) {
				return []
			}
			const grown = inset({ ...box, x: box.x + x, y: box.y + y }, evenly(-spread))
			const far = Math.abs(x) + Math.abs(y) + Math.abs(spread) + blur * 2 + 1
			const outside = sheet.define((id) =>
				tag(
					"clipPath",
					{ id },
					tag("path", {
						d: `${pathOf(inset(box, evenly(-far)), SQUARE)}${pathOf(box, corners)}`,
						"clip-rule": "evenodd",
					}),
				),
			)
			return [
				tag(
					"g",
					{ "clip-path": outside },
					shape(grown, insetCorners(corners, evenly(-spread)), {
						...filledWith(paint),
						filter: blurred(sheet, grown, blur),
					}),
				),
			]
		})

const innerShadows = (sheet: Sheet, box: Rect, corners: Corners, styles: Computed) =>
	shadowsOf(styles, "box-shadow")
		.filter((each) => each.inset)
		.toReversed()
		.flatMap(({ paint, x, y, blur, spread }) => {
			if (paint === undefined) {
				return []
			}
			const hole = inset({ ...box, x: box.x + x, y: box.y + y }, evenly(spread))
			const far = Math.abs(x) + Math.abs(y) + Math.abs(spread) + blur * 2 + 1
			const outer = inset(box, evenly(-far))
			return [
				tag(
					"g",
					{ "clip-path": clipTo(sheet, box, corners) },
					ring(pathOf(outer, SQUARE), pathOf(hole, insetCorners(corners, evenly(spread))), {
						...filledWith(paint),
						filter: blurred(sheet, outer, blur),
					}),
				),
			]
		})

const picture = (src: string, at: Rect, attrs: Tag["attrs"] = {}) =>
	tag("image", {
		x: at.x,
		y: at.y,
		width: at.width,
		height: at.height,
		preserveAspectRatio: "none",
		href: src,
		...attrs,
	})

const covers = (at: Rect, box: Rect) =>
	at.x <= box.x + 0.01 &&
	at.y <= box.y + 0.01 &&
	at.x + at.width >= box.x + box.width - 0.01 &&
	at.y + at.height >= box.y + box.height - 0.01

const isInside = (at: Rect, box: Rect) => covers(box, at)

const backed = (
	sheet: Sheet,
	backing: Backing,
	layer: Laid,
	corners: Corners,
): ReadonlyArray<Tag> => {
	const { box, styles } = layer
	if (backing._tag === "Gradient") {
		const area = inset(box, bordersOf(styles))
		return [shape(box, corners, { fill: sheet.define((id) => gradientTag(backing, area, id)) })]
	}
	const { src, at, across, down } = backing
	const once =
		(!across || (at.x <= box.x && at.x + at.width >= box.x + box.width)) &&
		(!down || (at.y <= box.y && at.y + at.height >= box.y + box.height))
	if (once) {
		const cut = isRound(corners) || !isInside(at, box)
		return [picture(src, at, { "clip-path": cut ? clipTo(sheet, box, corners) : undefined })]
	}
	const fill = sheet.define((id) =>
		tag(
			"pattern",
			{
				id,
				patternUnits: "userSpaceOnUse",
				x: at.x,
				y: at.y,
				width: at.width,
				height: at.height,
			},
			picture(src, { ...at, x: 0, y: 0 }),
		),
	)
	// one way only: a strip of the box
	const strip = {
		x: across ? box.x : Math.max(box.x, at.x),
		y: down ? box.y : Math.max(box.y, at.y),
		right: across ? box.x + box.width : Math.min(box.x + box.width, at.x + at.width),
		bottom: down ? box.y + box.height : Math.min(box.y + box.height, at.y + at.height),
	}
	const seen = {
		x: strip.x,
		y: strip.y,
		width: Math.max(0, strip.right - strip.x),
		height: Math.max(0, strip.bottom - strip.y),
	}
	return across && down
		? [shape(box, corners, { fill })]
		: [
				shape(seen, SQUARE, {
					fill,
					"clip-path": isRound(corners) ? clipTo(sheet, box, corners) : undefined,
				}),
			]
}

/**
 * How many times the way from an outer corner to the inner one it is to the inner one's round, for
 * borders this wide across and along.
 */
const past = (across: number, along: number, round: Corner): number => {
	if (round.x === 0 || round.y === 0 || (across === 0 && along === 0)) {
		return 1
	}
	const [u, v] = [across / round.x, along / round.y]
	return 1 + (u + v - Math.sqrt(2 * u * v)) / (u * u + v * v)
}

/** The four borders of a box where they are not one line all around. */
const borderTags = (
	sheet: Sheet,
	box: Rect,
	corners: Corners,
	edges: Four,
	paints: ReadonlyArray<Paint | undefined>,
): ReadonlyArray<Tag> => {
	const outer = pathOf(box, corners)
	const hole = inset(box, edges)
	const rounds = insetCorners(corners, edges)
	const inner = pathOf(hole, rounds)
	const drawn = SIDES.flatMap((side, index) => {
		const paint = paints[index]
		return (edges[index] ?? 0) > 0 && paint !== undefined ? [{ side, index, paint }] : []
	})
	const [first] = drawn
	if (first === undefined) {
		return []
	}
	const alike = drawn.every(
		({ paint }) => paint.color === first.paint.color && paint.alpha === first.paint.alpha,
	)
	const all = drawn.length === edges.filter((each) => each > 0).length
	if (alike && all) {
		return [ring(outer, inner, filledWith(first.paint))]
	}
	// each side is cut from the ring where it meets the next: along the line from the outer corner
	// through the inner one, as far as the round there
	const [x, y, right, bottom] = [box.x, box.y, box.x + box.width, box.y + box.height]
	const [up, east, down, west] = edges
	const [tl, tr, br, bl] = [
		past(west, up, rounds[0]),
		past(east, up, rounds[1]),
		past(east, down, rounds[2]),
		past(west, down, rounds[3]),
	]
	const cuts = [
		[x, y, right, y, right - east * tr, y + up * tr, x + west * tl, y + up * tl],
		[
			right,
			y,
			right,
			bottom,
			right - east * br,
			bottom - down * br,
			right - east * tr,
			y + up * tr,
		],
		[
			right,
			bottom,
			x,
			bottom,
			x + west * bl,
			bottom - down * bl,
			right - east * br,
			bottom - down * br,
		],
		[x, bottom, x, y, x + west * tl, y + up * tl, x + west * bl, bottom - down * bl],
	]
	return drawn.map(({ index, paint }) =>
		ring(outer, inner, {
			...filledWith(paint),
			"clip-path": sheet.define((id) =>
				tag("clipPath", { id }, tag("polygon", { points: (cuts[index] ?? []).map(n).join(" ") })),
			),
		}),
	)
}

/** A layer's own box: its shadows, what fills it and its border. */
const boxTags = (
	sheet: Sheet,
	layer: Laid,
	corners: Corners,
	sizes: Exported["sizes"],
): ReadonlyArray<Tag> => {
	const { box, styles } = layer
	const edges = bordersOf(styles)
	const paints = SIDES.map((side, index) =>
		(edges[index] ?? 0) > 0 ? paintOf(styles[`border-${side}-color`]) : undefined,
	)
	const [first] = paints
	const line =
		edges[0] > 0 &&
		first !== undefined &&
		edges.every((each) => each === edges[0]) &&
		paints.every((each) => each?.color === first.color && each.alpha === first.alpha)
			? { width: edges[0], paint: first }
			: undefined
	const dashes = dashesOf(styles)
	const inWords = isInWords(layer)
	const fill = inWords ? undefined : paintOf(styles["background-color"])
	const backings = inWords ? [] : (backingsOf(layer, sizes) ?? [])
	const inside = innerShadows(sheet, inset(box, edges), insetCorners(corners, edges), styles)
	const lined = (attrs: Tag["attrs"]) => {
		const half = evenly((line?.width ?? 0) / 2)
		return shape(inset(box, half), insetCorners(corners, half), {
			...attrs,
			stroke: line?.paint.color,
			"stroke-opacity": line !== undefined && line.paint.alpha < 1 ? line.paint.alpha : undefined,
			"stroke-width": line?.width,
			"stroke-dasharray": dashes,
			"stroke-linecap": dashes?.startsWith("0 ") === true ? "round" : undefined,
		})
	}
	const outer = outerShadows(sheet, box, corners, styles)
	const around = px(styles["outline-width"])
	const outline =
		around > 0 && said(styles, "outline-style") !== undefined
			? paintOf(styles["outline-color"])
			: undefined
	const out = evenly(-px(styles["outline-offset"]) - around / 2)
	const outlined =
		outline === undefined
			? []
			: [
					shape(inset(box, out), insetCorners(corners, out), {
						fill: "none",
						stroke: outline.color,
						"stroke-opacity": outline.alpha < 1 ? outline.alpha : undefined,
						"stroke-width": around,
					}),
				]
	// a fill and a line all around it, with nothing between them, are one shape
	if (
		line?.paint.alpha === 1 &&
		dashes === undefined &&
		backings.length === 0 &&
		inside.length === 0
	) {
		return [...outer, lined(fill === undefined ? { fill: "none" } : filledWith(fill)), ...outlined]
	}
	return [
		...outer,
		...(fill === undefined ? [] : [shape(box, corners, filledWith(fill))]),
		...backings.flatMap((each) => backed(sheet, each, layer, corners)),
		...inside,
		...(line === undefined
			? borderTags(sheet, box, corners, edges, paints)
			: [lined({ fill: "none" })]),
		...outlined,
	]
}

/** What type says beyond what an SVG has attributes for, as CSS, which an SVG may also hold. */
const TYPE_AS_CSS = [
	["font-stretch", "100%"],
	["font-variation-settings", "normal"],
	["font-feature-settings", "normal"],
	["font-variant-caps", "normal"],
	["font-variant-numeric", "normal"],
	["font-variant-ligatures", "normal"],
	["font-kerning", "auto"],
] as const

const typeOf = ({ styles, lines, fromRight }: Piece, fill: string | undefined): Tag["attrs"] => {
	const paint = paintOf(styles["-webkit-text-fill-color"])
	const stroke = px(styles["-webkit-text-stroke-width"])
	const line = stroke > 0 ? paintOf(styles["-webkit-text-stroke-color"]) : undefined
	const css = TYPE_AS_CSS.flatMap(([prop, none]) => {
		const value = said(styles, prop, none)
		return value === undefined ? [] : [`${prop}: ${value}`]
	})
	return {
		"font-family": styles["font-family"],
		"font-size": px(styles["font-size"]),
		"font-weight": said(styles, "font-weight", "400"),
		"font-style": said(styles, "font-style", "normal"),
		"letter-spacing": px(styles["letter-spacing"]) || undefined,
		"word-spacing": px(styles["word-spacing"]) || undefined,
		"text-decoration": lines === "" ? undefined : lines,
		direction: fromRight ? "rtl" : undefined,
		...(fill === undefined
			? paint === undefined
				? { fill: "none" }
				: filledWith(paint)
			: { fill }),
		...(line === undefined
			? {}
			: {
					stroke: line.color,
					"stroke-opacity": line.alpha < 1 ? line.alpha : undefined,
					"stroke-width": stroke,
					"paint-order": said(styles, "paint-order", "normal"),
				}),
		style: css.length === 0 ? undefined : css.join("; "),
	}
}

const wordTags = (pieces: ReadonlyArray<Piece>, fill: string | undefined): ReadonlyArray<Tag> => {
	const lines = new Map<number, Array<Piece>>()
	for (const each of pieces) {
		const line = lines.get(n(each.baseline)) ?? []
		line.push(each)
		lines.set(n(each.baseline), line)
	}
	const startOf = ({ from, to, fromRight }: Piece) => (fromRight ? to : from)
	return [...lines].map(([y, line]) => {
		const [only, ...more] = line
		return only !== undefined && more.length === 0
			? tag(
					"text",
					{ x: startOf(only), y, "xml:space": "preserve", ...typeOf(only, fill) },
					escaped(only.text),
				)
			: tag(
					"text",
					{ y, "xml:space": "preserve" },
					...line.map((each) =>
						tag("tspan", { x: startOf(each), ...typeOf(each, fill) }, escaped(each.text)),
					),
				)
	})
}

const textShadow = (sheet: Sheet, { box, styles }: Laid): string | undefined => {
	const shadows = shadowsOf(styles, "text-shadow")
	return shadows.length === 0
		? undefined
		: sheet.define((id) =>
				tag(
					"filter",
					{ id, ...roomFor(box, spillOf({ ...EMPTY, box, styles }) + 20) },
					...shadows.flatMap(({ paint, x, y, blur }, index) => [
						tag("feGaussianBlur", { in: "SourceAlpha", stdDeviation: blur / 2 }),
						tag("feOffset", { dx: x, dy: y, result: `place-${index}` }),
						tag("feFlood", { "flood-color": paint?.color, "flood-opacity": paint?.alpha }),
						tag("feComposite", {
							in2: `place-${index}`,
							operator: "in",
							result: `shadow-${index}`,
						}),
					]),
					tag(
						"feMerge",
						{},
						...shadows
							.map((_, index) => tag("feMergeNode", { in: `shadow-${index}` }))
							.toReversed(),
						tag("feMergeNode", { in: "SourceGraphic" }),
					),
				),
			)
}

const EMPTY: Laid = {
	id: "",
	name: "",
	box: { x: 0, y: 0, width: 0, height: 0 },
	turn: undefined,
	styles: {},
	holds: { _tag: "Layers", layers: [] },
}

const filterTag = (sheet: Sheet, layer: Laid): string | undefined => {
	const steps = filterOf(layer.styles) ?? []
	return steps.length === 0
		? undefined
		: sheet.define((id) =>
				tag(
					"filter",
					{ id, ...roomFor(layer.box, spillOf(layer) + 100) },
					...steps.map((step) =>
						"blur" in step
							? tag("feGaussianBlur", { stdDeviation: step.blur })
							: tag("feDropShadow", {
									dx: step.shadow.x,
									dy: step.shadow.y,
									stdDeviation: step.shadow.blur,
									"flood-color": step.shadow.paint?.color,
									"flood-opacity": step.shadow.paint?.alpha ?? 0,
								}),
					),
				),
			)
}

const SVG_OPEN = /^\s*(?:<\?xml[^>]*>\s*)?<svg\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/iu
const ATTRIBUTE = /\s([^\s"'=<>/]+)\s*=\s*("[^"]*"|'[^']*')/gu

/**
 * A drawing's own markup put in its place, what it names renamed so that no two drawings share a
 * name; undefined for one with rules of its own, which would reach every other drawing.
 */
const inlined = (markup: string, at: Rect, mark: string): string | undefined => {
	const open = SVG_OPEN.exec(markup)
	if (open === null || /<style\b/iu.test(markup)) {
		return undefined
	}
	const attrs = new Map(
		[...(open[1] ?? "").matchAll(ATTRIBUTE)].map((each) => [
			(each[1] ?? "").toLowerCase(),
			(each[2] ?? "").slice(1, -1),
		]),
	)
	const own = { width: px(attrs.get("width")), height: px(attrs.get("height")) }
	const boxed = attrs.has("viewbox")
	const said = [...(open[1] ?? "").matchAll(ATTRIBUTE)]
		.flatMap((each) => (/^(?:x|y|width|height|xmlns)$/iu.test(each[1] ?? "") ? [] : [each[0]]))
		.join("")
	const view =
		boxed || own.width === 0 || own.height === 0
			? ""
			: ` viewBox="0 0 ${own.width} ${own.height}" preserveAspectRatio="none"`
	return `<svg x="${n(at.x)}" y="${n(at.y)}" width="${n(at.width)}" height="${n(at.height)}"${view}${said}${open[2] ?? ""}>${markup.slice(open[0].length)}`
		.trimEnd()
		.replaceAll(/(\sid=["'])([^"']+)/gu, `$1${mark}$2`)
		.replaceAll(/(url\(\s*(?:&quot;|["'])?#)/gu, `$1${mark}`)
		.replaceAll(/((?:xlink:)?href=["']#)/gu, `$1${mark}`)
}

/** A picture or a drawing in its box, inside its border and padding. */
const mediaTags = (
	sheet: Sheet,
	{ box, styles, holds }: Laid,
	corners: Corners,
	sizes: Exported["sizes"],
	mark: string,
): ReadonlyArray<Tag | string> => {
	const src =
		holds._tag === "Picture"
			? holds.src
			: holds._tag === "Drawing"
				? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(holds.markup)}`
				: ""
	if (!src.startsWith("data:")) {
		return []
	}
	const sides = added(bordersOf(styles), paddingOf(styles))
	const area = inset(box, sides)
	const own = sizes.get(src)
	const size =
		own === undefined
			? area
			: (fittedTo(said(styles, "object-fit", "") ?? "fill", own, area) ?? area)
	const at = placedIn(said(styles, "object-position", "") ?? "50% 50%", size, area) ?? {
		...area,
		...size,
	}
	const round = insetCorners(corners, sides)
	const cut = isRound(round) || !isInside(at, area) ? clipTo(sheet, area, round) : undefined
	const drawing = holds._tag === "Drawing" ? inlined(holds.markup, at, mark) : undefined
	return drawing === undefined
		? [picture(src, at, { "clip-path": cut })]
		: cut === undefined
			? [drawing]
			: [tag("g", { "clip-path": cut }, drawing)]
}

/**
 * The SVG of a layer. `pictures` are those `standIns` asked for, by layer; `faces` the rules of the
 * fonts its words are in, as `facesOf` writes them.
 */
export const svgOf = (
	{ layer, around, cut, sizes }: Exported,
	pictures: ReadonlyMap<string, string>,
	faces: string,
): string => {
	const sheet = sheetOf()
	let drawings = 0

	const stood = (at: Laid) => {
		const past = spillOf(at)
		const src = pictures.get(at.id)
		return src === undefined ? [] : [picture(src, inset(at.box, evenly(-past)))]
	}

	const drawn = (at: Laid): ReadonlyArray<Tag | string> => {
		const { styles, holds, box } = at
		const of = standInOf(at, sizes)
		const corners = cornersOf(styles, box)
		const inside = (): ReadonlyArray<Tag | string> => {
			switch (holds._tag) {
				case "Layers":
					return holds.layers.flatMap(drawn)
				case "Words": {
					const [backing] = isInWords(at) ? (backingsOf(at, sizes) ?? []) : []
					const fill =
						backing?._tag === "Gradient"
							? sheet.define((id) => gradientTag(backing, inset(box, bordersOf(styles)), id))
							: undefined
					const words = wordTags(holds.pieces, fill)
					const filter = textShadow(sheet, at)
					return filter === undefined ? words : [tag("g", { filter }, ...words)]
				}
				case "Picture":
				case "Drawing":
					drawings += 1
					return mediaTags(sheet, at, corners, sizes, `d${drawings}-`)
				case "Shader":
				case "Control":
					return []
			}
		}
		const held = of === "whole" ? [] : inside()
		const clips =
			held.length > 0 &&
			holds._tag !== "Picture" &&
			holds._tag !== "Drawing" &&
			said(styles, "overflow-x", "visible") !== undefined
		const edges = bordersOf(styles)
		const parts = [
			...(of === undefined ? boxTags(sheet, at, corners, sizes) : stood(at)),
			...(clips
				? [
						tag(
							"g",
							{ "clip-path": clipTo(sheet, inset(box, edges), insetCorners(corners, edges)) },
							...held,
						),
					]
				: held),
		]
		const blend = said(styles, "mix-blend-mode", "normal")
		const opacity = Number(styles["opacity"] ?? 1)
		const group = {
			transform: at.turn,
			opacity: opacity < 1 ? opacity : undefined,
			filter: of === "whole" ? undefined : filterTag(sheet, at),
			style: blend === undefined ? undefined : `mix-blend-mode: ${blend}`,
		}
		return parts.length === 0
			? []
			: Object.values(group).every((each) => each === undefined)
				? parts
				: [tag("g", group, ...parts)]
	}

	/** The layer, inside the turns of what holds it: the outermost first. */
	const turned = ([transform, ...inner]: ReadonlyArray<string>): ReadonlyArray<Tag | string> =>
		transform === undefined ? drawn(layer) : [tag("g", { transform }, ...turned(inner))]
	const shapes = turned(around)
	const defs = [...(faces === "" ? [] : [faces]), ...sheet.defs]
	return written(
		tag(
			"svg",
			{
				xmlns: "http://www.w3.org/2000/svg",
				"xmlns:xlink": "http://www.w3.org/1999/xlink",
				width: cut.width,
				height: cut.height,
				viewBox: [cut.x, cut.y, cut.width, cut.height].map(n).join(" "),
			},
			tag("title", {}, escaped(layer.name)),
			...(defs.length === 0 ? [] : [tag("defs", {}, ...defs)]),
			...shapes,
		),
	)
}
