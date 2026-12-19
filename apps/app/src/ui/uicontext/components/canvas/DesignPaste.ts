import { Predicate } from "effect"
import { inflateSync, unzlibSync } from "fflate"
import { decompress } from "fzstd"
import { readMessage, readSchema } from "./Kiwi.ts"
import type { Value } from "./Kiwi.ts"
import { placeOutlines } from "./Path.ts"
import type { Layout, Paint, Shape, ShapeEffect, Sizing, TextStyle } from "./Scene.ts"
import { parsePathData } from "./Svg.ts"

// Layers copied in another design app, read from what it puts on the clipboard: HTML holding a
// binary archive (a header, then a schema and a message, each compressed) in a comment. Frames,
// groups, rectangles, ellipses, text, auto layout, fills, gradients, strokes, shadows and blurs come
// across as layers; vectors and boolean shapes as paths from their outlines; an instance as the
// component it shows. Pictures aren't on the clipboard, so a picture fill comes in gray. Loaded only
// when a paste holds such an archive. The readings below are exported for a second way out of the same
// archive, as HTML (design/LayersPaste.ts).

export type Rec = { readonly [key: string]: Value }
type Node = Rec
export type Matrix = readonly [number, number, number, number, number, number]

const isRec = (v: Value | undefined): v is Rec =>
	v !== null && typeof v === "object" && !ArrayBuffer.isView(v) && !Array.isArray(v)
export const rec = (v: Value | undefined): Rec | undefined => (isRec(v) ? v : undefined)
export const list = (v: Value | undefined): ReadonlyArray<Value> =>
	Array.isArray(v) ? (v as ReadonlyArray<Value>) : []
/** The records in a list, skipping anything else. */
export const recs = (v: Value | undefined): ReadonlyArray<Rec> =>
	list(v)
		.map(rec)
		.filter((r): r is Rec => r !== undefined)
export const num = (v: Value | undefined, fallback = 0) =>
	typeof v === "number" && Number.isFinite(v) ? v : fallback
export const str = (v: Value | undefined, fallback = "") => (typeof v === "string" ? v : fallback)
export const r2 = (n: number) => Math.round(n * 100) / 100
export const guidOf = (v: Value | undefined) => {
	const g = rec(v)
	return g === undefined ? "" : `${num(g["sessionID"])}:${num(g["localID"])}`
}

/** The most layers one paste makes. */
const limit = 2000

const unpack = (bytes: Uint8Array): Uint8Array => {
	// zstd frames start 28 b5 2f fd; older copies are deflate, raw or with a zlib header
	if (bytes[0] === 0x28 && bytes[1] === 0xb5 && bytes[2] === 0x2f && bytes[3] === 0xfd) {
		return decompress(bytes)
	}
	try {
		return inflateSync(bytes)
	} catch {
		return unzlibSync(bytes)
	}
}

/** What a pasted archive holds: its layers, and the files they use. */
interface Archive {
	readonly nodes: ReadonlyArray<Node>
	readonly blobs: ReadonlyArray<Uint8Array>
}

/** The nodes and blobs in an archive's bytes. Throws an Error whose message says what was wrong. */
export const readArchive = (bytes: Uint8Array): Archive => {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	const chunks: Array<Uint8Array> = []
	for (let at = 12; at + 4 <= bytes.length;) {
		const size = view.getUint32(at, true)
		at += 4
		if (at + size > bytes.length) {
			throw new Error("That paste is cut short.")
		}
		chunks.push(bytes.subarray(at, at + size))
		at += size
	}
	const [schemaChunk, messageChunk] = chunks
	if (schemaChunk === undefined || messageChunk === undefined) {
		throw new Error("That paste has no layers in it.")
	}
	try {
		const message = rec(
			readMessage(readSchema(unpack(schemaChunk)), "Message", unpack(messageChunk)),
		)
		return {
			nodes: recs(message?.["nodeChanges"]),
			blobs: list(message?.["blobs"])
				.map((b) => rec(b)?.["bytes"])
				.filter(Predicate.isUint8Array),
		}
	} catch (error) {
		throw new Error(
			`That paste couldn't be read (${Predicate.isError(error) ? error.message : "unknown"}).`,
			{ cause: error },
		)
	}
}

// --- looks ------------------------------------------------------------------------------------------

const hex2 = (n: number) =>
	Math.round(Math.min(1, Math.max(0, n)) * 255)
		.toString(16)
		.padStart(2, "0")
		.toUpperCase()
const hexOf = (c: Rec | undefined) =>
	c === undefined ? "#000000" : `#${hex2(num(c["r"]))}${hex2(num(c["g"]))}${hex2(num(c["b"]))}`
export const hex8 = (c: Rec | undefined, opacity = 1) => {
	const a = num(c?.["a"], 1) * opacity
	return a >= 0.999 ? hexOf(c) : `${hexOf(c)}${hex2(a)}`
}

export const visible = (v: Value | undefined) =>
	list(v).flatMap((p) => {
		const paint = rec(p)
		return paint === undefined || paint["visible"] === false ? [] : [paint]
	})

const gradientAngle = (p: Rec, w: number, h: number) => {
	const t = rec(p["transform"])
	const m00 = num(t?.["m00"], 1),
		m01 = num(t?.["m01"]),
		m10 = num(t?.["m10"]),
		m11 = num(t?.["m11"], 1)
	const det = m00 * m11 - m01 * m10 || 1
	// the gradient runs along x of its own space: its direction on the layer is the inverse's first column
	const dx = (m11 / det) * (w || 1),
		dy = (-m10 / det) * (h || 1)
	return r2(((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360)
}

const paintsOf = (
	v: Value | undefined,
	id: string,
	w: number,
	h: number,
	counts: Counts,
): Array<Paint> =>
	visible(v).flatMap((p, i): Array<Paint> => {
		const type = str(p["type"])
		const opacity = num(p["opacity"], 1)
		const base = { id: `${id}-${i}`, ...(opacity < 1 && { opacity: r2(opacity) }) }
		if (type === "SOLID") {
			const c = rec(p["color"])
			const a = num(c?.["a"], 1)
			return [{ ...base, color: hexOf(c), ...(a * opacity < 1 && { opacity: r2(a * opacity) }) }]
		}
		if (type.startsWith("GRADIENT_")) {
			const stops = recs(p["stops"]).map((s) => ({
				color: hex8(rec(s["color"])),
				at: r2(num(s["position"])),
			}))
			const first = stops[0]
			if (first === undefined) {
				return []
			}
			// a radial gradient fills the ellipse inside the layer, an angular one turns from where it starts;
			// a diamond comes in radial
			const angle =
				type === "GRADIENT_RADIAL" || type === "GRADIENT_DIAMOND" ? 0 : gradientAngle(p, w, h)
			const kind =
				type === "GRADIENT_ANGULAR"
					? ("angular" as const)
					: type === "GRADIENT_RADIAL" || type === "GRADIENT_DIAMOND"
						? ("radial" as const)
						: null
			return [
				{
					...base,
					color: first.color.slice(0, 7),
					gradient: { ...(kind !== null && { kind }), angle, stops },
				},
			]
		}
		if (type === "IMAGE") {
			counts.pictures++
			return [{ ...base, color: "#D4D4D8" }]
		}
		return []
	})

const effectsOf = (n: Node, id: string): Array<ShapeEffect> =>
	visible(n["effects"]).flatMap((e, i): Array<ShapeEffect> => {
		const type = str(e["type"])
		const offset = rec(e["offset"])
		const kind =
			type === "DROP_SHADOW"
				? "drop-shadow"
				: type === "INNER_SHADOW"
					? "inner-shadow"
					: type === "FOREGROUND_BLUR" || type === "LAYER_BLUR"
						? "blur"
						: null
		if (kind === null) {
			return []
		}
		return [
			{
				id: `${id}-e${i}`,
				kind,
				x: r2(num(offset?.["x"])),
				y: r2(num(offset?.["y"])),
				blur: r2(num(e["radius"])),
				spread: r2(num(e["spread"])),
				color: kind === "blur" ? "#000000" : hex8(rec(e["color"])),
			},
		]
	})

export const weights: ReadonlyArray<readonly [RegExp, number]> = [
	[/thin|hairline/u, 100],
	[/extra\s*light|ultra\s*light/u, 200],
	[/semi\s*bold|demi\s*bold/u, 600],
	[/extra\s*bold|ultra\s*bold/u, 800],
	[/light/u, 300],
	[/medium/u, 500],
	[/black|heavy/u, 900],
	[/bold/u, 700],
]

const fontOf = (n: Node): TextStyle => {
	const font = rec(n["fontName"])
	const style = str(font?.["style"]).toLowerCase()
	const size = num(n["fontSize"], 16)
	const lh = rec(n["lineHeight"])
	const lhValue = num(lh?.["value"])
	const lhUnits = str(lh?.["units"], "PERCENT")
	const lineHeight =
		lhUnits === "PIXELS" && lhValue > 0
			? lhValue / size
			: lhUnits === "RAW" && lhValue > 0
				? lhValue
				: lhUnits === "PERCENT" && lhValue > 0 && lhValue !== 100
					? lhValue / 100
					: 1.2
	const ls = rec(n["letterSpacing"])
	const letterSpacing =
		str(ls?.["units"]) === "PIXELS" ? num(ls?.["value"]) : (num(ls?.["value"]) / 100) * size
	const align = str(n["textAlignHorizontal"])
	const decoration = str(n["textDecoration"])
	const family = str(font?.["family"]).replaceAll(/["\\;{}<>]/gu, "")
	return {
		family: family === "" ? "Inter" : family,
		size: r2(size),
		weight: weights.find(([pattern]) => pattern.test(style))?.[1] ?? 400,
		lineHeight: r2(lineHeight),
		letterSpacing: r2(letterSpacing),
		align: align === "CENTER" ? "center" : align === "RIGHT" ? "right" : "left",
		...(/italic|oblique/u.test(style) && { italic: true }),
		...(decoration === "UNDERLINE"
			? { decoration: "underline" as const }
			: decoration === "STRIKETHROUGH"
				? { decoration: "strike" as const }
				: {}),
	}
}

const alignOf = (v: string): Layout["alignX"] =>
	v === "CENTER" ? "center" : v === "MAX" ? "end" : "start"

const layoutOf = (n: Node): Layout | undefined => {
	const mode = str(n["stackMode"])
	if (mode !== "HORIZONTAL" && mode !== "VERTICAL") {
		return undefined
	}
	const row = mode === "HORIZONTAL"
	const px = num(n["stackHorizontalPadding"]),
		py = num(n["stackVerticalPadding"])
	const main = alignOf(str(n["stackPrimaryAlignItems"])),
		cross = alignOf(str(n["stackCounterAlignItems"]))
	return {
		direction: row ? "row" : "column",
		gap: r2(num(n["stackSpacing"])),
		padding: [
			r2(py),
			r2(num(n["stackPaddingRight"], px)),
			r2(num(n["stackPaddingBottom"], py)),
			r2(px),
		],
		alignX: row ? main : cross,
		alignY: row ? cross : main,
	}
}

export const hugs = (v: Value | undefined) => str(v).startsWith("RESIZE_TO_FIT")

/** How a layer sizes across and down, where it says. */
interface Sizings {
	sizingW?: Sizing
	sizingH?: Sizing
}

/** How a layer sizes on each axis: in auto layout, around its children, or with its text. */
const sizingOf = (n: Node, parent: Node | null): Sizings => {
	const out: Sizings = {}
	const own = layoutOf(n)
	if (own !== undefined) {
		const row = own.direction === "row"
		if (hugs(n["stackPrimarySizing"])) {
			out[row ? "sizingW" : "sizingH"] = "hug"
		}
		if (hugs(n["stackCounterSizing"])) {
			out[row ? "sizingH" : "sizingW"] = "hug"
		}
	}
	const auto = str(n["textAutoResize"])
	if (auto === "WIDTH_AND_HEIGHT") {
		Object.assign(out, { sizingW: "hug", sizingH: "hug" })
	} else if (auto === "HEIGHT") {
		out.sizingH = "hug"
	}
	const in_ = parent === null ? undefined : layoutOf(parent)
	if (in_ !== undefined && str(n["stackPositioning"]) !== "ABSOLUTE") {
		const row = in_.direction === "row"
		if (num(n["stackChildPrimaryGrow"]) > 0) {
			out[row ? "sizingW" : "sizingH"] = "fill"
		}
		if (str(n["stackChildAlignSelf"]) === "STRETCH") {
			out[row ? "sizingH" : "sizingW"] = "fill"
		}
	}
	return out
}

// --- geometry ---------------------------------------------------------------------------------------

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
export const matrixOf = (n: Node): Matrix => {
	const t = rec(n["transform"])
	return [
		num(t?.["m00"], 1),
		num(t?.["m10"]),
		num(t?.["m01"]),
		num(t?.["m11"], 1),
		num(t?.["m02"]),
		num(t?.["m12"]),
	]
}

/** An outline blob as path data in world units: 0 closes, 1 moves, 2 lines, 3 curves through one handle, 4 through two. */
const pathData = (blob: Uint8Array, m: Matrix): string => {
	const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
	const parts: Array<string> = []
	const point = (at: number) => {
		const p = apply(m, view.getFloat32(at, true), view.getFloat32(at + 4, true))
		return `${r2(p.x)} ${r2(p.y)}`
	}
	for (let at = 0; at < blob.length;) {
		const cmd = blob[at++]
		const size = cmd === 0 ? 0 : cmd === 1 || cmd === 2 ? 8 : cmd === 3 ? 16 : cmd === 4 ? 24 : -1
		if (size < 0 || at + size > blob.length) {
			break
		}
		if (cmd === 0) {
			parts.push("Z")
		} else if (cmd === 1) {
			parts.push(`M${point(at)}`)
		} else if (cmd === 2) {
			parts.push(`L${point(at)}`)
		} else if (cmd === 3) {
			parts.push(`Q${point(at)} ${point(at + 8)}`)
		} else {
			parts.push(`C${point(at)} ${point(at + 8)} ${point(at + 16)}`)
		}
		at += size
	}
	return parts.join("")
}

type Counts = { pictures: number }

/** Whether an ellipse is whole: not an arc, and with no hole. */
export const whole = (n: Node) => {
	const arc = rec(n["arcData"])
	return (
		arc === undefined ||
		(Math.abs(num(arc["endingAngle"], Math.PI * 2) - num(arc["startingAngle"]) - Math.PI * 2) <
			1e-3 &&
			num(arc["innerRadius"]) === 0)
	)
}

// --- layers -----------------------------------------------------------------------------------------

/**
 * The layers in a paste's archive, positioned as they were. Throws an Error whose message says what
 * was wrong.
 */
export const designShapes = (bytes: Uint8Array, prefix = "paste"): ReadonlyArray<Shape> => {
	const { nodes: all, blobs } = readArchive(bytes)
	const nodes = all.filter((n) => str(n["phase"]) !== "REMOVED" && str(n["styleType"]) === "")
	const byGuid = new Map(nodes.map((n) => [guidOf(n["guid"]), n]))
	const parentOf = (n: Node) => byGuid.get(guidOf(rec(n["parentIndex"])?.["guid"]))
	const position = (n: Node) => str(rec(n["parentIndex"])?.["position"])
	const byPosition = (a: Node, b: Node) =>
		position(a) < position(b) ? -1 : position(a) > position(b) ? 1 : 0
	const kids = new Map<string, Array<Node>>()
	for (const n of nodes) {
		const parent = guidOf(rec(n["parentIndex"])?.["guid"])
		kids.set(parent, [...(kids.get(parent) ?? []), n])
	}
	for (const group of kids.values()) {
		group.sort(byPosition)
	}
	const page = (n: Node | undefined) =>
		n === undefined || ["CANVAS", "DOCUMENT"].includes(str(n["type"]))
	// the copied layers sit on a page; a page only the app sees holds the components they show
	const tops = nodes
		.filter((n) => !page(n) && page(parentOf(n)) && parentOf(n)?.["internalOnly"] !== true)
		.sort(byPosition)
	const out: Array<Shape> = []
	const counts: Counts = { pictures: 0 }

	const geometry = (v: Value | undefined, m: Matrix) => {
		const d = list(v)
			.flatMap((g) => {
				const blob = blobs[num(rec(g)?.["commandsBlob"], -1)]
				return blob === undefined ? [] : [pathData(blob, m)]
			})
			.join("")
		const subs = parsePathData(d)
		return { subs, evenodd: list(v).some((g) => str(rec(g)?.["windingRule"]) === "ODD") }
	}

	const walk = (
		n: Node,
		parentAbs: Matrix,
		parentNode: Node | null,
		parent: string | null,
		seen: ReadonlySet<string>,
	) => {
		if (out.length >= limit) {
			return
		}
		const type = str(n["type"])
		const local = matrixOf(n)
		const abs = times(parentAbs, local)
		const size = rec(n["size"])
		const w = r2(Math.max(0, num(size?.["x"]))),
			h = r2(Math.max(0, num(size?.["y"])))
		const id = `${prefix}-${out.length + 1}`
		const c = apply(abs, w / 2, h / 2)
		const turn = r2((Math.atan2(abs[1], abs[0]) * 180) / Math.PI)
		const name = str(n["name"]).trim().slice(0, 200)
		const opacity = num(n["opacity"], 1)
		const fills = paintsOf(n["fillPaints"], `${id}-f`, w, h, counts)
		const strokes = paintsOf(n["strokePaints"], `${id}-s`, w, h, counts)
		const effects = effectsOf(n, id)
		const all = num(n["cornerRadius"])
		const radius = Math.max(
			all,
			...[
				"rectangleTopLeftCornerRadius",
				"rectangleTopRightCornerRadius",
				"rectangleBottomRightCornerRadius",
				"rectangleBottomLeftCornerRadius",
			].map((k) => num(n[k], all)),
		)
		const looks = {
			...(n["visible"] === false && { hidden: true }),
			...(opacity < 1 && { opacity: r2(opacity) }),
			...(strokes.length > 0 && {
				strokes,
				strokeWidth: r2(num(n["strokeWeight"], 1)),
				...(list(n["dashPattern"]).length > 0 && { dash: "dashed" as const }),
			}),
			...(effects.length > 0 && { effects }),
			...sizingOf(n, parentNode),
		}
		const placed = {
			id,
			parent,
			x: r2(c.x - w / 2),
			y: r2(c.y - h / 2),
			w,
			h,
			...(Math.abs(turn) >= 0.05 && { rotation: turn }),
		}
		const children = (from: Node, into: string, seenNow: ReadonlySet<string>) => {
			for (const k of kids.get(guidOf(from["guid"])) ?? []) {
				walk(k, abs, from, into, seenNow)
			}
		}

		if (["FRAME", "SECTION", "SYMBOL", "INSTANCE", "COMPONENT_SET"].includes(type)) {
			const group = type === "FRAME" && n["resizeToFit"] === true
			const layout = layoutOf(n)
			out.push({
				...placed,
				kind: group ? "group" : "frame",
				name: name || (type === "SECTION" ? "Section" : "Frame"),
				fills,
				...(!group && n["frameMaskDisabled"] !== true && { clip: true }),
				...(radius > 0 && { radius: r2(radius) }),
				...(layout !== undefined && { layout }),
				...looks,
			})
			children(n, id, seen)
			// an instance shows its component's layers, when the paste carries the component
			const symbol =
				type === "INSTANCE" ? byGuid.get(guidOf(rec(n["symbolData"])?.["symbolID"])) : undefined
			const key = guidOf(symbol?.["guid"])
			if (
				symbol !== undefined &&
				(kids.get(guidOf(n["guid"])) ?? []).length === 0 &&
				!seen.has(key)
			) {
				children(symbol, id, new Set([...seen, key]))
			}
			return
		}
		if (type === "RECTANGLE" || type === "ROUNDED_RECTANGLE" || (type === "ELLIPSE" && whole(n))) {
			out.push({
				...placed,
				kind: type === "ELLIPSE" ? "ellipse" : "rect",
				name: name || (type === "ELLIPSE" ? "Ellipse" : "Rectangle"),
				fills,
				...(radius > 0 && type !== "ELLIPSE" && { radius: r2(radius) }),
				...looks,
			})
			return
		}
		if (type === "TEXT") {
			const text = str(rec(n["textData"])?.["characters"], str(n["characters"]))
			out.push({
				...placed,
				kind: "text",
				name: name || text.slice(0, 40) || "Text",
				text,
				font: fontOf(n),
				fills: fills.length > 0 ? fills : [{ id: `${id}-f`, color: "#000000" }],
				...looks,
			})
			return
		}
		if (type === "STICKY" || type === "SHAPE_WITH_TEXT") {
			const text = str(rec(n["textData"])?.["characters"])
			out.push({
				...placed,
				kind: type === "STICKY" ? "sticky" : "rect",
				name: name || "Note",
				text,
				fills,
				...looks,
			})
			return
		}
		if (
			["VECTOR", "STAR", "REGULAR_POLYGON", "BOOLEAN_OPERATION", "LINE", "ELLIPSE"].includes(type)
		) {
			const filled = geometry(n["fillGeometry"], abs)
			// an open outline has only its stroke's outline: drawn as a shape filled with the stroke
			const outline =
				filled.subs.length === 0 && strokes.length > 0 ? geometry(n["strokeGeometry"], abs) : null
			const line = filled.subs.length === 0 && outline?.subs.length === 0 && type === "LINE"
			const subs = line
				? parsePathData(
						`M${r2(abs[4])} ${r2(abs[5])}L${r2(apply(abs, w, 0).x)} ${r2(apply(abs, w, 0).y)}`,
					)
				: (outline ?? filled).subs
			if (subs.length === 0) {
				return
			}
			const { path, more, ...box } = placeOutlines(
				subs.map((s) => ({ closed: s.closed, nodes: s.nodes })),
			)
			const { strokes: _s, strokeWidth: _w, dash: _d, ...plain } = looks
			out.push({
				id,
				parent,
				...box,
				kind: "path",
				name: name || "Vector",
				path,
				...(more.length > 0 && { subpaths: more }),
				...((outline ?? filled).evenodd && { fillRule: "evenodd" as const }),
				...(outline === null || line ? { fills, ...looks } : { fills: strokes, ...plain }),
			})
			return
		}
		// a group of anything else keeps its children
		children(n, parent ?? "", seen)
	}

	for (const top of tops) {
		walk(top, matrixOf({}), null, null, new Set())
	}
	if (out.length === 0) {
		throw new Error("Nothing in that paste can be drawn here.")
	}
	// the top layers keep their places among themselves; the canvas moves them where the person looks
	return out.map((s) => (s.parent === "" ? { ...s, parent: null } : s))
}
