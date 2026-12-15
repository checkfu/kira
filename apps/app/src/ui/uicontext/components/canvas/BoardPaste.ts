import { placeLine } from "./Line.ts"
import type { ArrowHead, Dash, FillStyle, Paint, Shape } from "./Scene.ts"
import { ROUND, sketchFonts } from "./Sketch.ts"

// Elements copied on another whiteboard: JSON text of a `type` ending "/clipboard" and a list of
// `elements` (rectangles, diamonds, ellipses, text, arrows, lines, freehand strokes, frames and
// pictures, each with its own box, colors and stroke). Text bound in a shape becomes its label;
// pictures come with the copy as data. Pure, so a phone reads the paste the same way.

type Rec = { readonly [key: string]: unknown }
const rec = (v: unknown): Rec | undefined => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : undefined)
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback)
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback)
const r2 = (n: number) => Math.round(n * 100) / 100

/** The board's elements, if `text` is a copy from another whiteboard. */
const elementsOf = (text: string): ReadonlyArray<Rec> | null => {
	if (!/^\s*\{/u.test(text) || !text.includes("/clipboard")) return null
	try {
		const data = rec(JSON.parse(text))
		if (data === undefined || !str(data["type"]).endsWith("/clipboard") || !Array.isArray(data["elements"])) return null
		const files = rec(data["files"]) ?? {}
		return (data["elements"] as ReadonlyArray<unknown>).flatMap((e) => {
			const el = rec(e)
			if (el === undefined || el["isDeleted"] === true) return []
			const file = rec(files[str(el["fileId"])])
			return [file === undefined ? el : { ...el, src: str(file["dataURL"]) }]
		})
	} catch {
		return null
	}
}

const color = (v: unknown): string | null => {
	const c = str(v).trim()
	if (c === "" || c === "transparent") return null
	if (/^#[\da-f]{3}$/iu.test(c)) return `#${c.slice(1).replace(/./gu, "$&$&")}`.toUpperCase()
	return /^#[\da-f]{6}(?:[\da-f]{2})?$/iu.test(c) ? c.toUpperCase() : null
}
const heads: Readonly<Record<string, ArrowHead>> = {
	arrow: "arrow", triangle: "triangle", triangle_outline: "triangle-outline", dot: "dot", circle: "dot", circle_outline: "circle-outline",
	diamond: "diamond", diamond_outline: "diamond-outline", bar: "bar",
	one: "one", many: "many", one_or_many: "one-or-many", exactly_one: "exactly-one", zero_or_one: "zero-or-one", zero_or_many: "zero-or-many",
}
// the heads that say how many go by two names, one of them older
const head = (v: unknown): ArrowHead => heads[str(v).replace(/^(?:crowfoot|cardinality)_/u, "")] ?? "none"
const dashes: Readonly<Record<string, Dash>> = { dashed: "dashed", dotted: "dotted" }
const fills: Readonly<Record<string, FillStyle>> = { hachure: "hachure", "cross-hatch": "cross-hatch", zigzag: "hachure" }

/** Copied whiteboard elements as layers, or null when the text isn't such a copy. */
export const boardShapes = (text: string, prefix = "board"): ReadonlyArray<Shape> | null => {
	const elements = elementsOf(text)
	if (elements === null) return null
	const ids = new Map(elements.map((e, i) => [str(e["id"], `${i}`), `${prefix}-${i + 1}`]))
	const kinds = new Map(elements.map((e) => [str(e["id"]), str(e["type"])]))
	const out = elements.flatMap((e, i): ReadonlyArray<Shape> => {
		const type = str(e["type"])
		const id = `${prefix}-${i + 1}`
		const x = r2(num(e["x"])), y = r2(num(e["y"])), w = r2(Math.abs(num(e["width"]))), h = r2(Math.abs(num(e["height"])))
		const turn = r2((num(e["angle"]) * 180) / Math.PI)
		const opacity = num(e["opacity"], 100) / 100
		const ink = color(e["strokeColor"]) ?? "#1E1E1E"
		const back = color(e["backgroundColor"])
		const paint = (c: string, k: string): Paint => ({ id: `${id}-${k}`, color: c.slice(0, 7), ...(c.length === 9 && { opacity: r2(Number.parseInt(c.slice(7), 16) / 255) }) })
		const stroke = { strokes: [paint(ink, "s")], strokeWidth: r2(num(e["strokeWidth"], 2)), ...(dashes[str(e["strokeStyle"])] !== undefined && { dash: dashes[str(e["strokeStyle"])]! }) }
		const container = ids.get(str(e["containerId"]))
		const frame = str(e["frameId"]) !== "" ? ids.get(str(e["frameId"])) : undefined
		const base = {
			id, parent: container ?? frame ?? null, x, y, w, h,
			...(Math.abs(turn) >= 0.05 && { rotation: turn }),
			...(opacity < 1 && { opacity: r2(opacity) }),
			...(e["locked"] === true && { locked: true }),
		}
		const filled = back === null ? { fills: [] } : { fills: [paint(back, "f")], ...(fills[str(e["fillStyle"])] !== undefined && { fillStyle: fills[str(e["fillStyle"])]! }) }
		const rounded = rec(e["roundness"]) !== undefined
		switch (type) {
			case "rectangle":
			case "diamond":
			case "ellipse":
				return [{ ...base, kind: type === "rectangle" ? "rect" : type, name: type === "rectangle" ? "Rectangle" : type === "diamond" ? "Diamond" : "Ellipse", ...filled, ...stroke, ...(rounded && type !== "ellipse" && { radius: ROUND }) }]
			case "text": {
				const body = str(e["text"], str(e["originalText"]))
				const family = num(e["fontFamily"], 1)
				const align = str(e["textAlign"])
				const inShape = container !== undefined && kinds.get(str(e["containerId"])) !== "arrow"
				return [{
					...base, kind: "text", name: inShape ? "Label" : "Text", text: body, fills: [paint(ink, "f")],
					...(container === undefined && { textBox: e["autoResize"] === false ? "wrap" as const : "hug" as const }),
					font: {
						family: family === 3 ? sketchFonts.mono : family === 2 || family === 6 ? sketchFonts.sans : sketchFonts.hand,
						size: r2(num(e["fontSize"], 20)), weight: 400, lineHeight: r2(num(e["lineHeight"], 1.25)), letterSpacing: 0,
						align: align === "center" ? "center" : align === "right" ? "right" : "left",
					},
				}]
			}
			case "arrow":
			case "line": {
				const points = (Array.isArray(e["points"]) ? e["points"] as ReadonlyArray<unknown> : []).flatMap((p) => Array.isArray(p) && p.length >= 2 ? [[num(p[0]), num(p[1])] as const] : [])
				if (points.length < 2) return []
				const [first, last] = [points[0]!, points[points.length - 1]!]
				const bound = (v: unknown) => {
					const shape = ids.get(str(rec(v)?.["elementId"]))
					const at = rec(v)?.["fixedPoint"]
					// an end kept at a place inside its shape stays there; any other faces where the line goes
					return shape === undefined ? undefined : { shape, ...(rec(v)?.["mode"] === "inside" && Array.isArray(at) && { fixed: [num(at[0]), num(at[1])] as const, mode: "inside" as const }) }
				}
				const fromShape = bound(e["startBinding"]), toShape = bound(e["endBinding"])
				const elbow = e["elbowed"] === true
				const { points: between, ...placed } = placeLine({ x: r2(x + first[0]), y: r2(y + first[1]), ...fromShape }, { x: r2(x + last[0]), y: r2(y + last[1]), ...toShape }, elbow ? [] : points.slice(1, -1).map((p) => ({ x: r2(x + p[0]), y: r2(y + p[1]) })))
				return [{
					...base, kind: type, name: type === "arrow" ? "Arrow" : "Line", ...stroke, ...(type === "line" && filled), ...placed,
					...(between.length > 0 && { points: between }),
					route: elbow ? "elbow" : points.length > 2 && rounded ? "curved" : "straight",
					startHead: head(e["startArrowhead"]), endHead: type === "arrow" ? head(e["endArrowhead"]) : "none",
				}]
			}
			case "freedraw": {
				const points = (Array.isArray(e["points"]) ? e["points"] as ReadonlyArray<unknown> : []).flatMap((p) => Array.isArray(p) && p.length >= 2 ? [[r2(num(p[0])), r2(num(p[1]))] as [number, number]] : [])
				if (points.length < 2) return []
				const xs = points.map((p) => p[0]), ys = points.map((p) => p[1])
				const [left, top] = [Math.min(...xs), Math.min(...ys)]
				return [{ ...base, kind: "draw", name: "Drawing", x: r2(x + left), y: r2(y + top), w: r2(Math.max(...xs) - left), h: r2(Math.max(...ys) - top), points: points.map(([px, py]) => [r2(px - left), r2(py - top)]), ...stroke }]
			}
			case "image":
				return str(e["src"]) === "" ? [] : [{ ...base, kind: "image", name: "Image", src: str(e["src"]) }]
			case "frame":
			case "magicframe":
				return [{ ...base, kind: "frame", name: str(e["name"]) || "Frame", fills: [], clip: true }]
			default:
				return []
		}
	})
	// a frame comes before what it holds, so its layers draw on top of it
	const frames = new Set(out.filter((s) => s.kind === "frame").map((s) => s.id))
	const ordered = [...out.filter((s) => frames.has(s.id)), ...out.filter((s) => !frames.has(s.id))]
	return ordered.length === 0 ? null : ordered
}
