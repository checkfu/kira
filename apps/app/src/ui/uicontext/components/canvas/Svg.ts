import { parseHex, toHex6 } from "./Color.ts"
import { placeOutlines } from "./Path.ts"
import type { Gradient, Paint, PathNode, Shape } from "./Scene.ts"

// SVG text as layers: what an icon set, an illustration tool or a browser's "copy SVG" puts on the
// clipboard. The drawing comes in as a frame the size of the SVG holding its shapes: rectangles,
// ellipses and text where they stay plain, vector paths for the rest, groups for groups. Transforms
// are applied, styles resolved (attributes, style="", simple class rules, and what groups pass
// down), linear gradients kept. Masks, filters, patterns and clip paths are left out. Pure and
// without a DOM, so a phone reads a paste the same way.

/** Whether text is an SVG document: what a paste offers before parsing it. */
export const isSvg = (text: string) =>
	/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE[^>]*>\s*)?<svg[\s>]/iu.test(text)

export type SvgNode = {
	readonly tag: string
	readonly attrs: Readonly<Record<string, string>>
	readonly children: Array<SvgNode>
	text: string
}
type Node = SvgNode

const decode = (s: string) =>
	s.replaceAll(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/giu, (_, e: string) =>
		e === "lt"
			? "<"
			: e === "gt"
				? ">"
				: e === "quot"
					? '"'
					: e === "apos"
						? "'"
						: e === "amp"
							? "&"
							: String.fromCodePoint(
									e[1] === "x" || e[1] === "X"
										? Number.parseInt(e.slice(2), 16)
										: Number(e.slice(1)),
								),
	)

const attrsOf = (source: string) => {
	const out: Record<string, string> = {}
	for (const m of source.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)) {
		out[m[1]!.replace(/^xlink:/u, "")] = decode(m[2] ?? m[3] ?? "")
	}
	return out
}

/** The element tree, or null when there's no <svg>. */
export const parseTree = (text: string): SvgNode | null => {
	const root: Node = { tag: "#root", attrs: {}, children: [], text: "" }
	const stack: Array<Node> = [root]
	const clean = text
		.replaceAll(/<!--[\s\S]*?-->/gu, "")
		.replaceAll(/<\?[\s\S]*?\?>/gu, "")
		.replaceAll(/<!DOCTYPE[^>]*>/giu, "")
		.replaceAll(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, (_, body: string) => body.replaceAll("<", "&lt;"))
	for (const m of clean.matchAll(
		/<(\/?)([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/gu,
	)) {
		const top = stack.at(-1)!
		if (m[5] !== undefined) {
			top.text += decode(m[5])
			continue
		}
		const tag = m[2]!.replace(/^svg:/u, "").toLowerCase()
		if (m[1] === "/") {
			const at = stack.findLastIndex((n) => n.tag === tag)
			if (at > 0) {
				stack.length = at
			}
			continue
		}
		const node: Node = { tag, attrs: attrsOf(m[3] ?? ""), children: [], text: "" }
		top.children.push(node)
		if (m[4] !== "/") {
			stack.push(node)
		}
	}
	const find = (n: Node): Node | null =>
		n.tag === "svg" ? n : n.children.reduce<Node | null>((hit, c) => hit ?? find(c), null)
	return find(root)
}

// --- numbers and transforms -------------------------------------------------------------------------

const nums = (s: string | undefined) =>
	(s ?? "").match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/giu)?.map(Number) ?? []
const num = (s: string | undefined, fallback = 0) => {
	const n = Number.parseFloat(s ?? "")
	return Number.isFinite(n) ? n : fallback
}
/** A length against a size it may be a percent of. */
const len = (s: string | undefined, of: number, fallback = 0) =>
	s?.trim().endsWith("%") ? (num(s) / 100) * of : num(s, fallback)

export type Matrix = readonly [number, number, number, number, number, number]
const identity: Matrix = [1, 0, 0, 1, 0, 0]
const isMatrix = (v: ReadonlyArray<number>): v is Matrix => v.length === 6
const times = (m: Matrix, n: Matrix): Matrix => [
	m[0] * n[0] + m[2] * n[1],
	m[1] * n[0] + m[3] * n[1],
	m[0] * n[2] + m[2] * n[3],
	m[1] * n[2] + m[3] * n[3],
	m[0] * n[4] + m[2] * n[5] + m[4],
	m[1] * n[4] + m[3] * n[5] + m[5],
]
const apply = (m: Matrix, x: number, y: number) => ({
	x: m[0] * x + m[2] * y + m[4],
	y: m[1] * x + m[3] * y + m[5],
})
const linear = (m: Matrix, x: number, y: number) => ({
	x: m[0] * x + m[2] * y,
	y: m[1] * x + m[3] * y,
})
const plain = (m: Matrix) => Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && m[0] > 0 && m[3] > 0
const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))

export const transformOf = (s: string | undefined): Matrix => {
	let m = identity
	for (const t of (s ?? "").matchAll(
		/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/giu,
	)) {
		const v = nums(t[2])
		const rad = ((v[0] ?? 0) * Math.PI) / 180
		switch (t[1]!.toLowerCase()) {
			case "matrix":
				if (isMatrix(v)) {
					m = times(m, v)
				}
				break
			case "translate":
				m = times(m, [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0])
				break
			case "scale":
				m = times(m, [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0])
				break
			case "rotate": {
				const [cx, cy] = [v[1] ?? 0, v[2] ?? 0]
				m = times(
					times(times(m, [1, 0, 0, 1, cx, cy]), [
						Math.cos(rad),
						Math.sin(rad),
						-Math.sin(rad),
						Math.cos(rad),
						0,
						0,
					]),
					[1, 0, 0, 1, -cx, -cy],
				)
				break
			}
			case "skewx":
				m = times(m, [1, 0, Math.tan(rad), 1, 0, 0])
				break
			case "skewy":
				m = times(m, [1, Math.tan(rad), 0, 1, 0, 0])
				break
		}
	}
	return m
}

// --- paths ------------------------------------------------------------------------------------------

type Sub = {
	nodes: Array<{
		x: number
		y: number
		in?: { x: number; y: number }
		out?: { x: number; y: number }
	}>
	closed: boolean
}

const angleBetween = (ux: number, uy: number, vx: number, vy: number) =>
	Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)

/** An arc as cubic curves, each [c1, c2, end], per the SVG spec's endpoint-to-centre conversion. */
const arcCurves = (
	x1: number,
	y1: number,
	rx: number,
	ry: number,
	angle: number,
	large: boolean,
	sweep: boolean,
	x2: number,
	y2: number,
) => {
	if (rx === 0 || ry === 0) {
		return [
			[
				{ x: x1, y: y1 },
				{ x: x2, y: y2 },
				{ x: x2, y: y2 },
			],
		] as const
	}
	const phi = (angle * Math.PI) / 180,
		cos = Math.cos(phi),
		sin = Math.sin(phi)
	const dx = (x1 - x2) / 2,
		dy = (y1 - y2) / 2
	const x1p = cos * dx + sin * dy,
		y1p = -sin * dx + cos * dy
	rx = Math.abs(rx)
	ry = Math.abs(ry)
	const fit = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
	if (fit > 1) {
		rx *= Math.sqrt(fit)
		ry *= Math.sqrt(fit)
	}
	const sign = large === sweep ? -1 : 1
	const top = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
	const co = sign * Math.sqrt(Math.max(0, top / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)))
	const cxp = (co * rx * y1p) / ry,
		cyp = (-co * ry * x1p) / rx
	const cx = cos * cxp - sin * cyp + (x1 + x2) / 2,
		cy = sin * cxp + cos * cyp + (y1 + y2) / 2
	const t1 = angleBetween(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
	let dt = angleBetween((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
	if (!sweep && dt > 0) {
		dt -= 2 * Math.PI
	}
	if (sweep && dt < 0) {
		dt += 2 * Math.PI
	}
	const parts = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)))
	const step = dt / parts,
		k = (4 / 3) * Math.tan(step / 4)
	const at = (t: number) => ({
		x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
		y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos,
	})
	const d = (t: number) => ({
		x: -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin,
		y: -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos,
	})
	return Array.from({ length: parts }, (_, i) => {
		const a = t1 + i * step,
			b = a + step
		// the last curve ends exactly where the arc says, not a rounding away
		const pa = at(a),
			pb = i === parts - 1 ? { x: x2, y: y2 } : at(b),
			da = d(a),
			db = d(b)
		return [
			{ x: pa.x + k * da.x, y: pa.y + k * da.y },
			{ x: pb.x - k * db.x, y: pb.y - k * db.y },
			pb,
		] as const
	})
}

/** How many numbers each path command takes. */
const argCount: Readonly<Record<string, number>> = {
	M: 2,
	L: 2,
	H: 1,
	V: 1,
	C: 6,
	S: 4,
	Q: 4,
	T: 2,
	A: 7,
}

/** Path data as subpaths in absolute coordinates, handles as offsets from their node. */
export const parsePathData = (d: string): ReadonlyArray<Sub> => {
	const subs: Array<Sub> = []
	// assigned in the helpers below, so declared wide: a narrowed null would outlive them
	let sub = null as Sub | null
	let x = 0,
		y = 0,
		sx = 0,
		sy = 0
	let lastC: { x: number; y: number } | null = null,
		lastQ: { x: number; y: number } | null = null
	const start = (px: number, py: number) => {
		sub = { nodes: [{ x: px, y: py }], closed: false }
		subs.push(sub)
	}
	const lineTo = (px: number, py: number) => {
		if (sub === null) {
			start(x, y)
		}
		sub!.nodes.push({ x: px, y: py })
	}
	const curveTo = (c1x: number, c1y: number, c2x: number, c2y: number, px: number, py: number) => {
		if (sub === null) {
			start(x, y)
		}
		const last = sub!.nodes.at(-1)!
		last.out = { x: c1x - last.x, y: c1y - last.y }
		sub!.nodes.push({ x: px, y: py, in: { x: c2x - px, y: c2y - py } })
	}
	for (const [, cmd, args] of d.matchAll(/([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/gu)) {
		const values = cmd === "A" || cmd === "a" ? arcArgs(args ?? "") : nums(args)
		const rel = cmd === cmd!.toLowerCase() && cmd !== "z"
		const ox = () => (rel ? x : 0),
			oy = () => (rel ? y : 0)
		const C = cmd!.toUpperCase()
		if (C === "Z") {
			if (sub !== null) {
				const s: Sub = sub
				s.closed = true
				const first = s.nodes[0]!,
					last = s.nodes.at(-1)!
				if (
					s.nodes.length > 1 &&
					Math.abs(first.x - last.x) < 1e-6 &&
					Math.abs(first.y - last.y) < 1e-6
				) {
					if (last.in !== undefined) {
						first.in = last.in
					}
					s.nodes.pop()
				}
			}
			x = sx
			y = sy
			sub = null
			lastC = lastQ = null
			continue
		}
		const size = argCount[C] ?? 2
		for (let i = 0; i + size <= values.length; i += size) {
			const a = values.slice(i, i + size)
			let nextC: { x: number; y: number } | null = null,
				nextQ: { x: number; y: number } | null = null
			if (C === "M") {
				if (i === 0) {
					x = a[0]! + ox()
					y = a[1]! + oy()
					sx = x
					sy = y
					start(x, y)
				} else {
					x = a[0]! + ox()
					y = a[1]! + oy()
					lineTo(x, y)
				}
			} else if (C === "L") {
				x = a[0]! + ox()
				y = a[1]! + oy()
				lineTo(x, y)
			} else if (C === "H") {
				x = a[0]! + ox()
				lineTo(x, y)
			} else if (C === "V") {
				y = a[0]! + oy()
				lineTo(x, y)
			} else if (C === "C") {
				const c2 = { x: a[2]! + ox(), y: a[3]! + oy() }
				curveTo(a[0]! + ox(), a[1]! + oy(), c2.x, c2.y, a[4]! + ox(), a[5]! + oy())
				x = a[4]! + ox()
				y = a[5]! + oy()
				nextC = c2
			} else if (C === "S") {
				const c1 = lastC === null ? { x, y } : { x: 2 * x - lastC.x, y: 2 * y - lastC.y }
				const c2 = { x: a[0]! + ox(), y: a[1]! + oy() }
				const px = a[2]! + ox(),
					py = a[3]! + oy()
				curveTo(c1.x, c1.y, c2.x, c2.y, px, py)
				x = px
				y = py
				nextC = c2
			} else if (C === "Q" || C === "T") {
				const q: { x: number; y: number } =
					C === "Q"
						? { x: a[0]! + ox(), y: a[1]! + oy() }
						: lastQ === null
							? { x, y }
							: { x: 2 * x - lastQ.x, y: 2 * y - lastQ.y }
				const px = (C === "Q" ? a[2]! : a[0]!) + ox(),
					py = (C === "Q" ? a[3]! : a[1]!) + oy()
				curveTo(
					x + (2 / 3) * (q.x - x),
					y + (2 / 3) * (q.y - y),
					px + (2 / 3) * (q.x - px),
					py + (2 / 3) * (q.y - py),
					px,
					py,
				)
				x = px
				y = py
				nextQ = q
			} else if (C === "A") {
				const px = a[5]! + ox(),
					py = a[6]! + oy()
				for (const [c1, c2, end] of arcCurves(
					x,
					y,
					a[0]!,
					a[1]!,
					a[2]!,
					a[3] !== 0,
					a[4] !== 0,
					px,
					py,
				)) {
					curveTo(c1.x, c1.y, c2.x, c2.y, end.x, end.y)
				}
				x = px
				y = py
			}
			lastC = nextC
			lastQ = nextQ
		}
	}
	return subs.filter((s) => s.nodes.length > 1)
}

/** An arc's numbers, where its two flags are single digits that may run together. */
const arcArgs = (s: string): Array<number> => {
	const out: Array<number> = []
	let rest = s
	while (rest.trim() !== "") {
		const flag = out.length % 7 === 3 || out.length % 7 === 4
		const m = flag
			? /^[\s,]*([01])/u.exec(rest)
			: /^[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iu.exec(rest)
		if (m === null) {
			break
		}
		out.push(Number(m[1]))
		rest = rest.slice(m[0].length)
	}
	return out
}

// --- styles -----------------------------------------------------------------------------------------

const named: Readonly<Record<string, string>> = {
	black: "#000000",
	white: "#FFFFFF",
	red: "#FF0000",
	green: "#008000",
	blue: "#0000FF",
	yellow: "#FFFF00",
	orange: "#FFA500",
	purple: "#800080",
	gray: "#808080",
	grey: "#808080",
	silver: "#C0C0C0",
	navy: "#000080",
	teal: "#008080",
	maroon: "#800000",
	lime: "#00FF00",
	aqua: "#00FFFF",
	cyan: "#00FFFF",
	fuchsia: "#FF00FF",
	magenta: "#FF00FF",
	pink: "#FFC0CB",
	brown: "#A52A2A",
}

/** A CSS color as hex and alpha; null for none or what can't be read. */
export const colorOf = (
	value: string,
): { readonly color: string; readonly alpha: number } | null => {
	const v = value.trim().toLowerCase()
	if (v === "currentcolor") {
		return { color: "#000000", alpha: 1 }
	}
	if (named[v] !== undefined) {
		return { color: named[v], alpha: 1 }
	}
	const rgb = /^rgba?\(([^)]*)\)$/u.exec(v)
	if (rgb !== null) {
		const parts = rgb[1]!.split(/[\s,/]+/u).filter((p) => p !== "")
		const channel = (p: string | undefined) =>
			Math.max(0, Math.min(255, p?.endsWith("%") ? (num(p) / 100) * 255 : num(p)))
		const a =
			parts[3] === undefined ? 1 : parts[3].endsWith("%") ? num(parts[3]) / 100 : num(parts[3], 1)
		return {
			color: toHex6({
				r: channel(parts[0]),
				g: channel(parts[1]),
				b: channel(parts[2]),
				a: 1,
			}).toUpperCase(),
			alpha: a,
		}
	}
	const hex = parseHex(v)
	return hex === null ? null : { color: toHex6(hex).toUpperCase(), alpha: hex.a }
}

type Style = Readonly<Record<string, string>>
const inherited = [
	"_dim",
	"fill",
	"stroke",
	"stroke-width",
	"fill-opacity",
	"stroke-opacity",
	"font-size",
	"font-family",
	"font-weight",
	"font-style",
	"text-anchor",
	"stroke-dasharray",
	"fill-rule",
]
const styled = [...inherited, "opacity", "display", "visibility"]

/** `a: b; c: d` as { a: b, c: d }, names lowercased, `!important` dropped. */
export const declarations = (s: string): Record<string, string> =>
	Object.fromEntries(
		s.split(";").flatMap((d) => {
			const i = d.indexOf(":")
			return i < 0
				? []
				: [
						[
							d.slice(0, i).trim().toLowerCase(),
							d
								.slice(i + 1)
								.replace(/!important/u, "")
								.trim(),
						],
					]
		}),
	)

/** `.a, .b { ... }` rules from <style>, by class. */
const classRules = (svg: Node) => {
	const rules = new Map<string, Record<string, string>>()
	const walk = (n: Node) => {
		if (n.tag === "style") {
			for (const m of n.text.matchAll(/([^{}]+)\{([^}]*)\}/gu)) {
				for (const sel of m[1]!.split(",")) {
					const cls = /^\s*\.([\w-]+)\s*$/u.exec(sel)?.[1]
					if (cls !== undefined) {
						rules.set(cls, { ...rules.get(cls), ...declarations(m[2]!) })
					}
				}
			}
		}
		n.children.forEach(walk)
	}
	walk(svg)
	return rules
}

// --- the walk ---------------------------------------------------------------------------------------

const skipped = new Set([
	"defs",
	"clippath",
	"mask",
	"symbol",
	"style",
	"title",
	"desc",
	"metadata",
	"pattern",
	"filter",
	"marker",
	"lineargradient",
	"radialgradient",
	"script",
	"foreignobject",
])

const hundredths = (v: number) => Math.round(v * 100) / 100

/**
 * The layers an SVG document draws: a frame its size, named after its title, holding its shapes.
 * Null when the text isn't SVG or draws nothing. Ids start with `prefix`; `name` names one with no title.
 */
export const svgToShapes = (
	text: string,
	prefix = "svg",
	name?: string,
): ReadonlyArray<Shape> | null => {
	const svg = isSvg(text) ? parseTree(text) : null
	if (svg === null) {
		return null
	}
	const ids = new Map<string, Node>()
	const index = (n: Node) => {
		if (n.attrs["id"] !== undefined) {
			ids.set(n.attrs["id"], n)
		}
		n.children.forEach(index)
	}
	index(svg)
	const rules = classRules(svg)
	const box = nums(svg.attrs["viewBox"])
	const vb =
		box.length === 4 && box[2]! > 0 && box[3]! > 0
			? { x: box[0]!, y: box[1]!, w: box[2]!, h: box[3]! }
			: null
	const w = Math.max(1, len(svg.attrs["width"], vb?.w ?? 300, vb?.w ?? 300))
	const h = Math.max(
		1,
		len(
			svg.attrs["height"],
			vb?.h ?? 150,
			vb !== null && svg.attrs["width"] !== undefined && svg.attrs["height"] === undefined
				? (w * vb.h) / vb.w
				: (vb?.h ?? 150),
		),
	)
	const view: Matrix =
		vb === null
			? identity
			: ((): Matrix => {
					const s = Math.min(w / vb.w, h / vb.h)
					return [s, 0, 0, s, (w - vb.w * s) / 2 - vb.x * s, (h - vb.h * s) / 2 - vb.y * s]
				})()
	let n = 0
	const nextId = () => `${prefix}-${n++}`
	const out: Array<Shape> = []
	const rootId = nextId()
	const title = svg.children.find((c) => c.tag === "title")?.text.trim()
	const nameOf = (node: Node, fallback: string) =>
		node.attrs["id"]?.replaceAll(/[-_]+/gu, " ").trim() || fallback

	const styleOf = (node: Node, parent: Style): Record<string, string> => {
		const own: Record<string, string> = {}
		for (const k of styled) {
			if (node.attrs[k] !== undefined) {
				own[k] = node.attrs[k]
			}
		}
		for (const cls of (node.attrs["class"] ?? "").split(/\s+/u)) {
			Object.assign(own, rules.get(cls) ?? {})
		}
		Object.assign(own, declarations(node.attrs["style"] ?? ""))
		const kept: Record<string, string> = {}
		for (const k of inherited) {
			const v = parent[k]
			if (v !== undefined) {
				kept[k] = v
			}
		}
		return { ...kept, ...own }
	}

	const gradientOf = (ref: string, opacity: number): Paint | null => {
		const g = ids.get(/url\(\s*#([^)\s]+)\s*\)/u.exec(ref)?.[1] ?? "")
		if (g === undefined) {
			return null
		}
		const own = (node: Node): ReadonlyArray<Node> => {
			const stops = node.children.filter((c) => c.tag === "stop")
			const from = ids.get((node.attrs["href"] ?? "").replace(/^#/u, ""))
			return stops.length > 0 || from === undefined ? stops : own(from)
		}
		const stops = own(g).flatMap((s) => {
			const st = { ...s.attrs, ...declarations(s.attrs["style"] ?? "") }
			const c = colorOf(st["stop-color"] ?? "black")
			if (c === null) {
				return []
			}
			const at = st["offset"]?.endsWith("%") ? num(st["offset"]) / 100 : num(st["offset"])
			return [{ color: c.color, at: Math.max(0, Math.min(1, at)) }]
		})
		if (stops.length === 0) {
			return null
		}
		if (g.tag !== "lineargradient") {
			return { id: nextId(), color: stops[0]!.color, ...(opacity < 1 && { opacity }) }
		}
		const x1 = len(g.attrs["x1"], 1, 0),
			y1 = len(g.attrs["y1"], 1, 0),
			x2 = len(g.attrs["x2"], 1, 1),
			y2 = len(g.attrs["y2"], 1, 0)
		const angle = Math.round(((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI + 90 + 360) % 360)
		const gradient: Gradient = { angle, stops }
		return { id: nextId(), color: stops[0]!.color, gradient, ...(opacity < 1 && { opacity }) }
	}

	const paintOf = (
		value: string | undefined,
		opacity: string | undefined,
	): ReadonlyArray<Paint> => {
		if (value === undefined || value.trim() === "none" || value.trim() === "transparent") {
			return []
		}
		const o = Math.max(0, Math.min(1, num(opacity, 1)))
		if (value.trim().startsWith("url(")) {
			const g = gradientOf(value, o)
			return g === null ? [] : [g]
		}
		const c = colorOf(value)
		if (c === null) {
			return []
		}
		const alpha = c.alpha * o
		return [
			{
				id: nextId(),
				color: c.color,
				...(alpha < 1 && { opacity: Math.round(alpha * 1000) / 1000 }),
			},
		]
	}

	const looks = (style: Style, m: Matrix, fill = true) => {
		const fills = fill ? paintOf(style["fill"] ?? "black", style["fill-opacity"]) : []
		const strokes = paintOf(style["stroke"], style["stroke-opacity"])
		const opacity = Math.round(num(style["opacity"], 1) * num(style["_dim"], 1) * 1000) / 1000
		return {
			fills,
			...(strokes.length > 0 && {
				strokes,
				strokeWidth: Math.round(num(style["stroke-width"], 1) * scaleOf(m) * 100) / 100,
			}),
			...(strokes.length > 0 &&
				style["stroke-dasharray"] !== undefined &&
				style["stroke-dasharray"] !== "none" && { dash: "dashed" as const }),
			...(opacity < 1 && { opacity }),
		}
	}

	// one layer for one <path>, however many outlines it has, so its fill rule can cut the holes
	const pathShapes = (
		subs: ReadonlyArray<Sub>,
		m: Matrix,
		style: Style,
		name: string,
		parent: string,
	): ReadonlyArray<Shape> => {
		const drawn = subs.filter((s) => s.nodes.length > 0)
		if (drawn.length === 0) {
			return []
		}
		const { path, more, ...box } = placeOutlines(
			drawn.map((s) => ({
				closed: s.closed,
				nodes: s.nodes.map((p): PathNode => ({
					...apply(m, p.x, p.y),
					...(p.in !== undefined && { in: linear(m, p.in.x, p.in.y) }),
					...(p.out !== undefined && { out: linear(m, p.out.x, p.out.y) }),
				})),
			})),
		)
		const fill = drawn.some((s) => s.closed) || style["fill"] !== undefined
		const evenodd = more.length > 0 && style["fill-rule"]?.trim().toLowerCase() === "evenodd"
		return [
			{
				id: nextId(),
				kind: "path",
				name,
				parent,
				...box,
				path,
				...(more.length > 0 && { subpaths: more }),
				...(evenodd && { fillRule: "evenodd" as const }),
				...looks(style, m, fill),
			},
		]
	}

	const walk = (node: Node, m: Matrix, parentStyle: Style, parent: string) => {
		if (out.length > 4000 || skipped.has(node.tag)) {
			return
		}
		const style = styleOf(node, parentStyle)
		if (style["display"] === "none" || style["visibility"] === "hidden") {
			return
		}
		const here = times(m, transformOf(node.attrs["transform"]))
		const a = node.attrs
		switch (node.tag) {
			case "g":
			case "svg":
			case "a":
			case "switch": {
				const nested = node.tag === "svg" && node !== svg
				const inner = nested ? times(here, [1, 0, 0, 1, num(a["x"]), num(a["y"])]) : here
				// a group's opacity dims everything in it
				const { opacity: _o, ...rest } = style
				const passed = { ...rest, _dim: String(num(style["_dim"], 1) * num(style["opacity"], 1)) }
				if (node === svg) {
					node.children.forEach((c) => walk(c, inner, passed, parent))
					return
				}
				const id = nextId()
				const start = out.length
				node.children.forEach((c) => walk(c, inner, passed, id))
				const made = out.slice(start)
				const direct = made.filter((s) => s.parent === id)
				if (direct.length >= 2) {
					out.splice(start, 0, groupAround(id, nameOf(node, "Group"), parent, made))
				} else {
					for (const s of direct) {
						out[out.indexOf(s)] = { ...s, parent }
					}
				}
				return
			}
			case "use": {
				const ref = ids.get((a["href"] ?? "").replace(/^#/u, ""))
				if (ref !== undefined) {
					walk(
						ref.tag === "symbol" ? { ...ref, tag: "g" } : ref,
						times(here, [1, 0, 0, 1, num(a["x"]), num(a["y"])]),
						style,
						parent,
					)
				}
				return
			}
			case "rect": {
				const x = num(a["x"]),
					y = num(a["y"]),
					rw = len(a["width"], w),
					rh = len(a["height"], h)
				if (rw <= 0 || rh <= 0) {
					return
				}
				const rx = num(a["rx"], num(a["ry"]))
				if (plain(here)) {
					const p = apply(here, x, y)
					out.push({
						id: nextId(),
						kind: "rect",
						name: nameOf(node, "Rectangle"),
						parent,
						x: p.x,
						y: p.y,
						w: rw * here[0],
						h: rh * here[3],
						...(rx > 0 && { radius: rx * here[0] }),
						...looks(style, here),
					})
				} else {
					out.push(
						...pathShapes(
							[
								{
									closed: true,
									nodes: [
										{ x, y },
										{ x: x + rw, y },
										{ x: x + rw, y: y + rh },
										{ x, y: y + rh },
									],
								},
							],
							here,
							style,
							nameOf(node, "Rectangle"),
							parent,
						),
					)
				}
				return
			}
			case "circle":
			case "ellipse": {
				const cx = num(a["cx"]),
					cy = num(a["cy"])
				const rx = node.tag === "circle" ? num(a["r"]) : num(a["rx"], num(a["ry"])),
					ry = node.tag === "circle" ? rx : num(a["ry"], rx)
				if (rx <= 0 || ry <= 0) {
					return
				}
				if (plain(here)) {
					const p = apply(here, cx - rx, cy - ry)
					out.push({
						id: nextId(),
						kind: "ellipse",
						name: nameOf(node, "Ellipse"),
						parent,
						x: p.x,
						y: p.y,
						w: 2 * rx * here[0],
						h: 2 * ry * here[3],
						...looks(style, here),
					})
				} else {
					out.push(
						...pathShapes(
							parsePathData(
								`M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`,
							),
							here,
							style,
							nameOf(node, "Ellipse"),
							parent,
						),
					)
				}
				return
			}
			case "line":
				out.push(
					...pathShapes(
						[
							{
								closed: false,
								nodes: [
									{ x: num(a["x1"]), y: num(a["y1"]) },
									{ x: num(a["x2"]), y: num(a["y2"]) },
								],
							},
						],
						here,
						{ ...style, fill: "none" },
						nameOf(node, "Line"),
						parent,
					),
				)
				return
			case "polyline":
			case "polygon": {
				const v = nums(a["points"])
				const nodes = Array.from({ length: Math.floor(v.length / 2) }, (_, i) => ({
					x: v[2 * i]!,
					y: v[2 * i + 1]!,
				}))
				if (nodes.length >= 2) {
					out.push(
						...pathShapes(
							[{ closed: node.tag === "polygon", nodes }],
							here,
							node.tag === "polyline" && style["fill"] === undefined
								? { ...style, fill: "black" }
								: style,
							nameOf(node, node.tag === "polygon" ? "Polygon" : "Line"),
							parent,
						),
					)
				}
				return
			}
			case "path": {
				const subs = parsePathData(a["d"] ?? "")
				if (subs.length > 0) {
					out.push(...pathShapes(subs, here, style, nameOf(node, "Path"), parent))
				}
				return
			}
			case "text": {
				const content = [node.text, ...node.children.map((c) => c.text)]
					.join("")
					.replaceAll(/\s+/gu, " ")
					.trim()
				if (content === "") {
					return
				}
				const first = node.children.find((c) => c.tag === "tspan")
				const size = num(style["font-size"], 16) * scaleOf(here)
				const anchor = style["text-anchor"]
				const tw = Math.ceil(content.length * size * 0.62) + 2
				const base = apply(here, num(a["x"] ?? first?.attrs["x"]), num(a["y"] ?? first?.attrs["y"]))
				const x = anchor === "middle" ? base.x - tw / 2 : anchor === "end" ? base.x - tw : base.x
				const weight =
					style["font-weight"] === "bold"
						? 700
						: style["font-weight"] === "normal" || style["font-weight"] === undefined
							? 400
							: num(style["font-weight"], 400)
				const family =
					(style["font-family"] ?? "Inter").split(",")[0]!.replaceAll(/["']/gu, "").trim() ||
					"Inter"
				out.push({
					id: nextId(),
					kind: "text",
					name: content.slice(0, 40),
					parent,
					x,
					y: base.y - size * 0.9,
					w: tw,
					h: Math.ceil(size * 1.2),
					text: content,
					font: {
						family,
						size,
						weight,
						lineHeight: 1.2,
						letterSpacing: 0,
						align: anchor === "middle" ? "center" : anchor === "end" ? "right" : "left",
						...(style["font-style"] === "italic" && { italic: true }),
					},
					...looks(style, here),
				})
				return
			}
			default:
				node.children.forEach((c) => walk(c, here, style, parent))
		}
	}
	walk(svg, view, {}, rootId)
	if (out.length === 0) {
		return null
	}
	const tidy = out.map((s): Shape => ({
		...s,
		x: hundredths(s.x),
		y: hundredths(s.y),
		w: hundredths(s.w),
		h: hundredths(s.h),
	}))
	return [
		{
			id: rootId,
			kind: "frame",
			name: title || name || "SVG",
			parent: null,
			x: 0,
			y: 0,
			w: hundredths(w),
			h: hundredths(h),
			fills: [],
			clip: true,
		},
		...tidy,
	]
}

/** A group named `name` around its layers, sized to them. */
const groupAround = (
	id: string,
	name: string,
	parent: string,
	layers: ReadonlyArray<Shape>,
): Shape => {
	const xs = layers.flatMap((s) => [s.x, s.x + s.w]),
		ys = layers.flatMap((s) => [s.y, s.y + s.h])
	const x = Math.min(...xs),
		y = Math.min(...ys)
	return { id, kind: "group", name, parent, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** Layers moved so the box around their top layers is centred on `at`, on whole pixels. */
export const centeredOn = (
	shapes: ReadonlyArray<Shape>,
	at: { readonly x: number; readonly y: number },
): ReadonlyArray<Shape> => {
	const ids = new Set(shapes.map((s) => s.id))
	const top = shapes.filter((s) => !ids.has(s.parent ?? ""))
	if (top.length === 0) {
		return shapes
	}
	const x = Math.min(...top.map((s) => s.x)),
		y = Math.min(...top.map((s) => s.y))
	const w = Math.max(...top.map((s) => s.x + s.w)) - x,
		h = Math.max(...top.map((s) => s.y + s.h)) - y
	const dx = Math.round(at.x - w / 2 - x),
		dy = Math.round(at.y - h / 2 - y)
	const end = (e: Shape["from"]) =>
		e === undefined ? undefined : { ...e, x: e.x + dx, y: e.y + dy }
	return shapes.map((s) => ({
		...s,
		x: s.x + dx,
		y: s.y + dy,
		...(s.from !== undefined && { from: end(s.from)! }),
		...(s.to !== undefined && { to: end(s.to)! }),
	}))
}

/** Layers put to the right of everything on a page, their tops level with its top: where a paste with no place goes when the view isn't known. */
export const besidePage = (
	shapes: ReadonlyArray<Shape>,
	page: ReadonlyArray<Shape>,
): ReadonlyArray<Shape> => {
	const top = page.filter((s) => (s.parent ?? null) === null)
	const ids = new Set(shapes.map((s) => s.id))
	const own = shapes.filter((s) => !ids.has(s.parent ?? ""))
	if (own.length === 0) {
		return shapes
	}
	const w = Math.max(...own.map((s) => s.x + s.w)) - Math.min(...own.map((s) => s.x))
	const h = Math.max(...own.map((s) => s.y + s.h)) - Math.min(...own.map((s) => s.y))
	const x = top.length === 0 ? 0 : Math.max(...top.map((s) => s.x + s.w)) + 120
	const y = top.length === 0 ? 0 : Math.min(...top.map((s) => s.y))
	return centeredOn(shapes, { x: x + w / 2, y: y + h / 2 })
}
