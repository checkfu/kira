import type { Paint, Shape, ShapeEffect, TextStyle } from "./Scene.ts"
import { settle } from "./Scene.ts"
import { colorOf, declarations } from "./Svg.ts"

// HTML and CSS as layers: what a browser puts on the clipboard when you copy part of a page, or a
// snippet someone writes by hand. Boxes become frames in auto layout (a column for block flow, a
// row for flex), text runs become text layers, images image layers. Styles come from style="",
// <style> rules on tags, classes and ids, and what parents pass down. Sizes follow the CSS where it
// gives them and are estimated where a browser would measure. Pure and without a DOM, so a phone
// reads a paste the same way.

type Node = {
	readonly tag: string
	readonly attrs: Readonly<Record<string, string>>
	readonly children: Array<Node>
	readonly text?: string
}

const decode = (s: string) =>
	s.replaceAll(/&(lt|gt|quot|apos|amp|nbsp|#\d+|#x[\da-f]+);/giu, (_, e: string) =>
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
							: e === "nbsp"
								? " "
								: String.fromCodePoint(
										e[1] === "x" || e[1] === "X"
											? Number.parseInt(e.slice(2), 16)
											: Number(e.slice(1)),
									),
	)

const attrsOf = (source: string) => {
	const out: Record<string, string> = {}
	for (const m of source.matchAll(/([\w:.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/gu)) {
		out[m[1]!.toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "")
	}
	return out
}

const voids = new Set([
	"br",
	"img",
	"hr",
	"input",
	"meta",
	"link",
	"source",
	"wbr",
	"area",
	"col",
	"embed",
])
const raw = new Set(["style", "script", "textarea", "title"])

/** The element tree, text runs kept in order among the elements. */
const parseHtml = (html: string): Node => {
	const root: Node = { tag: "#root", attrs: {}, children: [] }
	const stack: Array<Node> = [root]
	const clean = html.replaceAll(/<!--[\s\S]*?-->/gu, "").replaceAll(/<!DOCTYPE[^>]*>/giu, "")
	const tags = /<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/gu
	let at = 0
	for (let m = tags.exec(clean); m !== null; m = tags.exec(clean)) {
		const top = stack.at(-1)!
		if (m.index > at) {
			top.children.push({
				tag: "#text",
				attrs: {},
				children: [],
				text: decode(clean.slice(at, m.index)),
			})
		}
		at = m.index + m[0].length
		const tag = m[2]!.toLowerCase()
		if (m[1] === "/") {
			const open = stack.findLastIndex((n) => n.tag === tag)
			if (open > 0) {
				stack.length = open
			}
			continue
		}
		const node: Node = { tag, attrs: attrsOf(m[3] ?? ""), children: [] }
		top.children.push(node)
		if (raw.has(tag)) {
			// its body is text up to its closing tag
			const end = clean.toLowerCase().indexOf(`</${tag}`, at)
			node.children.push({
				tag: "#text",
				attrs: {},
				children: [],
				text: clean.slice(at, end < 0 ? undefined : end),
			})
			at = end < 0 ? clean.length : clean.indexOf(">", end) + 1
			tags.lastIndex = at
			continue
		}
		if (m[4] !== "/" && !voids.has(tag)) {
			stack.push(node)
		}
	}
	if (at < clean.length) {
		stack.at(-1)!.children.push({
			tag: "#text",
			attrs: {},
			children: [],
			text: decode(clean.slice(at)),
		})
	}
	return root
}

// --- styles -----------------------------------------------------------------------------------------

type Style = Readonly<Record<string, string>>
type Rule = {
	readonly tag?: string
	readonly classes: ReadonlyArray<string>
	readonly id?: string
	readonly weight: number
	readonly style: Style
}

/** Rules from <style> with one simple selector each: `p`, `.card`, `#hero`, `button.primary`. */
const rulesIn = (root: Node): ReadonlyArray<Rule> => {
	const css: Array<string> = []
	const walk = (n: Node) => {
		if (n.tag === "style") {
			css.push(n.children.map((c) => c.text ?? "").join(""))
		}
		n.children.forEach(walk)
	}
	walk(root)
	const out: Array<Rule> = []
	for (const m of css
		.join("\n")
		.replaceAll(/\/\*[\s\S]*?\*\//gu, "")
		.matchAll(/([^{}@]+)\{([^}]*)\}/gu)) {
		for (const sel of m[1]!.split(",")) {
			const one = /^\s*([a-z][\w-]*)?((?:\.[\w-]+)*)(#[\w-]+)?((?:\.[\w-]+)*)\s*$/iu.exec(sel)
			if (one === null || sel.trim() === "") {
				continue
			}
			const classes = `${one[2]}${one[4]}`.split(".").filter((c) => c !== "")
			out.push({
				...(one[1] !== undefined && { tag: one[1].toLowerCase() }),
				classes,
				...(one[3] !== undefined && { id: one[3].slice(1) }),
				weight:
					(one[3] !== undefined ? 100 : 0) + classes.length * 10 + (one[1] !== undefined ? 1 : 0),
				style: declarations(m[2]!),
			})
		}
	}
	return out
}

const inheritedKeys = [
	"color",
	"font-size",
	"font-weight",
	"font-family",
	"font-style",
	"line-height",
	"text-align",
	"letter-spacing",
	"text-decoration",
]

// what a browser's own sheet gives these tags
const tagStyle: Readonly<Record<string, Style>> = {
	h1: { "font-size": "32px", "font-weight": "700" },
	h2: { "font-size": "24px", "font-weight": "700" },
	h3: { "font-size": "20px", "font-weight": "700" },
	h4: { "font-size": "16px", "font-weight": "700" },
	h5: { "font-size": "14px", "font-weight": "700" },
	h6: { "font-size": "12px", "font-weight": "700" },
	strong: { "font-weight": "700" },
	b: { "font-weight": "700" },
	em: { "font-style": "italic" },
	i: { "font-style": "italic" },
	small: { "font-size": "13px" },
	code: { "font-family": "monospace" },
	a: { "text-decoration": "underline" },
	u: { "text-decoration": "underline" },
	button: {
		padding: "6px 12px",
		border: "1px solid #767676",
		"border-radius": "4px",
		"background-color": "#EFEFEF",
	},
	th: { "font-weight": "700" },
}

const inline = new Set([
	"span",
	"a",
	"strong",
	"b",
	"em",
	"i",
	"u",
	"small",
	"code",
	"label",
	"abbr",
	"sub",
	"sup",
	"mark",
	"time",
	"br",
	"s",
	"kbd",
	"q",
	"cite",
])
const hidden = new Set([
	"script",
	"style",
	"head",
	"meta",
	"link",
	"title",
	"template",
	"noscript",
	"svg",
	"iframe",
	"video",
	"audio",
	"canvas",
	"input",
	"select",
	"textarea",
])

// --- numbers ----------------------------------------------------------------------------------------

const num = (s: string | undefined, fallback = 0) => {
	const n = Number.parseFloat(s ?? "")
	return Number.isFinite(n) ? n : fallback
}
/** A length in px: px, rem and em (against 16 or the font size), or a percent of `of`; null for auto and what can't be read. */
const px = (s: string | undefined, of: number, size = 16): number | null => {
	const v = s?.trim().toLowerCase()
	if (v === undefined || v === "" || v === "auto" || v === "none") {
		return null
	}
	if (v.endsWith("%")) {
		return (num(v) / 100) * of
	}
	if (v.endsWith("rem")) {
		return num(v) * 16
	}
	if (v.endsWith("em")) {
		return num(v) * size
	}
	const n = Number.parseFloat(v)
	return Number.isFinite(n) ? n : null
}
/** A box shorthand's four sides: top, right, bottom, left. */
const sides = (s: string | undefined, of: number): readonly [number, number, number, number] => {
	const v = (s ?? "")
		.trim()
		.split(/\s+/u)
		.filter((p) => p !== "")
		.map((p) => px(p, of) ?? 0)
	const [t = 0, r = t, b = t, l = r] = v
	return [t, r, b, l]
}
const round = (n: number) => Math.round(n * 100) / 100

const paint = (id: string, value: string | undefined): ReadonlyArray<Paint> => {
	if (value === undefined) {
		return []
	}
	const c = colorOf(value.split(/\s+(?![^(]*\))/u).find((p) => colorOf(p) !== null) ?? value)
	return c === null || c.alpha === 0
		? []
		: [{ id, color: c.color, ...(c.alpha < 1 && { opacity: round(c.alpha) }) }]
}

const shadows = (id: string, value: string | undefined): ReadonlyArray<ShapeEffect> =>
	value === undefined || value.trim() === "none"
		? []
		: value.split(/,(?![^(]*\))/u).flatMap((one, i) => {
				const color = /(rgba?\([^)]*\)|#[\da-f]{3,8}\b|\b[a-z]+\b(?<!inset))/iu.exec(
					one.replace(/^\s*inset\b/u, ""),
				)?.[1]
				const n =
					one
						.replaceAll(/rgba?\([^)]*\)|#[\da-f]{3,8}\b/giu, "")
						.match(/-?[\d.]+(?:px)?/gu)
						?.map((v) => num(v)) ?? []
				const c = color === undefined ? { color: "#000000", alpha: 0.25 } : colorOf(color)
				if (c === null || n.length < 2) {
					return []
				}
				return [
					{
						id: `${id}-e${i}`,
						kind: /\binset\b/u.test(one) ? ("inner-shadow" as const) : ("drop-shadow" as const),
						x: n[0]!,
						y: n[1]!,
						blur: n[2] ?? 0,
						spread: n[3] ?? 0,
						color:
							c.alpha < 1
								? `${c.color}${Math.round(c.alpha * 255)
										.toString(16)
										.padStart(2, "0")
										.toUpperCase()}`
								: c.color,
					},
				]
			})

// --- text -------------------------------------------------------------------------------------------

const fontOf = (st: Style): TextStyle => {
	const size = px(st["font-size"], 16) ?? 16
	const weight =
		st["font-weight"] === "bold"
			? 700
			: st["font-weight"] === "normal"
				? 400
				: num(st["font-weight"], 400)
	const lh = st["line-height"]
	const lineHeight =
		lh === undefined || lh === "normal"
			? 1.4
			: /^[\d.]+$/u.test(lh.trim())
				? num(lh, 1.4)
				: round((px(lh, size, size) ?? size * 1.4) / size)
	const align =
		st["text-align"] === "center"
			? "center"
			: st["text-align"] === "right" || st["text-align"] === "end"
				? "right"
				: "left"
	const family = (st["font-family"] ?? "Inter").split(",")[0]!.replaceAll(/["']/gu, "").trim()
	const decoration = st["text-decoration"]?.includes("underline")
		? "underline"
		: st["text-decoration"]?.includes("line-through")
			? "strike"
			: undefined
	return {
		family:
			family === "monospace"
				? "JetBrains Mono"
				: family === "sans-serif" || family === "system-ui" || family === ""
					? "Inter"
					: family,
		size,
		weight,
		lineHeight,
		letterSpacing: px(st["letter-spacing"], size, size) ?? 0,
		align,
		...(st["font-style"] === "italic" && { italic: true }),
		...(decoration !== undefined && { decoration }),
	}
}

/** About how wide a run of text sets: the average glyph is a bit over half the size. */
const textWidth = (text: string, font: TextStyle) =>
	Math.ceil(
		text.length * font.size * (font.weight >= 600 ? 0.58 : 0.54) + text.length * font.letterSpacing,
	)

/** The words an element holds, spaces collapsed as a browser collapses them; `<br>` breaks a line. */
const textOf = (n: Node): string =>
	n.tag === "#text"
		? (n.text ?? "")
		: n.tag === "br"
			? "\n"
			: hidden.has(n.tag)
				? ""
				: n.children.map(textOf).join("")
const collapse = (s: string) =>
	s
		.split("\n")
		.map((l) => l.replaceAll(/\s+/gu, " ").trim())
		.filter((l, i, all) => l !== "" || (i > 0 && i < all.length - 1))
		.join("\n")

/** The page's body, wherever the markup has it. */
const bodyIn = (node: Node): Node | null =>
	node.tag === "body"
		? node
		: node.children.reduce<Node | null>((hit, child) => hit ?? bodyIn(child), null)

/** The page's title, in its own words. */
const titleIn = (node: Node): string | null =>
	node.tag === "title"
		? collapse(textOf({ ...node, tag: "div" }))
		: node.children.reduce<string | null>((hit, child) => hit ?? titleIn(child), null)

// --- the walk ---------------------------------------------------------------------------------------

/** Whether HTML holds a layout worth bringing in as layers: styled boxes, not a run of copied words. */
export const isHtmlLayout = (html: string) =>
	!/data-canvas-layers=/u.test(html) &&
	/<(div|section|article|header|footer|main|nav|aside|ul|ol|li|button|img|table|form|h[1-6])\b/iu.test(
		html,
	) &&
	/\b(style|class)\s*=/iu.test(html)

const placeAlong = (v: string) =>
	/center/u.test(v) ? "center" : /end|right/u.test(v) ? "end" : "start"

const nameOf = (node: Node, fallback: string) => {
	const label =
		node.attrs["aria-label"] ?? node.attrs["id"] ?? (node.attrs["class"] ?? "").split(/\s+/u)[0]
	return label !== undefined && label !== "" ? label.replaceAll(/[-_]+/gu, " ") : fallback
}

/**
 * The layers some HTML draws: a frame holding its boxes, text and images, laid out as the CSS says.
 * Null when it draws nothing. Ids start with `prefix`; the frame is named after the page's title, or `name`.
 */
export const htmlToShapes = (
	html: string,
	prefix = "html",
	name = "HTML",
): ReadonlyArray<Shape> | null => {
	const root = parseHtml(html)
	const rules = rulesIn(root)
	const out: Array<Shape> = []
	let n = 0
	const nextId = () => `${prefix}-${++n}`

	const styleOf = (node: Node, parent: Style): Record<string, string> => {
		const kept: Record<string, string> = {}
		for (const k of inheritedKeys) {
			if (parent[k] !== undefined) {
				kept[k] = parent[k]
			}
		}
		const classes = new Set((node.attrs["class"] ?? "").split(/\s+/u))
		const matched = rules
			.filter(
				(r) =>
					(r.tag === undefined || r.tag === node.tag) &&
					r.classes.every((c) => classes.has(c)) &&
					(r.id === undefined || r.id === node.attrs["id"]) &&
					(r.tag !== undefined || r.classes.length > 0 || r.id !== undefined),
			)
			.sort((a, b) => a.weight - b.weight)
		const own: Record<string, string> = { ...tagStyle[node.tag] }
		for (const r of matched) {
			Object.assign(own, r.style)
		}
		Object.assign(own, declarations(node.attrs["style"] ?? ""))
		// shorthands the walk reads by their parts
		if (own["background"] !== undefined && own["background-color"] === undefined) {
			own["background-color"] = own["background"]
		}
		if (own["border"] !== undefined) {
			const parts = own["border"].split(/\s+(?![^(]*\))/u)
			own["border-width"] ??= parts.find((p) => px(p, 0) !== null) ?? "1px"
			own["border-color"] ??= parts.find((p) => colorOf(p) !== null) ?? "#000000"
			if (/\bnone\b/u.test(own["border"])) {
				own["border-width"] = "0"
			}
		}
		return { ...kept, ...own }
	}

	const textLayer = (
		text: string,
		st: Style,
		parent: string,
		width: number,
		fill: boolean,
	): Shape => {
		const font = fontOf(st)
		const lines = text.split("\n")
		const natural = Math.max(...lines.map((l) => textWidth(l, font)), 1)
		const w = fill ? width : Math.min(natural, width)
		const rows = lines.reduce(
			(sum, l) => sum + Math.max(1, Math.ceil(textWidth(l, font) / Math.max(1, w))),
			0,
		)
		return {
			id: nextId(),
			kind: "text",
			name: text.split("\n")[0]!.slice(0, 40),
			parent,
			x: 0,
			y: 0,
			w: Math.max(1, Math.ceil(w)),
			h: Math.ceil(rows * font.size * font.lineHeight),
			text,
			font,
			fills: paint(`${prefix}-${n}-f`, st["color"] ?? "#000000"),
			...(fill && { sizingW: "fill" as const }),
		}
	}

	/** Lays out one element in `width`, as a child of `parent`; flex children don't stretch unless they say so. */
	const walk = (
		node: Node,
		parentStyle: Style,
		parent: string,
		width: number,
		inRow: boolean,
	): void => {
		if (out.length > 3000 || hidden.has(node.tag)) {
			return
		}
		if (node.tag === "#text") {
			const text = collapse(node.text ?? "")
			if (text !== "") {
				out.push(
					textLayer(
						text,
						parentStyle,
						parent,
						width,
						!inRow && textWidth(text, fontOf(parentStyle)) > width,
					),
				)
			}
			return
		}
		const st = styleOf(node, parentStyle)
		if (st["display"] === "none" || st["visibility"] === "hidden") {
			return
		}
		const size = px(st["font-size"], 16) ?? 16
		const ownW = px(st["width"], width, size),
			maxW = px(st["max-width"], width, size)
		const ownH = px(st["height"], 0, size)
		const margin = sides(st["margin"], width)
		const avail = Math.max(
			1,
			Math.min(ownW ?? (inRow ? width : width - margin[1] - margin[3]), maxW ?? Infinity),
		)
		if (node.tag === "img") {
			const w = ownW ?? num(node.attrs["width"], Math.min(240, avail)),
				h = ownH ?? num(node.attrs["height"], Math.round(w * 0.66))
			out.push({
				id: nextId(),
				kind: "image",
				name: node.attrs["alt"] || "Image",
				parent,
				x: 0,
				y: 0,
				w,
				h,
				...(node.attrs["src"] !== undefined && { src: node.attrs["src"] }),
				...(px(st["border-radius"], w) !== null && { radius: px(st["border-radius"], w)! }),
			})
			return
		}
		const kids = node.children.filter(
			(c) => !(c.tag === "#text" && collapse(c.text ?? "") === "") && !hidden.has(c.tag),
		)
		const fills = paint(`${prefix}-${n + 1}-f`, st["background-color"])
		const borderW = px(st["border-width"], 0) ?? 0
		const strokes = borderW > 0 ? paint(`${prefix}-${n + 1}-s`, st["border-color"]) : []
		const [top, right, bottom, left] = sides(st["padding"], width)
		const padding = [
			px(st["padding-top"], width, size) ?? top,
			px(st["padding-right"], width, size) ?? right,
			px(st["padding-bottom"], width, size) ?? bottom,
			px(st["padding-left"], width, size) ?? left,
		] as const
		const radius = px(st["border-radius"]?.split(/\s+/u)[0], 0, size)
		const effects = shadows(`${prefix}-${n + 1}`, st["box-shadow"])
		const boxed =
			fills.length > 0 ||
			strokes.length > 0 ||
			padding.some((p) => p > 0) ||
			effects.length > 0 ||
			(radius ?? 0) > 0 ||
			ownW !== null ||
			ownH !== null
		// words only, inline all the way down: one text layer, in a box when it has one
		const words = kids.every((c) => c.tag === "#text" || inline.has(c.tag))
		if (words && inline.has(node.tag) && !boxed) {
			const text = collapse(textOf(node))
			if (text !== "") {
				out.push(textLayer(text, st, parent, width, false))
			}
			return
		}
		const flex = st["display"] === "flex" || st["display"] === "inline-flex"
		const row = flex && !(st["flex-direction"] ?? "row").startsWith("column")
		const gap = px(
			st[row ? "column-gap" : "row-gap"] ?? st["gap"]?.split(/\s+/u)[row ? 1 : 0] ?? st["gap"],
			width,
			size,
		)
		const justify = st["justify-content"] ?? "flex-start"
		const items = st["align-items"] ?? (row ? "stretch" : "stretch")
		const hugs =
			inRow ||
			inline.has(node.tag) ||
			node.tag === "button" ||
			st["display"] === "inline-block" ||
			st["display"] === "inline-flex"
		const w = ownW ?? (hugs ? avail : avail)
		const id = nextId()
		const inner = Math.max(1, w - padding[1] - padding[3] - borderW * 2)
		out.push({
			id,
			kind: "frame",
			name: nameOf(
				node,
				node.tag === "button" ? "Button" : /^h[1-6]$/u.test(node.tag) ? "Heading" : "Frame",
			),
			parent,
			x: 0,
			y: 0,
			w: Math.round(w),
			h: ownH ?? 0,
			fills,
			...(strokes.length > 0 && { strokes, strokeWidth: borderW }),
			...(radius !== null && radius > 0 && { radius }),
			...(effects.length > 0 && { effects }),
			...(st["opacity"] !== undefined &&
				num(st["opacity"], 1) < 1 && { opacity: num(st["opacity"], 1) }),
			...(st["overflow"] === "hidden" && { clip: true }),
			layout: {
				direction: row ? "row" : "column",
				// block flow spaces its children by their margins
				gap: Math.round(
					gap ??
						(row
							? 0
							: Math.max(
									0,
									...kids.map((k) =>
										k.tag === "#text" ? 0 : sides(styleOf(k, st)["margin"], width)[2],
									),
								)),
				),
				padding: [
					Math.round(padding[0] + borderW),
					Math.round(padding[1] + borderW),
					Math.round(padding[2] + borderW),
					Math.round(padding[3] + borderW),
				],
				alignX: row
					? placeAlong(justify)
					: placeAlong(items === "stretch" ? (st["text-align"] ?? "start") : items),
				alignY: row ? placeAlong(items) : placeAlong(justify),
			},
			sizingW: ownW !== null ? "fixed" : hugs ? "hug" : "fill",
			sizingH: ownH !== null ? "fixed" : "hug",
		})
		if (words) {
			const text = collapse(textOf(node))
			if (text !== "") {
				out.push(textLayer(text, st, id, inner, !hugs && textWidth(text, fontOf(st)) > inner))
			}
			return
		}
		for (const k of kids) {
			walk(k, st, id, row ? inner : inner, row)
		}
		// a column's block children span it
		if (!row) {
			for (let i = 0; i < out.length; i++) {
				const s = out[i]!
				if (s.parent === id && s.kind === "frame" && s.sizingW === "fill") {
					out[i] = { ...s, w: Math.round(inner) }
				}
			}
		}
	}

	const body = bodyIn(root) ?? root
	const title = titleIn(root)
	const top = nextId()
	const topStyle = styleOf(body, {})
	// the clipboard's own wrapper adds nothing: one element inside it comes in as the frame
	const shown = body.children.filter(
		(c) => !(c.tag === "#text" && collapse(c.text ?? "") === "") && !hidden.has(c.tag),
	)
	const width = 640
	out.push({
		id: top,
		kind: "frame",
		name: title ?? name,
		parent: null,
		x: 0,
		y: 0,
		w: width,
		h: 0,
		fills: [],
		layout: {
			direction: "column",
			gap: 0,
			padding: [0, 0, 0, 0],
			alignX: "start",
			alignY: "start",
		},
		sizingW: "hug",
		sizingH: "hug",
	})
	for (const c of shown) {
		walk(c, topStyle, top, width, false)
	}
	if (out.length === 1) {
		return null
	}
	// one box inside the wrapper: it's the frame
	const direct = out.filter((s) => s.parent === top)
	const lifted =
		direct.length === 1 && direct[0]!.kind === "frame"
			? out.flatMap((s) =>
					s.id === top
						? []
						: s.id === direct[0]!.id
							? { ...s, parent: null, ...(title !== null && { name: title }) }
							: s,
				)
			: out
	return settle(lifted).map((s) => ({ ...s, x: Math.round(s.x), y: Math.round(s.y) }))
}
