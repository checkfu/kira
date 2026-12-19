import { Option, Schema } from "effect"
import { placeLine } from "./Line.ts"
import { Shape } from "./Scene.ts"
import type { ArrowHead, Dash, FillStyle, Paint } from "./Scene.ts"
import { ROUND, sketchFonts } from "./Sketch.ts"

// Elements copied on another whiteboard, or saved from one as a file: JSON text of a `type` and a
// list of `elements` (rectangles, diamonds, ellipses, text, arrows, lines, freehand strokes, frames
// and pictures, each with its own box, colors and stroke). Text bound in a shape becomes its label,
// and a line's becomes the line's own; a group id elements share becomes a group; pictures come as
// data. Pure, so a phone reads the paste the same way. BoardFile.ts writes it.

/** What a board keeps in an element's `customData`, for what the layout has no place for. */
const Extra = /* @__PURE__ */ Schema.Struct({
	name: Schema.optional(Schema.String),
	/** the element is out of sight, and this is how it fades when it isn't */
	hidden: Schema.optional(Schema.Boolean),
	opacity: Schema.optional(Schema.Finite),
	/** a rectangle that is a note */
	note: Schema.optional(Schema.Boolean),
	/** a freehand stroke that is a highlighter's */
	highlight: Schema.optional(Schema.Boolean),
	/** a line, not an arrow, that turns square */
	elbow: Schema.optional(Schema.Boolean),
	/** the ends of a line with no place of their own on their shape: they face the other end */
	slides: Schema.optional(Schema.Array(Schema.Literals(["from", "to"]))),
	/** the part of a picture that shows, as it is kept here */
	crop: Schema.optional(Shape.fields.crop),
	/** a picture that is of a path: the path itself */
	curves: Schema.optional(
		Schema.Struct({
			path: Shape.fields.path,
			subpaths: Shape.fields.subpaths,
			fillRule: Shape.fields.fillRule,
			fills: Shape.fields.fills,
			strokes: Shape.fields.strokes,
			strokeWidth: Shape.fields.strokeWidth,
		}),
	),
})
export type BoardExtra = typeof Extra.Type
const extraOf = /* @__PURE__ */ Schema.decodeUnknownOption(Extra)

/** The numbers fonts go by: the ones written. Older ones are read too. */
export const BOARD_FONTS = { hand: 5, sans: 6, mono: 8 } as const
const fontFor = (n: number) =>
	n === BOARD_FONTS.mono || n === 3
		? sketchFonts.mono
		: n === BOARD_FONTS.sans || n === 2 || n === 9
			? sketchFonts.sans
			: sketchFonts.hand

/** Whether a place on a shape is on its line: one further in only says which way a line goes. */
const onEdge = (type: string, x: number, y: number) =>
	(type === "ellipse"
		? Math.abs(Math.hypot(x - 0.5, y - 0.5) - 0.5)
		: type === "diamond"
			? Math.abs(Math.abs(x - 0.5) + Math.abs(y - 0.5) - 0.5)
			: Math.min(Math.abs(x), Math.abs(1 - x), Math.abs(y), Math.abs(1 - y))) < 0.03

/** What JSON.parse gives: the board's clipboard is read as this, field by field. */
type Json = string | number | boolean | null | ReadonlyArray<Json> | Rec
type Rec = { readonly [key: string]: Json | undefined }
const isRec = (v: unknown): v is Rec => v !== null && typeof v === "object" && !Array.isArray(v)
const rec = (v: unknown): Rec | undefined => (isRec(v) ? v : undefined)
const num = (v: unknown, fallback = 0) =>
	typeof v === "number" && Number.isFinite(v) ? v : fallback
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback)
/** A text's place in its container, when it names one the canvas has. */
const sideOf = (v: string): "top" | "bottom" | undefined =>
	v === "top" || v === "bottom" ? v : undefined
/** Where an arrow's end is held on its shape, when it names a way the canvas has. */
const heldOf = (v: unknown): "inside" | "orbit" | undefined =>
	v === "inside" || v === "orbit" ? v : undefined
const r2 = (n: number) => Math.round(n * 100) / 100

/** The board's elements, if `text` is a copy from another whiteboard or a file of one. */
const elementsOf = (text: string): ReadonlyArray<Rec> | null => {
	if (!/^\s*\{/u.test(text) || !text.includes('"elements"')) {
		return null
	}
	try {
		const data = rec(JSON.parse(text))
		if (data === undefined || !Array.isArray(data["elements"])) {
			return null
		}
		// a copy says so; a file says which version of the layout it is in
		if (!str(data["type"]).endsWith("/clipboard") && typeof data["version"] !== "number") {
			return null
		}
		const files = rec(data["files"]) ?? {}
		return (data["elements"] as ReadonlyArray<unknown>).flatMap((e) => {
			const el = rec(e)
			if (el === undefined || el["isDeleted"] === true) {
				return []
			}
			// a picture comes as data and no other way: an address in a file is somebody else's server
			const data = str(rec(files[str(el["fileId"])])?.["dataURL"])
			return [{ ...el, src: data.startsWith("data:image/") ? data : "" }]
		})
	} catch {
		return null
	}
}

const color = (v: unknown): string | null => {
	const c = str(v).trim()
	if (c === "" || c === "transparent") {
		return null
	}
	if (/^#[\da-f]{3}$/iu.test(c)) {
		return `#${c.slice(1).replaceAll(/./gu, "$&$&")}`.toUpperCase()
	}
	return /^#[\da-f]{6}(?:[\da-f]{2})?$/iu.test(c) ? c.toUpperCase() : null
}
/** What the board's own word for a look is read as here, by that word. */
interface Read<V> {
	readonly [word: string]: V
}

const heads: Read<ArrowHead> = {
	arrow: "arrow",
	triangle: "triangle",
	triangle_outline: "triangle-outline",
	dot: "dot",
	circle: "dot",
	circle_outline: "circle-outline",
	diamond: "diamond",
	diamond_outline: "diamond-outline",
	bar: "bar",
	one: "one",
	many: "many",
	one_or_many: "one-or-many",
	exactly_one: "exactly-one",
	zero_or_one: "zero-or-one",
	zero_or_many: "zero-or-many",
}
// the heads that say how many go by two names, one of them older
const head = (v: unknown): ArrowHead =>
	heads[str(v).replace(/^(?:crowfoot|cardinality)_/u, "")] ?? "none"
const dashes: Read<Dash> = { dashed: "dashed", dotted: "dotted" }
const dashOf = (e: Rec) => {
	const dash = dashes[str(e["strokeStyle"])]
	return dash === undefined ? {} : { dash }
}
const fills: Read<FillStyle> = {
	hachure: "hachure",
	"cross-hatch": "cross-hatch",
	zigzag: "hachure",
}
const fillStyleOf = (e: Rec) => {
	const fillStyle = fills[str(e["fillStyle"])]
	return fillStyle === undefined ? {} : { fillStyle }
}

/** The part of a picture an element shows: the layout says it in the picture's own pixels, and how many of those there are. */
const cropIn = (e: Rec): Shape["crop"] => {
	const part = rec(e["crop"])
	const w = num(part?.["naturalWidth"]),
		h = num(part?.["naturalHeight"])
	const of = (n: unknown, all: number) => Math.round((num(n) / all) * 1e5) / 1e5
	return part === undefined ||
		w <= 0 ||
		h <= 0 ||
		num(part["width"]) <= 0 ||
		num(part["height"]) <= 0
		? undefined
		: {
				x: of(part["x"], w),
				y: of(part["y"], h),
				w: of(part["width"], w),
				h: of(part["height"], h),
			}
}

/** What an element says that a layer here can't: a crop of a picture whose size it leaves out, a flip, an address it opens. */
const losesSome = (e: Rec) =>
	str(e["link"]) !== "" ||
	(rec(e["crop"]) !== undefined && cropIn(e) === undefined) ||
	(Array.isArray(e["scale"]) && e["scale"].some((each) => num(each, 1) < 0))

/** Copied whiteboard elements as layers, or null when the text isn't such a copy. */
export const boardShapes = (text: string, prefix = "board"): ReadonlyArray<Shape> | null =>
	readBoard(text, prefix)?.shapes ?? null

/**
 * A copy or a file of a whiteboard as layers, and how many of its elements came without all they
 * said or not at all. Null when the text isn't one, or holds nothing that can be drawn.
 */
export const readBoard = (
	text: string,
	prefix = "board",
): { readonly shapes: ReadonlyArray<Shape>; readonly left: number } | null => {
	const elements = elementsOf(text)
	if (elements === null) {
		return null
	}
	const ids = new Map(elements.map((e, i) => [str(e["id"], `${i}`), `${prefix}-${i + 1}`]))
	const kinds = new Map(elements.map((e) => [str(e["id"]), str(e["type"])]))
	const byId = new Map(elements.map((e) => [str(e["id"]), e]))
	const extras = new Map(
		elements.map((e) => [e, Option.getOrElse(extraOf(e["customData"]), (): BoardExtra => ({}))]),
	)
	// the words of a note and of a line are their own, not a layer in them
	const ownsWords = (e: Rec | undefined) =>
		e !== undefined &&
		(e["type"] === "arrow" || e["type"] === "line" || extras.get(e)?.note === true)
	const own = new Map<string, Rec>()
	for (const e of elements) {
		if (e["type"] === "text" && ownsWords(byId.get(str(e["containerId"])))) {
			own.set(str(e["containerId"]), e)
		}
	}
	const fontOf = (e: Rec) => {
		const align = str(e["textAlign"]),
			valign = sideOf(str(e["verticalAlign"]))
		return {
			family: fontFor(num(e["fontFamily"], 1)),
			size: r2(num(e["fontSize"], 20)),
			weight: 400,
			lineHeight: r2(num(e["lineHeight"], 1.25)),
			letterSpacing: 0,
			align:
				align === "center"
					? ("center" as const)
					: align === "right"
						? ("right" as const)
						: ("left" as const),
			...(str(e["containerId"]) !== "" && valign !== undefined && { valign }),
		}
	}
	const wordsOf = (e: Rec) => str(e["originalText"], str(e["text"]))
	const ownWords = (e: Rec) => {
		const words = own.get(str(e["id"]))
		return words === undefined ? {} : { text: wordsOf(words), font: fontOf(words) }
	}
	// a group is an id its members share, the nearest first; it goes just under the first of them
	const groupIds = (e: Rec) =>
		Array.isArray(e["groupIds"])
			? (e["groupIds"] as ReadonlyArray<unknown>).filter(
					(g): g is string => typeof g === "string" && g !== "",
				)
			: []
	const groups = new Map<string, string>()
	for (const e of elements) {
		for (const g of groupIds(e)) {
			if (!groups.has(g)) {
				groups.set(g, `${prefix}-g${groups.size + 1}`)
			}
		}
	}
	const opened = new Set<string>()
	const groupsOver = (e: Rec, frame: string | undefined): ReadonlyArray<Shape> => {
		const over = groupIds(e)
		return over
			.flatMap((g, at): ReadonlyArray<Shape> => {
				if (opened.has(g)) {
					return []
				}
				opened.add(g)
				return [
					{
						id: groups.get(g) ?? g,
						kind: "group",
						name: "Group",
						parent: groups.get(over[at + 1] ?? "") ?? frame ?? null,
						x: 0,
						y: 0,
						w: 0,
						h: 0,
					},
				]
			})
			.toReversed()
	}
	const drawn = elements.map((e, i): ReadonlyArray<Shape> => {
		const type = str(e["type"])
		const id = `${prefix}-${i + 1}`
		const x = r2(num(e["x"])),
			y = r2(num(e["y"])),
			w = r2(Math.abs(num(e["width"]))),
			h = r2(Math.abs(num(e["height"])))
		const turn = r2((num(e["angle"]) * 180) / Math.PI)
		const opacity = num(e["opacity"], 100) / 100
		const ink = color(e["strokeColor"]) ?? "#1E1E1E"
		const back = color(e["backgroundColor"])
		const paint = (c: string, k: string): Paint => ({
			id: `${id}-${k}`,
			color: c.slice(0, 7),
			...(c.length === 9 && { opacity: r2(Number.parseInt(c.slice(7), 16) / 255) }),
		})
		const stroke = {
			strokes: [paint(ink, "s")],
			strokeWidth: r2(num(e["strokeWidth"], 2)),
			...dashOf(e),
		}
		const holder = byId.get(str(e["containerId"]))
		const container = ids.get(str(e["containerId"]))
		const frame = str(e["frameId"]) !== "" ? ids.get(str(e["frameId"])) : undefined
		const extra = extras.get(e) ?? {}
		// words in a shape turn, fade and stay put with it
		const faded =
			extra.hidden === true
				? (extra.opacity ?? 1)
				: holder === undefined
					? opacity
					: Math.min(1, opacity / (num(holder["opacity"], 100) / 100 || 1))
		const named = (name: string) => ({ name: extra.name ?? name })
		const base = {
			id,
			parent: container ?? groups.get(groupIds(e)[0] ?? "") ?? frame ?? null,
			x,
			y,
			w,
			h,
			...(Math.abs(turn) >= 0.05 && container === undefined && { rotation: turn }),
			...(faded < 1 && { opacity: r2(faded) }),
			...(e["locked"] === true && container === undefined && { locked: true }),
			...(extra.hidden === true && { hidden: true }),
		}
		const rough = num(e["roughness"], 1) === 1 ? {} : { roughness: num(e["roughness"], 1) }
		const filled =
			back === null
				? { fills: [] }
				: {
						fills: [paint(back, "f")],
						...fillStyleOf(e),
					}
		const rounded = rec(e["roundness"]) !== undefined
		switch (type) {
			case "rectangle":
			case "diamond":
			case "ellipse":
				if (extra.note === true) {
					return [
						{
							...base,
							kind: "sticky",
							...named("Sticky"),
							text: "",
							...(back !== null && { fills: [paint(back, "f")] }),
							...ownWords(e),
						},
					]
				}
				return [
					{
						...base,
						kind: type === "rectangle" ? "rect" : type,
						...named(
							type === "rectangle" ? "Rectangle" : type === "diamond" ? "Diamond" : "Ellipse",
						),
						...filled,
						...stroke,
						...rough,
						...(str(e["strokeColor"]) === "transparent" && { strokes: [] }),
						...(rounded && type !== "ellipse" && { radius: ROUND }),
					},
				]
			case "text": {
				if (own.get(str(e["containerId"])) === e) {
					return []
				}
				return [
					{
						...base,
						kind: "text",
						...named(container === undefined ? "Text" : "Label"),
						text: wordsOf(e),
						fills: [paint(ink, "f")],
						...(container === undefined && {
							textBox: e["autoResize"] === false ? ("wrap" as const) : ("hug" as const),
						}),
						font: fontOf(e),
					},
				]
			}
			case "arrow":
			case "line": {
				const points = (
					Array.isArray(e["points"]) ? (e["points"] as ReadonlyArray<unknown>) : []
				).flatMap((p) =>
					Array.isArray(p) && p.length >= 2 ? [[num(p[0]), num(p[1])] as const] : [],
				)
				if (points.length < 2) {
					return []
				}
				const first = points[0]
				const last = points.at(-1)
				if (first === undefined || last === undefined) {
					return []
				}
				const bound = (v: unknown, end: "from" | "to") => {
					const on = str(rec(v)?.["elementId"])
					const shape = ids.get(on)
					const at = rec(v)?.["fixedPoint"],
						mode = rec(v)?.["mode"]
					if (shape === undefined) {
						return undefined
					}
					// an end kept at a place inside its shape, or on its line, stays there; any other faces where the line goes
					const stays =
						Array.isArray(at) &&
						extra.slides?.includes(end) !== true &&
						(mode === "inside" ||
							(mode === "orbit" && onEdge(kinds.get(on) ?? "", num(at[0]), num(at[1]))))
					return {
						shape,
						...(stays && {
							fixed: [num(at[0]), num(at[1])] as const,
							mode: heldOf(mode),
						}),
					}
				}
				const fromShape = bound(e["startBinding"], "from"),
					toShape = bound(e["endBinding"], "to")
				const elbow = e["elbowed"] === true || extra.elbow === true
				const { points: between, ...placed } = placeLine(
					{ x: r2(x + first[0]), y: r2(y + first[1]), ...fromShape },
					{ x: r2(x + last[0]), y: r2(y + last[1]), ...toShape },
					elbow ? [] : points.slice(1, -1).map((p) => ({ x: r2(x + p[0]), y: r2(y + p[1]) })),
				)
				return [
					{
						...base,
						kind: type,
						...named(type === "arrow" ? "Arrow" : "Line"),
						...stroke,
						...rough,
						...(type === "line" && filled),
						...placed,
						...(between.length > 0 && { points: between }),
						route: elbow ? "elbow" : rounded ? "curved" : "straight",
						startHead: head(e["startArrowhead"]),
						endHead: type === "arrow" ? head(e["endArrowhead"]) : "none",
						...ownWords(e),
					},
				]
			}
			case "freedraw": {
				const points = (
					Array.isArray(e["points"]) ? (e["points"] as ReadonlyArray<unknown>) : []
				).flatMap((p) =>
					Array.isArray(p) && p.length >= 2
						? [[r2(num(p[0])), r2(num(p[1]))] as [number, number]]
						: [],
				)
				if (points.length < 2) {
					return []
				}
				const xs = points.map((p) => p[0]),
					ys = points.map((p) => p[1])
				const [left, top] = [Math.min(...xs), Math.min(...ys)]
				const pressures =
					e["simulatePressure"] === false && Array.isArray(e["pressures"])
						? (e["pressures"] as ReadonlyArray<unknown>).map((each) => r2(num(each)))
						: []
				return [
					{
						...base,
						kind: "draw",
						...named("Drawing"),
						...(extra.highlight === true && { highlight: true }),
						x: r2(x + left),
						y: r2(y + top),
						w: r2(Math.max(...xs) - left),
						h: r2(Math.max(...ys) - top),
						points: points.map(([px, py]) => [r2(px - left), r2(py - top)]),
						...(pressures.length === points.length && { pressures }),
						...stroke,
					},
				]
			}
			case "image": {
				if (extra.curves !== undefined) {
					return [{ ...base, kind: "path", ...named("Path"), ...extra.curves }]
				}
				const crop = extra.crop ?? cropIn(e)
				return str(e["src"]) === ""
					? []
					: [
							{
								...base,
								kind: "image",
								...named("Image"),
								src: str(e["src"]),
								...(crop !== undefined && { crop }),
							},
						]
			}
			case "frame":
			case "magicframe":
				return [{ ...base, kind: "frame", name: str(e["name"]) || "Frame", fills: [], clip: true }]
			default:
				return []
		}
	})
	const left = elements.filter(
		(e, i) =>
			losesSome(e) || ((drawn[i] ?? []).length === 0 && own.get(str(e["containerId"])) !== e),
	).length
	const out = elements.flatMap((e, i) =>
		(drawn[i] ?? []).length === 0
			? []
			: [
					...groupsOver(e, str(e["frameId"]) === "" ? undefined : ids.get(str(e["frameId"]))),
					...(drawn[i] ?? []),
				],
	)
	// a frame comes before what it holds, so its layers draw on top of it
	const frames = new Set(out.filter((s) => s.kind === "frame").map((s) => s.id))
	const ordered = [...out.filter((s) => frames.has(s.id)), ...out.filter((s) => !frames.has(s.id))]
	return ordered.length === 0 ? null : { shapes: ordered, left }
}
