import { alone } from "./Alone.ts"
import { layersIn, tokensOf } from "./Canvas.ts"
import { drawnCanvas } from "./Instances.ts"
import { piecesOf } from "./Runs.ts"
import { withStill } from "./Shader.ts"
import type { Canvas, Layer, PropDef } from "./Canvas.ts"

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

/** A prop's name as an identifier: lower camel, or "prop" when nothing is left. */
const camelOf = (name: string): string => {
	const words = name.split(/[^A-Za-z0-9]+/u).filter((word) => word !== "")
	const joined = words
		.map((word, at) =>
			at === 0
				? word.toLowerCase()
				: `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`,
		)
		.join("")
	return joined === "" ? "prop" : /^[0-9]/u.test(joined) ? `prop${joined}` : joined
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
export const styleOf = (styles: ReadonlyMap<string, string>): string =>
	styles.size === 0
		? ""
		: ` style={{ ${[...styles].map(([prop, value]) => `${keyOf(prop)}: ${JSON.stringify(value)}`).join(", ")} }}`

/** Words as JSX children: plain when nothing in them is read as JSX, a string otherwise. */
const wordsOf = (words: string): string =>
	/^[^{}<>&\n\r]*$/u.test(words) && words.trim() === words ? words : `{${JSON.stringify(words)}}`

/** How a layer's styles are written on its element: as attributes, each with a space before it. */
export type Look = (styles: ReadonlyMap<string, string>, layer: Layer) => string

/** Styles with each stored picture they draw read from `origin`, as an image's is. */
const away = (styles: ReadonlyMap<string, string>, origin: string): ReadonlyMap<string, string> =>
	new Map(
		[...styles].map(([prop, value]) => [
			prop,
			value.replaceAll(/url\((["']?)(\/api\/files\/)/gu, `url($1${origin}$2`),
		]),
	)

const write = (
	canvas: Canvas,
	layer: Layer,
	depth: number,
	lines: Array<string>,
	origin: string,
	look: Look,
	props: {
		readonly words: ReadonlyMap<string, string>
		readonly toggles: ReadonlyArray<{
			readonly id: string
			readonly prop: string
			readonly shown: boolean
		}>
	} = { words: new Map(), toggles: [] },
): void => {
	const indent = "  ".repeat(depth)
	// a toggle prop shows or hides the layers bound to it: the attribute reads the prop, so the
	// drawn code keeps working with and without a value
	const toggle = props.toggles.find((one) => one.id === layer.id)
	const toggled =
		toggle === undefined ? "" : ` hidden={${toggle.shown ? "" : "!"}props.${toggle.prop}}`
	const attrs =
		(layer.hidden ? " hidden" : "") + toggled + look(away(withStill(layer), origin), layer)
	if (layer.kind === "image") {
		const from = props.words.get(layer.id)
		const src =
			from !== undefined
				? ` src={${from}}`
				: layer.content === ""
					? ""
					: ` src=${JSON.stringify(`${origin}${layer.content}`)}`
		lines.push(`${indent}<img alt=${JSON.stringify(layer.name)}${src}${attrs} />`)
		return
	}
	if (layer.kind === "vector") {
		lines.push(
			`${indent}<div${attrs} dangerouslySetInnerHTML={{ __html: ${JSON.stringify(layer.content)} }} />`,
		)
		return
	}
	if (layer.kind === "shader") {
		lines.push(`${indent}<div${attrs} />`)
		return
	}
	if (layer.kind === "text") {
		const from = props.words.get(layer.id)
		if (from !== undefined) {
			lines.push(`${indent}<div${attrs}>{${from}}</div>`)
			return
		}
		lines.push(
			layer.content === ""
				? `${indent}<div${attrs} />`
				: `${indent}<div${attrs}>${piecesOf(layer)
						.map(({ text, styles }) =>
							styles.size === 0
								? wordsOf(text)
								: // part of its layer, not the layer: what is defined on that is not said again
									`<span${look(styles, { ...layer, id: "" })}>${wordsOf(text)}</span>`,
						)
						.join("")}</div>`,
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
		write(canvas, each, depth + 1, lines, origin, look, props)
	}
	lines.push(`${indent}</div>`)
}

/** A layer of a canvas already drawn (its instances as their components), as a component. With
 * the component's prop definitions given, a text, a picture or a hiding is read from the props,
 * and the function takes them. */
export const layerJsx = (
	canvas: Canvas,
	layer: Layer,
	origin: string,
	look: Look,
	defs: ReadonlyArray<PropDef> = [],
): string => {
	const lines: Array<string> = []
	const words = new Map<string, string>(
		defs.flatMap((def) =>
			def._tag === "Text" || def._tag === "Picture"
				? [[def.layer, `props.${camelOf(def.name)}`] as const]
				: [],
		),
	)
	const toggles = defs.flatMap((def) =>
		def._tag === "Toggle"
			? def.layers.map((id) => ({ id, prop: camelOf(def.name), shown: def.shown }))
			: [],
	)
	const fields = defs
		.map((def) => `${camelOf(def.name)}${def._tag === "Toggle" ? "?: boolean" : "?: string"}`)
		.join("; ")
	write(canvas, layer, 2, lines, origin, look, { words, toggles })
	return [
		`export function ${componentName(layer.name)}(${fields === "" ? "" : `props: { ${fields} }`}) {`,
		"  return (",
		...lines,
		"  )",
		"}",
		"",
	].join("\n")
}

/**
 * One layer and what is in it, as a React component named after it, to paste into a project.
 * Its stored pictures are read from `origin` (Kira's own address), the file's tokens defined on
 * its outermost element, and an instance drawn as its component. It looks as it does on the
 * canvas with nothing around it: what it took from there is written on it (Alone.ts).
 */
export const layerReact = (canvas: Canvas, layer: Layer, origin = ""): string => {
	const whole = drawnCanvas(canvas)
	// a project may have no rule that a size takes in its padding, as the canvas has
	const { canvas: drawn, layer: root } = alone(whole, whole.layers.get(layer.id) ?? layer, {
		boxes: true,
	})
	const defined = tokensOf(drawn).map((token) => [`--${token.name}`, token.value] as const)
	return layerJsx(
		drawn,
		root,
		origin,
		(styles, each) => styleOf(each.id === root.id ? new Map([...defined, ...styles]) : styles),
		root.props ?? [],
	)
}
