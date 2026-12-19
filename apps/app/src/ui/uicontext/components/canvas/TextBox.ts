import { box, center, rotatePoint } from "@kira/board/SketchGeometry"
import type { Box } from "@kira/board/SketchGeometry"
import { heldBy } from "./Labels.ts"
import { textWidth, wrapLines } from "./Measure.ts"
import type { CanvasChange, HandleName, SceneIndex, Shape, TextBox, TextStyle } from "./Scene.ts"

// A text standing on its own on a whiteboard. Its box follows from its words each time the scene
// changes (`settle`), the way its `textBox` says: "hug" is as wide as its longest line, "wrap"
// keeps the width it was given and breaks its lines to it, and both are as tall as their lines.
// A text kept before there were two ways has none, and keeps its box until it is typed in or sized.

const plain: TextStyle = {
	family: "Inter",
	size: 16,
	weight: 400,
	lineHeight: 1.4,
	letterSpacing: 0,
	align: "left",
}

/** The smallest a text's words get when it is sized by a corner. */
const LEAST = 4

/** How wide the words are when nothing but their own line breaks breaks them. */
const natural = (s: Shape) =>
	Math.ceil(
		Math.max(0, ...(s.text ?? "").split("\n").map((line) => textWidth(line, s.font ?? plain))),
	)

/** A text's lines, as they break in its box. */
export const textLines = (s: Shape): ReadonlyArray<string> =>
	s.textBox === "hug" ? (s.text ?? "").split("\n") : wrapLines(s.text ?? "", s.w, s.font ?? plain)

/** The way a text's box goes; for one kept before it was said, the way it looks to. */
export const textBoxOf = (s: Shape): TextBox => s.textBox ?? (natural(s) <= s.w ? "hug" : "wrap")

/** A shape in a box of another size, with its top edge where it was, held at `ax` of its width, however it is turned. */
const resized = (s: Shape, w: number, h: number, ax: number): Box => {
	const held = (b: Box) => rotatePoint({ x: b.x + b.w * ax, y: b.y }, center(b), s.rotation ?? 0)
	const before = held(s),
		after = held(box(s.x, s.y, w, h))
	return { x: Math.round(s.x + before.x - after.x), y: Math.round(s.y + before.y - after.y), w, h }
}

/** A text with its box fitted to its words. It grows away from the side its words line up on. */
export const fitText = (s: Shape): Shape => {
	if (s.kind !== "text" || s.textBox === undefined) {
		return s
	}
	const font = s.font ?? plain
	const w = s.textBox === "hug" ? Math.max(1, natural(s)) : s.w
	const h = Math.ceil(textLines(s).length * font.size * font.lineHeight)
	if (w === s.w && h === s.h) {
		return s
	}
	return {
		...s,
		...resized(s, w, h, font.align === "center" ? 0.5 : font.align === "right" ? 1 : 0),
	}
}

/** Every text standing on its own, fitted to its words. The same array when each already was. */
export const fitTexts = (shapes: ReadonlyArray<Shape>): ReadonlyArray<Shape> => {
	const fitted = shapes.map(fitText)
	return fitted.some((s, i) => s !== shapes[i]) ? fitted : shapes
}

/** The texts a resize sizes: those picked, and those in a group picked. Not a shape's label, nor what a frame holds. */
export const sizedTexts = (index: SceneIndex, ids: ReadonlyArray<string>): ReadonlyArray<Shape> =>
	ids.flatMap((id) => {
		const s = index.byId.get(id)
		if (s === undefined) {
			return []
		}
		if (s.kind === "group") {
			return sizedTexts(
				index,
				(index.children.get(id) ?? []).map((kid) => kid.id),
			)
		}
		return s.kind === "text" && heldBy(index, s) === undefined ? [s] : []
	})

/** Whether a handle sizes the words themselves: each but a side one, which says how wide they run. */
export const scalesWords = (handle: HandleName) => handle !== "e" && handle !== "w"

/** The narrowest a text wraps to: about a letter. */
export const narrowest = (s: Shape) => Math.ceil((s.font ?? plain).size)

/**
 * A resize's change with its texts' words in it. By a corner, the words grow or shrink with the
 * box. By a side, one text alone takes the width and breaks its lines to it; among others it stays
 * the size it is.
 */
export const resizeWords = (
	change: CanvasChange,
	texts: ReadonlyArray<Shape>,
	handle: HandleName,
	from: Box,
	to: Box,
	alone: boolean,
): CanvasChange => {
	if (change._tag !== "Patch" || texts.length === 0) {
		return change
	}
	const byId = new Map(texts.map((s) => [s.id, s]))
	// the longer side says the scale best: both are whole pixels
	const scale = from.w >= from.h ? to.w / Math.max(1, from.w) : to.h / Math.max(1, from.h)
	return {
		...change,
		patches: change.patches.map((each) => {
			const s = byId.get(each.id)
			if (s === undefined) {
				return each
			}
			const font = s.font ?? plain
			const next: Shape = {
				...s,
				...each.patch,
				...(scalesWords(handle)
					? {
							textBox: textBoxOf(s),
							font: { ...font, size: Math.max(LEAST, Math.round(font.size * scale * 100) / 100) },
						}
					: alone
						? { textBox: "wrap" as const }
						: {}),
			}
			const { x, y, w, h, textBox, font: sized } = fitText(next)
			return {
				...each,
				patch: {
					...each.patch,
					x,
					y,
					w,
					h,
					...(textBox !== undefined && { textBox }),
					...(sized !== undefined && { font: sized }),
				},
			}
		}),
	}
}
