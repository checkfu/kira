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
import { graded, pictured, solid, writeFills } from "./Fills.ts"
import type { Fill } from "./Fills.ts"
import { fontStack } from "./Fonts.ts"
import type { GradientShape } from "./Gradient.ts"
import { hiddenIn, shownOnly, writePieces } from "./PastePieces.ts"
import type { Piece } from "./PastePieces.ts"
import { readVariables } from "./PasteVariables.ts"
import type { Variables } from "./PasteVariables.ts"
import type { Came } from "./ReadLayers.ts"
import { Predicate } from "effect"
import { CANVAS_OPS } from "@kira/board/Designs"
import { themeCss } from "@kira/board/ThemeCss"
import { DEFAULT_MODE } from "@kira/board/TokenKinds"

// Layers copied in another design app, as the HTML a design is drawn from: a frame that lays its
// layers out is a flex box, one that does not holds them by their left and top, and fills, strokes,
// corners, shadows and type are the CSS that draws them. Loaded only when a paste holds such layers.
//
// What cannot come across comes as near as CSS has it:
// - a picture's file is not on the clipboard, so it is an empty picture, or gray under other layers;
// - an instance is one of its component where that was copied too, else the layers it shows;
// - a variable is a token where it comes to the value drawn, else that value (PasteVariables.ts);
// - a mask that is one plain shape under all a group holds clips it; any other is left out, and said;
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

interface CopiedLayers {
	readonly html: string
	/** how many layers they are, with those inside them */
	readonly count: number
	readonly came: Came
}

type Styles = ReadonlyArray<readonly [string, string]>

const px = (n: number) => `${r2(n)}px`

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

/** The color something with one is drawn in: a token where a variable gave it. */
type Tint = (holder: Rec, color: Rec | undefined, opacity?: number) => string
const tintIn =
	(variables: Variables, mode: string): Tint =>
	(holder, color, opacity = 1) =>
		variables.color(holder["colorVar"], color, opacity, mode)

/** Where a picture's file is, by the name an archive has for it; undefined for one that did not come. */
type PictureAt = (hash: string) => string | undefined
const noPictures: PictureAt = () => undefined

/** The name of a picture's file: its bytes' digest, as hex. */
const hashOf = (paint: Rec): string => {
	const hash = rec(paint["image"])?.["hash"]
	return Predicate.isUint8Array(hash)
		? [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("")
		: ""
}

const partSize = (part: number) => `${percent(part)}%`
/** CSS places a background by how much of the room it leaves is before it. */
const before = (shown: number, from: number) => (shown === 1 ? 0 : from / (1 - shown))

/**
 * A picture as it is laid in its layer: over all of it, whole in it, in tiles of its own size, or
 * the part of it that was cropped to, stretched over the layer.
 */
const picturedIn = (paint: Rec, address: string): Fill => {
	const fill = pictured(address)
	switch (str(paint["imageScaleMode"])) {
		case "FIT":
			return { ...fill, size: "contain" }
		case "TILE":
			return {
				...fill,
				size: `${px(num(paint["originalImageWidth"]) * num(paint["scale"], 1))} auto`,
				position: "0% 0%",
				repeat: "repeat",
			}
		case "STRETCH": {
			const [across, , , down, right, below] = matrixOf(paint)
			return across <= 0 || down <= 0
				? fill
				: {
						...fill,
						size: `${partSize(1 / across)} ${partSize(1 / down)}`,
						position: `${partSize(before(across, right))} ${partSize(before(down, below))}`,
					}
		}
		default:
			return fill
	}
}

/** One paint as a fill; none for a kind a design has no paint for. */
const fillOf = (
	tint: Tint,
	paint: Rec,
	width: number,
	height: number,
	pictureAt: PictureAt,
): ReadonlyArray<Fill> => {
	const type = str(paint["type"])
	const opacity = num(paint["opacity"], 1)
	if (type === "SOLID") {
		return [solid(tint(paint, rec(paint["color"]), opacity))]
	}
	if (isPicture(paint)) {
		const address = pictureAt(hashOf(paint))
		return [address === undefined ? solid(GRAY) : picturedIn(paint, address)]
	}
	const stops = type.startsWith("GRADIENT_") ? recs(paint["stops"]) : []
	if (stops.length === 0) {
		return []
	}
	const { shape, along } = runOf(paint, width, height)
	const ties = recs(paint["stopsVar"])
	return [
		graded({
			shape,
			space: null,
			stops: stops.map((stop, nth) => ({
				color: tint(ties[nth] ?? stop, rec(stop["color"]), opacity),
				at: along(num(stop["position"])),
			})),
		}),
	]
}

/** A layer's fills as a design keeps them: the one on top first. */
const fillsOf = (
	tint: Tint,
	paints: Value | undefined,
	width: number,
	height: number,
	pictureAt = noPictures,
): ReadonlyArray<Fill> =>
	visible(paints)
		.flatMap((paint) => fillOf(tint, paint, width, height, pictureAt))
		.toReversed()

/** The one color a stroke is drawn in: its top paint's, or the first of a gradient's. */
const strokeColor = (tint: Tint, node: Rec): string | undefined => {
	const paint = visible(node["strokePaints"]).at(-1)
	if (paint === undefined) {
		return undefined
	}
	return isPicture(paint)
		? GRAY
		: tint(
				paint,
				rec(paint["color"]) ?? rec(recs(paint["stops"])[0]?.["color"]),
				num(paint["opacity"], 1),
			)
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
const looksOf = (tint: Tint, node: Rec, on: "box" | "text" | "drawing"): Styles => {
	const shadows: Array<string> = []
	const filters: Array<string> = []
	const behind: Array<string> = []
	for (const effect of visible(node["effects"]).toReversed()) {
		const type = str(effect["type"])
		const offset = rec(effect["offset"])
		const blur = num(effect["radius"])
		const color = tint(effect, rec(effect["color"]))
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

const strokeOf = (tint: Tint, node: Rec): Stroke => {
	const color = strokeColor(tint, node)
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
type Around = (
	| { readonly _tag: "Page" }
	| { readonly _tag: "Flow"; readonly row: boolean; readonly takes: Sides }
	| { readonly _tag: "At"; readonly takes: Sides }
) & {
	/** the mode it is drawn in */
	readonly mode: string
}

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
const outlineOf = (blob: Uint8Array, [a, b, c, d, e, f]: Matrix = [1, 0, 0, 1, 0, 0]) => {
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
		const taken = Array.from({ length: step.points }, (_, nth) => {
			const x = view.getFloat32(at + nth * 8, true)
			const y = view.getFloat32(at + nth * 8 + 4, true)
			return { x: a * x + c * y + e, y: b * x + d * y + f }
		})
		at += step.points * 8
		points.push(...taken)
		parts.push(`${step.letter}${taken.map((point) => `${r2(point.x)} ${r2(point.y)}`).join(" ")}`)
	}
	return { path: parts.join(""), points }
}

const outlinesOf = (
	geometry: Value | undefined,
	blobs: ReadonlyArray<Uint8Array>,
	matrix?: Matrix,
) =>
	recs(geometry).flatMap((each) => {
		const blob = blobs[num(each["commandsBlob"], -1)]
		const outline = blob === undefined ? undefined : outlineOf(blob, matrix)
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
	tint: Tint,
	node: Rec,
	blobs: ReadonlyArray<Uint8Array>,
	width: number,
	height: number,
): { readonly svg: string; readonly over: number } | undefined => {
	const shape = outlinesOf(node["fillGeometry"], blobs)
	const stroke = strokeColor(tint, node)
	const edge = stroke === undefined ? [] : outlinesOf(node["strokeGeometry"], blobs)
	const weight = num(node["strokeWeight"], 1)
	const name = `fill-${guidOf(node["guid"]).replaceAll(":", "-")}`
	// the first painted is the lowest
	const inks = fillsOf(tint, node["fillPaints"], width, height)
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
const NOT_LAYERS = new Set(["VARIABLE", "VARIABLE_SET", "VARIABLE_OVERRIDE"])

/** A style too long for a layer to keep. */
const LONG = 2000

/**
 * What a mask lets through of the frame it is in, as a clip-path; undefined for one CSS can't clip
 * by: one that is faded, or drawn in more than one outline.
 */
const clipOf = (
	mask: Rec,
	blobs: ReadonlyArray<Uint8Array>,
	within: { readonly width: number; readonly height: number },
): string | undefined => {
	const solidly = visible(mask["fillPaints"]).some(
		(paint) =>
			isPicture(paint) ||
			(str(paint["type"]) === "SOLID" &&
				num(paint["opacity"], 1) * num(rec(paint["color"])?.["a"], 1) >= 0.999),
	)
	if (
		!solidly ||
		str(mask["maskType"]) === "LUMINANCE" ||
		num(mask["opacity"], 1) < 0.999 ||
		visible(mask["effects"]).length > 0
	) {
		return undefined
	}
	const type = str(mask["type"])
	const matrix = matrixOf(mask)
	const [a, b, c, d, left, top] = matrix
	const size = rec(mask["size"])
	const width = num(size?.["x"])
	const height = num(size?.["y"])
	const straight = [a - 1, b, c, d - 1].every((each) => Math.abs(each) < 0.001)
	if (straight && BOXES.has(type)) {
		const corners = CORNERS.map(([, key]) =>
			px(num(mask[`rectangle${key}CornerRadius`], num(mask["cornerRadius"]))),
		)
		const sides = [top, within.width - left - width, within.height - top - height, left].map(px)
		return `inset(${sides.join(" ")}${corners.every((each) => each === "0px") ? "" : ` round ${corners.join(" ")}`})`
	}
	if (straight && type === "ELLIPSE" && whole(mask)) {
		return `ellipse(${px(width / 2)} ${px(height / 2)} at ${px(left + width / 2)} ${px(top + height / 2)})`
	}
	const [outline, ...others] = outlinesOf(mask["fillGeometry"], blobs, matrix)
	const clip =
		outline === undefined || others.length > 0
			? undefined
			: `path(${outline.odd ? "evenodd, " : ""}"${outline.path}")`
	return clip === undefined || clip.length > LONG ? undefined : clip
}

const LAYER = { _tag: "Layer" } as const
/** Styles as a layer keeps them: the last said of each, and none that is empty. */
const styled = (styles: Styles) => new Map(styles.filter(([, value]) => value !== ""))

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

/** A layer straight on a page, and where it is there; drawn only when it is asked for. */
interface TopLayer {
	readonly name: string
	readonly left: number
	readonly top: number
	readonly width: number
	readonly height: number
	/** as it is, or undefined for one that draws nothing; a mask on a page is one */
	readonly draw: (at?: Styles) => Piece | undefined
	readonly mask: boolean
}

export interface ArchivePage {
	readonly id: string
	readonly name: string
	/** the color behind its layers; "" for one that says none */
	readonly background: string
	readonly tops: ReadonlyArray<TopLayer>
}

/** A design's pages, and the variables its layers name. */
interface ArchivePages {
	readonly pages: ReadonlyArray<ArchivePage>
	readonly variables: Variables
}

/** What a page takes of a layer: a frame, so what is none comes in one of its own, as large as it. */
const framed = (made: Piece, name: string, at: Styles): Piece =>
	made.kind === "frame"
		? { ...made, styles: new Map([...at, ...made.styles]) }
		: {
				...made,
				kind: "frame",
				id: `${made.id}-frame`,
				name: name === "" ? "Frame" : name,
				styles: styled([
					...at,
					["display", "flex"],
					["width", "fit-content"],
					["height", "fit-content"],
				]),
				content: "",
				inside: [{ ...made, hidden: false }],
				pictures: 0,
			}

/**
 * The pages in an archive, their layers ready to draw. A page only that app sees, which holds what
 * was used from elsewhere, is none of them. Throws an Error whose message says what was wrong.
 */
export const archivePages = (bytes: Uint8Array, pictureAt = noPictures): ArchivePages => {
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

	const variables = readVariables(nodes)

	/** `seen` holds the components being shown, so one that shows itself ends. */
	const draw = (
		given: Rec,
		around: Around,
		changes: ReadonlyArray<Changed>,
		seen: ReadonlySet<string>,
		extra: Styles = [],
	): Piece | undefined => {
		const node = changed(given, changes)
		const mode = variables.modeOf(node, around.mode)
		const tint = tintIn(variables, mode)
		const type = str(node["type"])
		const size = rec(node["size"])
		const width = r2(Math.max(0, num(size?.["x"])))
		const height = r2(Math.max(0, num(size?.["y"])))
		const spot = spotOf(matrixOf(node), width, height)
		const name = str(node["name"]).trim()
		const put: Around =
			around._tag === "Flow" && str(node["stackPositioning"]) === "ABSOLUTE"
				? { _tag: "At", takes: around.takes, mode: around.mode }
				: around
		const placed: Styles = [...placeStyles(put, spot), ...spot.turned, ...extra]
		const sized = (of: Rec) => sizeStyles(sizingOf(of, put), width, height, put)
		const paintedOf = (of: Rec) => fillsOf(tint, of["fillPaints"], width, height, pictureAt)
		const away = (paint: Rec) => isPicture(paint) && pictureAt(hashOf(paint)) === undefined
		const pictures = visible(node["fillPaints"]).filter(
			DRAWINGS.has(type) ? isPicture : away,
		).length
		const piece = (
			kind: Piece["kind"],
			called: string,
			styles: Styles,
			more: Partial<Piece> = {},
			of: Rec = node,
		): Piece => ({
			kind,
			id: guidOf(node["guid"]),
			name: called,
			styles: styled(variables.styles(of, styles, mode)),
			content: "",
			inside: [],
			hidden: node["visible"] === false,
			is: LAYER,
			pictures,
			masks: [],
			...more,
		})

		if (type === "TEXT" || NOTES.has(type)) {
			const words = str(rec(node["textData"])?.["characters"], str(node["characters"]))
			const inked = NOTES.has(type) ? [] : fillsOf(tint, node["fillPaints"], width, height)
			const written: Styles = [
				...typeOf(node),
				...writeFills(inked.length > 0 ? inked : [solid("#000000")], true),
			]
			const content = words.split(/\r\n|[\n\r\u2028\u2029]/u).join("\n")
			if (!NOTES.has(type)) {
				return words.trim() === ""
					? undefined
					: piece(
							"text",
							name === words ? "" : name,
							[...placed, ...sized(node), ...looksOf(tint, node, "text"), ...written],
							{ content },
						)
			}
			return piece(
				"frame",
				name === "" ? "Note" : name,
				[
					...placed,
					...sizeStyles({ width: "fixed", height: "fixed" }, width, height, put),
					["box-sizing", "border-box"],
					["display", "flex"],
					["align-items", "center"],
					["justify-content", "center"],
					...SIDES.map((side) => [`padding-${side}`, "16px"] as const),
					...writeFills(fillsOf(tint, node["fillPaints"], width, height), false),
					...cornersOf(node),
					...looksOf(tint, node, "box"),
				],
				{
					pictures: 0,
					inside:
						words.trim() === ""
							? []
							: [
									{
										...piece("text", name === words ? "" : name, written, { content }),
										id: `${guidOf(node["guid"])}-words`,
										hidden: false,
										pictures: 0,
									},
								],
				},
			)
		}

		if (BOXES.has(type) || (type === "ELLIPSE" && whole(node))) {
			const paints = visible(node["fillPaints"])
			const { styles: stroke } = strokeOf(tint, node)
			const box: Styles = [
				...placed,
				...sized(node),
				["box-sizing", "border-box"],
				...cornersOf(node),
				...stroke,
				...looksOf(tint, node, "box"),
			]
			// nothing but a picture: a picture with no file yet, for its person to choose one
			const [only] = paints
			const laid = only === undefined ? "" : str(only["imageScaleMode"])
			return only !== undefined &&
				paints.length === 1 &&
				isPicture(only) &&
				(pictures === 1 || !["STRETCH", "TILE"].includes(laid))
				? piece("image", name, [...box, ["object-fit", laid === "FIT" ? "contain" : "cover"]], {
						content: pictureAt(hashOf(only)) ?? "",
					})
				: piece("frame", name === "" ? (type === "ELLIPSE" ? "Ellipse" : "Rectangle") : name, [
						...box,
						...writeFills(paintedOf(node), false),
					])
		}

		if (DRAWINGS.has(type)) {
			const drawing = drawingOf(tint, node, blobs, width, height)
			if (drawing === undefined) {
				return undefined
			}
			const { svg, over } = drawing
			const margins: Styles =
				put._tag === "Flow" && over > 0
					? SIDES.map((side) => [`margin-${side}`, px(-over)] as const)
					: []
			return piece(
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
					...looksOf(tint, node, "drawing"),
				],
				{ content: svg },
			)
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
			return undefined
		}
		const borrowed =
			symbol === undefined
				? node
				: {
						...Object.fromEntries(Object.entries(symbol).filter(([key]) => !OWN.has(key))),
						...node,
					}
		const takes = strokeOf(tint, borrowed)
		const holds = holdsOf(borrowed)
		const within: Around =
			holds._tag === "Flex"
				? { _tag: "Flow", row: holds.row, takes: takes.takes, mode }
				: { _tag: "At", takes: takes.takes, mode }
		const overlap = Math.min(0, num(borrowed["stackSpacing"]))
		const itself = own.length > 0 || symbol === undefined || seen.has(shows)
		const holding = itself ? own : inside(symbol)
		const told = itself
			? changes
			: [
					{ by: changesOf(borrowed), way: [] },
					...changes.map((one) => ({ ...one, way: [...one.way, keyOf(given)] })),
				]
		const isMask = (one: Rec) => {
			const now = changed(one, told)
			return now["mask"] === true && now["visible"] !== false
		}
		const layers = drawAll(
			holding.filter((one) => !isMask(one)),
			within,
			told,
			itself ? seen : new Set([...seen, shows]),
			overlap,
		)
		const group = type === "FRAME" && node["resizeToFit"] === true
		const clips = FRAMES.has(type) && !group && borrowed["frameMaskDisabled"] !== true
		const fills = paintedOf(borrowed)
		// clipping the frame is masking what it holds only while it draws nothing of its own
		const masks = holding.filter(isMask).map((one) => changed(one, told))
		const [mask] = masks
		const clip =
			mask !== undefined &&
			masks.length === 1 &&
			holding[0] !== undefined &&
			isMask(holding[0]) &&
			fills.length === 0 &&
			takes.styles.length === 0 &&
			visible(borrowed["effects"]).length === 0
				? clipOf(mask, blobs, { width, height })
				: undefined
		return piece(
			"frame",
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
				["clip-path", clip ?? ""],
				...writeFills(fills, false),
				...cornersOf(borrowed),
				...takes.styles,
				// with nothing painted, its shadow is that of what is in it
				...looksOf(tint, borrowed, fills.length === 0 ? "drawing" : "box"),
				["mode", mode === around.mode ? "" : mode],
			],
			{
				inside: layers,
				pictures: visible(borrowed["fillPaints"]).filter(away).length,
				masks: clip === undefined ? masks.map((one) => str(one["name"]).trim() || "Mask") : [],
				is:
					type === "SYMBOL"
						? { _tag: "Component" }
						: symbol === undefined
							? LAYER
							: { _tag: "Instance", of: shows },
			},
			borrowed,
		)
	}

	/** What a frame holds. `overlap` is how far each in its flow lies over the last: no gap is less than none. */
	const drawAll = (
		those: ReadonlyArray<Rec>,
		around: Around,
		changes: ReadonlyArray<Changed>,
		seen: ReadonlySet<string>,
		overlap: number,
	): ReadonlyArray<Piece> => {
		const made: Array<Piece> = []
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

	const topOf = (node: Rec, pageMode: string): TopLayer => {
		const size = rec(node["size"])
		const width = Math.max(0, num(size?.["x"]))
		const height = Math.max(0, num(size?.["y"]))
		const { left, top } = spotOf(matrixOf(node), width, height)
		const mask = node["mask"] === true
		const name = str(node["name"]).trim()
		return {
			name,
			left,
			top,
			width,
			height,
			mask,
			draw: (at) => {
				if (mask) {
					return undefined
				}
				// A page has no mode in Kira. Its top frames, including wrappers, carry it.
				const mode = at === undefined ? DEFAULT_MODE : variables.modeOf(node, pageMode)
				const made = draw(node, { _tag: "Page", mode }, [], new Set())
				return at === undefined || made === undefined
					? made
					: framed(made, name, mode === DEFAULT_MODE ? at : [...at, ["mode", mode]])
			},
		}
	}
	return {
		pages: nodes
			.filter((node) => str(node["type"]) === "CANVAS" && node["internalOnly"] !== true)
			.toSorted(byPosition)
			.map((node) => {
				const mode = variables.modeOf(node, DEFAULT_MODE)
				return {
					id: guidOf(node["guid"]),
					name: str(node["name"]).trim(),
					background:
						rec(node["backgroundColor"]) === undefined || node["backgroundEnabled"] === false
							? ""
							: hex8(rec(node["backgroundColor"]), num(node["backgroundOpacity"], 1)),
					tops: inside(node)
						.filter((each) => !NOT_LAYERS.has(str(each["type"])))
						.map((each) => topOf(each, mode)),
				}
			}),
		variables,
	}
}

/**
 * The layers in a paste's archive as HTML, for where they go. Throws an Error whose message
 * says what was wrong.
 */
export const copiedLayers = (bytes: Uint8Array, spot: CopySpot): CopiedLayers => {
	const { pages, variables } = archivePages(bytes)
	const tops = pages.flatMap((each) => each.tops)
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
	const pieces = tops.flatMap((each): ReadonlyArray<Piece> => {
		const at: Styles | undefined =
			spot._tag === "Into"
				? undefined
				: spot.middle === null
					? []
					: [
							["left", `${Math.round(each.left - middle.x + spot.middle.x)}px`],
							["top", `${Math.round(each.top - middle.y + spot.middle.y)}px`],
						]
		const made = each.draw(at)
		return made === undefined ? [] : [made]
	})
	if (pieces.length === 0) {
		throw new Error("Nothing in that paste can be drawn here.")
	}
	const full = writePieces(pieces)
	// too much with what is hidden, it may still come without
	const pruned = full.count > CANVAS_OPS ? shownOnly(pieces) : pieces
	const written = pruned === pieces || pruned.length === 0 ? full : writePieces(pruned)
	const tokens = variables.namedIn(written.html)
	return {
		html: `${tokens.length === 0 ? "" : `<style>${themeCss(tokens)}</style>\n`}${written.html}`,
		count: written.count,
		came: {
			components: written.components,
			tokens: tokens.length,
			pictures: written.pictures,
			copies: written.copies,
			masks: [
				...tops.flatMap(({ mask, name }) => (mask ? [name || "Mask"] : [])),
				...written.masks,
			],
			hidden: written === full ? 0 : hiddenIn(pieces),
			plain: variables.plain(),
		},
	}
}
