import { box, center, rotatePoint } from "@kira/board/SketchGeometry"
import type { Box } from "@kira/board/SketchGeometry"
import { textWidth, wrapLines } from "./Measure.ts"
import type { SceneIndex, Shape, TextStyle } from "./Scene.ts"

// The words inside a whiteboard's shape: a text of its own, held by a box, an ellipse or a diamond.
// Where they sit is never the text's to say. It follows from the shape, the words and their font
// each time the scene changes (`settle`), so they wrap to the shape and stay in it, and the shape
// grows down to hold them.

/** The room kept between a shape's side and its words. */
export const LABEL_PADDING = 5

const labelFont: TextStyle = {
	family: "Inter",
	size: 16,
	weight: 400,
	lineHeight: 1.4,
	letterSpacing: 0,
	align: "center",
}

/** The kinds that hold their words as a label inside them. */
export const holdsLabel = (shape: Shape) =>
	shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond"

/** The one text of a shape's children, when the shape holds words: two texts are layers, not a label. */
const onlyText = (shape: Shape, kids: ReadonlyArray<Shape>) => {
	if (!holdsLabel(shape)) {
		return undefined
	}
	const texts = kids.filter((kid) => kid.kind === "text")
	return texts.length === 1 ? texts[0] : undefined
}

/** A shape's label, if it has one. */
export const labelOf = (index: SceneIndex, shape: Shape) =>
	onlyText(shape, index.children.get(shape.id) ?? [])

/** The shape a text is the label of, if it is one. */
export const heldBy = (index: SceneIndex, text: Shape) => {
	const shape = index.byId.get(text.parent ?? "")
	return shape !== undefined && labelOf(index, shape)?.id === text.id ? shape : undefined
}

/**
 * How wide the words may run: the box inside the shape's outline, less the padding. A word wider
 * than that box may run past it, up to the shape's own width, before it is broken.
 */
const roomFor = (shape: Shape, label: Shape, w: number) => {
	const inner =
		Math.round(shape.kind === "ellipse" ? w / Math.SQRT2 : shape.kind === "diamond" ? w / 2 : w) -
		LABEL_PADDING * 2
	const font = label.font ?? labelFont
	const widest = Math.max(
		0,
		...(label.text ?? "").split(/\s+/u).map((word) => Math.ceil(textWidth(word, font))),
	)
	return Math.max(1, inner, Math.min(widest, Math.round(w) - LABEL_PADDING * 2))
}

/** The label's lines, as they break in a shape `w` wide. */
export const labelLines = (shape: Shape, label: Shape, w = shape.w) =>
	wrapLines(label.text ?? "", roomFor(shape, label, w), label.font ?? labelFont)

const heightOf = (shape: Shape, label: Shape, w: number) => {
	const font = label.font ?? labelFont
	return Math.ceil(labelLines(shape, label, w).length * font.size * font.lineHeight)
}

/**
 * The least height a shape `w` wide needs to hold its words. An ellipse or a diamond narrows
 * above and below its middle: it is as tall as keeps its widest line inside the outline at the
 * words' top and bottom, and never less than its inner box asks (a line half its width, or
 * 1/√2 of it for an ellipse).
 */
export const heightToHold = (shape: Shape, label: Shape, w = shape.w) => {
	const h = heightOf(shape, label, w) + LABEL_PADDING * 2
	if (shape.kind !== "ellipse" && shape.kind !== "diamond") {
		return Math.ceil(h)
	}
	const font = label.font ?? labelFont
	const widest = Math.max(
		0,
		...labelLines(shape, label, w).map((line) => Math.ceil(textWidth(line, font))),
	)
	// the share of the width the widest line takes, where the outline is that wide
	const share = Math.min(Math.max(widest / w, shape.kind === "diamond" ? 0.5 : Math.SQRT1_2), 0.99)
	return Math.ceil(shape.kind === "diamond" ? h / (1 - share) : h / Math.sqrt(1 - share * share))
}

/** A shape made taller with its top edge where it was, however it is turned. */
const grown = (shape: Shape, h: number): Box => {
	const b = box(shape.x, shape.y, shape.w, shape.h)
	const c = center(b)
	const middle = rotatePoint({ x: c.x, y: c.y + (h - shape.h) / 2 }, c, shape.rotation ?? 0)
	return { x: middle.x - shape.w / 2, y: middle.y - h / 2, w: shape.w, h }
}

/** A shape and its label as they sit together: the shape tall enough, the words in their place. */
export const fitLabel = (shape: Shape, label: Shape): readonly [Shape, Shape] => {
	const needed = heightToHold(shape, label)
	const holder = needed > shape.h ? { ...shape, ...grown(shape, needed) } : shape
	const w = roomFor(holder, label, holder.w),
		h = heightOf(holder, label, holder.w)
	// the box the words may use: the padding, or what lies outside the outline's inner box
	const inset =
		LABEL_PADDING +
		(holder.kind === "ellipse"
			? (holder.h * (1 - Math.SQRT1_2)) / 2
			: holder.kind === "diamond"
				? holder.h / 4
				: 0)
	const valign = label.font?.valign ?? "middle"
	const x = Math.round(holder.x + (holder.w - w) / 2)
	const y = Math.round(
		valign === "top"
			? holder.y + inset
			: valign === "bottom"
				? holder.y + holder.h - inset - h
				: holder.y + (holder.h - h) / 2,
	)
	if (
		label.x === x &&
		label.y === y &&
		label.w === w &&
		label.h === h &&
		label.rotation === undefined
	) {
		return [holder, label]
	}
	// the words turn with their shape: a turn of their own would turn them twice
	const { rotation: _, ...words } = label
	return [holder, { ...words, x, y, w, h }]
}

/** Every shape that holds words, fitted to them. The same array when each already was. */
export const fitLabels = (shapes: ReadonlyArray<Shape>): ReadonlyArray<Shape> => {
	const kids = new Map<string, Array<Shape>>()
	for (const shape of shapes) {
		const parent = shape.parent ?? null
		if (shape.kind !== "text" || parent === null) {
			continue
		}
		const held = kids.get(parent)
		if (held === undefined) {
			kids.set(parent, [shape])
		} else {
			held.push(shape)
		}
	}
	if (kids.size === 0) {
		return shapes
	}
	const fitted = new Map<string, Shape>()
	for (const shape of shapes) {
		const label = onlyText(shape, kids.get(shape.id) ?? [])
		if (label === undefined) {
			continue
		}
		const [holder, words] = fitLabel(shape, label)
		if (holder !== shape) {
			fitted.set(shape.id, holder)
		}
		if (words !== label) {
			fitted.set(label.id, words)
		}
	}
	return fitted.size === 0 ? shapes : shapes.map((shape) => fitted.get(shape.id) ?? shape)
}
