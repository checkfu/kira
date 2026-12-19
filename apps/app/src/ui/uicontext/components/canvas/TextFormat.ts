import { Schema } from "effect"
import type { Shape, ShapePatch, TextStyle } from "./Scene.ts"

// What a text bar does to a text layer: its family, size, bold, italic, underline, alignment and
// color. Each press is one patch on the layer, so undo takes it back, and a press that changes
// nothing makes no patch. Pure and host-free: the browser's bar and the phone's read and write the
// same values.

/** The families a bar offers: a sans, a serif and a monospace. */
export const textFamilies = [
	{ value: "Inter" },
	{ value: "Georgia" },
	{ value: "monospace" },
] as const

export const textSwatches = [
	{ value: "#1E1E1E", name: "black" },
	{ value: "#6B6B73", name: "gray" },
	{ value: "#FFFFFF", name: "white" },
	{ value: "#E5484D", name: "red" },
	{ value: "#3D7EFF", name: "blue" },
	{ value: "#30A46C", name: "green" },
] as const

export const TEXT_SIZE_MIN = 1
export const TEXT_SIZE_MAX = 512

export const TextFormatAction = /* @__PURE__ */ Schema.Union([
	Schema.TaggedStruct("Family", { family: Schema.String }),
	/** a step up or down the size ladder */
	Schema.TaggedStruct("Size", { by: Schema.Number }),
	Schema.TaggedStruct("Bold", {}),
	Schema.TaggedStruct("Italic", {}),
	Schema.TaggedStruct("Underline", {}),
	Schema.TaggedStruct("Align", { align: Schema.Literals(["left", "center", "right"]) }),
	Schema.TaggedStruct("Color", { color: Schema.String }),
])
export type TextFormatAction = typeof TextFormatAction.Type

const fallback: TextStyle = {
	family: "Inter",
	size: 16,
	weight: 400,
	lineHeight: 1.4,
	letterSpacing: 0,
	align: "left",
}

/** A layer's text style, with the design defaults where it has none. */
export const fontOf = (shape: Shape): TextStyle => shape.font ?? fallback

/** The bar's state for a layer: what each control shows as on. */
export const textFormatOf = (shape: Shape) => {
	const font = fontOf(shape)
	return {
		family:
			textFamilies.find((f) => font.family.toLowerCase().startsWith(f.value.toLowerCase()))
				?.value ?? null,
		size: font.size,
		bold: font.weight >= 600,
		italic: font.italic === true,
		underline: font.decoration === "underline",
		align: font.align,
		color: (shape.fills ?? []).filter((p) => p.visible !== false).at(-1)?.color ?? null,
	}
}
export type TextFormat = ReturnType<typeof textFormatOf>

// sizes a designer reaches for; a step goes to the next one, from any size
const ladder = [8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 96, 128]

/** The next size up (`by` > 0) or down from `size`. */
export const stepSize = (size: number, by: number) => {
	const next =
		by > 0
			? (ladder.find((s) => s > size) ?? size + 32)
			: ([...ladder].reverse().find((s) => s < size) ?? size - 1)
	return Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, next))
}

/** The patch a press asks for, or null when the layer already looks that way. */
export const textFormatPatch = (shape: Shape, action: TextFormatAction): ShapePatch | null => {
	const font = fontOf(shape)
	const now = textFormatOf(shape)
	const withFont = (next: Partial<TextStyle>): ShapePatch | null => {
		const merged = { ...font, ...next }
		const was = new Map(Object.entries(font))
		return Object.entries(merged).every(([k, v]) => was.get(k) === v) ? null : { font: merged }
	}
	switch (action._tag) {
		case "Family":
			return withFont({ family: action.family })
		case "Size":
			return withFont({ size: stepSize(font.size, action.by) })
		case "Bold":
			return withFont({ weight: now.bold ? 400 : 700 })
		case "Italic":
			return withFont({ italic: !now.italic })
		case "Underline":
			return withFont({ decoration: now.underline ? "none" : "underline" })
		case "Align":
			return withFont({ align: action.align })
		case "Color": {
			if (now.color?.toLowerCase() === action.color.toLowerCase()) {
				return null
			}
			const fills = shape.fills ?? []
			const top = fills.filter((p) => p.visible !== false).at(-1)
			// the paint on top takes the color; a layer with none gets one
			return {
				fills:
					top === undefined
						? [...fills, { id: `${shape.id}-fill`, color: action.color }]
						: // a picked color replaces the variable the paint came from
							fills.map((p) => {
								if (p.id !== top.id) {
									return p
								}
								const { token: _token, ...rest } = p
								return { ...rest, color: action.color }
							}),
			}
		}
	}
}

/** Alignment icons on a 24 grid, for every host. */
export const alignIconPaths = {
	left: "M4 6h16M4 10h10M4 14h16M4 18h10",
	center: "M4 6h16M7 10h10M4 14h16M7 18h10",
	right: "M4 6h16M10 10h10M4 14h16M10 18h10",
} as const
