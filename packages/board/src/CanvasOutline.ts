import { layersIn } from "./Canvas.ts"
import { changedIn, pressOf, readKey, STATES } from "./States.ts"
import type { Canvas, Layer } from "./Canvas.ts"

/**
 * A page's layers as an outline: one line a layer, indented under the frame that holds it, in
 * the order they are drawn. It says each layer's kind, its name or a text's first words, and
 * its id, so a reader finds the layer to change without reading the page's whole HTML. Past
 * `depth` frames deep it says only how many layers are inside. An instance is one line naming
 * its component: what it is drawn with is listed there.
 *
 * Pure: no document, no clock.
 */

/** How many of a text's words an outline shows. */
const WORDS_SHOWN = 40

/** How deep an outline goes when it is not told. */
const OUTLINE_DEPTH = 3

/** Every layer inside a frame, however deep, counted. */
const inside = (canvas: Canvas, layer: Layer): number =>
	layersIn(canvas, { parent: layer.id }).reduce(
		(count, each) => count + 1 + inside(canvas, each),
		0,
	)

/** A layer's own line: its kind, what it is called or says, its id, and what marks it. */
const lineOf = (layer: Layer): string => {
	const words = layer.content.replaceAll(/\s+/gu, " ").trim()
	const said =
		layer.name !== ""
			? ` ${layer.name}`
			: layer.kind === "text" && words !== ""
				? ` ${JSON.stringify(words.length > WORDS_SHOWN ? `${words.slice(0, WORDS_SHOWN)}…` : words)}`
				: ""
	const marks = [
		...(layer.component ? ["component"] : []),
		...(layer.master === null ? [] : [`instance of #${layer.master}`]),
		...(pressOf(layer) === undefined
			? []
			: [pressOf(layer) === "disabled" ? "disabled button" : "button"]),
		...STATES.flatMap((state) =>
			changedIn(layer.styles, state).size === 0 ? [] : [`changes on ${state}`],
		),
		...new Set(
			[...layer.styles.keys()].flatMap((key) => {
				const { width } = readKey(key)
				return width === undefined ? [] : [`changes from ${width} wide`]
			}),
		),
		...(layer.hidden ? ["hidden"] : []),
		...(layer.locked ? ["locked"] : []),
	]
	return `${layer.kind}${said} #${layer.id}${marks.length === 0 ? "" : ` (${marks.join(", ")})`}`
}

const write = (
	canvas: Canvas,
	layer: Layer,
	at: number,
	depth: number,
	lines: Array<string>,
): void => {
	const indent = "  ".repeat(at)
	const within = layersIn(canvas, { parent: layer.id })
	if (within.length > 0 && at + 1 >= depth) {
		const count = inside(canvas, layer)
		lines.push(`${indent}${lineOf(layer)}: ${count} ${count === 1 ? "layer" : "layers"} inside`)
		return
	}
	lines.push(`${indent}${lineOf(layer)}`)
	for (const each of within) {
		write(canvas, each, at + 1, depth, lines)
	}
}

/** How many lines an outline of one page runs to; past them it says how many were left out. */
const OUTLINE_LINES = 200

/**
 * A page's layers as an outline, `depth` frames deep: at least the frames on the page. At most
 * `most` lines; a longer one ends by saying how many lines it left out.
 */
export const outlineOf = (
	canvas: Canvas,
	page: string,
	depth = OUTLINE_DEPTH,
	most = OUTLINE_LINES,
): string => {
	const lines: Array<string> = []
	for (const layer of layersIn(canvas, { page })) {
		write(canvas, layer, 0, Math.max(1, depth), lines)
	}
	return cut(lines, most)
}

/** One layer and what is in it as an outline, as a page's is. */
export const layerOutline = (
	canvas: Canvas,
	layer: Layer,
	{
		depth = OUTLINE_DEPTH,
		most = OUTLINE_LINES,
	}: { readonly depth?: number | undefined; readonly most?: number } = {},
): string => {
	const lines: Array<string> = []
	// `depth` is of the frames inside it: the layer itself is one more
	write(canvas, layer, 0, Math.max(1, depth) + 1, lines)
	return cut(lines, most)
}

/** At most `most` lines, the rest said by how many they are. */
const cut = (lines: ReadonlyArray<string>, most: number): string => {
	const more = lines.length - most
	return (
		more > 0
			? [...lines.slice(0, most), `… and ${more} more ${more === 1 ? "line" : "lines"}`]
			: lines
	).join("\n")
}
