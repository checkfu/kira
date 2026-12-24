import { layersIn } from "./Canvas.ts"
import type { Canvas, Layer } from "./Canvas.ts"

/**
 * A layer taken out of its design, to be read somewhere else: in a person's own page, as a file, or
 * in the code of their project. On the canvas a layer's look is partly what holds it and partly the
 * canvas's own rules; here both are written on the layers themselves, so nothing around them is
 * needed. Its place in what held it is left behind.
 *
 * Pure: no document, no clock.
 */

/**
 * How the words of a layer that says nothing of them are written, once for the stage and for
 * every place a layer is drawn away from it: a picture, a file, the presentation, its code. The same
 * in a light theme and a dark one: a design is its own, not its reader's.
 */
export const DRAWN_STYLE = {
	"font-family": "Inter, system-ui, sans-serif",
	"font-size": "14px",
	"line-height": "1.5",
	color: "#111111",
	"text-align": "left",
} as const

/** What a layer takes from the frame it is in when it doesn't say. */
const INHERITED: ReadonlySet<string> = new Set([
	"color",
	"font-family",
	"font-size",
	"font-weight",
	"font-style",
	"font-stretch",
	"font-variation-settings",
	"font-feature-settings",
	"font-optical-sizing",
	"line-height",
	"letter-spacing",
	"word-spacing",
	"text-align",
	"text-transform",
	"text-wrap",
	"text-shadow",
	"text-indent",
	"white-space",
	"word-break",
	"overflow-wrap",
	"-webkit-text-stroke-width",
	"-webkit-text-stroke-color",
	"paint-order",
	"accent-color",
	"caret-color",
])

/** What places a layer in the one that holds it, and means nothing out of it. */
const PLACING: ReadonlySet<string> = new Set([
	"left",
	"top",
	"right",
	"bottom",
	"margin-left",
	"margin-top",
	"margin-right",
	"margin-bottom",
	"align-self",
	"justify-self",
	"order",
	"flex-grow",
	"flex-shrink",
	"flex-basis",
	"grid-column-start",
	"grid-column-end",
	"grid-row-start",
	"grid-row-end",
	"z-index",
])

/** A layer and all that is in it. */
export const within = (canvas: Canvas, layer: Layer): ReadonlyArray<Layer> => [
	layer,
	...layersIn(canvas, { parent: layer.id }).flatMap((each) => within(canvas, each)),
]

/** The frames a layer is in, its top frame first. */
const holding = (canvas: Canvas, layer: Layer): ReadonlyArray<Layer> => {
	const held: Array<Layer> = []
	let at = layer.parent === null ? undefined : canvas.layers.get(layer.parent)
	while (at !== undefined && !held.includes(at)) {
		held.unshift(at)
		at = at.parent === null ? undefined : canvas.layers.get(at.parent)
	}
	return held
}

/** The type a layer is given by what holds it, where something in it has none of its own. */
const given = (canvas: Canvas, layer: Layer, inside: ReadonlyArray<Layer>) => {
	const from = new Map<string, string>(
		// words start from the left in a page too
		Object.entries(DRAWN_STYLE).filter(([prop]) => prop !== "text-align"),
	)
	for (const each of holding(canvas, layer)) {
		for (const [prop, value] of each.styles) {
			if (INHERITED.has(prop)) {
				from.set(prop, value)
			}
		}
	}
	return [...from].filter(([prop]) =>
		inside.some(
			(each) =>
				((each.kind === "text" || each.kind === "control") && !each.styles.has(prop)) ||
				(prop === "color" && each.kind === "vector" && /currentcolor/iu.test(each.content)),
		),
	)
}

/** Whether a layer's size would take in its padding and border only by being told so. */
const boxed = (styles: ReadonlyMap<string, string>): boolean => {
	const props = [...styles.keys()]
	return (
		!styles.has("box-sizing") &&
		props.some((prop) =>
			/^(?:min-|max-)?(?:width|height)$|^flex-basis$|^aspect-ratio$/u.test(prop),
		) &&
		props.some((prop) => /^(?:padding-\w+|border-\w+-width)$/u.test(prop))
	)
}

const SVG_OPEN = /^(\s*<svg\b)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?>)/iu

/** A drawing that fills the sides its layer sets, as the stage draws it, and stands on no line of words. */
const fitted = (layer: Layer): Layer => ({
	...layer,
	content: layer.content.replace(SVG_OPEN, (_, start: string, said: string, end: string) => {
		const sides = (["width", "height"] as const).filter((side) => layer.styles.has(side))
		const kept = sides.reduce(
			(rest, side) =>
				rest.replace(new RegExp(`\\s${side}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'>]+)`, "iu"), ""),
			said,
		)
		const style = /\sstyle\s*=\s*"([^"]*)"/iu.exec(kept)
		const shown = `display: block${style === null ? "" : `; ${style[1] ?? ""}`}`
		return `${start}${style === null ? kept : kept.replace(style[0], "")} style="${shown}"${sides.map((side) => ` ${side}="100%"`).join("")}${end}`
	}),
})

/** The size a layer is drawn at. */
export interface Size {
	readonly width: number
	readonly height: number
}

/** A length to the next hundredth of a pixel. */
const pixels = (value: number) => `${Math.ceil(value * 100) / 100}px`

/**
 * The sides of a layer that what holds it decides, as it decided them: a part of its frame, or as
 * wide as its column. Words keep their width to the next hundredth, so they break where they did.
 */
const sized = ({ parent, styles }: Layer, size: Size): ReadonlyArray<readonly [string, string]> => {
	if (parent === null || ["rotate", "scale", "transform"].some((prop) => styles.has(prop))) {
		return []
	}
	const fixed = (prop: string) => /^-?[\d.]+px$/u.test(styles.get(prop) ?? "")
	return [
		...(fixed("width") ? [] : [["width", pixels(size.width)] as const]),
		...(fixed("height")
			? []
			: [[styles.has("height") ? "height" : "min-height", pixels(size.height)] as const]),
	]
}

/** A layer out of its design, and the canvas it is read from. */
interface Out {
	readonly canvas: Canvas
	readonly layer: Layer
}

/**
 * The canvas with this layer, and what is in it, as they read out of the design. With `boxes`, each
 * layer whose size takes in its padding says so: for a page that has no rule of its own for it.
 * With `size`, the layer is that size whatever it is put in: for a file, which is put in nothing.
 */
export const alone = (
	canvas: Canvas,
	layer: Layer,
	{ boxes, size }: { readonly boxes: boolean; readonly size?: Size | undefined },
): Out => {
	const inside = within(canvas, layer)
	const layers = new Map(canvas.layers)
	for (const each of inside) {
		const own = new Map([
			...each.styles,
			...(each.id === layer.id
				? given(canvas, layer, inside).filter(([prop]) => !each.styles.has(prop))
				: []),
			...(each.id === layer.id && size !== undefined ? sized(layer, size) : []),
		])
		const styles = new Map([
			...own,
			...(boxes && boxed(own) ? ([["box-sizing", "border-box"]] as const) : []),
		])
		if (each.id === layer.id) {
			for (const prop of PLACING) {
				styles.delete(prop)
			}
			if (styles.has("position")) {
				// still what the layers placed in it are placed from
				styles.set("position", "relative")
			}
		}
		const written = { ...each, styles }
		layers.set(each.id, each.kind === "vector" ? fitted(written) : written)
	}
	return { canvas: { ...canvas, layers }, layer: layers.get(layer.id) ?? layer }
}
