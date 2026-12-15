import type { Value } from "../ui/uicontext/components/canvas/Kiwi.ts"
import {
	guidOf,
	hex8,
	hugs,
	list,
	matrixOf,
	num,
	r2,
	readArchive,
	rec,
	recs,
	str,
	visible,
	weights,
	whole,
} from "../ui/uicontext/components/canvas/DesignPaste.ts"
import type { Matrix, Rec } from "../ui/uicontext/components/canvas/DesignPaste.ts"
import { graded, solid, writeFills } from "./Fills.ts"
import type { Fill } from "./Fills.ts"
import { fontStack } from "./Fonts.ts"
import type { GradientShape } from "./Gradient.ts"

// Layers copied in another design app, as the HTML a design is drawn from: a frame that lays its
// layers out is a flex box, one that does not holds them by their left and top, and fills, strokes,
// corners, shadows and type are the CSS that draws them. Loaded only when a paste holds such layers.
//
// What cannot come across comes as near as CSS has it:
// - a picture's file is not on the clipboard, so it is an empty picture, or gray under other layers;
// - a component's instance is the layers it shows, and a variable the value it has;
// - hidden layers and masks are left out, and said;
// - a stroke is one color, and dashes are CSS's own; a diamond gradient is radial;
// - a text of several styles is all in its first.

/**
 * Where layers go: in a frame, at the end of what it holds; or on the page, which takes only
 * frames, as they were to each other about a point, or with none after the frames there.
 */
export type CopySpot =
	| { readonly _tag: "Into" }
	| {
			readonly _tag: "OnPage"
			readonly middle: { readonly x: number; readonly y: number } | null
	  }

export interface CopiedLayers {
	readonly html: string
	/** how many layers they are, with those inside them */
	readonly count: number
	/** pictures whose files did not come with them */
	readonly pictures: number
	/** hidden layers and masks that were left out */
	readonly left: number
}

type Styles = ReadonlyArray<readonly [string, string]>

const px = (n: number) => `${r2(n)}px`

const escaped = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")

const element = (
	kind: "frame" | "text" | "vector",
	name: string,
	styles: Styles,
	inside: string,
): string =>
	`<div data-kind="${kind}"${name === "" ? "" : ` data-name="${escaped(name)}"`} style="${styleText(styles)}">${inside}</div>`

const styleText = (styles: Styles) =>
	escaped(
		styles
			.filter(([, value]) => value !== "")
			.map(([prop, value]) => `${prop}: ${value}`)
			.join("; "),
	)

// ---- Paint ----------------------------------------------------------------------------------

/** What a picture is painted as until its file is put there. */
const GRAY = "#D4D4D8"

const isPicture = (paint: Rec) => str(paint["type"]) === "IMAGE"

/** Where a point of a gradient's own space, a square of one, is in the layer, as parts of its size. */
const within = (paint: Rec) => {
	const [a, b, c, d, e, f] = matrixOf(paint)
	const det = a * d - b * c || 1
	return {
		at: (x: number, y: number) => ({
			x: (d * (x - e) - c * (y - f)) / det,
			y: (a * (y - f) - b * (x - e)) / det,
		}),
		/** how far the circle in that square reaches from its middle, across and down */
		reach: {
			x: Math.hypot(d, c) / Math.abs(det) / 2,
			y: Math.hypot(b, a) / Math.abs(det) / 2,
		},
	}
}

const percent = (part: number) => r2(part * 100)

const percents = (point: { readonly x: number; readonly y: number }) => ({
	x: percent(point.x),
	y: percent(point.y),
})

/** A gradient as CSS runs it: its shape, and where along it one of its own places falls, in percent. */
interface GradientRun {
	readonly shape: GradientShape
	readonly along: (at: number) => number
}

const runOf = (paint: Rec, width: number, height: number): GradientRun => {
	const { at, reach } = within(paint)
	const type = str(paint["type"])
	const from = at(0, 0.5)
	const to = at(1, 0.5)
	const dx = (to.x - from.x) * (width || 1)
	const dy = (to.y - from.y) * (height || 1)
	const turn = Math.atan2(dx, -dy)
	const angle = r2(((turn * 180) / Math.PI + 360) % 360)
	if (type === "GRADIENT_LINEAR") {
		// CSS runs it corner to corner at that angle, so its places are put where they were on it
		const length =
			Math.abs((width || 1) * Math.sin(turn)) + Math.abs((height || 1) * Math.cos(turn)) || 1
		const placed = (point: { readonly x: number; readonly y: number }) =>
			((point.x - 0.5) * (width || 1) * Math.sin(turn) -
				(point.y - 0.5) * (height || 1) * Math.cos(turn)) /
				length +
			0.5
		const start = placed(from)
		const end = placed(to)
		return {
			shape: { _tag: "Linear", angle },
			along: (place) => percent(start + place * (end - start)),
		}
	}
	const center = percents(at(0.5, 0.5))
	return type === "GRADIENT_ANGULAR"
		? { shape: { _tag: "Conic", angle, center }, along: percent }
		: { shape: { _tag: "Radial", center, radius: percents(reach) }, along: percent }
}

/** One paint as a fill; none for a kind a design has no paint for. */
const fillOf = (paint: Rec, width: number, height: number): ReadonlyArray<Fill> => {
	const type = str(paint["type"])
	const opacity = num(paint["opacity"], 1)
	if (type === "SOLID") {
		return [solid(hex8(rec(paint["color"]), opacity))]
	}
	if (isPicture(paint)) {
		return [solid(GRAY)]
	}
	const stops = type.startsWith("GRADIENT_") ? recs(paint["stops"]) : []
	if (stops.length === 0) {
		return []
	}
	const { shape, along } = runOf(paint, width, height)
	return [
		graded({
			shape,
			space: null,
			stops: stops.map((stop) => ({
				color: hex8(rec(stop["color"]), opacity),
				at: along(num(stop["position"])),
			})),
		}),
	]
}

/** A layer's fills as a design keeps them: the one on top first. */
const fillsOf = (paints: Value | undefined, width: number, height: number): ReadonlyArray<Fill> =>
	visible(paints)
		.flatMap((paint) => fillOf(paint, width, height))
		.toReversed()

/** The one color a stroke is drawn in: its top paint's, or the first of a gradient's. */
const strokeColor = (node: Rec): string | undefined => {
	const paint = visible(node["strokePaints"]).at(-1)
	if (paint === undefined) {
		return undefined
	}
	return isPicture(paint)
		? GRAY
		: hex8(rec(paint["color"]) ?? rec(recs(paint["stops"])[0]?.["color"]), num(paint["opacity"], 1))
}

const BLENDS = new Set([
	"multiply",
	"screen",
	"overlay",
	"darken",
	"lighten",
	"color-dodge",
	"color-burn",
	"hard-light",
	"soft-light",
	"difference",
	"exclusion",
	"hue",
	"saturation",
	"color",
	"luminosity",
])

/** Shadows, blurs, opacity and blending, as the CSS for what the layer is. */
const looksOf = (node: Rec, on: "box" | "text" | "drawing"): Styles => {
	const shadows: Array<string> = []
	const filters: Array<string> = []
	const behind: Array<string> = []
	for (const effect of visible(node["effects"]).toReversed()) {
		const type = str(effect["type"])
		const offset = rec(effect["offset"])
		const blur = num(effect["radius"])
		const color = hex8(rec(effect["color"]))
		const shadow = `${px(num(offset?.["x"]))} ${px(num(offset?.["y"]))} ${px(blur)}`
		if (type === "DROP_SHADOW" && on === "drawing") {
			// half: a filter's blur is the spread of it, a shadow's is how far it reaches
			filters.push(
				`drop-shadow(${px(num(offset?.["x"]))} ${px(num(offset?.["y"]))} ${px(blur / 2)} ${color})`,
			)
		} else if (type === "DROP_SHADOW") {
			shadows.push(
				on === "text" ? `${shadow} ${color}` : `${shadow} ${px(num(effect["spread"]))} ${color}`,
			)
		} else if (type === "INNER_SHADOW" && on === "box") {
			shadows.push(`inset ${shadow} ${px(num(effect["spread"]))} ${color}`)
		} else if (type === "FOREGROUND_BLUR" || type === "LAYER_BLUR") {
			filters.push(`blur(${px(blur / 2)})`)
		} else if (type === "BACKGROUND_BLUR") {
			behind.push(`blur(${px(blur / 2)})`)
		}
	}
	const opacity = num(node["opacity"], 1)
	const blend = str(node["blendMode"]).toLowerCase().replaceAll("_", "-")
	return [
		[on === "text" ? "text-shadow" : "box-shadow", shadows.join(", ")],
		["filter", filters.join(" ")],
		["backdrop-filter", behind.join(" ")],
		["opacity", opacity < 1 ? String(r2(opacity)) : ""],
		["mix-blend-mode", BLENDS.has(blend) ? blend : ""],
	]
}

const CORNERS = [
	["top-left", "TopLeft"],
	["top-right", "TopRight"],
	["bottom-right", "BottomRight"],
	["bottom-left", "BottomLeft"],
] as const

const cornersOf = (node: Rec): Styles =>
	str(node["type"]) === "ELLIPSE"
		? CORNERS.map(([css]) => [`border-${css}-radius`, "50%"] as const)
		: CORNERS.map(([css, key]) => {
				const radius = num(node[`rectangle${key}CornerRadius`], num(node["cornerRadius"]))
				return [`border-${css}-radius`, radius > 0 ? px(radius) : ""] as const
			})

// ---- Boxes ----------------------------------------------------------------------------------

const SIDES = ["top", "right", "bottom", "left"] as const
type Sides = Readonly<Record<(typeof SIDES)[number], number>>
const NO_SIDES: Sides = { top: 0, right: 0, bottom: 0, left: 0 }

/**
 * A layer's stroke. One inside its edge is a border, which takes room in CSS and none where it was
 * copied: `takes` is that room, for what is in the layer to give back. One on the edge or outside
 * it is an outline, which takes none.
 */
interface Stroke {
	readonly styles: Styles
	readonly takes: Sides
}

const strokeOf = (node: Rec): Stroke => {
	const color = strokeColor(node)
	const all = num(node["strokeWeight"], 1)
	const each = node["borderStrokeWeightsIndependent"] === true
	const side = (key: string) => (each ? num(node[`border${key}Weight`]) : all)
	const widths: Sides = {
		top: side("Top"),
		right: side("Right"),
		bottom: side("Bottom"),
		left: side("Left"),
	}
	if (color === undefined || SIDES.every((one) => widths[one] <= 0)) {
		return { styles: [], takes: NO_SIDES }
	}
	const line = list(node["dashPattern"]).length > 0 ? "dashed" : "solid"
	const align = str(node["strokeAlign"])
	if (!each && (align === "CENTER" || align === "OUTSIDE")) {
		return {
			styles: [
				["outline-width", px(all)],
				["outline-style", line],
				["outline-color", color],
				["outline-offset", align === "CENTER" ? px(-all / 2) : "0px"],
			],
			takes: NO_SIDES,
		}
	}
	return {
		styles: SIDES.flatMap((one) =>
			widths[one] <= 0
				? []
				: [
						[`border-${one}-width`, px(widths[one])] as const,
						[`border-${one}-style`, line] as const,
						[`border-${one}-color`, color] as const,
					],
		),
		takes: widths,
	}
}

/** How a frame holds its layers: each where it was put, or laid out along a row or a column. */
type Holds = { readonly _tag: "Placed" } | { readonly _tag: "Flex"; readonly row: boolean }

const holdsOf = (node: Rec): Holds => {
	const mode = str(node["stackMode"])
	// a grid's layers are left where it put them
	return mode === "HORIZONTAL" || mode === "VERTICAL"
		? { _tag: "Flex", row: mode === "HORIZONTAL" }
		: { _tag: "Placed" }
}

const MAIN = new Map([
	["CENTER", "center"],
	["MAX", "flex-end"],
	["SPACE_BETWEEN", "space-between"],
	["SPACE_EVENLY", "space-between"],
])
const CROSS = new Map([
	["CENTER", "center"],
	["MAX", "flex-end"],
	["BASELINE", "baseline"],
])

/** A frame's layout, its padding less the room its border takes. */
const layoutOf = (node: Rec, takes: Sides): Styles => {
	const holds = holdsOf(node)
	if (holds._tag === "Placed") {
		return []
	}
	const across = num(node["stackHorizontalPadding"])
	const down = num(node["stackVerticalPadding"])
	const room = node["bordersTakeSpace"] === true ? NO_SIDES : takes
	const padding: Sides = {
		top: down,
		right: num(node["stackPaddingRight"], across),
		bottom: num(node["stackPaddingBottom"], down),
		left: across,
	}
	const main = MAIN.get(str(node["stackPrimaryAlignItems"])) ?? "flex-start"
	const wraps = str(node["stackWrap"]) === "WRAP"
	// spread apart, the space between is what is left, not the gap
	const gap = main === "space-between" ? 0 : num(node["stackSpacing"])
	const between = wraps ? num(node["stackCounterSpacing"], gap) : gap
	return [
		["display", "flex"],
		["flex-direction", holds.row ? "row" : "column"],
		["flex-wrap", wraps ? "wrap" : ""],
		["row-gap", px(Math.max(0, holds.row ? between : gap))],
		["column-gap", px(Math.max(0, holds.row ? gap : between))],
		["justify-content", main],
		["align-items", CROSS.get(str(node["stackCounterAlignItems"])) ?? "flex-start"],
		...SIDES.map(
			(side) => [`padding-${side}`, px(Math.max(0, padding[side] - room[side]))] as const,
		),
	]
}

type Sizing = "fixed" | "hug" | "fill"

/** How a layer is sized across and down: as it is, to what it holds, or to the frame it is in. */
interface Sizings {
	readonly width: Sizing
	readonly height: Sizing
}

const sizingOf = (node: Rec, around: Around): Sizings => {
	const holds = holdsOf(node)
	const hugging = (along: boolean): Sizing =>
		hugs(node[along ? "stackPrimarySizing" : "stackCounterSizing"]) ? "hug" : "fixed"
	const resize = str(node["type"]) === "TEXT" ? str(node["textAutoResize"]) : ""
	const own = {
		width:
			resize === "WIDTH_AND_HEIGHT"
				? "hug"
				: holds._tag === "Flex"
					? hugging(holds.row)
					: ("fixed" as const),
		height:
			resize === "WIDTH_AND_HEIGHT" || resize === "HEIGHT"
				? "hug"
				: holds._tag === "Flex"
					? hugging(!holds.row)
					: ("fixed" as const),
	} as const
	if (around._tag !== "Flow") {
		return own
	}
	const grows = num(node["stackChildPrimaryGrow"]) > 0
	const stretches = str(node["stackChildAlignSelf"]) === "STRETCH"
	return {
		width: (around.row ? grows : stretches) ? "fill" : own.width,
		height: (around.row ? stretches : grows) ? "fill" : own.height,
	}
}

/** What a layer is in: the page, the flow of a frame, or a frame that holds it by its left and top. */
type Around =
	| { readonly _tag: "Page" }
	| { readonly _tag: "Flow"; readonly row: boolean; readonly takes: Sides }
	| { readonly _tag: "At"; readonly takes: Sides }

/** Its size, as a design writes each way of sizing (Layers.ts `sizedAs`). */
const sizeStyles = (sizing: Sizings, width: number, height: number, around: Around): Styles => {
	const own = (axis: "width" | "height", drawn: number): Styles => {
		const main = around._tag === "Flow" && around.row === (axis === "width")
		switch (sizing[axis]) {
			case "fixed":
				return [[axis, px(drawn)]]
			case "hug":
				return [[axis, "fit-content"]]
			case "fill":
				return main
					? [
							["flex-grow", "1"],
							["flex-basis", "0"],
							[`min-${axis}`, "0"],
						]
					: [["align-self", "stretch"]]
		}
	}
	const grows = around._tag === "Flow" && sizing[around.row ? "width" : "height"] === "fill"
	return [
		...own("width", width),
		...own("height", height),
		["flex-shrink", around._tag === "Flow" && !grows ? "0" : ""],
	]
}

/** Where a layer is and how it is turned: its corner as if it were not turned about its middle. */
const spotOf = (matrix: Matrix, width: number, height: number) => {
	const [a, b, c, d, e, f] = matrix
	const turn = r2((Math.atan2(b, a) * 180) / Math.PI)
	const turned: Styles = [
		["rotate", Math.abs(turn) >= 0.05 ? `${turn}deg` : ""],
		["scale", a * d - b * c < 0 ? "1 -1" : ""],
	]
	return {
		left: r2(e + (a * width + c * height) / 2 - width / 2),
		top: r2(f + (b * width + d * height) / 2 - height / 2),
		turned,
	}
}

const placeStyles = (
	around: Around,
	spot: { readonly left: number; readonly top: number },
): Styles =>
	around._tag === "At"
		? [
				["position", "absolute"],
				["left", px(spot.left - around.takes.left)],
				["top", px(spot.top - around.takes.top)],
			]
		: []

// ---- Type -----------------------------------------------------------------------------------

const CASES = new Map([
	["UPPER", "uppercase"],
	["LOWER", "lowercase"],
	["TITLE", "capitalize"],
])
const ALIGNS = new Map([
	["CENTER", "center"],
	["RIGHT", "right"],
	["JUSTIFIED", "justify"],
])
const LINES = new Map([
	["UNDERLINE", "underline"],
	["STRIKETHROUGH", "line-through"],
])

const typeOf = (node: Rec): Styles => {
	const font = rec(node["fontName"])
	const family = str(font?.["family"]).replaceAll(/["'\\;{}<>]/gu, "")
	const style = str(font?.["style"]).toLowerCase()
	const height = rec(node["lineHeight"])
	const lines = num(height?.["value"])
	const units = str(height?.["units"])
	const spacing = rec(node["letterSpacing"])
	const apart = num(spacing?.["value"])
	const vertical = str(node["textAlignVertical"])
	return [
		["font-family", fontStack(family === "" ? "Inter" : family)],
		["font-size", px(num(node["fontSize"], 16))],
		["font-weight", String(weights.find(([pattern]) => pattern.test(style))?.[1] ?? 400)],
		["font-style", /italic|oblique/u.test(style) ? "italic" : ""],
		[
			"line-height",
			lines <= 0 || (units !== "PIXELS" && units !== "RAW" && lines === 100)
				? "normal"
				: units === "PIXELS"
					? px(lines)
					: String(r2(units === "RAW" ? lines : lines / 100)),
		],
		[
			"letter-spacing",
			apart === 0
				? ""
				: str(spacing?.["units"]) === "PIXELS"
					? px(apart)
					: `${Math.round(apart * 100) / 10_000}em`,
		],
		["text-align", ALIGNS.get(str(node["textAlignHorizontal"])) ?? ""],
		["align-content", vertical === "CENTER" ? "center" : vertical === "BOTTOM" ? "end" : ""],
		["text-decoration-line", LINES.get(str(node["textDecoration"])) ?? ""],
		["text-transform", CASES.get(str(node["textCase"])) ?? ""],
		// a text as wide as its words breaks only where they do, whatever font they are drawn in
		["white-space", str(node["textAutoResize"]) === "WIDTH_AND_HEIGHT" ? "pre" : "pre-wrap"],
	]
}

// ---- Drawings -------------------------------------------------------------------------------

/**
 * An outline as path data, and how far it reaches: 0 closes it, 1 moves, 2 draws a line, 3 a curve
 * through one handle, 4 through two.
 */
const outlineOf = (blob: Uint8Array) => {
	const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
	const parts: Array<string> = []
	const points: Array<{ readonly x: number; readonly y: number }> = []
	const steps = new Map([
		[0, { letter: "Z", points: 0 }],
		[1, { letter: "M", points: 1 }],
		[2, { letter: "L", points: 1 }],
		[3, { letter: "Q", points: 2 }],
		[4, { letter: "C", points: 3 }],
	])
	let at = 0
	while (at < blob.length) {
		const step = steps.get(blob[at] ?? -1)
		at += 1
		if (step === undefined || at + step.points * 8 > blob.length) {
			break
		}
		const taken = Array.from({ length: step.points }, (_, nth) => ({
			x: view.getFloat32(at + nth * 8, true),
			y: view.getFloat32(at + nth * 8 + 4, true),
		}))
		at += step.points * 8
		points.push(...taken)
		parts.push(`${step.letter}${taken.map((point) => `${r2(point.x)} ${r2(point.y)}`).join(" ")}`)
	}
	return { path: parts.join(""), points }
}

const outlinesOf = (geometry: Value | undefined, blobs: ReadonlyArray<Uint8Array>) =>
	recs(geometry).flatMap((each) => {
		const blob = blobs[num(each["commandsBlob"], -1)]
		const outline = blob === undefined ? undefined : outlineOf(blob)
		return outline === undefined || outline.path === ""
			? []
			: [{ ...outline, odd: str(each["windingRule"]) === "ODD" }]
	})

/** A fill as an svg paints with it: its color, or a gradient and the name it is given. */
interface Ink {
	readonly paint: string
	/** the gradient's own markup; "" for a color */
	readonly made: string
}

const inkOf = (fill: Fill, name: string): Ink => {
	if (fill.paint._tag === "Solid") {
		return { paint: fill.paint.color, made: "" }
	}
	if (fill.paint._tag !== "Gradient") {
		return { paint: GRAY, made: "" }
	}
	const { shape, stops } = fill.paint.gradient
	const inside = stops
		.map((stop) => `<stop offset="${r2(stop.at / 100)}" stop-color="${stop.color}"/>`)
		.join("")
	if (shape._tag === "Linear") {
		const turn = (shape.angle * Math.PI) / 180
		// the line CSS runs it on, in parts of a square: near enough for a drawing's small size
		const reach = (Math.abs(Math.sin(turn)) + Math.abs(Math.cos(turn))) / 2
		const x = Math.sin(turn) * reach
		const y = -Math.cos(turn) * reach
		return {
			paint: `url(#${name})`,
			made: `<linearGradient id="${name}" x1="${r2(0.5 - x)}" y1="${r2(0.5 - y)}" x2="${r2(0.5 + x)}" y2="${r2(0.5 + y)}">${inside}</linearGradient>`,
		}
	}
	// svg has no gradient that turns: it runs out from the same middle
	const radius =
		shape._tag === "Radial"
			? Math.max(shape.radius.x, shape.radius.y) / 100
			: shape._tag === "Circle" && shape.reach === "farthest-corner"
				? Math.SQRT1_2
				: 0.5
	return {
		paint: `url(#${name})`,
		made: `<radialGradient id="${name}" cx="${r2(shape.center.x / 100)}" cy="${r2(shape.center.y / 100)}" r="${r2(radius)}">${inside}</radialGradient>`,
	}
}

/**
 * A drawing's markup: its shape in each of its fills, then its stroke as the outline it was drawn
 * with. `over` is how far it reaches past the layer's own box, on every side so its middle stays.
 * Undefined when it draws nothing.
 */
const drawingOf = (
	node: Rec,
	blobs: ReadonlyArray<Uint8Array>,
	width: number,
	height: number,
): { readonly svg: string; readonly over: number } | undefined => {
	const shape = outlinesOf(node["fillGeometry"], blobs)
	const stroke = strokeColor(node)
	const edge = stroke === undefined ? [] : outlinesOf(node["strokeGeometry"], blobs)
	const weight = num(node["strokeWeight"], 1)
	const name = `fill-${guidOf(node["guid"]).replaceAll(":", "-")}`
	// the first painted is the lowest
	const inks = fillsOf(node["fillPaints"], width, height)
		.toReversed()
		.map((fill, nth) => inkOf(fill, `${name}-${nth}`))
	// painted in one color, it says so on the svg itself, where the inspector reads and sets it
	const paints = new Set([
		...(shape.length > 0 ? inks.map((ink) => ink.paint) : []),
		...(edge.length > 0 ? [stroke ?? GRAY] : []),
	])
	const [first = "none"] = paints
	const plain = paints.size === 1 && !first.startsWith("url(")
	const path = (each: (typeof shape)[number], paint: string) =>
		`<path d="${each.path}"${plain ? "" : ` fill="${paint}"`}${each.odd ? ' fill-rule="evenodd"' : ""}/>`
	const ruled =
		// a line with no outline on the clipboard, or a shape whose stroke has none
		stroke === undefined || edge.length > 0
			? []
			: (shape.length > 0
					? shape.map((each) => each.path)
					: str(node["type"]) === "LINE"
						? [`M0 0L${r2(width)} 0`]
						: []
				).map((d) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${r2(weight)}"/>`)
	const drawn = [
		...inks.flatMap((ink) => shape.map((each) => path(each, ink.paint))),
		...edge.map((each) => path(each, stroke ?? GRAY)),
		...ruled,
	]
	if (drawn.length === 0) {
		return undefined
	}
	const points = [...shape, ...edge].flatMap((each) => each.points)
	const past = points.reduce(
		(most, { x, y }) => Math.max(most, -x, -y, x - width, y - height),
		ruled.length > 0 ? weight / 2 : 0,
	)
	const over = Math.ceil(past - 0.01)
	const made = inks.map((ink) => ink.made).join("")
	return {
		svg:
			`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-over} ${-over} ${r2(width + 2 * over)} ${r2(height + 2 * over)}" fill="${plain ? first : "none"}">` +
			`${made === "" ? "" : `<defs>${made}</defs>`}${drawn.join("")}</svg>`,
		over,
	}
}

// ---- Layers ---------------------------------------------------------------------------------

const FRAMES = new Set(["FRAME", "SECTION", "SYMBOL", "INSTANCE", "COMPONENT_SET"])
const BOXES = new Set(["RECTANGLE", "ROUNDED_RECTANGLE"])
const DRAWINGS = new Set([
	"VECTOR",
	"STAR",
	"REGULAR_POLYGON",
	"BOOLEAN_OPERATION",
	"LINE",
	"ELLIPSE",
])
const NOTES = new Set(["STICKY", "SHAPE_WITH_TEXT"])

/** A layer as HTML, and whether it is a frame, as a page takes. */
interface Made {
	readonly framed: boolean
	readonly html: string
}

/** What an instance changes in its component's layers, each by the way to it. */
interface Changed {
	readonly by: ReadonlyMap<string, Rec>
	readonly way: ReadonlyArray<string>
}

/** The part a layer is found by in those ways: its own, or the one it had in the component it came from. */
const keyOf = (node: Rec) => guidOf(node["overrideKey"]) || guidOf(node["guid"])

const changesOf = (instance: Rec): ReadonlyMap<string, Rec> => {
	const by = new Map<string, Rec>()
	for (const each of [
		...recs(instance["derivedSymbolData"]),
		...recs(rec(instance["symbolData"])?.["symbolOverrides"]),
	]) {
		const way = list(rec(each["guidPath"])?.["guids"]).map(guidOf).join("/")
		by.set(way, { ...by.get(way), ...each })
	}
	return by
}

/** A layer with what the instances around it change, the outermost last. */
const changed = (node: Rec, around: ReadonlyArray<Changed>): Rec => {
	const key = keyOf(node)
	const told = around.flatMap(({ by, way }) =>
		Object.entries(by.get([...way, key].join("/")) ?? {}),
	)
	return told.length === 0
		? node
		: { ...node, ...Object.fromEntries(told), guid: node["guid"] ?? null }
}

/** What is an instance's own, never its component's. */
const OWN = new Set([
	"guid",
	"parentIndex",
	"type",
	"name",
	"visible",
	"mask",
	"transform",
	"size",
	"stackPositioning",
	"stackChildPrimaryGrow",
	"stackChildAlignSelf",
])

/** What a layer is in, by its guid, and its place among what is in there. */
const homeOf = (node: Rec) => guidOf(rec(node["parentIndex"])?.["guid"])
const position = (node: Rec) => str(rec(node["parentIndex"])?.["position"])
const byPosition = (one: Rec, other: Rec) =>
	position(one) < position(other) ? -1 : position(one) > position(other) ? 1 : 0

const isPage = (node: Rec | undefined) =>
	node === undefined || ["CANVAS", "DOCUMENT"].includes(str(node["type"]))

const framed = (name: string, styles: Styles, inside: string): Made => ({
	framed: true,
	html: element("frame", name, styles, inside),
})

/**
 * The layers in a paste's archive as HTML, for where they go. Throws an Error whose message
 * says what was wrong.
 */
export const copiedLayers = (bytes: Uint8Array, spot: CopySpot): CopiedLayers => {
	const { nodes: all, blobs } = readArchive(bytes)
	const nodes = all.filter(
		(node) => str(node["phase"]) !== "REMOVED" && str(node["styleType"]) === "",
	)
	const byGuid = new Map(nodes.map((node) => [guidOf(node["guid"]), node]))
	const held = new Map<string, Array<Rec>>()
	for (const node of nodes) {
		const home = held.get(homeOf(node)) ?? []
		home.push(node)
		held.set(homeOf(node), home)
	}
	for (const home of held.values()) {
		home.sort(byPosition)
	}
	const inside = (node: Rec): ReadonlyArray<Rec> => held.get(guidOf(node["guid"])) ?? []

	let count = 0
	let pictures = 0
	let left = 0

	/** `seen` holds the components being shown, so one that shows itself ends. */
	const draw = (
		given: Rec,
		around: Around,
		changes: ReadonlyArray<Changed>,
		seen: ReadonlySet<string>,
		extra: Styles = [],
	): Made | undefined => {
		const node = changed(given, changes)
		if (node["visible"] === false || node["mask"] === true) {
			left += 1
			return undefined
		}
		const type = str(node["type"])
		const size = rec(node["size"])
		const width = r2(Math.max(0, num(size?.["x"])))
		const height = r2(Math.max(0, num(size?.["y"])))
		const spot = spotOf(matrixOf(node), width, height)
		const name = str(node["name"]).trim()
		const put: Around =
			around._tag === "Flow" && str(node["stackPositioning"]) === "ABSOLUTE"
				? { _tag: "At", takes: around.takes }
				: around
		const placed: Styles = [...placeStyles(put, spot), ...spot.turned, ...extra]
		const sized = (of: Rec) => sizeStyles(sizingOf(of, put), width, height, put)
		count += 1

		if (type === "TEXT" || NOTES.has(type)) {
			const words = str(rec(node["textData"])?.["characters"], str(node["characters"]))
			const inked = NOTES.has(type) ? [] : fillsOf(node["fillPaints"], width, height)
			const text = (styles: Styles) =>
				element(
					"text",
					name === words ? "" : name,
					[
						...styles,
						...typeOf(node),
						...writeFills(inked.length > 0 ? inked : [solid("#000000")], true),
					],
					words
						.split(/\r\n|[\n\r\u2028\u2029]/u)
						.map(escaped)
						.join("<br>"),
				)
			if (!NOTES.has(type)) {
				if (words.trim() === "") {
					count -= 1
					return undefined
				}
				pictures += visible(node["fillPaints"]).filter(isPicture).length
				return {
					framed: false,
					html: text([...placed, ...sized(node), ...looksOf(node, "text")]),
				}
			}
			count += words.trim() === "" ? 0 : 1
			return framed(
				name === "" ? "Note" : name,
				[
					...placed,
					...sizeStyles({ width: "fixed", height: "fixed" }, width, height, put),
					["box-sizing", "border-box"],
					["display", "flex"],
					["align-items", "center"],
					["justify-content", "center"],
					...SIDES.map((side) => [`padding-${side}`, "16px"] as const),
					...writeFills(fillsOf(node["fillPaints"], width, height), false),
					...cornersOf(node),
					...looksOf(node, "box"),
				],
				words.trim() === "" ? "" : text([]),
			)
		}

		if (BOXES.has(type) || (type === "ELLIPSE" && whole(node))) {
			const paints = visible(node["fillPaints"])
			const shown = paints.filter(isPicture).length
			pictures += shown
			const { styles: stroke } = strokeOf(node)
			const box: Styles = [
				...placed,
				...sized(node),
				["box-sizing", "border-box"],
				...cornersOf(node),
				...stroke,
				...looksOf(node, "box"),
			]
			// nothing but a picture: a picture with no file yet, for its person to choose one
			return shown === 1 && paints.length === 1
				? {
						framed: false,
						html: `<img alt="${escaped(name)}" style="${styleText([...box, ["object-fit", "cover"]])}">`,
					}
				: framed(
						name === "" ? (type === "ELLIPSE" ? "Ellipse" : "Rectangle") : name,
						[...box, ...writeFills(fillsOf(node["fillPaints"], width, height), false)],
						"",
					)
		}

		if (DRAWINGS.has(type)) {
			pictures += visible(node["fillPaints"]).filter(isPicture).length
			const drawing = drawingOf(node, blobs, width, height)
			if (drawing === undefined) {
				count -= 1
				return undefined
			}
			const { svg, over } = drawing
			const margins: Styles =
				put._tag === "Flow" && over > 0
					? SIDES.map((side) => [`margin-${side}`, px(-over)] as const)
					: []
			const html = element(
				"vector",
				name === "" ? "Vector" : name,
				[
					...placeStyles(put, { left: spot.left - over, top: spot.top - over }),
					...spot.turned,
					...extra,
					...sizeStyles(
						{ width: "fixed", height: "fixed" },
						width + 2 * over,
						height + 2 * over,
						put,
					),
					...margins,
					...looksOf(node, "drawing"),
				],
				svg,
			)
			return { framed: false, html }
		}

		// a frame, a group, or anything else that holds layers
		const instance = type === "INSTANCE"
		const symbol = instance
			? (byGuid.get(guidOf(node["overriddenSymbolID"])) ??
				byGuid.get(guidOf(rec(node["symbolData"])?.["symbolID"])))
			: undefined
		const shows = guidOf(symbol?.["guid"])
		const own = inside(node)
		if (!FRAMES.has(type) && own.length === 0) {
			count -= 1
			return undefined
		}
		const borrowed =
			symbol === undefined
				? node
				: {
						...Object.fromEntries(Object.entries(symbol).filter(([key]) => !OWN.has(key))),
						...node,
					}
		const takes = strokeOf(borrowed)
		const holds = holdsOf(borrowed)
		const within: Around =
			holds._tag === "Flex"
				? { _tag: "Flow", row: holds.row, takes: takes.takes }
				: { _tag: "At", takes: takes.takes }
		pictures += visible(borrowed["fillPaints"]).filter(isPicture).length
		const overlap = Math.min(0, num(borrowed["stackSpacing"]))
		const layers =
			own.length > 0 || symbol === undefined || seen.has(shows)
				? drawAll(own, within, changes, seen, overlap)
				: drawAll(
						inside(symbol),
						within,
						[
							{ by: changesOf(borrowed), way: [] },
							...changes.map((one) => ({ ...one, way: [...one.way, keyOf(given)] })),
						],
						new Set([...seen, shows]),
						overlap,
					)
		const group = type === "FRAME" && node["resizeToFit"] === true
		const clips = FRAMES.has(type) && !group && borrowed["frameMaskDisabled"] !== true
		const fills = fillsOf(borrowed["fillPaints"], width, height)
		return framed(
			name === "" ? "Frame" : name,
			[
				// what it holds by left and top is placed from its corner
				["position", put._tag === "At" ? "" : "relative"],
				...placed,
				...sizeStyles(sizingOf(borrowed, put), width, height, put),
				["box-sizing", "border-box"],
				...layoutOf(borrowed, takes.takes),
				["overflow-x", clips ? "hidden" : ""],
				["overflow-y", clips ? "hidden" : ""],
				...writeFills(fills, false),
				...cornersOf(borrowed),
				...takes.styles,
				// with nothing painted, its shadow is that of what is in it
				...looksOf(borrowed, fills.length === 0 ? "drawing" : "box"),
			],
			layers.map((each) => each.html).join(""),
		)
	}

	/** What a frame holds. `overlap` is how far each in its flow lies over the last: no gap is less than none. */
	const drawAll = (
		those: ReadonlyArray<Rec>,
		around: Around,
		changes: ReadonlyArray<Changed>,
		seen: ReadonlySet<string>,
		overlap: number,
	): ReadonlyArray<Made> => {
		const made: Array<Made> = []
		let flowing = false
		for (const each of those) {
			const flows = around._tag === "Flow" && str(each["stackPositioning"]) !== "ABSOLUTE"
			const lies: Styles =
				flows && flowing && overlap < 0
					? [[around.row ? "margin-left" : "margin-top", px(overlap)]]
					: []
			const drawn = draw(each, around, changes, seen, lies)
			if (drawn !== undefined) {
				made.push(drawn)
				flowing ||= flows
			}
		}
		return made
	}

	// the layers copied sit on a page; a page only that app sees holds the components they show
	const tops = nodes
		.filter((node) => {
			const home = byGuid.get(homeOf(node))
			return !isPage(node) && isPage(home) && home?.["internalOnly"] !== true
		})
		.toSorted(byPosition)
		.map((node) => {
			const size = rec(node["size"])
			const width = Math.max(0, num(size?.["x"]))
			const height = Math.max(0, num(size?.["y"]))
			return { node, width, height, ...spotOf(matrixOf(node), width, height) }
		})
	const middle = {
		x:
			(Math.min(...tops.map((top) => top.left)) +
				Math.max(...tops.map((top) => top.left + top.width))) /
			2,
		y:
			(Math.min(...tops.map((top) => top.top)) +
				Math.max(...tops.map((top) => top.top + top.height))) /
			2,
	}
	const html = tops.flatMap(({ node, left, top }): ReadonlyArray<string> => {
		if (spot._tag === "Into") {
			const made = draw(node, { _tag: "Page" }, [], new Set())
			return made === undefined ? [] : [made.html]
		}
		const at: Styles =
			spot.middle === null
				? []
				: [
						["left", `${Math.round(left - middle.x + spot.middle.x)}px`],
						["top", `${Math.round(top - middle.y + spot.middle.y)}px`],
					]
		const made = draw(node, { _tag: "Page" }, [], new Set())
		if (made === undefined) {
			return []
		}
		// what is no frame comes in one of its own, as large as it
		const name = str(node["name"]).trim()
		return [
			made.framed
				? made.html.replace(' style="', ` style="${at.length === 0 ? "" : `${styleText(at)}; `}`)
				: framed(
						name === "" ? "Frame" : name,
						[...at, ["display", "flex"], ["width", "fit-content"], ["height", "fit-content"]],
						made.html,
					).html,
		]
	})
	if (html.length === 0) {
		throw new Error("Nothing in that paste can be drawn here.")
	}
	return { html: html.join("\n"), count, pictures, left }
}
