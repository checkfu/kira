import { layersIn, tokensOf } from "./Canvas.ts"
import type { Canvas, Layer } from "./Canvas.ts"
import { inKey, readKey } from "./States.ts"
import type { Width } from "./States.ts"
import { resolved } from "./TokenKinds.ts"
import type { Tokened } from "./TokenKinds.ts"

/**
 * How a design changes with the width of its frame. A style from a width up is named for it, as a
 * state's is for its state (States.ts): `wide-md:flex-direction`, or `wide-md+hover:color` for both.
 * What a layer says of itself is its narrowest look, and each width adds to it from there up.
 *
 * `md` is the design's token `breakpoint-md`, or while it has none the usual width of that name; a
 * number is that many pixels. In the design a layer is drawn at the width of the top frame it is in;
 * written as a page (CanvasHtml, CanvasReact, CanvasTailwind) it answers to the window.
 */

/** The widths a design has names for before it makes tokens of its own: Tailwind's. */
export const USUAL_WIDTHS: ReadonlyMap<string, number> = new Map([
	["sm", 640],
	["md", 768],
	["lg", 1024],
	["xl", 1280],
	["2xl", 1536],
])

/** The token a width's name is, when the design has it. */
export const tokenOfWidth = (width: Width): string => `breakpoint-${width}`

/** The name of the width a token is; undefined for a token of another kind. */
export const widthOfToken = (token: string): Width | undefined =>
	/^breakpoint-(.*[a-z].*)$/u.exec(token)?.[1]

/** A length as pixels, where it is one whatever it is in. */
const pixelsOf = (value: string): number | undefined => {
	const [, count, unit] = /^([0-9.]+)(px|rem|em)?$/u.exec(value.trim()) ?? []
	const pixels = Number(count) * (unit === "rem" || unit === "em" ? 16 : 1)
	return count === undefined || !Number.isFinite(pixels) || (unit === undefined && pixels !== 0)
		? undefined
		: pixels
}

/** How many pixels a width's name is among these tokens; undefined for a name of nothing. */
export const widthNamed = (width: Width, tokens: ReadonlyArray<Tokened>): number | undefined => {
	if (/^[0-9]+$/u.test(width)) {
		return Number(width)
	}
	const token = tokens.find((each) => each.name === tokenOfWidth(width))
	return token === undefined ? USUAL_WIDTHS.get(width) : pixelsOf(resolved(token.value, tokens))
}

/** What a top frame says of its own place and size: the width it is at can't change with it. */
const ITS_OWN = /^(?:(?:min-|max-)?width|left|top|right|bottom|position)$/u
export const changesWithWidth = (prop: string, top: boolean): boolean =>
	!(top && ITS_OWN.test(prop))

type Styles = Iterable<readonly [string, string]>

/** The widths some styles change at, each once, the narrowest first. */
export const widthsOf = (
	styles: Iterable<Styles>,
	tokens: ReadonlyArray<Tokened>,
): ReadonlyArray<readonly [width: Width, pixels: number]> => {
	const found = new Map<Width, number>()
	for (const each of styles) {
		for (const [key] of each) {
			const { width } = readKey(key)
			const pixels = width === undefined || found.has(width) ? undefined : widthNamed(width, tokens)
			if (width !== undefined && pixels !== undefined) {
				found.set(width, pixels)
			}
		}
	}
	return [...found].toSorted(
		([one, a], [other, b]) => a - b || (one < other ? -1 : one > other ? 1 : 0),
	)
}

/**
 * A layer's styles at a width, those of the widths it has reached laid over its own; undefined when it
 * says nothing of widths. At no width, only its own.
 */
export const stylesAt = (
	styles: ReadonlyArray<readonly [string, string]>,
	at: number | undefined,
	tokens: ReadonlyArray<Tokened>,
	/** it is the frame the width is of */
	top: boolean,
): ReadonlyMap<string, string> | undefined => {
	if (!changing(styles)) {
		return undefined
	}
	const all = new Map(styles.filter(([key]) => readKey(key).width === undefined))
	for (const [width, from] of widthsOf([styles], tokens)) {
		if (at === undefined || at < from) {
			continue
		}
		for (const [key, value] of styles) {
			const read = readKey(key)
			if (read.width === width && changesWithWidth(read.prop, top)) {
				all.set(inKey({ state: read.state }, read.prop), value)
			}
		}
	}
	return all
}

/** The width a top frame is drawn at, where its styles say one. */
export const frameWidth = (
	width: string | undefined,
	tokens: ReadonlyArray<Tokened>,
): number | undefined => (width === undefined ? undefined : pixelsOf(resolved(width, tokens)))

/** The top frame each layer is in, by the layer's id. */
export const topsOf = (
	layers: Iterable<{ readonly id: string; readonly parent: string | null }>,
): ((id: string) => string) => {
	const parents = new Map([...layers].map(({ id, parent }) => [id, parent]))
	const tops = new Map<string, string>()
	const topOf = (id: string): string => {
		const known = tops.get(id)
		if (known !== undefined) {
			return known
		}
		// itself until its frames are walked, so a loop of them ends
		tops.set(id, id)
		const parent = parents.get(id)
		const top = parent === null || parent === undefined || !parents.has(parent) ? id : topOf(parent)
		tops.set(id, top)
		return top
	}
	return topOf
}

/** A canvas already drawn, each layer as it is at its top frame's width. */
export const atFrameWidth = (canvas: Canvas): Canvas => {
	if (![...canvas.layers.values()].some(({ styles }) => changing(styles))) {
		return canvas
	}
	const tokens = tokensOf(canvas)
	const topOf = topsOf(canvas.layers.values())
	return {
		...canvas,
		layers: new Map(
			[...canvas.layers].map(([id, layer]) => {
				const top = topOf(id)
				const at = frameWidth(canvas.layers.get(top)?.styles.get("width"), tokens)
				const styles = stylesAt([...layer.styles], at, tokens, top === id)
				return [id, styles === undefined ? layer : { ...layer, styles }]
			}),
		),
	}
}

/** A drawn canvas with one layer as wide as said. */
export const widthSet = (canvas: Canvas, id: string, width: number): Canvas => {
	const layer = canvas.layers.get(id)
	return layer === undefined
		? canvas
		: {
				...canvas,
				layers: new Map(canvas.layers).set(id, {
					...layer,
					styles: new Map(layer.styles).set("width", `${width}px`),
				}),
			}
}

/** Whether some styles change with the width. */
export const changing = (styles: Styles): boolean => {
	for (const [key] of styles) {
		if (key.startsWith("wide-")) {
			return true
		}
	}
	return false
}

/** Whether a layer, or something in it, changes with the width. */
const anyChanging = (canvas: Canvas, layer: Layer): boolean =>
	changing(layer.styles) ||
	layersIn(canvas, { parent: layer.id }).some((each) => anyChanging(canvas, each))

/**
 * A drawn canvas whose top frame `layer` is a page of its own: where it changes with the width, it is as
 * wide as the window.
 */
export const asPage = (canvas: Canvas, layer: Layer): Canvas => {
	const root = canvas.layers.get(layer.id)
	return root === undefined || root.parent !== null || !anyChanging(canvas, root)
		? canvas
		: {
				...canvas,
				layers: new Map(canvas.layers).set(root.id, {
					...root,
					styles: new Map(
						[...root.styles, ["width", "100%"] as const].filter(
							([key]) =>
								changesWithWidth(readKey(key).prop, true) || readKey(key).width === undefined,
						),
					),
				}),
			}
}
