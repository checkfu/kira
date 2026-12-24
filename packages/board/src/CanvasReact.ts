import { alone, within } from "./Alone.ts"
import { motionRules } from "./CanvasHtml.ts"
import { DRAWN_APART, layersIn, ownMode, tokensFor, tokensOf } from "./Canvas.ts"
import { bareRules, controlIn, elementOf } from "./Control.ts"
import type { Control } from "./Control.ts"
import { drawnOf } from "./Instances.ts"
import { piecesOf } from "./Runs.ts"
import { withStill } from "./Shader.ts"
import { buttonsIn, isPlain, plain, pressOf, readKey, stateRules } from "./States.ts"
import { asPage, widthsOf } from "./Widths.ts"
import type { Canvas, Layer, OptionChange, PropDef } from "./Canvas.ts"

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

/** What the props of a component reach, by the path of the layer in the component. */
interface Bound {
	/** a text or picture: the expression for the prop */
	readonly words: ReadonlyMap<string, string>
	readonly toggles: ReadonlyMap<string, { readonly prop: string; readonly shown: boolean }>
	readonly choices: ReadonlyArray<{
		/** the expression that says an option is the one drawn */
		readonly is: (option: string) => string
		readonly options: ReadonlyArray<{
			readonly id: string
			readonly change: ReadonlyMap<string, typeof OptionChange.Type>
		}>
	}>
}

const NOTHING_BOUND: Bound = { words: new Map(), toggles: new Map(), choices: [] }

/** A style record as an object literal in the code. */
const styleText = (styles: Readonly<Record<string, string>>): string =>
	`{ ${Object.entries(styles)
		.map(([prop, value]) => `${keyOf(prop)}: ${JSON.stringify(value)}`)
		.join(", ")} }`

/** An attribute's value: plain when JSX reads it as it is written, a string otherwise. */
const attrOf = (value: string): string =>
	/^[^"&\\\n\r]*$/u.test(value) ? `"${value}"` : `{${JSON.stringify(value)}}`

/** A control as JSX: what is in it to begin with is its default, so a person can change it. */
const controlJsx = (control: Control, attrs: string): string => {
	const { tag, attrs: own } = elementOf(control)
	const value =
		control._tag === "Range"
			? ` defaultValue={${control.value}}`
			: "value" in control && control.value !== ""
				? ` defaultValue=${attrOf(control.value)}`
				: ""
	const open =
		`<${tag}${own
			.map(([name, each]) => (name === "disabled" ? " disabled" : ` ${name}=${attrOf(each)}`))
			.join("")}` +
		value +
		("checked" in control && control.checked ? " defaultChecked" : "") +
		attrs
	return control._tag === "Select"
		? `${open}>${control.options.map((each) => `<option>${wordsOf(each)}</option>`).join("")}</select>`
		: `${open} />`
}

const write = (
	canvas: Canvas,
	layer: Layer,
	depth: number,
	lines: Array<string>,
	origin: string,
	look: Look,
	bound: Bound = NOTHING_BOUND,
	/** where the layer is in the component: its id below the root, ids joined by the path mark */
	at = layer.id,
	root = layer,
): void => {
	const indent = "  ".repeat(depth)
	// the props that reach this layer: a toggle shows or hides it, a choice's option changes it.
	// The attributes read the props, so the code works with and without a value.
	const toggle = bound.toggles.get(at)
	const changes = bound.choices.flatMap((choice) =>
		choice.options.flatMap((option) => {
			const one = option.change.get(at)
			return one === undefined ? [] : [{ is: choice.is(option.id), one }]
		}),
	)
	const hiding = [
		...(toggle === undefined ? [] : [`!(props.${toggle.prop} ?? ${toggle.shown})`]),
		...changes.flatMap(({ is, one }) => (one.hidden === true ? [is] : [])),
	]
	const button = buttonsIn(canvas.layers, root)(layer) === layer
	const tag = button ? "button" : "div"
	const presses = changes.flatMap(({ is, one }) =>
		one.styles?.["press"] === undefined ? [] : [{ is, off: one.styles["press"] === "disabled" }],
	)
	const disabled = presses.reduceRight(
		(otherwise, { is, off }) => `${is} ? ${off} : ${otherwise}`,
		String(pressOf(layer) === "disabled"),
	)
	const pressed = !button
		? ""
		: ` type="button"${disabled === "false" ? "" : disabled === "true" ? " disabled" : ` disabled={${disabled}}`}`
	const hiddenBy = hiding.length === 0 ? "" : ` hidden={${hiding.join(" || ")}}`
	const variants = changes.flatMap(({ is, one }) => {
		const styles = plain(Object.entries(one.styles ?? {}))
		return styles.size === 0 ? [] : [`...(${is} ? ${styleText(Object.fromEntries(styles))} : {})`]
	})
	const looked = look(away(withStill(layer), origin), layer)
	const attrs =
		pressed +
		(layer.hidden ? " hidden" : "") +
		hiddenBy +
		(variants.length === 0
			? looked
			: looked.includes(" style={{ ")
				? looked.replace(/ \}\}$/u, `, ${variants.join(", ")} }}`)
				: `${looked} style={{ ${variants.join(", ")} }}`)
	if (layer.kind === "image") {
		const from = bound.words.get(at)
		const src =
			from !== undefined
				? ` src={${layer.content === "" ? from : `${from} ?? ${JSON.stringify(`${origin}${layer.content}`)}`}}`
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
	const control = layer.kind === "control" ? controlIn(layer.content) : undefined
	if (control !== undefined) {
		const named = layer.name === "" ? "" : ` aria-label=${attrOf(layer.name)}`
		lines.push(`${indent}${controlJsx(control, `${named}${attrs}`)}`)
		return
	}
	if (layer.kind === "shader") {
		lines.push(`${indent}<div${attrs} />`)
		return
	}
	if (layer.kind === "text") {
		const from = bound.words.get(at)
		const said = changes.flatMap(({ is, one }) =>
			one.content === undefined ? [] : [{ is, content: one.content }],
		)
		if (from !== undefined || said.length > 0) {
			// its words, or the option's, or the layer's own when nothing is said
			const chosen = said.reduceRight(
				(otherwise, { is, content }) => `${is} ? ${JSON.stringify(content)} : ${otherwise}`,
				JSON.stringify(layer.content),
			)
			const words =
				from === undefined
					? chosen
					: said.length === 0
						? `${from} ?? ${chosen}`
						: `${from} ?? (${chosen})`
			lines.push(`${indent}<div${attrs}>{${words}}</div>`)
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
		lines.push(`${indent}<${tag}${attrs} />`)
		return
	}
	lines.push(`${indent}<${tag}${attrs}>`)
	for (const each of inside) {
		write(
			canvas,
			each,
			depth + 1,
			lines,
			origin,
			look,
			bound,
			at === "" ? each.id : `${at}${DRAWN_APART}${each.id}`,
			root,
		)
	}
	lines.push(`${indent}</${tag}>`)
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
	/** rules that go with it, in a style element beside it */
	rules = "",
): string => {
	const lines: Array<string> = []
	const bound: Bound = {
		words: new Map(
			defs.flatMap((def) =>
				def._tag === "Text" || def._tag === "Picture"
					? [[def.layer, `props.${camelOf(def.name)}`] as const]
					: [],
			),
		),
		toggles: new Map(
			defs.flatMap((def) =>
				def._tag === "Toggle"
					? def.layers.map((id) => [id, { prop: camelOf(def.name), shown: def.shown }] as const)
					: [],
			),
		),
		choices: defs.flatMap((def) =>
			def._tag === "Choice"
				? [
						{
							is: (option: string) =>
								`(props.${camelOf(def.name)} ?? ${JSON.stringify(def.default)}) === ${JSON.stringify(option)}`,
							options: def.options.map((option) => ({
								id: option.id,
								change: new Map(Object.entries(option.parts)),
							})),
						},
					]
				: [],
		),
	}
	const fields = defs
		.map((def) => {
			const name = camelOf(def.name)
			return def._tag === "Toggle"
				? `${name}?: boolean`
				: def._tag === "Choice"
					? `${name}?: ${def.options.map((option) => JSON.stringify(option.id)).join(" | ") || "string"}`
					: `${name}?: string`
		})
		.join("; ")
	write(canvas, layer, rules === "" ? 2 : 3, lines, origin, look, bound, "")
	return [
		`export function ${componentName(layer.name)}(${fields === "" ? "" : `props: { ${fields} }`}) {`,
		"  return (",
		...(rules === ""
			? lines
			: [
					"    <>",
					// nothing in a style's value is a backtick or a dollar sign (checkStyle)
					`      <style>{\`\n${rules}\n      \`}</style>`,
					...lines,
					"    </>",
				]),
		"  )",
		"}",
		"",
	].join("\n")
}

/** A class for each layer the rules of its states name: its own name, and a number to tell it apart. */
const classNames = (canvas: Canvas, root: Layer): ReadonlyMap<string, string> => {
	const named = new Map<string, string>()
	const button = buttonsIn(canvas.layers, root)
	const visit = (layer: Layer): void => {
		if (
			button(layer) === layer ||
			layer.kind === "control" ||
			[...layer.styles.keys()].some((key) => !isPlain(key) && readKey(key).prop !== key)
		) {
			const word = componentName(layer.name === "" ? layer.kind : layer.name)
			named.set(layer.id, `${word}-${named.size + 1}`)
		}
		layersIn(canvas, { parent: layer.id }).forEach(visit)
	}
	visit(root)
	return named
}

/**
 * One layer and what is in it, as a React component named after it, to paste into a project.
 * Its stored pictures are read from `origin` (kira's own address), the file's tokens defined on
 * its outermost element, and an instance drawn as its component. It looks as it does on the
 * canvas with nothing around it: what it took from there is written on it (Alone.ts).
 */
export const layerReact = (canvas: Canvas, layer: Layer, origin = ""): string => {
	const whole = asPage(drawnOf(canvas, layer.id), layer)
	// a project may have no rule that a size takes in its padding, as the canvas has
	const { canvas: drawn, layer: root } = alone(whole, whole.layers.get(layer.id) ?? layer, {
		boxes: true,
	})
	// a frame in a mode of its own defines them again, as in the HTML
	const defined = (at: Layer) =>
		at.id === root.id || (at.id !== "" && ownMode(drawn, at) !== undefined)
			? tokensFor(drawn, at).map((token) => [`--${token.name}`, token.value] as const)
			: []
	const classes = classNames(drawn, root)
	const styled = [...classes.keys()].flatMap((id) => drawn.layers.get(id) ?? [])
	const named = (each: Layer) => `.${classes.get(each.id) ?? ""}`
	return layerJsx(
		drawn,
		root,
		origin,
		(styles, each) => {
			const own = plain(styles)
			const its = classes.get(each.id)
			return (
				(its === undefined ? "" : ` className="${its}"`) +
				styleOf(new Map([...defined(each), ...own]))
			)
		},
		root.props ?? [],
		[
			motionRules(drawn, within(drawn, root)),
			...styled.flatMap((each) => bareRules(each, named(each))),
			stateRules(
				styled,
				buttonsIn(drawn.layers, root),
				named,
				widthsOf(
					styled.map(({ styles }) => styles),
					tokensOf(drawn),
				),
			),
		]
			.filter((rule) => rule !== "")
			.join("\n"),
	)
}
