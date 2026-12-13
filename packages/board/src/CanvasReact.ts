import { layersIn, tokensOf } from "./Canvas.ts"
import { drawnCanvas } from "./Instances.ts"
import type { Canvas, Layer } from "./Canvas.ts"

/**
 * A layer as a React component: the same layers the HTML writer writes, as JSX. Each layer is
 * one element with its styles as a style object, the layers in it inside it, in order. The
 * file's tokens are CSS variables on the outermost element, so what names them reads the same
 * in any app. A text's words are its children; an image is an img of its stored file; a
 * drawing's markup is the board's own, already checked, given as its inner HTML.
 *
 * Pure: no document, no clock. What it writes is source to paste into a project, and is never
 * run here.
 */

/** A name as a component's: its words run together, each capitalized; "Layer" when none is left. */
export const componentName = (name: string): string => {
	const words = name.split(/[^A-Za-z0-9]+/u).filter((word) => word !== "")
	const joined = words.map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`).join("")
	return joined === "" ? "Layer" : /^[0-9]/u.test(joined) ? `Layer${joined}` : joined
}

/** A CSS property as a style object's key: camel case, custom properties as they are. */
const keyOf = (prop: string): string => {
	if (prop.startsWith("--")) {
		return JSON.stringify(prop)
	}
	// a vendor prefix is capitalized: -webkit-line-clamp is WebkitLineClamp
	const camel = prop
		.replace(/^-(?!-)/u, "")
		.replaceAll(/-([a-z])/gu, (_, letter: string) => letter.toUpperCase())
	return prop.startsWith("-") ? `${camel.charAt(0).toUpperCase()}${camel.slice(1)}` : camel
}

/** Styles as a style object's JSX: `{{ display: "flex", "--brand": "#123456" }}`. */
const styleOf = (styles: ReadonlyMap<string, string>): string =>
	styles.size === 0
		? ""
		: ` style={{ ${[...styles].map(([prop, value]) => `${keyOf(prop)}: ${JSON.stringify(value)}`).join(", ")} }}`

/** Words as JSX children: plain when nothing in them is read as JSX, a string otherwise. */
const wordsOf = (words: string): string =>
	/^[^{}<>&\n\r]*$/u.test(words) && words.trim() === words ? words : `{${JSON.stringify(words)}}`

const write = (
	canvas: Canvas,
	layer: Layer,
	depth: number,
	lines: Array<string>,
	origin: string,
	defined: ReadonlyMap<string, string> = new Map(),
): void => {
	const indent = "  ".repeat(depth)
	const attrs = (layer.hidden ? " hidden" : "") + styleOf(new Map([...defined, ...layer.styles]))
	if (layer.kind === "image") {
		const src = layer.content === "" ? "" : ` src=${JSON.stringify(`${origin}${layer.content}`)}`
		lines.push(`${indent}<img alt=${JSON.stringify(layer.name)}${src}${attrs} />`)
		return
	}
	if (layer.kind === "vector") {
		lines.push(
			`${indent}<div${attrs} dangerouslySetInnerHTML={{ __html: ${JSON.stringify(layer.content)} }} />`,
		)
		return
	}
	if (layer.kind === "text") {
		lines.push(
			layer.content === ""
				? `${indent}<div${attrs} />`
				: `${indent}<div${attrs}>${wordsOf(layer.content)}</div>`,
		)
		return
	}
	const inside = layersIn(canvas, { parent: layer.id })
	if (inside.length === 0) {
		lines.push(`${indent}<div${attrs} />`)
		return
	}
	lines.push(`${indent}<div${attrs}>`)
	for (const each of inside) {
		write(canvas, each, depth + 1, lines, origin)
	}
	lines.push(`${indent}</div>`)
}

/**
 * One layer and what is in it, as a React component named after it, to paste into a project.
 * Its stored pictures are read from `origin` (Kira's own address), the file's tokens defined on
 * its outermost element, and an instance drawn as its component.
 */
export const layerReact = (canvas: Canvas, layer: Layer, origin = ""): string => {
	const drawn = drawnCanvas(canvas)
	const lines: Array<string> = []
	write(
		drawn,
		drawn.layers.get(layer.id) ?? layer,
		2,
		lines,
		origin,
		new Map(tokensOf(drawn).map((token) => [`--${token.name}`, token.value])),
	)
	return [
		`export function ${componentName(layer.name)}() {`,
		"  return (",
		...lines,
		"  )",
		"}",
		"",
	].join("\n")
}
