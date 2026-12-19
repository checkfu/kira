import { pdfDocument } from "./Pdf.ts"
import { colorOf, parsePathData, parseTree, transformOf } from "./Svg.ts"
import type { SvgNode } from "./Svg.ts"
// the export compresses glyph pictures with this; reached through this chunk, only zlibSync ships, not all of fflate
export { zlibSync } from "fflate"

// An export's SVG (`sceneToSvg` in Export.ts) as a one-page PDF that keeps it vector: boxes, paths and
// lines stay shapes, gradients stay gradients, clipping and opacity hold, and text is text a reader can
// select and search, set in the standard sans (or mono) face, line for line as the canvas wraps it.
// Pictures come in at their own resolution, with their transparency. Drop shadows are drawn as soft
// rings. A blurred layer (a group whose filter blurs) has no vector form: a host that can draw it (a
// browser can) hands in its picture, in `blurredGroups` order, and it's placed where the layer was;
// without one the layer comes in sharp. Text outside the Latin-1 range has no glyph in the standard faces: a host
// that can draw it (a browser can) hands in a `GlyphPainter` and those runs come in as pictures; without
// one they're left out and counted. Pure: a browser resolves the pictures (`svgImages`) and hands them in.

/** A picture's pixels for the PDF: RGB, and alpha when it has any, each zlib-compressed. */
export interface PdfImage {
	readonly width: number
	readonly height: number
	readonly rgb: Uint8Array
	readonly alpha?: Uint8Array | undefined
}

/** A run of text the PDF's fonts can't set (symbols, other scripts, emoji), for a host to draw. */
export interface GlyphRun {
	readonly text: string
	readonly family: string
	readonly weight: number
	readonly italic: boolean
	/** CSS pixels, which are the PDF's points */
	readonly size: number
	/** a CSS color, alpha left to the PDF */
	readonly color: string
}

/** A drawn run: its picture, how far it advances, and how high its picture's top stands over the baseline. */
export interface DrawnRun {
	readonly image: PdfImage
	readonly width: number
	readonly height: number
	readonly top: number
}

/** Draws a run as a picture, or null when it can't: the run is then left out and counted. */
export type GlyphPainter = (run: GlyphRun) => DrawnRun | null

/** A blurred layer drawn by the host: its picture, over the box (in the group's own units) it covers. */
export interface BlurredPicture {
	readonly image: PdfImage
	readonly x: number
	readonly y: number
	readonly w: number
	readonly h: number
}

const blurs = (ids: ReadonlyMap<string, SvgNode>, n: SvgNode) =>
	n.tag === "g" &&
	(ids.get(refOf(n.attrs["filter"]) ?? "")?.children.some((c) => c.tag === "fegaussianblur") ??
		false)

/** The groups whose filter blurs, in document order: the order a host draws them in for `svgToPdf`. */
const blurredGroups = (
	root: SvgNode,
	ids: ReadonlyMap<string, SvgNode>,
): ReadonlyArray<SvgNode> => {
	const out: Array<SvgNode> = []
	const walk = (n: SvgNode) => {
		if (blurs(ids, n)) {
			out.push(n)
		}
		n.children.forEach(walk)
	}
	walk(root)
	return out
}

/** The pictures an export's SVG shows, by address, for a host to read. */
export const svgImages = (svg: string): ReadonlyArray<string> => {
	const out = new Set<string>()
	const walk = (n: SvgNode) => {
		const href = n.attrs["href"] ?? ""
		if (n.tag === "image" && href !== "") {
			out.add(href)
		}
		n.children.forEach(walk)
	}
	const root = parseTree(svg)
	if (root !== null) {
		walk(root)
	}
	return [...out]
}

// --- text in the standard faces -----------------------------------------------------------------------

// widths of the sans face's printable ASCII, from space (thousandths of the size)
const sansWidths = [
	278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
	556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
	611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
	667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
	222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]
/** A character's code in WinAnsi, by its code point. */
interface WinAnsiCodes {
	readonly [codePoint: number]: number
}

// the code points WinAnsi puts in 0x80–0x9F
const winAnsi: WinAnsiCodes = {
	0x20_ac: 0x80,
	0x20_1a: 0x82,
	0x01_92: 0x83,
	0x20_1e: 0x84,
	0x20_26: 0x85,
	0x20_20: 0x86,
	0x20_21: 0x87,
	0x02_c6: 0x88,
	0x20_30: 0x89,
	0x01_60: 0x8a,
	0x20_39: 0x8b,
	0x01_52: 0x8c,
	0x01_7d: 0x8e,
	0x20_18: 0x91,
	0x20_19: 0x92,
	0x20_1c: 0x93,
	0x20_1d: 0x94,
	0x20_22: 0x95,
	0x20_13: 0x96,
	0x20_14: 0x97,
	0x02_dc: 0x98,
	0x21_22: 0x99,
	0x01_61: 0x9a,
	0x20_3a: 0x9b,
	0x01_53: 0x9c,
	0x01_7e: 0x9e,
	0x01_78: 0x9f,
	0x22_12: 0x2d,
	0x20_09: 0x20,
	0x20_2f: 0x20,
	0x20_07: 0x20,
}
const wideCodes = new Set([0x85, 0x89, 0x97, 0x99, 0x8c, 0x9c])

/** Text as the standard faces' bytes; what they have no glyph for is counted, not written. */
const winAnsiBytes = (text: string) => {
	let out = "",
		missing = 0
	for (const ch of text) {
		const cp = ch.codePointAt(0) ?? 0
		const code = cp >= 0x20 && cp < 0x7f ? cp : cp >= 0xa0 && cp <= 0xff ? cp : winAnsi[cp]
		if (code === undefined) {
			missing += 1
		} else {
			out += String.fromCharCode(code)
		}
	}
	return { bytes: out, missing }
}

const widthOf = (bytes: string, mono: boolean, bold: boolean) => {
	if (mono) {
		return bytes.length * 600
	}
	let w = 0
	for (let i = 0; i < bytes.length; i++) {
		const c = bytes.charCodeAt(i)
		w += c >= 0x20 && c < 0x7f ? (sansWidths[c - 0x20] ?? 556) : wideCodes.has(c) ? 1000 : 556
	}
	return bold ? w * 1.07 : w
}

const pdfString = (bytes: string) =>
	`(${bytes
		.replaceAll(/[\\()]/gu, (c) => `\\${c}`)
		.replaceAll("\r", String.raw`\r`)
		.replaceAll("\n", String.raw`\n`)})`

const faces = [
	"Helvetica",
	"Helvetica-Bold",
	"Helvetica-Oblique",
	"Helvetica-BoldOblique",
	"Courier",
	"Courier-Bold",
	"Courier-Oblique",
	"Courier-BoldOblique",
]
const faceOf = (family: string, weight: number, italic: boolean) => {
	const mono = /mono|code|courier|menlo|consolas/iu.test(family)
	return {
		name: `/F${(mono ? 4 : 0) + (weight >= 600 ? 1 : 0) + (italic ? 2 : 0) + 1}`,
		mono,
		bold: weight >= 600,
	}
}

// --- numbers, colors, paths -------------------------------------------------------------------------

const fmt = (v: number) => {
	const r = Math.round(v * 1000) / 1000
	return Object.is(r, -0) ? "0" : String(r)
}
const num = (s: string | undefined, fallback = 0) => {
	const n = Number.parseFloat(s ?? "")
	return Number.isFinite(n) ? n : fallback
}

type Rgb = { readonly r: number; readonly g: number; readonly b: number; readonly a: number }
type ColorFilter = (c: Rgb) => Rgb

const rgbOf = (value: string | undefined, filter: ColorFilter | null): Rgb | null => {
	if (value === undefined || value === "none" || value === "transparent") {
		return null
	}
	const c = colorOf(value)
	if (c === null) {
		return null
	}
	const n = Number.parseInt(c.color.slice(1), 16)
	const rgb = {
		r: ((n >> 16) & 255) / 255,
		g: ((n >> 8) & 255) / 255,
		b: (n & 255) / 255,
		a: c.alpha,
	}
	return filter === null ? rgb : filter(rgb)
}

const clampUnit = (v: number) => Math.max(0, Math.min(1, v))

/** A CSS `invert(p) hue-rotate(d)` filter (how a dark export turns a board's colors) as a color change. */
const cssFilter = (style: string): ColorFilter | null => {
	const inv = /invert\(\s*([\d.]+)(%?)\s*\)/u.exec(style)
	const hue = /hue-rotate\(\s*(-?[\d.]+)deg\s*\)/u.exec(style)
	if (inv === null && hue === null) {
		return null
	}
	const p = inv === null ? 0 : Number(inv[1]) / (inv[2] === "%" ? 100 : 1)
	const rad = ((hue === null ? 0 : Number(hue[1])) * Math.PI) / 180
	const cos = Math.cos(rad),
		sin = Math.sin(rad)
	const m = [
		0.213 + cos * 0.787 - sin * 0.213,
		0.715 - cos * 0.715 - sin * 0.715,
		0.072 - cos * 0.072 + sin * 0.928,
		0.213 - cos * 0.213 + sin * 0.143,
		0.715 + cos * 0.285 + sin * 0.14,
		0.072 - cos * 0.072 - sin * 0.283,
		0.213 - cos * 0.213 - sin * 0.787,
		0.715 - cos * 0.715 + sin * 0.715,
		0.072 + cos * 0.928 + sin * 0.072,
	] as const
	const toward = (v: number) => p * (1 - v) + (1 - p) * v
	return (c) => {
		const [r, g, b] = [toward(c.r), toward(c.g), toward(c.b)]
		return {
			r: clampUnit(m[0] * r + m[1] * g + m[2] * b),
			g: clampUnit(m[3] * r + m[4] * g + m[5] * b),
			b: clampUnit(m[6] * r + m[7] * g + m[8] * b),
			a: c.a,
		}
	}
}

const K = 0.5523
const rectPath = (x: number, y: number, w: number, h: number, r: number) => {
	if (w <= 0 || h <= 0) {
		return ""
	}
	const q = Math.min(Math.max(0, r), w / 2, h / 2)
	if (q === 0) {
		return `${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)} re`
	}
	const k = q * K
	return [
		`${fmt(x + q)} ${fmt(y)} m`,
		`${fmt(x + w - q)} ${fmt(y)} l`,
		`${fmt(x + w - q + k)} ${fmt(y)} ${fmt(x + w)} ${fmt(y + q - k)} ${fmt(x + w)} ${fmt(y + q)} c`,
		`${fmt(x + w)} ${fmt(y + h - q)} l`,
		`${fmt(x + w)} ${fmt(y + h - q + k)} ${fmt(x + w - q + k)} ${fmt(y + h)} ${fmt(x + w - q)} ${fmt(y + h)} c`,
		`${fmt(x + q)} ${fmt(y + h)} l`,
		`${fmt(x + q - k)} ${fmt(y + h)} ${fmt(x)} ${fmt(y + h - q + k)} ${fmt(x)} ${fmt(y + h - q)} c`,
		`${fmt(x)} ${fmt(y + q)} l`,
		`${fmt(x)} ${fmt(y + q - k)} ${fmt(x + q - k)} ${fmt(y)} ${fmt(x + q)} ${fmt(y)} c`,
		"h",
	].join("\n")
}
const ellipsePath = (cx: number, cy: number, rx: number, ry: number) => {
	if (rx <= 0 || ry <= 0) {
		return ""
	}
	const kx = rx * K,
		ky = ry * K
	return [
		`${fmt(cx + rx)} ${fmt(cy)} m`,
		`${fmt(cx + rx)} ${fmt(cy + ky)} ${fmt(cx + kx)} ${fmt(cy + ry)} ${fmt(cx)} ${fmt(cy + ry)} c`,
		`${fmt(cx - kx)} ${fmt(cy + ry)} ${fmt(cx - rx)} ${fmt(cy + ky)} ${fmt(cx - rx)} ${fmt(cy)} c`,
		`${fmt(cx - rx)} ${fmt(cy - ky)} ${fmt(cx - kx)} ${fmt(cy - ry)} ${fmt(cx)} ${fmt(cy - ry)} c`,
		`${fmt(cx + kx)} ${fmt(cy - ry)} ${fmt(cx + rx)} ${fmt(cy - ky)} ${fmt(cx + rx)} ${fmt(cy)} c`,
		"h",
	].join("\n")
}
const dataPath = (d: string) =>
	parsePathData(d)
		.filter((sub) => sub.nodes.length > 0)
		.map((sub) => {
			const nodes = sub.nodes
			const [first] = nodes
			if (first === undefined) {
				return ""
			}
			const seg = (a: (typeof nodes)[number], b: (typeof nodes)[number]) =>
				a.out === undefined && b.in === undefined
					? `${fmt(b.x)} ${fmt(b.y)} l`
					: `${fmt(a.x + (a.out?.x ?? 0))} ${fmt(a.y + (a.out?.y ?? 0))} ${fmt(b.x + (b.in?.x ?? 0))} ${fmt(b.y + (b.in?.y ?? 0))} ${fmt(b.x)} ${fmt(b.y)} c`
			const runs = nodes.slice(1).map((b, i) => seg(nodes[i] ?? b, b))
			if (sub.closed && nodes.length > 1) {
				runs.push(seg(nodes.at(-1) ?? first, first), "h")
			}
			return [`${fmt(first.x)} ${fmt(first.y)} m`, ...runs].join("\n")
		})
		.join("\n")

/** An element's outline as PDF path operators, in its own space; empty for what has none. */
const outline = (n: SvgNode) => {
	const a = n.attrs
	switch (n.tag) {
		case "rect": {
			const w = num(a["width"]),
				h = num(a["height"])
			return rectPath(num(a["x"]), num(a["y"]), w, h, num(a["rx"] ?? a["ry"]))
		}
		case "ellipse":
			return ellipsePath(num(a["cx"]), num(a["cy"]), num(a["rx"]), num(a["ry"]))
		case "circle":
			return ellipsePath(num(a["cx"]), num(a["cy"]), num(a["r"]), num(a["r"]))
		case "path":
			return dataPath(a["d"] ?? "")
		case "line":
			return `${fmt(num(a["x1"]))} ${fmt(num(a["y1"]))} m ${fmt(num(a["x2"]))} ${fmt(num(a["y2"]))} l`
		default:
			return ""
	}
}

// --- the walk -----------------------------------------------------------------------------------------

interface Writer {
	readonly ops: Array<string>
	readonly alphas: Map<string, string>
	readonly shadings: Array<string>
	/** soft masks: a gradient's stop opacities as a gray shading, or an SVG mask's shapes; drawn in `box` */
	readonly masks: Array<{ readonly shading?: string; readonly draw: string; readonly box: string }>
	/** see-through groups: what they draw, faded together as one */
	readonly groups: Array<string>
	readonly images: ReadonlyMap<string, PdfImage>
	readonly used: Map<string, string>
	readonly ids: ReadonlyMap<string, SvgNode>
	readonly glyphs: GlyphPainter | undefined
	/** runs and blurred layers drawn as pictures, after the SVG's own pictures */
	readonly drawn: Array<PdfImage>
	/** the host's picture of each blurred group */
	readonly blurred: ReadonlyMap<SvgNode, BlurredPicture>
	missing: number
}

const alphaOp = (w: Writer, fill: number, stroke: number) => {
	if (fill >= 0.999 && stroke >= 0.999) {
		return
	}
	const key = `${fmt(fill)}/${fmt(stroke)}`
	let name = w.alphas.get(key)
	if (name === undefined) {
		name = `/GA${w.alphas.size}`
		w.alphas.set(key, name)
	}
	w.ops.push(`${name} gs`)
}
const rgbOp = (c: Rgb, op: "rg" | "RG") => `${fmt(c.r)} ${fmt(c.g)} ${fmt(c.b)} ${op}`
const refOf = (paint: string | undefined) => /^url\(\s*#([^)\s]+)\s*\)$/u.exec(paint ?? "")?.[1]

/**
 * A linear gradient as an axial shading over its line, or a radial one as a shading between circles (its
 * `gradientTransform` as `matrix`, for the page to apply first), its stops as one function.
 */
const shadingOf = (
	w: Writer,
	grad: SvgNode,
	filter: ColorFilter | null,
): {
	readonly name: string
	readonly alpha: number
	readonly mask?: string
	readonly matrix?: string
} | null => {
	const stops = grad.children
		.filter((c) => c.tag === "stop")
		.flatMap((s) => {
			const c = rgbOf(s.attrs["stop-color"], filter)
			return c === null ? [] : [{ at: Math.max(0, Math.min(1, num(s.attrs["offset"]))), c }]
		})
		.sort((x, y) => x.at - y.at)
	const first = stops[0]
	if (first === undefined) {
		return null
	}
	if (first.at > 0) {
		stops.unshift({ ...first, at: 0 })
	}
	const last = stops.at(-1) ?? first
	if (last.at < 1) {
		stops.push({ ...last, at: 1 })
	}
	const fnOf = (channels: (c: Rgb) => ReadonlyArray<number>) => {
		const runs = stops.slice(1).map(
			(s, i) =>
				`<< /FunctionType 2 /Domain [0 1] /C0 [${channels((stops[i] ?? s).c)
					.map(fmt)
					.join(" ")}] /C1 [${channels(s.c).map(fmt).join(" ")}] /N 1 >>`,
		)
		return runs.length === 1
			? (runs[0] ?? "")
			: `<< /FunctionType 3 /Domain [0 1] /Functions [${runs.join(" ")}] /Bounds [${stops
					.slice(1, -1)
					.map((s) => fmt(s.at))
					.join(" ")}] /Encode [${runs.map(() => "0 1").join(" ")}] >>`
	}
	const a = grad.attrs
	const radial = grad.tag === "radialgradient"
	const type = radial ? 3 : 2
	// a radial gradient's circle sits well inside positive coordinates (its transform moves it back): a
	// renderer may cut a soft mask's box at the origin
	const r = num(a["r"], 0.5),
		shift = radial ? r * 10 + 1 : 0
	const cx = num(a["cx"], 0.5) + shift,
		cy = num(a["cy"], 0.5) + shift
	const coords = radial
		? `/Coords [${[cx, cy, 0, cx, cy, r].map(fmt).join(" ")}]`
		: `/Coords [${[a["x1"], a["y1"], a["x2"], a["y2"]].map((v) => fmt(num(v))).join(" ")}]`
	const matrix = radial
		? `${a["gradientTransform"] === undefined ? "" : `${transformOf(a["gradientTransform"]).map(fmt).join(" ")} cm\n`}1 0 0 1 ${fmt(-shift)} ${fmt(-shift)} cm`
		: undefined
	const name = `/Sh${w.shadings.length}`
	w.shadings.push(
		`${name} << /ShadingType ${type} /ColorSpace /DeviceRGB ${coords} /Function ${fnOf((c) => [c.r, c.g, c.b])} /Extend [true true] >>`,
	)
	const top = Math.max(...stops.map((s) => s.c.a))
	if (stops.every((s) => Math.abs(s.c.a - top) < 0.001)) {
		return { name, alpha: top, ...(matrix !== undefined && { matrix }) }
	}
	// stops that fade: their opacities, as a gray shading along the same line, mask the colors
	// the mask covers what the line could reach, and no more: a renderer may clip a vast box
	const [x1, y1, x2, y2] = radial
		? [cx - r, cy - r, cx + r, cy + r]
		: [num(a["x1"]), num(a["y1"]), num(a["x2"]), num(a["y2"])]
	const reach = radial ? r * 9 : (Math.abs(x2 - x1) + Math.abs(y2 - y1)) * 2 + 1
	const box = [
		Math.min(x1, x2) - reach,
		Math.min(y1, y2) - reach,
		Math.max(x1, x2) + reach,
		Math.max(y1, y2) + reach,
	]
		.map(fmt)
		.join(" ")
	w.masks.push({
		shading: `<< /ShadingType ${type} /ColorSpace /DeviceGray ${coords} /Function ${fnOf((c) => [c.a])} /Extend [true true] >>`,
		draw: "/A sh",
		box,
	})
	return {
		name,
		alpha: 1,
		mask: `/SM${w.masks.length - 1}`,
		...(matrix !== undefined && { matrix }),
	}
}

interface Paint {
	readonly fill: string | undefined
	readonly stroke: string | undefined
}

const strokeSetup = (w: Writer, n: SvgNode) => {
	const a = n.attrs
	const width = num(a["stroke-width"], 1)
	w.ops.push(`${fmt(width)} w`)
	const cap = a["stroke-linecap"],
		join = a["stroke-linejoin"]
	w.ops.push(
		`${cap === "round" ? 1 : cap === "square" ? 2 : 0} J`,
		`${join === "round" ? 1 : join === "bevel" ? 2 : 0} j`,
	)
	const dash = (a["stroke-dasharray"] ?? "")
		.split(/[\s,]+/u)
		.filter((v) => v !== "")
		.map(Number)
		.filter(Number.isFinite)
	if (dash.some((v) => v > 0)) {
		// a dot is a zero-length dash with round ends
		if (dash[0] === 0) {
			w.ops.push("1 J")
		}
		w.ops.push(`[${dash.map(fmt).join(" ")}] 0 d`)
	}
}

/** Fills and strokes one element's outline, with what it inherited. */
const drawShape = (
	w: Writer,
	n: SvgNode,
	paint: Paint,
	alpha: number,
	filter: ColorFilter | null,
) => {
	const path = outline(n)
	if (path === "") {
		return
	}
	const evenOdd = n.attrs["fill-rule"] === "evenodd"
	const fill = n.attrs["fill"] ?? paint.fill ?? "#000000"
	const stroke = n.attrs["stroke"] ?? paint.stroke
	const grad = refOf(fill)
	const def = grad === undefined ? undefined : w.ids.get(grad)
	if (def?.tag === "pattern") {
		// a pattern's shapes (an angular gradient's wedges), cut to the outline
		w.ops.push("q", path, evenOdd ? "W* n" : "W n")
		for (const k of def.children) {
			walk(w, k, { fill: undefined, stroke: undefined }, alpha, filter)
		}
		w.ops.push("Q")
	} else if (grad !== undefined) {
		const sh = def === undefined ? null : shadingOf(w, def, filter)
		if (sh !== null) {
			w.ops.push("q", path, evenOdd ? "W* n" : "W n")
			if (sh.matrix !== undefined) {
				w.ops.push(sh.matrix)
			}
			if (sh.mask !== undefined) {
				w.ops.push(`${sh.mask} gs`)
			}
			alphaOp(w, sh.alpha * alpha, 1)
			w.ops.push(`${sh.name} sh`, "Q")
		}
	} else {
		const c = rgbOf(fill, filter)
		if (c !== null && c.a * alpha > 0) {
			w.ops.push("q")
			alphaOp(w, c.a * alpha, 1)
			w.ops.push(rgbOp(c, "rg"), path, evenOdd ? "f*" : "f", "Q")
		}
	}
	const s = rgbOf(stroke, filter)
	if (s !== null && num(n.attrs["stroke-width"], 1) > 0 && s.a * alpha > 0) {
		w.ops.push("q")
		alphaOp(w, 1, s.a * alpha)
		strokeSetup(w, n)
		w.ops.push(rgbOp(s, "RG"), path, "S", "Q")
	}
}

/** A drop shadow without a blur filter: the shapes in the shadow's color, offset, in rings that fade out. */
const drawShadow = (
	w: Writer,
	kids: ReadonlyArray<SvgNode>,
	fx: SvgNode,
	alpha: number,
	filter: ColorFilter | null,
) => {
	const a = fx.attrs
	const c = rgbOf(a["flood-color"] ?? "#000000", filter)
	if (c === null || c.a * alpha <= 0) {
		return
	}
	const blur = num(a["stdDeviation"]) * 2
	const rings = blur <= 0 ? 1 : 6
	const paths = kids
		.flatMap((k) => (k.attrs["transform"] === undefined ? [outline(k)] : []))
		.filter((p) => p !== "")
	if (paths.length === 0) {
		return
	}
	w.ops.push("q", `1 0 0 1 ${fmt(num(a["dx"]))} ${fmt(num(a["dy"]))} cm`, "1 j")
	for (let i = rings; i >= 1; i--) {
		w.ops.push("q")
		alphaOp(w, (c.a * alpha) / rings, (c.a * alpha) / rings)
		w.ops.push(
			rgbOp(c, "rg"),
			rgbOp(c, "RG"),
			`${fmt((blur * i) / rings)} w`,
			...paths,
			blur <= 0 ? "f" : "B",
			"Q",
		)
	}
	w.ops.push("Q")
}

/** Text cut where the fonts' characters give way to others, so each run is set or drawn whole. */
const runsOf = (text: string): ReadonlyArray<string> => {
	const out: Array<string> = []
	let run = "",
		setting: boolean | null = null
	for (const ch of text) {
		// a joiner or a variation selector goes with the character before it
		const cp = ch.codePointAt(0) ?? 0
		const joins =
			cp === 0x20_0d || cp === 0xfe_0e || cp === 0xfe_0f || (cp >= 0x1_f3_fb && cp <= 0x1_f3_ff)
		const sets: boolean | null = joins ? setting : winAnsiBytes(ch).missing === 0
		if (setting !== null && sets !== setting) {
			out.push(run)
			run = ""
		}
		run += ch
		setting = sets
	}
	if (run !== "") {
		out.push(run)
	}
	return out
}

const drawText = (
	w: Writer,
	n: SvgNode,
	paint: Paint,
	alpha: number,
	filter: ColorFilter | null,
) => {
	const a = n.attrs
	const c = rgbOf(a["fill"] ?? paint.fill ?? "#000000", filter)
	if (c === null || c.a * alpha <= 0) {
		return
	}
	const size = num(a["font-size"], 16)
	const face = faceOf(
		a["font-family"] ?? "",
		num(a["font-weight"], 400),
		a["font-style"] === "italic",
	)
	const spacing = num(a["letter-spacing"])
	const anchor = a["text-anchor"] ?? "start"
	// the export hangs each line from its top; the alphabetic baseline sits about 0.78 of the size below
	const drop = a["dominant-baseline"] === "hanging" ? size * 0.78 : 0
	const decoration = a["text-decoration"]
	const lines = n.children.some((k) => k.tag === "tspan")
		? n.children
				.filter((k) => k.tag === "tspan")
				.map((k) => ({ text: k.text, x: k.attrs["x"], dy: num(k.attrs["dy"]) }))
		: [{ text: n.text, x: a["x"], dy: 0 }]
	let y = num(a["y"])
	const color = `rgb(${Math.round(c.r * 255)} ${Math.round(c.g * 255)} ${Math.round(c.b * 255)})`
	const weight = num(a["font-weight"], 400),
		italic = a["font-style"] === "italic",
		family = a["font-family"] ?? ""
	w.ops.push("q")
	alphaOp(w, c.a * alpha, c.a * alpha)
	w.ops.push(rgbOp(c, "rg"), rgbOp(c, "RG"))
	for (const line of lines) {
		y += line.dy
		// set in the font where it can be, drawn as a picture where it can't
		const parts = runsOf(line.text).flatMap(
			(
				run,
			): ReadonlyArray<
				| { readonly bytes: string; readonly width: number }
				| { readonly drawn: DrawnRun; readonly width: number }
			> => {
				const { bytes, missing } = winAnsiBytes(run)
				if (missing === 0) {
					return [
						{
							bytes,
							width: (widthOf(bytes, face.mono, face.bold) * size) / 1000 + spacing * bytes.length,
						},
					]
				}
				const drawn = w.glyphs?.({ text: run, family, weight, italic, size, color }) ?? null
				if (drawn === null) {
					w.missing += missing
					return []
				}
				return [{ drawn, width: drawn.width + spacing * Array.from(run).length }]
			},
		)
		if (parts.every((p) => "bytes" in p && p.bytes.trim() === "")) {
			continue
		}
		const width = parts.reduce((sum, p) => sum + p.width, 0)
		const x0 = num(line.x ?? a["x"])
		const x = anchor === "middle" ? x0 - width / 2 : anchor === "end" ? x0 - width : x0
		const base = y + drop
		let at = x
		for (const part of parts) {
			if ("bytes" in part) {
				w.ops.push(
					"BT",
					`${face.name} ${fmt(size)} Tf`,
					...(spacing === 0 ? [] : [`${fmt(spacing)} Tc`]),
					`1 0 0 -1 ${fmt(at)} ${fmt(base)} Tm`,
					`${pdfString(part.bytes)} Tj`,
					"ET",
				)
			} else {
				w.drawn.push(part.drawn.image)
				const top = base - part.drawn.top
				w.ops.push(
					"q",
					`${fmt(part.drawn.width)} 0 0 ${fmt(-part.drawn.height)} ${fmt(at)} ${fmt(top + part.drawn.height)} cm`,
					`/Im${w.images.size + w.drawn.length - 1} Do`,
					"Q",
				)
			}
			at += part.width
		}
		if (decoration === "underline" || decoration === "line-through") {
			const at = decoration === "underline" ? base + size * 0.12 : base - size * 0.28
			w.ops.push(`${fmt(x)} ${fmt(at - size * 0.03)} ${fmt(width)} ${fmt(size * 0.06)} re`, "f")
		}
	}
	w.ops.push("Q")
	w.used.set(face.name, faces[Number(face.name.slice(2)) - 1] ?? face.name)
}

/** A picture, covering its box as `slice` does, cut to the box. */
const drawImage = (w: Writer, n: SvgNode, alpha: number) => {
	const a = n.attrs
	const img = w.images.get(a["href"] ?? "")
	const bw = num(a["width"]),
		bh = num(a["height"])
	if (img === undefined || bw <= 0 || bh <= 0 || img.width <= 0 || img.height <= 0) {
		return
	}
	const x = num(a["x"]),
		y = num(a["y"])
	const slice = (a["preserveAspectRatio"] ?? "").includes("slice")
	const scale = slice
		? Math.max(bw / img.width, bh / img.height)
		: Math.min(bw / img.width, bh / img.height)
	const dw = img.width * scale,
		dh = img.height * scale
	const dx = x + (bw - dw) / 2,
		dy = y + (bh - dh) / 2
	w.ops.push("q", `${fmt(x)} ${fmt(y)} ${fmt(bw)} ${fmt(bh)} re W n`)
	alphaOp(w, alpha, alpha)
	w.ops.push(
		`${fmt(dw)} 0 0 ${fmt(-dh)} ${fmt(dx)} ${fmt(dy + dh)} cm`,
		`/Im${[...w.images.keys()].indexOf(a["href"] ?? "")} Do`,
		"Q",
	)
}

const skip = new Set([
	"defs",
	"clippath",
	"lineargradient",
	"radialgradient",
	"filter",
	"mask",
	"pattern",
	"style",
	"title",
	"desc",
	"metadata",
	"symbol",
	"marker",
	"script",
])

const walk = (
	w: Writer,
	n: SvgNode,
	inherited: Paint,
	alpha: number,
	filter: ColorFilter | null,
): void => {
	if (skip.has(n.tag) || n.attrs["display"] === "none" || n.attrs["visibility"] === "hidden") {
		return
	}
	const a = n.attrs
	const own = alpha * Math.max(0, Math.min(1, num(a["opacity"], 1)))
	if (own <= 0) {
		return
	}
	const paint: Paint = {
		fill: a["fill"] ?? inherited.fill,
		stroke: a["stroke"] ?? inherited.stroke,
	}
	const tint = (a["style"] ?? "").includes("filter")
		? (cssFilter(a["style"] ?? "") ?? filter)
		: filter
	const clip = w.ids.get(refOf(a["clip-path"]) ?? "")
	w.ops.push("q")
	if (a["transform"] !== undefined) {
		w.ops.push(`${transformOf(a["transform"]).map(fmt).join(" ")} cm`)
	}
	if (clip !== undefined) {
		const paths = clip.children.map(outline).filter((p) => p !== "")
		w.ops.push(...(paths.length === 0 ? ["0 0 0 0 re"] : paths), "W n")
	}
	const blurred = w.blurred.get(n)
	if (blurred !== undefined) {
		// the picture holds the whole filter's result, its shadows included
		w.drawn.push(blurred.image)
		alphaOp(w, own, own)
		w.ops.push(
			`${fmt(blurred.w)} 0 0 ${fmt(-blurred.h)} ${fmt(blurred.x)} ${fmt(blurred.y + blurred.h)} cm`,
			`/Im${w.images.size + w.drawn.length - 1} Do`,
		)
	} else if (n.tag === "g" || n.tag === "svg" || n.tag === "a") {
		const fx = w.ids.get(refOf(a["filter"]) ?? "")
		const shadow = fx?.children.find((c) => c.tag === "fedropshadow")
		// a see-through group of several fades as one, as SVG draws it: where its parts meet or overlap,
		// fading each would show seams and darker laps
		// a luminance mask (an angular gradient's stop opacities): its shapes in gray, as a soft mask over
		// the group as one, as SVG masks it; masking each part would mask their laps twice
		const mask = w.ids.get(refOf(a["mask"]) ?? "")
		let masked = ""
		if (mask?.tag === "mask") {
			const at = w.ops.length
			for (const k of mask.children) {
				walk(w, k, { fill: undefined, stroke: undefined }, 1, null)
			}
			const m = mask.attrs
			const x = num(m["x"]),
				y = num(m["y"])
			w.masks.push({
				draw: w.ops.splice(at).join("\n"),
				box: [x, y, x + num(m["width"]), y + num(m["height"])].map(fmt).join(" "),
			})
			masked = `/SM${w.masks.length - 1} gs`
		}
		const together = masked !== "" || (num(a["opacity"], 1) < 1 && n.children.length > 1)
		const from = w.ops.length
		const inner = together ? 1 : own
		if (shadow !== undefined) {
			drawShadow(w, n.children, shadow, inner, tint)
		}
		for (const k of n.children) {
			walk(w, k, paint, inner, tint)
		}
		if (together) {
			w.groups.push(w.ops.splice(from).join("\n"))
			if (masked !== "") {
				w.ops.push(masked)
			}
			alphaOp(w, own, own)
			w.ops.push(`/Fm${w.groups.length - 1} Do`)
		}
	} else if (n.tag === "text") {
		drawText(w, n, paint, own, tint)
	} else if (n.tag === "image") {
		drawImage(w, n, own)
	} else {
		drawShape(w, n, paint, own, tint)
	}
	w.ops.push("Q")
}

const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 255)

/**
 * An export's SVG as a one-page PDF its size (a CSS pixel to a point, as design files print), with `images` for its pictures by
 * address and `blurred` for its blurred layers, in document order (null for one the host couldn't draw). Says how many
 * characters it couldn't set. Null for what isn't SVG.
 */
export const svgToPdf = (
	svg: string,
	images: ReadonlyMap<string, PdfImage> = new Map(),
	glyphs?: GlyphPainter,
	blurred: ReadonlyArray<BlurredPicture | null> = [],
): { readonly bytes: Uint8Array; readonly missing: number } | null => {
	const root = parseTree(svg)
	if (root === null) {
		return null
	}
	const ids = new Map<string, SvgNode>()
	const index = (n: SvgNode) => {
		if (n.attrs["id"] !== undefined) {
			ids.set(n.attrs["id"], n)
		}
		n.children.forEach(index)
	}
	index(root)
	const view = (root.attrs["viewBox"] ?? "").split(/[\s,]+/u).map(Number)
	const w = num(root.attrs["width"], view[2] ?? 0),
		h = num(root.attrs["height"], view[3] ?? 0)
	if (!(w > 0 && h > 0)) {
		return null
	}
	const pictured = new Map(
		blurredGroups(root, ids).flatMap((g, i) => {
			const pic = blurred[i]
			return pic === undefined || pic === null ? [] : [[g, pic] as const]
		}),
	)
	const writer: Writer = {
		ops: [],
		alphas: new Map(),
		shadings: [],
		masks: [],
		groups: [],
		images,
		used: new Map(),
		ids,
		glyphs,
		drawn: [],
		blurred: pictured,
		missing: 0,
	}
	// the page is y-down in CSS pixels, as the SVG is
	writer.ops.push(`1 0 0 -1 0 ${fmt(h)} cm`)
	const [vx = 0, vy = 0, vw = 0, vh = 0] = view
	if (view.length === 4 && view.every(Number.isFinite) && vw > 0 && vh > 0) {
		writer.ops.push(
			`${fmt(w / vw)} 0 0 ${fmt(h / vh)} ${fmt((-vx * w) / vw)} ${fmt((-vy * h) / vh)} cm`,
		)
	}
	for (const k of root.children) {
		walk(writer, k, { fill: root.attrs["fill"], stroke: root.attrs["stroke"] }, 1, null)
	}

	const content = writer.ops.join("\n")
	const fonts = [...writer.used]
	const pictures = [...images.values(), ...writer.drawn]
	// objects: catalog, pages, page, content, fonts, the masks' forms, each picture and its alpha, then the groups' forms
	const fontAt = 5
	const maskAt = fontAt + fonts.length
	const pictureAt = maskAt + writer.masks.length
	const pictureObjects: Array<ReadonlyArray<Uint8Array>> = []
	const pictureRefs: Array<string> = []
	pictures.forEach((img, i) => {
		const at = pictureAt + pictureObjects.length
		pictureRefs.push(`/Im${i} ${at} 0 R`)
		const mask = img.alpha === undefined ? "" : ` /SMask ${at + 1} 0 R`
		pictureObjects.push([
			latin1(
				`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${img.rgb.length}${mask} >>\nstream\n`,
			),
			img.rgb,
			latin1("\nendstream"),
		])
		if (img.alpha !== undefined) {
			pictureObjects.push([
				latin1(
					`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${img.alpha.length} >>\nstream\n`,
				),
				img.alpha,
				latin1("\nendstream"),
			])
		}
	})
	const groupAt = pictureAt + pictureObjects.length
	const groupRefs = writer.groups.map((_, i) => `/Fm${i} ${groupAt + i} 0 R`)
	const resources = [
		fonts.length === 0
			? ""
			: `/Font << ${fonts.map(([name], i) => `${name} ${fontAt + i} 0 R`).join(" ")} >>`,
		writer.alphas.size === 0 && writer.masks.length === 0
			? ""
			: `/ExtGState << ${[
					...[...writer.alphas].map(([key, name]) => {
						const [f, s] = key.split("/")
						return `${name} << /ca ${f} /CA ${s} >>`
					}),
					...writer.masks.map(
						(_, i) => `/SM${i} << /SMask << /Type /Mask /S /Luminosity /G ${maskAt + i} 0 R >> >>`,
					),
				].join(" ")} >>`,
		writer.shadings.length === 0 ? "" : `/Shading << ${writer.shadings.join(" ")} >>`,
		pictureRefs.length + groupRefs.length === 0
			? ""
			: `/XObject << ${[...pictureRefs, ...groupRefs].join(" ")} >>`,
	]
		.filter((r) => r !== "")
		.join(" ")
	// a mask of shapes draws with the page's resources
	const maskObjects = writer.masks.map(({ shading, draw, box }) => [
		latin1(
			`<< /Type /XObject /Subtype /Form /BBox [${box}] /Group << /S /Transparency /CS /DeviceGray >> /Resources << ${shading === undefined ? resources : `/Shading << /A ${shading} >>`} >> /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
		),
	])
	const pw = fmt(w),
		ph = fmt(h)
	const body = latin1(content)
	const bytes = pdfDocument([
		[latin1("<< /Type /Catalog /Pages 2 0 R >>")],
		[latin1("<< /Type /Pages /Kids [3 0 R] /Count 1 >>")],
		[
			latin1(
				`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << ${resources} >> /Contents 4 0 R >>`,
			),
		],
		[latin1(`<< /Length ${body.length} >>\nstream\n`), body, latin1("\nendstream")],
		...fonts.map(([, base]) => [
			latin1(`<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`),
		]),
		...maskObjects,
		...pictureObjects,
		// a group's box is the page's reach: what it draws is cut where it's placed
		...writer.groups.map((draw) => {
			const bytes = latin1(draw)
			const reach = fmt((w + h) * 4)
			return [
				latin1(
					`<< /Type /XObject /Subtype /Form /BBox [-${reach} -${reach} ${reach} ${reach}] /Group << /S /Transparency /CS /DeviceRGB >> /Resources << ${resources} >> /Length ${bytes.length} >>\nstream\n`,
				),
				bytes,
				latin1("\nendstream"),
			]
		}),
	])
	return { bytes, missing: writer.missing }
}
