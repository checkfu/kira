import type { CanvasChange } from "@kira/board/Designs"
import {
	gamutOf,
	inNotation,
	parseColor,
	writeColor,
} from "../ui/uicontext/components/canvas/CssColor.ts"
import type { Palette } from "./InspectorColor.ts"
import { tokenIn } from "./Layers.ts"
import type { Layer } from "./Stage.ts"

// Every color used in the layers picked and all they hold: in their fills, words, borders,
// outlines, shadows and gradients, and in the drawings' own markup. Two ways of writing the same
// color are one, and a token is one by its name. Changing one changes it wherever it is used.

type Tokens = Palette["tokens"]

/** What names a color, however it is written: the same for `#F00`, `red` and `rgb(255 0 0)`. */
const keyOf = (written: string, tokens: Tokens): string | undefined => {
	const token = tokenIn(written)
	if (token !== undefined) {
		const value = tokens.find((each) => each.name === token)?.value
		return value === undefined || parseColor(value) === null ? undefined : `var(--${token})`
	}
	const color = parseColor(written)
	// nothing at all is no color to change: it is what a gradient fades to, or what hides a shadow
	if (color === null || written.toLowerCase() === "transparent") {
		return undefined
	}
	return writeColor(gamutOf(color) === "srgb" ? inNotation(color, "hex") : color).toLowerCase()
}

/** Whether a color can be changed to this: a color that can be read, one of the tokens, or none. */
export const isColor = (written: string, tokens: Tokens): boolean =>
	written.toLowerCase() === "transparent" || keyOf(written, tokens) !== undefined

/** An address or quoted words, which are passed over; a token, a color, a hex, or a word. */
const PIECE =
	/url\((?:"[^"]*"|'[^']*'|[^)]*)\)|"[^"]*"|'[^']*'|var\(--[a-z][a-z0-9-]*\)|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|#[\da-f]+\b|[a-z][\w-]*/giu

/** The value with each color in it given to `of`, which says what is written in its place. */
const eachColor = (css: string, tokens: Tokens, of: (key: string, written: string) => string) =>
	css.replaceAll(PIECE, (piece) => {
		const key = keyOf(piece, tokens)
		return key === undefined ? piece : of(key, piece)
	})

const TAG = /<[^>]*>/gu
/** What paints in a drawing's tag, as an attribute of its own or in its style. */
const PAINT =
	/([\s;"'](?:fill|stroke|stop-color|flood-color|lighting-color|color)\s*(?:=\s*["']?|:\s*))([^"';<>]+)/giu

const inDrawing = (svg: string, of: (value: string) => string) =>
	svg.replaceAll(TAG, (tag) =>
		tag.replaceAll(PAINT, (_, before: string, value: string) => `${before}${of(value)}`),
	)

const PAINTED = new Set([
	"color",
	"fill",
	"stroke",
	"background-image",
	"box-shadow",
	"text-shadow",
	"filter",
	"backdrop-filter",
])
const isPainted = (prop: string) => PAINTED.has(prop) || prop.endsWith("-color")

const BORDER = /^border-\w+-color$/u

/** The layers picked and everything in them, but what is deleted, and what is locked with all in it. */
export const pickedWithin = (
	layers: ReadonlyArray<Layer>,
	picked: ReadonlyArray<string>,
): ReadonlyArray<Layer> => {
	const inside = new Map<string | null, Array<Layer>>()
	for (const layer of layers) {
		const beside = inside.get(layer.parent)
		if (beside === undefined) {
			inside.set(layer.parent, [layer])
		} else {
			beside.push(layer)
		}
	}
	const byId = new Map(layers.map((layer) => [layer.id, layer]))
	const found = new Map<string, Layer>()
	const take = (layer: Layer | undefined): void => {
		if (layer === undefined || layer.deleted || layer.locked || found.has(layer.id)) {
			return
		}
		found.set(layer.id, layer)
		for (const each of inside.get(layer.id) ?? []) {
			take(each)
		}
	}
	for (const id of picked) {
		take(byId.get(id))
	}
	return [...found.values()]
}

/** A color of the selection: what names it, as it is first written, and how many times it is used. */
export interface UsedColor {
	readonly key: string
	readonly written: string
	readonly uses: number
}

/** The colors the layers use, the most used first; a border's sides alike are one use. */
export const usedColors = (
	layers: ReadonlyArray<Layer>,
	tokens: Tokens,
): ReadonlyArray<UsedColor> => {
	const used = new Map<string, UsedColor>()
	const use = (key: string, written: string) => {
		used.set(key, {
			key,
			written: used.get(key)?.written ?? written,
			uses: (used.get(key)?.uses ?? 0) + 1,
		})
		return written
	}
	for (const layer of layers) {
		const bordered = new Set<string>()
		for (const [prop, value] of Object.entries(layer.styles)) {
			if (isPainted(prop)) {
				eachColor(value, tokens, (key, written) => {
					if (BORDER.test(prop)) {
						if (bordered.has(key)) {
							return written
						}
						bordered.add(key)
					}
					return use(key, written)
				})
			}
		}
		if (layer.kind === "vector") {
			inDrawing(layer.content, (value) => eachColor(value, tokens, use))
		}
	}
	return [...used.values()].toSorted((one, other) => other.uses - one.uses)
}

/** One color changed to another, wherever it is used. */
export interface Recolor {
	readonly from: string
	readonly to: string
}

/** The layer with one color changed to another in everything it paints. */
export const recoloredBy =
	({ from, to }: Recolor, tokens: Tokens) =>
	(layer: Layer): Layer => {
		const of = (css: string) =>
			eachColor(css, tokens, (key, written) => (key === from ? to : written))
		return {
			...layer,
			styles: Object.fromEntries(
				Object.entries(layer.styles).map(([prop, value]) => [
					prop,
					isPainted(prop) ? of(value) : value,
				]),
			),
			content: layer.kind === "vector" ? inDrawing(layer.content, of) : layer.content,
		}
	}

/** What changes on the board for one color to be another in all these layers. */
export const recolorChanges = (
	layers: ReadonlyArray<Layer>,
	recolor: Recolor,
	tokens: Tokens,
): ReadonlyArray<typeof CanvasChange.Type> =>
	layers.flatMap((layer) => {
		const now = recoloredBy(recolor, tokens)(layer)
		return [
			...Object.entries(now.styles).flatMap(([prop, value]) =>
				value === layer.styles[prop]
					? []
					: [{ _tag: "SetStyle" as const, layer: layer.id, prop, value }],
			),
			...(now.content === layer.content
				? []
				: [
						{
							_tag: "SetLayer" as const,
							layer: layer.id,
							slot: "content" as const,
							value: now.content,
						},
					]),
		]
	})

const PICKING = "selection:"

/** What the page calls a row's picker while it is open. */
export const pickingOf = (key: string): string => `${PICKING}${key}`
export const isPickingUsed = (picking: string | null): boolean =>
	picking?.startsWith(PICKING) === true

/** Whether a row's picker is open: its own, or that of the color it has just been changed from. */
export const isOpen = (
	key: string,
	options: {
		readonly picking: string | null
		readonly recolor: Recolor | null
		readonly used: ReadonlyArray<UsedColor>
		readonly tokens: Tokens
	},
): boolean => {
	const { picking, recolor, used, tokens } = options
	return (
		picking === pickingOf(key) ||
		(recolor !== null &&
			picking === pickingOf(recolor.from) &&
			keyOf(recolor.to, tokens) === key &&
			used.every((each) => each.key !== recolor.from))
	)
}
