import type { Shape } from "../canvas/Scene.ts"

// The board's colors: each row's quick picks, and behind them twelve hues in five shades, light to
// dark. A shape holds its color as hex, so any other color works too; those in use on the board are
// offered beside the palette.

/** What a color is for: each starts from the shade that reads there. */
export type PaletteSlot = "stroke" | "background" | "note"

/** The hues, each from its lightest shade to its darkest. */
const HUES = {
	Gray: ["#F8F9FA", "#E9ECEF", "#CED4DA", "#868E96", "#343A40"],
	Red: ["#FFF5F5", "#FFC9C9", "#FF8787", "#FA5252", "#E03131"],
	Pink: ["#FFF0F6", "#FCC2D7", "#F783AC", "#E64980", "#C2255C"],
	Grape: ["#F8F0FC", "#EEBEFA", "#DA77F2", "#BE4BDB", "#9C36B5"],
	Violet: ["#F3F0FF", "#D0BFFF", "#9775FA", "#7950F2", "#6741D9"],
	Blue: ["#E7F5FF", "#A5D8FF", "#4DABF7", "#228BE6", "#1971C2"],
	Cyan: ["#E3FAFC", "#99E9F2", "#3BC9DB", "#15AABF", "#0C8599"],
	Teal: ["#E6FCF5", "#96F2D7", "#38D9A9", "#12B886", "#099268"],
	Green: ["#EBFBEE", "#B2F2BB", "#69DB7C", "#40C057", "#2F9E44"],
	Yellow: ["#FFF9DB", "#FFEC99", "#FFD43B", "#FAB005", "#F08C00"],
	Orange: ["#FFF4E6", "#FFD8A8", "#FFA94D", "#FD7E14", "#E8590C"],
	Bronze: ["#F8F1EE", "#EADDD7", "#D2BAB0", "#A18072", "#846358"],
} as const satisfies Readonly<Record<string, readonly [string, string, string, string, string]>>
type Hue = keyof typeof HUES
const isHue = (name: string): name is Hue => name in HUES

const WHITE = "#FFFFFF"
const BLACK = "#1E1E1E"

/** The grid's order, five across: no color first, then the plain ones, then round the wheel. */
const GRID: ReadonlyArray<"Transparent" | "White" | "Black" | Hue> = [
	"Transparent",
	"White",
	"Gray",
	"Black",
	"Bronze",
	"Cyan",
	"Blue",
	"Violet",
	"Grape",
	"Pink",
	"Green",
	"Teal",
	"Yellow",
	"Orange",
	"Red",
]

/** The shade a hue starts at: the darkest for a line, a pastel for what words sit on. */
const FIRST_SHADE: Readonly<Record<PaletteSlot, 1 | 4>> = { stroke: 4, background: 1, note: 1 }

export interface PaletteColor {
	readonly name: string
	/** null for no color at all */
	readonly color: string | null
}

/** A hue by name, and its color at one shade. */
interface HueColor {
	readonly name: string
	readonly color: string
}

const pick = (hue: Hue, shade: 1 | 4): HueColor => ({
	name: hue,
	color: HUES[hue][shade],
})

/** The colors each row offers first. */
export const QUICK_PICKS = {
	stroke: [
		{ name: "Black", color: BLACK },
		pick("Red", 4),
		pick("Green", 4),
		pick("Blue", 4),
		pick("Yellow", 4),
	],
	background: [
		{ name: "Transparent", color: null },
		pick("Red", 1),
		pick("Green", 1),
		pick("Blue", 1),
		pick("Yellow", 1),
	],
	note: [pick("Yellow", 1), pick("Green", 1), pick("Blue", 1), pick("Pink", 1), pick("Orange", 1)],
} as const satisfies Readonly<Record<PaletteSlot, ReadonlyArray<PaletteColor>>>

/** Whether two colors are the same, however their hex is written; null is no color. */
export const sameColor = (a: string | null | undefined, b: string | null | undefined) =>
	(a ?? "").toUpperCase() === (b ?? "").toUpperCase()

/** The hue a color is a shade of, and which; null for one outside the hues. */
export const shadeOf = (
	color: string | null,
): { readonly hue: Hue; readonly shade: number } | null => {
	if (color === null) {
		return null
	}
	for (const hue of Object.keys(HUES).filter(isHue)) {
		const shade = HUES[hue].findIndex((each) => sameColor(each, color))
		if (shade >= 0) {
			return { hue, shade }
		}
	}
	return null
}

/**
 * The grid for a row's colors, each hue at the shade it is first offered in. Only a background can be
 * left out: a line, words or a note with no color would be lost on the board.
 */
export const gridFor = (slot: PaletteSlot): ReadonlyArray<PaletteColor> =>
	GRID.flatMap((name): ReadonlyArray<PaletteColor> => {
		switch (name) {
			case "Transparent":
				return slot === "background" ? [{ name, color: null }] : []
			case "White":
				return [{ name, color: WHITE }]
			case "Black":
				return [{ name, color: BLACK }]
			default:
				return [pick(name, FIRST_SHADE[slot])]
		}
	})

/** The five shades of the hue a color is of; none for a color outside the hues. */
export const shadesOf = (
	color: string | null,
): ReadonlyArray<{ readonly name: string; readonly color: string }> => {
	const at = shadeOf(color)
	return at === null
		? []
		: HUES[at.hue].map((shade, n) => ({ name: `${at.hue}, shade ${n + 1}`, color: shade }))
}

const inPalette = (color: string) =>
	sameColor(color, WHITE) || sameColor(color, BLACK) || shadeOf(color) !== null

/** The color a shape wears in a slot, if it has one there. */
const worn = (shape: Shape, slot: PaletteSlot): string | undefined => {
	switch (slot) {
		case "note":
			return shape.kind === "sticky" ? shape.fills?.[0]?.color : undefined
		case "background":
			return shape.kind === "rect" || shape.kind === "ellipse" || shape.kind === "diamond"
				? shape.fills?.[0]?.color
				: undefined
		case "stroke":
			return shape.kind === "text" ? shape.fills?.[0]?.color : shape.strokes?.[0]?.color
	}
}

/** The colors outside the palette most worn on the board in a slot, the most worn first: five at most. */
export const customColors = (
	shapes: ReadonlyArray<Shape>,
	slot: PaletteSlot,
): ReadonlyArray<string> => {
	const counts = new Map<string, number>()
	for (const shape of shapes) {
		const color = worn(shape, slot)?.toUpperCase()
		if (color !== undefined && !inPalette(color)) {
			counts.set(color, (counts.get(color) ?? 0) + 1)
		}
	}
	return [...counts]
		.toSorted((a, b) => b[1] - a[1])
		.slice(0, 5)
		.map(([color]) => color)
}

/** The keys that open a row's colors: the board hears them and the keys sheet lists them, both from here. */
export const PALETTE_KEYS = [
	{ key: "s", opens: "stroke", does: "Pick a stroke color" },
	{ key: "g", opens: "background", does: "Pick a background color, or a note's" },
] as const
