import { readTheme } from "./ThemeCss.ts"
import { nextAt } from "./NextAt.ts"
import { upToLast } from "./UpToLast.ts"
import type { Themed } from "./ThemeCss.ts"
import { Option, Schema } from "effect"
import { alone } from "./Alone.ts"
import type { Size } from "./Alone.ts"
import { notAColour } from "./ColourText.ts"
import {
	checkStyle,
	colorAround,
	CONTENT_LIMIT,
	DRAWN_APART,
	layersIn,
	linkedFrame,
	loadsNothing,
	NAME_LIMIT,
	OptionChange,
	PROPERTIES,
	PropDefJson,
	fontsOf,
	ownMode,
	tokensFor,
	textStylesOf,
	tokensOf,
	TEXT_STYLE_PARTS,
	TEXT_STYLE_PROPS,
} from "./Canvas.ts"
import {
	bareRules,
	controlIn,
	controlLook,
	controlText,
	elementOf,
	FIELD_TYPES,
	standingAlone,
	wordsIn,
} from "./Control.ts"
import type { Control } from "./Control.ts"
import { inAStep, keyframes, motionsIn, STEP_LIMIT } from "./Motion.ts"
import type { MotionStep } from "./Motion.ts"
import type { Moved } from "./DrawnMotions.ts"
import { fontRule, fontSources } from "./FontFile.ts"
import { drawnCanvas, drawnOf } from "./Instances.ts"
import { asksForIcons } from "./Icons.ts"
import { buttonsIn, inKey, plain, pressOf, readKey, stateRules } from "./States.ts"
import { asPage, atFrameWidth, widthSet, widthsOf } from "./Widths.ts"
import { collapsed, cutTo, piecesOf, richOf, RUN_PROPS } from "./Runs.ts"
import { shaderIn, withStill } from "./Shader.ts"
import { tagLooks } from "./TagLooks.ts"
import { isStoredFile } from "./StoredFile.ts"
import { resolved } from "./TokenKinds.ts"
import type { Tokened } from "./TokenKinds.ts"
import type { Piece, Rich, Run } from "./Runs.ts"
import type { Canvas, Kind, Layer, MayLoad, PartOverride, PropDef } from "./Canvas.ts"

/**
 * A canvas as HTML, and HTML as layers.
 *
 * Out: a layer is one element with its styles inline, the layers in it inside it, in order.
 * What is written is what the canvas draws, so it can be read, copied into a page, or sent
 * back.
 *
 * In: HTML with inline styles becomes layers. An element holding only words is a text; an
 * svg is a drawing; an img is an image; any other element is a frame, and words straight in
 * it become texts of their own. Shorthands (padding, border, gap, ...) are written out as
 * the single properties the canvas keeps, and every value is checked as the engine checks
 * it: one that is not allowed is left out and named, so the writer is told. Scripts, style
 * sheets and event attributes are never kept: only `style` is read.
 *
 * Pure: no document, no clock, no ids. The caller names the layers it adds.
 */

// ---- Out ------------------------------------------------------------------------------------

const escapeText = (text: string): string =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

const escapeAttr = (text: string): string => escapeText(text).replaceAll('"', "&quot;")

/** An instance's changes by path, and a change's own styles, from a map or a record: both are held. */
const entriesOf = (
	parts: ReadonlyMap<string, PartOverride> | Readonly<Record<string, PartOverride>> | undefined,
): ReadonlyArray<readonly [string, PartOverride]> =>
	parts === undefined ? [] : Symbol.iterator in parts ? [...parts] : Object.entries(parts)
const stylesOf = (change: PartOverride): ReadonlyArray<readonly [string, string]> =>
	change.styles === undefined
		? []
		: Symbol.iterator in change.styles
			? [...change.styles]
			: Object.entries(change.styles)

const styleText = (styles: ReadonlyMap<string, string>): string =>
	[...styles]
		.flatMap(([prop, value]) => (notAColour(prop, value) ? [] : [`${prop}: ${value}`]))
		.join("; ")

/** A text's words, each part drawn differently in a span with what it has of its own. */
const wordsHtml = (rich: Rich): string =>
	piecesOf(rich)
		.map(({ text, styles }) =>
			styles.size === 0
				? escapeText(text)
				: `<span style="${escapeAttr(styleText(styles))}">${escapeText(text)}</span>`,
		)
		.join("")

/** How a layer is written as HTML. */
interface Writing {
	/** it is to be shown by a browser: its states are the rules beside it (rulesFor), not in its style */
	readonly shown?: boolean
	/** the file's tokens are defined on it, so it reads the same outside the file */
	readonly tokens?: boolean
	/**
	 * each drawing is an image of its markup, as the stage draws it: read as XML, as a picture's HTML
	 * is, markup without its namespace draws nothing
	 */
	readonly pictures?: boolean
}

/** An svg's opening tag, and the style in it. */
const SVG_OPEN = /^\s*<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/iu
const STYLE_IN = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/iu
/** What an svg's style may say of how the shapes in it are painted: all that is not its box. */
const PAINTS =
	/^(?:--|color|fill|stroke|font|text-anchor|letter-spacing|word-spacing|paint-order)/iu

/** An element of a drawing that runs, or that holds HTML, which could. */
const NEVER_DRAWN = /^(?:[\w-]+:)?(?:script|foreignobject|iframe|object|embed)$/iu
/** The attributes that can be a link, or set one as a drawing moves. */
const LINKS = /^(?:(?:[\w-]+:)?href|(?:form)?action|to|from|by|values)$/iu
/** The markup that is worth reading closer: nearly every drawing has none of it. */
const MAY_RUN =
	/<(?:[\w-]+:)?(?:script|foreignobject|iframe|object|embed)|\bon\w+\s*=|href|action/iu
const TAG_NAME = /^<(\/?)([a-zA-Z][^\s/>]*)/u
/** An attribute as a browser reads one: any run of letters is a name, with a value of any quoting. */
const ANY_ATTR = /^[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>][^\s>]*))?/u

/** Whether a link is to a script, whatever is written between its letters to hide it. */
const toScript = (value: string): boolean =>
	/javascript/iu.test(decodeText(value).replaceAll(/&\w+;?|[\s\p{Cc}]/gu, ""))

/**
 * A drawing's markup with nothing in it that could run: no script, no HTML inside it, no attribute
 * that is one, no link to a script. A tag is read as a browser reads it, so an odd quote hides
 * nothing; from a tag that never ends, the rest is left out.
 */
export const stillMarkup = (markup: string): string => {
	if (!MAY_RUN.test(markup)) {
		return markup
	}
	let out = ""
	let rest = markup
	/** the element being left out, and how many of its name are open */
	let left = { name: "", depth: 0 }
	while (rest !== "") {
		const tag = TAG_NAME.exec(rest)
		if (tag === null) {
			const next = rest.indexOf("<", 1)
			const words = next === -1 ? rest : rest.slice(0, next)
			// a < right before a tag is said as one: were that tag left out, it would start another
			out += left.depth > 0 ? "" : words === "<" ? "&lt;" : words
			rest = rest.slice(words.length)
			continue
		}
		const [opening, slash, written = ""] = tag
		const name = written.toLowerCase()
		let kept = opening
		rest = rest.slice(opening.length)
		for (let attr = ANY_ATTR.exec(rest); attr !== null; attr = ANY_ATTR.exec(rest)) {
			const [whole, called = "", value = ""] = attr
			rest = rest.slice(whole.length)
			if (value === "" && /^\s*=\s*["']/u.test(rest)) {
				// a quote with no end would take in what is written after the drawing
				return out
			}
			kept +=
				/^on/iu.test(called) || (LINKS.test(called) && toScript(value))
					? ""
					: // where the words around it are a comment or a style, a tag in a value would be one
						whole.replaceAll("<", "&lt;")
		}
		const end = TAG_END.exec(rest)
		if (end === null) {
			return out
		}
		rest = rest.slice(end[0].length)
		if (left.depth > 0) {
			const step = slash === "/" ? -1 : end[1] === "/" ? 0 : 1
			left = name === left.name ? { name, depth: left.depth + step } : left
		} else if (!NEVER_DRAWN.test(name)) {
			out += kept + end[0]
		} else if (slash === "" && end[1] !== "/") {
			left = { name, depth: 1 }
		}
	}
	return out
}

/**
 * A drawing's markup without its own place, size or fading: its layer has those, and said again
 * inside it they would move, size or fade the drawing within its layer.
 */
const placeless = (markup: string): string =>
	markup.replace(SVG_OPEN, (tag) =>
		tag.replace(STYLE_IN, (_, double: string | undefined, single: string | undefined) => {
			const kept = split(decodeText(double ?? single ?? ""), (letter) => letter === ";").filter(
				(each) => PAINTS.test(each.trim()),
			)
			return kept.length === 0
				? ""
				: ` style="${escapeAttr(kept.map((each) => each.trim()).join("; "))}"`
		}),
	)

/**
 * A drawing's markup as the address of a picture. A picture of svg needs its namespace said. One
 * kept before its place was taken out of it is drawn without it too. A picture reads nothing of the
 * page around it: a token the markup names is written out as its value in `tokens`, the frame's,
 * and `currentColor` is given the color of the words around it.
 */
export const drawingSrc = (
	markup: string,
	tokens: ReadonlyArray<Tokened> = [],
	around?: string,
): string => {
	const colored =
		around === undefined || !/currentcolor/iu.test(markup) || /^\s*<svg[^>]*\scolor=/iu.test(markup)
			? markup
			: markup.replace(/^\s*<svg/iu, `<svg color="${escapeAttr(around)}"`)
	const svg = placeless(
		colored.includes("var(")
			? resolved(
					colored,
					tokens.map((token) => ({ ...token, value: escapeAttr(token.value) })),
				)
			: colored,
	).trimStart()
	const named = /^<svg[^>]*\sxmlns=/u.test(svg)
		? svg
		: svg.replace(/^<svg/u, '<svg xmlns="http://www.w3.org/2000/svg"')
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(named)}`
}

/** The options of a select, the one it stands at marked. */
const optionsHtml = (control: Extract<Control, { _tag: "Select" }>): string =>
	control.options
		.map(
			(each) =>
				`<option${each === control.value ? ' selected=""' : ""}>${escapeText(each)}</option>`,
		)
		.join("")

/**
 * A control as a browser's own element, `attrs` on it. For a picture it has no style sheet to say how
 * a placeholder looks: an empty field holds it as its words.
 */
const controlHtml = (control: Control, attrs: string, picture: boolean): string => {
	const words = "placeholder" in control ? wordsIn(control) : ""
	const placed = picture && "placeholder" in control && control.value === ""
	const { tag, attrs: own } = elementOf(placed ? { ...control, placeholder: "" } : control)
	const value =
		control._tag === "Range"
			? String(control.value)
			: control._tag === "Field"
				? placed
					? words
					: control.value
				: ""
	const open =
		`<${tag}${own
			.map(([name, each]) => ` ${name}="${escapeAttr(placed && name === "type" ? "text" : each)}"`)
			.join("")}` +
		(value === "" ? "" : ` value="${escapeAttr(value)}"`) +
		("checked" in control && control.checked ? ' checked=""' : "") +
		`${attrs}>`
	switch (control._tag) {
		case "Area": {
			const inside = placed ? words : control.value
			// a browser takes off a line's end that starts it
			return `${open}${inside.startsWith("\n") ? "\n" : ""}${escapeText(inside)}</textarea>`
		}
		case "Select":
			return `${open}${optionsHtml(control)}</select>`
		default:
			return open
	}
}

const write = (
	canvas: Canvas,
	layer: Layer,
	depth: number,
	lines: Array<string>,
	writing: Writing,
	/** the file's tokens, as custom properties on the outermost element: what it names reads */
	defined: ReadonlyMap<string, string> = new Map(),
	/** what is written: a button around it is not */
	root = layer,
): void => {
	const indent = "  ".repeat(depth)
	const control = layer.kind === "control" ? controlIn(layer.content) : undefined
	const own =
		control !== undefined && writing.pictures === true ? standingAlone(layer) : withStill(layer)
	const bare = writing.shown === true || writing.pictures === true
	// a picture is pressed by no one, and a browser's own look of a button would be in it
	const button = writing.pictures !== true && buttonsIn(canvas.layers, root)(layer) === layer
	const tag = button ? "button" : "div"
	const style = styleText(
		new Map(
			[...defined, ...(bare ? plain(own) : own)].filter(([prop]) => !(button && prop === "press")),
		),
	)
	const open =
		`<${tag}${button ? ` type="button"${pressOf(layer) === "disabled" ? ' disabled=""' : ""}` : ""} data-layer="${escapeAttr(layer.id)}" data-kind="${layer.kind}"` +
		(layer.name === "" ? "" : ` data-name="${escapeAttr(layer.name)}"`) +
		// a component, and an instance with the component it is drawn as
		// (every attribute is given a value, so the HTML is XML too: a picture of it is an SVG)
		(layer.component ? ' data-component=""' : "") +
		(layer.opening === true && layer.master === null
			? ` data-slot="${escapeAttr(layer.name)}"`
			: "") +
		(layer.master === null ? "" : ` data-instance-of="${escapeAttr(layer.master)}"`) +
		// what the instance changes of what its component draws, so a paste is an instance again
		(layer.master === null || entriesOf(layer.parts).length === 0
			? ""
			: ` data-overrides="${escapeAttr(
					JSON.stringify(
						Object.fromEntries(
							entriesOf(layer.parts).map(([path, change]) => [
								path,
								{
									...(stylesOf(change).length === 0
										? {}
										: { styles: Object.fromEntries(stylesOf(change)) }),
									...(change.content === undefined ? {} : { content: change.content }),
									...(change.runs === undefined ? {} : { runs: change.runs }),
									...(change.hidden === undefined ? {} : { hidden: change.hidden }),
									...(change.master === undefined ? {} : { master: change.master }),
									...(change.given === undefined
										? {}
										: { given: Object.fromEntries(change.given) }),
								},
							]),
						),
					),
				)}"` + "") +
		// its values for the component's props, by the prop's id, so a paste sets them again
		(layer.master === null || layer.given.size === 0
			? ""
			: ` data-props="${escapeAttr(JSON.stringify(Object.fromEntries(layer.given)))}"`) +
		(layer.textStyle === null ? "" : ` data-text-style="${escapeAttr(layer.textStyle)}"`) +
		// where a click on it goes when presented, while that is a frame on a page
		(linkedFrame(canvas, layer) === undefined
			? ""
			: ` data-link="${escapeAttr(layer.link ?? "")}"`) +
		// a hidden layer is written, and a page drawing it does not show it
		(layer.hidden ? ' hidden=""' : "") +
		// a shader's settings; its style shows it still, for a page that cannot draw it
		(layer.kind === "shader" ? ` data-shader="${escapeAttr(layer.content)}"` : "") +
		(style === "" ? "" : ` style="${escapeAttr(style)}"`) +
		">"
	if (layer.kind === "image" || (writing.pictures === true && layer.kind === "vector")) {
		// its content is the address of the file it shows
		const attrs = open.slice(4, -1)
		const shown =
			layer.kind === "vector"
				? drawingSrc(layer.content, tokensFor(canvas, layer), colorAround(canvas, layer))
				: layer.content
		const src = shown === "" ? "" : ` src="${escapeAttr(shown)}"`
		lines.push(`${indent}<img${attrs}${src}>`)
		return
	}
	if (control !== undefined) {
		const named = layer.name === "" ? "" : ` aria-label="${escapeAttr(layer.name)}"`
		const attrs = `${named}${open.slice(`<${tag}`.length, -1)}`
		lines.push(`${indent}${controlHtml(control, attrs, writing.pictures === true)}`)
		return
	}
	if (layer.kind === "shader") {
		lines.push(`${indent}${open}</div>`)
		return
	}
	if (layer.kind !== "frame") {
		// a drawing's content is markup of its own, a text's is words
		const inner = layer.kind === "vector" ? stillMarkup(layer.content) : wordsHtml(layer)
		lines.push(`${indent}${open}${inner}</div>`)
		return
	}
	const inside = layersIn(canvas, { parent: layer.id })
	if (inside.length === 0) {
		lines.push(`${indent}${open}</${tag}>`)
		return
	}
	lines.push(`${indent}${open}`)
	for (const each of inside) {
		// a frame in a mode of its own defines every token again: one that names another has its value
		// where it is defined
		const again =
			writing.tokens === true && ownMode(canvas, each) !== undefined
				? definitions(canvas, each)
				: undefined
		write(canvas, each, depth + 1, lines, writing, again, root)
	}
	lines.push(`${indent}</${tag}>`)
}

/** The file's tokens as the custom properties that define them. */
const definitions = (canvas: Canvas, layer: Layer): ReadonlyMap<string, string> => {
	return new Map(tokensFor(canvas, layer).map((token) => [`--${token.name}`, token.value]))
}

/**
 * One layer and what is in it, as HTML. With `tokens`, the file's tokens are defined on it, so
 * what is written reads the same outside the file; without, as for a copy put back in the
 * file, a layer names them as it does on the canvas.
 */
export const layerHtml = (canvas: Canvas, layer: Layer, options: Writing = {}): string => {
	const drawn = drawnOf(canvas, layer.id)
	return written(options.pictures === true ? atFrameWidth(drawn) : drawn, layer, options)
}

/**
 * One layer and what is in it, as HTML to open or paste anywhere: it looks as it does on the canvas
 * with nothing around it (Alone.ts), at `size` where that is given. As it is in the design, with its place there, is `layerHtml`.
 * What changes with the width of its frame is drawn as at the frame's, or at `width`; or with `page`, a
 * page of its own, answers to the window's.
 */
export const aloneHtml = (
	canvas: Canvas,
	layer: Layer,
	{ size, width, page = false }: Shown = {},
): string => {
	const all = drawnOf(canvas, layer.id)
	const drawn = page
		? asPage(all, layer)
		: atFrameWidth(width === undefined ? all : widthSet(all, layer.id, width))
	const out = alone(drawn, drawn.layers.get(layer.id) ?? layer, { boxes: true, size })
	const rules = rulesFor(out.canvas, out.layer)
	const html = written(out.canvas, out.layer, { tokens: true, shown: true })
	return rules === "" ? html : `<style>\n${rules}\n</style>\n${html}`
}

/** How a layer is shown out of its design. */
interface Shown {
	readonly size?: Size | undefined
	readonly width?: number | undefined
	readonly page?: boolean | undefined
}

/** What finds a layer written as HTML, in a rule. */
const selectorOf = (each: Layer) =>
	`[data-layer="${each.id.replaceAll(/["\\]/gu, String.raw`\$&`)}"]`

/** The keyframes these layers play. */
export const motionRules = (canvas: Canvas, layers: ReadonlyArray<Layer>): string =>
	motionsIn(
		layers.map((each) => each.styles),
		canvas.motions,
	)
		.map(keyframes)
		.join("\n")

/** The rules that draw the states of a layer written as HTML, and of what is in it. */
const rulesFor = (canvas: Canvas, root: Layer): string => {
	const within = (at: Layer): ReadonlyArray<Layer> => [
		at,
		...layersIn(canvas, { parent: at.id }).flatMap(within),
	]
	const layers = within(root)
	return [
		motionRules(canvas, layers),
		...layers.flatMap((each) => bareRules(each, selectorOf(each))),
		stateRules(
			layers,
			buttonsIn(canvas.layers, root),
			selectorOf,
			widthsOf(
				layers.map(({ styles }) => styles),
				tokensOf(canvas),
			),
		),
	]
		.filter((rule) => rule !== "")
		.join("\n")
}

/**
 * HTML whose drawings are images of their markup, so none of it is markup of a person's or an
 * agent's own: the only HTML that a page of kira's may lay out in itself.
 */
export const PicturesHtml = Schema.String.pipe(Schema.brand("PicturesHtml"))
export type PicturesHtml = typeof PicturesHtml.Type

/** One layer and what is in it, for a page to lay out: the file's tokens defined, drawings as images. */
export const picturesHtml = (canvas: Canvas, layer: Layer): PicturesHtml =>
	PicturesHtml.make(layerHtml(canvas, layer, { tokens: true, pictures: true }))

/** One layer as HTML, from a canvas whose instances are drawn already. */
const written = (drawn: Canvas, layer: Layer, options: Writing = {}): string => {
	const lines: Array<string> = []
	write(
		drawn,
		drawn.layers.get(layer.id) ?? layer,
		0,
		lines,
		options,
		options.tokens === true ? definitions(drawn, layer) : undefined,
	)
	return lines.join("\n")
}

/**
 * The file's fonts as the rules that load them, for a page written whole: a family is a
 * plain name (checkFamily) and an address a file's (/api/files/ and its id), so neither
 * needs escaping beyond what was checked.
 */
export const fontFaces = (canvas: Canvas): string =>
	fontSources(fontsOf(canvas))
		.map((font) => fontRule(font, font.file))
		.join("\n")

/**
 * The file's text styles as rules on the texts that name them: what each one is, for whoever
 * reads the page. A style's name is a token's (TOKEN_NAME) and its values were checked as
 * styles, so neither needs escaping; the texts carry the same values inline.
 */
const textStyleRules = (canvas: Canvas): string =>
	textStylesOf(canvas)
		.map(
			(style) =>
				`[data-text-style="${style.name}"] { ${TEXT_STYLE_PARTS.map(
					(part) => `${TEXT_STYLE_PROPS[part]}: ${style[part]};`,
				).join(" ")} }`,
		)
		.join("\n")

/**
 * A page's frames, one after the other, as HTML, each defining the file's tokens; first the
 * rules that load the file's fonts and say what its text styles are, when it has any.
 */
export const pageHtml = (canvas: Canvas, page: string): string => {
	const drawn = drawnCanvas(canvas)
	const faces = [
		fontFaces(canvas),
		textStyleRules(canvas),
		motionRules(canvas, [...canvas.layers.values()]),
	]
		.filter((rules) => rules !== "")
		.join("\n")
	return [
		...(faces === "" ? [] : [`<style>\n${faces}\n</style>`]),
		...layersIn(drawn, { page }).map((layer) => written(drawn, layer, { tokens: true })),
	].join("\n")
}

// ---- In: reading the markup -----------------------------------------------------------------

/** What markup is read into: elements with their attributes, and the words between them. */
type Node =
	| { readonly _tag: "Words"; readonly text: string }
	| {
			readonly _tag: "Element"
			readonly tag: string
			readonly attrs: ReadonlyMap<string, string>
			readonly children: Array<Node>
			/** an svg's own markup, as it was written */
			readonly raw: string
	  }

type Element = Extract<Node, { _tag: "Element" }>

const VOID = new Set([
	"area",
	"base",
	"br",
	"col",
	"embed",
	"hr",
	"img",
	"input",
	"link",
	"meta",
	"source",
	"track",
	"wbr",
])
/** Left out with everything in them. */
const DROPPED = new Set([
	"script",
	"style",
	"template",
	"noscript",
	"iframe",
	"object",
	"head",
	"title",
])

const NAMED = new Map([
	["amp", "&"],
	["lt", "<"],
	["gt", ">"],
	["quot", '"'],
	["apos", "'"],
	["nbsp", " "],
	["copy", "©"],
	["mdash", "—"],
	["ndash", "–"],
	["hellip", "…"],
	["middot", "·"],
	["rarr", "→"],
	["larr", "←"],
	["times", "×"],
	["check", "✓"],
])

const ENTITY = /&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/giu

const decodeText = (text: string): string =>
	text.replaceAll(ENTITY, (whole: string, name: string) => {
		if (name.startsWith("#")) {
			const code =
				name[1] === "x" || name[1] === "X"
					? Number.parseInt(name.slice(2), 16)
					: Number.parseInt(name.slice(1), 10)
			return Number.isInteger(code) && code > 0 && code <= 0x10_ff_ff
				? String.fromCodePoint(code)
				: whole
		}
		return NAMED.get(name.toLowerCase()) ?? whole
	})

/** The most elements read, and how deep: more is refused rather than cut short. */
export const NODE_LIMIT = 2000
export const DEPTH_LIMIT = 40

const TAG_OPEN = /^<([a-zA-Z][a-zA-Z0-9-]*)/u
const TAG_CLOSE = /^<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>/u
const ATTR = /^\s*([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/u
const TAG_END = /^\s*(\/?)>/u

type ReadFailure = "TooMany" | "TooDeep" | "Unclosed"

/** Reads markup into nodes. Forgiving of what browsers forgive; never runs or loads anything. */
const read = (html: string, most: number): ReadonlyArray<Node> | ReadFailure => {
	const top: Array<Node> = []
	const open: Array<Element> = []
	let rest = html
	let count = 0
	const into = (): Array<Node> => open.at(-1)?.children ?? top
	while (rest.length > 0) {
		if (rest.startsWith("<!--")) {
			const end = rest.indexOf("-->", 4)
			rest = end === -1 ? "" : rest.slice(end + 3)
			continue
		}
		if (rest.startsWith("<!") || rest.startsWith("<?")) {
			const end = rest.indexOf(">")
			rest = end === -1 ? "" : rest.slice(end + 1)
			continue
		}
		const closing = TAG_CLOSE.exec(rest)
		if (closing !== null) {
			const tag = (closing[1] ?? "").toLowerCase()
			// closes the nearest open element of that name, and what was left open in it
			const at = open.findLastIndex((element) => element.tag === tag)
			if (at !== -1) {
				open.length = at
			}
			rest = rest.slice(closing[0].length)
			continue
		}
		const opening = TAG_OPEN.exec(rest)
		if (opening === null) {
			// words, up to the next tag; a lone "<" is a word
			const next = rest.indexOf("<", 1)
			const words = next === -1 ? rest : rest.slice(0, next)
			const siblings = into()
			const before = siblings.at(-1)
			// words that go on after a lone "<", a comment or a stray end tag are the same words, as a page has them
			if (before?._tag === "Words") {
				siblings.pop()
			}
			siblings.push({
				_tag: "Words",
				text: `${before?._tag === "Words" ? before.text : ""}${decodeText(words)}`,
			})
			rest = rest.slice(words.length)
			continue
		}
		const tag = (opening[1] ?? "").toLowerCase()
		const whole = rest
		rest = rest.slice(opening[0].length)
		const attrs = new Map<string, string>()
		let selfClosed = false
		for (;;) {
			const end = TAG_END.exec(rest)
			if (end !== null) {
				selfClosed = end[1] === "/"
				rest = rest.slice(end[0].length)
				break
			}
			const attr = ATTR.exec(rest)
			if (attr === null || attr[0].length === 0) {
				return "Unclosed"
			}
			const name = (attr[1] ?? "").toLowerCase()
			if (!attrs.has(name)) {
				attrs.set(name, decodeText(attr[2] ?? attr[3] ?? attr[4] ?? ""))
			}
			rest = rest.slice(attr[0].length)
		}
		if (DROPPED.has(tag) || tag === "svg") {
			// taken whole, to its closing tag: nothing in it is read as layers
			const close = selfClosed ? -1 : rest.search(new RegExp(`</${tag}`, "iu"))
			const after = close === -1 ? -1 : rest.indexOf(">", close)
			const inner = selfClosed ? "" : after === -1 ? rest : rest.slice(0, after + 1)
			rest = rest.slice(inner.length)
			if (tag === "svg") {
				count += 1
				if (count > most) {
					return "TooMany"
				}
				into().push({
					_tag: "Element",
					tag,
					attrs,
					children: [],
					raw: whole.slice(0, whole.length - rest.length),
				})
			}
			continue
		}
		count += 1
		if (count > most) {
			return "TooMany"
		}
		const element: Element = { _tag: "Element", tag, attrs, children: [], raw: "" }
		into().push(element)
		if (!selfClosed && !VOID.has(tag)) {
			open.push(element)
			if (open.length > DEPTH_LIMIT) {
				return "TooDeep"
			}
		}
	}
	return top
}

// ---- In: styles -----------------------------------------------------------------------------

/** Splits at `at` outside brackets and quotes. */
const split = (text: string, at: (letter: string) => boolean): ReadonlyArray<string> => {
	const parts: Array<string> = []
	let depth = 0
	let quote = ""
	let part = ""
	for (const letter of text) {
		if (quote !== "") {
			quote = letter === quote ? "" : quote
			part += letter
		} else if (letter === '"' || letter === "'") {
			quote = letter
			part += letter
		} else if (letter === "(") {
			depth += 1
			part += letter
		} else if (letter === ")") {
			depth = Math.max(0, depth - 1)
			part += letter
		} else if (depth === 0 && at(letter)) {
			parts.push(part)
			part = ""
		} else {
			part += letter
		}
	}
	parts.push(part)
	return parts.flatMap((each) => {
		const kept = each.trim()
		return kept === "" ? [] : [kept]
	})
}

const words = (value: string): ReadonlyArray<string> => split(value, (letter) => /\s/u.test(letter))

const SIDES = ["top", "right", "bottom", "left"] as const
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"] as const

/** One to four values over four sides, as CSS reads them. */
const four = (values: ReadonlyArray<string>): ReadonlyArray<string> | undefined => {
	const [a, b, c, d] = values
	if (a === undefined || values.length > 4) {
		return undefined
	}
	return [a, b ?? a, c ?? a, d ?? b ?? a]
}

type Declared = ReadonlyArray<readonly [string, string]>

const sides = (name: (side: string) => string, value: string): Declared | undefined => {
	const values = four(words(value))
	return values === undefined
		? undefined
		: SIDES.map((side, index) => [name(side), values[index] ?? ""] as const)
}

const LINE_STYLES = new Set([
	"none",
	"hidden",
	"solid",
	"dashed",
	"dotted",
	"double",
	"groove",
	"ridge",
	"inset",
	"outset",
])
const WIDTH = /^(?:0|thin|medium|thick|[0-9.]+[a-z%]*|calc\(.*\))$/u

/** "1px solid red" in any order, as a width, a style and a colour. */
const line = (
	value: string,
): { readonly width: string; readonly style: string; readonly color: string } | undefined => {
	let width: string | undefined
	let style: string | undefined
	let tint: string | undefined
	for (const word of words(value)) {
		if (style === undefined && LINE_STYLES.has(word)) {
			style = word
		} else if (width === undefined && WIDTH.test(word)) {
			width = word
		} else if (tint === undefined) {
			tint = word
		} else {
			return undefined
		}
	}
	return { width: width ?? "medium", style: style ?? "none", color: tint ?? "currentcolor" }
}

const TIME = /^[-+]?[0-9.]+m?s$/iu
const EASING =
	/^(?:linear|ease(?:-in|-out|-in-out)?|step-(?:start|end)|(?:cubic-bezier|steps|linear)\(.*\)|var\(--ease-.*\))$/iu

/** "color 150ms ease-out, opacity 1s" as its four lists; the first time is how long, the second how late. */
const transitions = (value: string): Declared | undefined => {
	const read = split(value, (letter) => letter === ",").map((each) => {
		const parts = words(each)
		const times = parts.filter((part) => TIME.test(part))
		const easings = parts.filter((part) => EASING.test(part))
		const named = parts.filter((part) => !TIME.test(part) && !EASING.test(part))
		return times.length > 2 || easings.length > 1 || named.length > 1
			? undefined
			: [named[0] ?? "all", times[0] ?? "0s", easings[0] ?? "ease", times[1] ?? "0s"]
	})
	return read.length === 0 || read.includes(undefined)
		? undefined
		: ["property", "duration", "timing-function", "delay"].map(
				(part, at) =>
					[`transition-${part}`, read.map((each) => each?.[at] ?? "").join(", ")] as const,
			)
}

const DIRECTIONS = new Set(["normal", "reverse", "alternate", "alternate-reverse"])
const FILLS = new Set(["forwards", "backwards", "both"])
/** Whether it runs or waits, which a design has no say in. */
const PLAY_STATES = new Set(["running", "paused"])

/** "spin 1s linear infinite" as its seven lists. A word that means something here is not a name. */
const animations = (value: string): Declared | undefined => {
	const read = split(value, (letter) => letter === ",").map((each) => {
		const said: Record<string, string> = {}
		for (const word of words(each)) {
			const part = TIME.test(word)
				? said["duration"] === undefined
					? "duration"
					: "delay"
				: EASING.test(word)
					? "timing-function"
					: word === "infinite" || /^[0-9.]+$/u.test(word)
						? "iteration-count"
						: DIRECTIONS.has(word)
							? "direction"
							: FILLS.has(word)
								? "fill-mode"
								: PLAY_STATES.has(word)
									? "play-state"
									: "name"
			if (said[part] !== undefined) {
				return undefined
			}
			said[part] = word
		}
		return said
	})
	return read.length === 0 || read.includes(undefined)
		? undefined
		: Object.entries(ANIMATION_AT_REST).map(
				([part, rest]) =>
					[`animation-${part}`, read.map((each) => each?.[part] ?? rest).join(", ")] as const,
			)
}
const ANIMATION_AT_REST = {
	name: "none",
	duration: "0s",
	"timing-function": "ease",
	delay: "0s",
	"iteration-count": "1",
	direction: "normal",
	"fill-mode": "none",
} as const

const PICTURE =
	/^(?:url|linear-gradient|radial-gradient|conic-gradient|repeating-linear-gradient|repeating-radial-gradient|image-set)\(/u

/**
 * A shorthand as the single properties the canvas keeps; undefined when it is written in a
 * way this does not read, so it is left out and named.
 */
const expand = (prop: string, value: string): Declared | undefined => {
	switch (prop) {
		case "padding":
		case "margin":
			return sides((side) => `${prop}-${side}`, value)
		case "inset":
			return sides((side) => side, value)
		case "border-width":
		case "border-style":
		case "border-color": {
			const part = prop.slice("border-".length)
			return sides((side) => `border-${side}-${part}`, value)
		}
		case "border-radius": {
			const values = value.includes("/") ? undefined : four(words(value))
			return values?.map((each, index) => [`border-${CORNERS[index] ?? ""}-radius`, each] as const)
		}
		case "border": {
			const read = line(value)
			return read === undefined
				? undefined
				: SIDES.flatMap((side) => [
						[`border-${side}-width`, read.width] as const,
						[`border-${side}-style`, read.style] as const,
						[`border-${side}-color`, read.color] as const,
					])
		}
		case "border-top":
		case "border-right":
		case "border-bottom":
		case "border-left": {
			const read = line(value)
			return read === undefined
				? undefined
				: [
						[`${prop}-width`, read.width],
						[`${prop}-style`, read.style],
						[`${prop}-color`, read.color],
					]
		}
		case "outline": {
			const read = line(value)
			return read === undefined
				? undefined
				: [
						["outline-width", read.width],
						["outline-style", read.style],
						["outline-color", read.color],
					]
		}
		case "transition":
			return transitions(value)
		case "animation":
			return animations(value)
		case "gap": {
			const [row, column, more] = words(value)
			return row === undefined || more !== undefined
				? undefined
				: [
						["row-gap", row],
						["column-gap", column ?? row],
					]
		}
		case "overflow": {
			const [x, y, more] = words(value)
			return x === undefined || more !== undefined
				? undefined
				: [
						["overflow-x", x],
						["overflow-y", y ?? x],
					]
		}
		case "flex": {
			const parts = words(value)
			const [grow, shrink, basis] = parts
			if (value === "none") {
				return [
					["flex-grow", "0"],
					["flex-shrink", "0"],
					["flex-basis", "auto"],
				]
			}
			if (value === "auto") {
				return [
					["flex-grow", "1"],
					["flex-shrink", "1"],
					["flex-basis", "auto"],
				]
			}
			if (grow === undefined || parts.length > 3 || !/^[0-9.]+$/u.test(grow)) {
				return undefined
			}
			// "1 20px" names a basis second, "1 2" a shrink
			const shrinks = shrink !== undefined && /^[0-9.]+$/u.test(shrink)
			return [
				["flex-grow", grow],
				["flex-shrink", shrinks ? (shrink ?? "1") : "1"],
				["flex-basis", basis ?? (shrink !== undefined && !shrinks ? shrink : "0%")],
			]
		}
		case "flex-flow": {
			const parts = words(value)
			const wrap = parts.find((part) => part.startsWith("wrap") || part === "nowrap")
			const direction = parts.find((part) => part.startsWith("row") || part.startsWith("column"))
			return parts.length > 2
				? undefined
				: [
						...(direction === undefined ? [] : [["flex-direction", direction] as const]),
						...(wrap === undefined ? [] : [["flex-wrap", wrap] as const]),
					]
		}
		case "place-items": {
			const [align, justify, more] = words(value)
			return align === undefined || more !== undefined
				? undefined
				: [
						["align-items", align],
						["justify-items", justify ?? align],
					]
		}
		case "place-content": {
			const [align, justify, more] = words(value)
			return align === undefined || more !== undefined
				? undefined
				: [
						["align-content", align],
						["justify-content", justify ?? align],
					]
		}
		case "background": {
			// one colour, or one picture: more is written with the single properties
			const parts = words(value)
			const [only] = parts
			if (only === undefined || parts.length > 1) {
				return undefined
			}
			return [[PICTURE.test(only) ? "background-image" : "background-color", only]]
		}
		case "text-decoration": {
			const [only, more] = words(value)
			return only === undefined || more !== undefined ? undefined : [["text-decoration-line", only]]
		}
		default:
			return [[prop, value]]
	}
}

/** The styles kept from a style attribute, and the declarations left out, as written. */
interface StylesRead {
	readonly styles: ReadonlyMap<string, string>
	readonly left: ReadonlyArray<string>
}

/** What a style attribute says, as checked single properties; and what was left out, as written. */
export const readStyles = (text: string, mayLoad: MayLoad = loadsNothing): StylesRead => {
	const styles = new Map<string, string>()
	const left: Array<string> = []
	for (const declaration of split(text, (letter) => letter === ";")) {
		const colon = declaration.indexOf(":")
		const prop = colon === -1 ? "" : declaration.slice(0, colon).trim().toLowerCase()
		const value =
			colon === -1
				? ""
				: declaration
						.slice(colon + 1)
						.replace(/(?<!\s)\s*!important\s*$/iu, "")
						.trim()
		// a token's definition, as an export writes it: the file's own tokens say what it is
		if (prop.startsWith("--")) {
			continue
		}
		// one for a state or a width is written with it before the property: `hover:background: red`
		const when = readKey(declaration.replaceAll(/\s/gu, "").toLowerCase())
		if (when.state !== undefined || when.width !== undefined) {
			const read = readStyles(declaration.slice(colon + 1), mayLoad)
			const keyed = [...read.styles].map(([name, each]) => [inKey(when, name), each] as const)
			if (keyed.length === 0 || keyed.some(([name, each]) => !checkStyle(name, each, mayLoad))) {
				left.push(declaration)
				continue
			}
			for (const [name, each] of keyed) {
				styles.set(name, each)
			}
			continue
		}
		const single = prop === "" || value === "" ? undefined : expand(prop, value)
		if (single === undefined || single.some(([name, each]) => !checkStyle(name, each, mayLoad))) {
			left.push(declaration)
			continue
		}
		for (const [name, each] of single) {
			styles.set(name, each)
		}
	}
	return { styles, left }
}

// ---- In: layers -----------------------------------------------------------------------------

/** A layer to add, with the layers to add in it: not yet named or placed. */
export interface Drawn {
	readonly kind: Kind
	readonly name: string
	readonly content: string
	/** how parts of a text's words are drawn (Runs.ts); left out, all alike */
	readonly runs?: ReadonlyArray<Run> | undefined
	readonly styles: ReadonlyMap<string, string>
	readonly inside: ReadonlyArray<Drawn>
	/** a text written with a text style (data-text-style): drawn where that style is, it uses it */
	readonly textStyle?: string
	/** the frame a click on it went to (data-link): drawn where that frame is, it links there again */
	readonly link?: string
	/** a frame made about what it holds (data-around): carried with it while it holds just that */
	readonly around?: true
	/** drawn hidden (the hidden attribute) */
	readonly hidden?: true
	/** the id it is written with (data-layer), which changes an instance makes in it are said by */
	readonly was?: string
	/** a frame that is to be a component (data-component), by the name its instances call it */
	readonly component?: string
	/** what such a component takes (data-prop-defs), its layers said by their data-layer */
	readonly defs?: ReadonlyArray<PropDef>
	/** a frame an instance of that component holds its own layers in (data-slot) */
	readonly opening?: true
	/**
	 * A frame written as an instance (data-instance-of): the component it was drawn as, and its
	 * words for each of the component's texts, by the text's id. Drawn where that component is,
	 * it is an instance again; anywhere else it is the copy `inside` holds.
	 */
	readonly instance?: {
		readonly of: string
		readonly words: ReadonlyMap<string, string>
		/** what the HTML gave for the component's props, by the prop's id or its name (data-props) */
		readonly given?: Readonly<Record<string, string>>
		/** what the HTML says the instance changes of what its component draws, by the part's
		 * path (data-overrides); read with `OptionChange`, so a paste makes the changes again */
		readonly overrides?: Readonly<Record<string, typeof OptionChange.Type>>
		/** content drawn into the component's slots, by the slot frame's name (data-slot) */
		readonly slots?: ReadonlyArray<{ readonly slot: string; readonly inside: ReadonlyArray<Drawn> }>
	}
}

/** What an instance's HTML says it changes of what its component draws (data-overrides). */
const Overrides = Schema.fromJsonString(Schema.Record(Schema.String, OptionChange))

/** What an instance's HTML says it was given for its component's props (data-props). */
const Given = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String))

/** What a component's HTML says it takes (data-prop-defs). */
const Defs = Schema.fromJsonString(Schema.Array(PropDefJson))

/** What one of those attributes holds, read with its schema; absent or of another shape, none. */
const attribute = <A>(schema: Schema.Codec<A, string>, text: string | undefined): A | undefined =>
	text === undefined ? undefined : Option.getOrUndefined(Schema.decodeOption(schema)(text))

/**
 * The words an instance was drawn with, from the texts written inside it: each under the
 * instance's id, the drawn-apart mark and the component text's id. Texts of an instance nested
 * deeper are that instance's, and left out.
 */
const instanceWords = (element: Element, instance: string): ReadonlyMap<string, string> => {
	const words = new Map<string, string>()
	const visit = (each: Element) => {
		const id = each.attrs.get("data-layer") ?? ""
		const text = id.startsWith(`${instance}${DRAWN_APART}`)
			? id.slice(instance.length + DRAWN_APART.length)
			: ""
		if (each.attrs.get("data-kind") === "text" && text !== "" && !text.includes(DRAWN_APART)) {
			const written = onlyWords(each, true)
			if (written !== undefined) {
				words.set(text, written.rich.content)
			}
		}
		for (const child of each.children) {
			if (child._tag !== "Words") {
				visit(child)
			}
		}
	}
	for (const child of element.children) {
		if (child._tag !== "Words") {
			visit(child)
		}
	}
	return words
}

export interface Read {
	readonly layers: ReadonlyArray<Drawn>
	/** declarations that were not kept, as written */
	readonly left: ReadonlyArray<string>
	/** the tokens its style elements define in an @theme block, with their modes */
	readonly tokens: ReadonlyArray<Themed>
	/** the motions its style elements have keyframes of */
	readonly motions: ReadonlyArray<Moved>
}

const KEYFRAMES = /@keyframes\s+["']?([\w-]+)["']?\s*\{((?:[^{}]+\{[^{}]*\})*)[^{}]*\}/gu

/** The motions a style sheet has keyframes of, the last said of a name winning, and what no step can hold. */
const readMotions = (css: string) => {
	const left: Array<string> = []
	const motions = new Map<string, Moved>()
	const said = upToLast(css, "*/", (head) => head.replaceAll(/\/\*[\s\S]*?\*\//gu, ""))
	for (const [, name = "", body = ""] of said.matchAll(KEYFRAMES)) {
		const steps = new Map<number, MotionStep>()
		for (const [, where = "", step = ""] of body.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
			const read = readStyles(step)
			const styles = [...read.styles].filter(([prop]) => inAStep(prop))
			left.push(
				...read.left,
				...[...read.styles].flatMap(([prop, value]) =>
					inAStep(prop) ? [] : [`${prop}: ${value} in ${name}`],
				),
			)
			for (const each of where.split(",")) {
				const word = each.trim().toLowerCase()
				const at = word === "from" ? 0 : word === "to" ? 100 : Number(word.replace(/%$/u, ""))
				if (word !== "" && at >= 0 && at <= 100) {
					steps.set(at, {
						at,
						styles: { ...steps.get(at)?.styles, ...Object.fromEntries(styles) },
					})
				}
			}
		}
		if (steps.size > 0 && steps.size <= STEP_LIMIT) {
			motions.set(name, {
				name,
				steps: [...steps.values()].toSorted((one, other) => one.at - other.at),
			})
		}
	}
	return { motions: [...motions.values()], left }
}

/** Runs of spaces and line ends are one space, as a page shows them; a no-break space is kept. */
const collapse = (text: string): string => text.replaceAll(/[ \t\n\r\f]+/gu, " ")

const trimmed = (text: string): string => text.replaceAll(/^ +| +$/gu, "")

/** The tags that say how words in a line of text look, and what each says. */
const INLINE: ReadonlyMap<string, Declared> = new Map<string, Declared>([
	["span", []],
	["b", [["font-weight", "700"]]],
	["strong", [["font-weight", "700"]]],
	["i", [["font-style", "italic"]]],
	["em", [["font-style", "italic"]]],
	["u", [["text-decoration-line", "underline"]]],
	["s", [["text-decoration-line", "line-through"]]],
])
/** The elements that are one text whatever words are in them. */
const TEXT_TAG = /^(?:p|h[1-6]|blockquote|figcaption)$/u
/** A box that lays out what is in it: each thing in it is a layer of its own. */
const LAYS_OUT = /flex|grid/u

/** An element's words, and what was asked of parts of them and left out, as written. */
interface WordsRead {
	readonly rich: Rich
	readonly left: ReadonlyArray<string>
	readonly hidden: ReadonlyArray<{
		readonly child: Element
		readonly over: ReadonlyMap<string, string>
	}>
}

/**
 * The words of an element that holds only words, line breaks and what says how words look;
 * undefined when it holds more. Elements within elements are written out flat, the inner one's
 * styles over the outer's. What is a layer of its own (one with a box, or written as a layer)
 * is more than words, unless the element is said to be `text`.
 */
const onlyWords = (element: Element, text = false): WordsRead | undefined => {
	// A saved text layer writes its exact spaces and line ends between the tags.
	const literal = text && element.attrs.has("data-layer")
	const pieces: Array<Piece> = []
	const left: Array<string> = []
	const hidden: Array<WordsRead["hidden"][number]> = []
	const visit = (each: Element, over: ReadonlyMap<string, string>): boolean =>
		each.children.every((child) => {
			if (child._tag === "Words") {
				pieces.push({ text: literal ? child.text : child.text.replaceAll("\n", " "), styles: over })
				return true
			}
			if (child.tag === "br") {
				if (!child.attrs.has("hidden")) {
					pieces.push({ text: "\n", styles: over })
				}
				return true
			}
			const looks = INLINE.get(child.tag)
			if (looks === undefined) {
				return false
			}
			// Only layers can be hidden. Keep the words around them together as one text.
			if (child.attrs.has("hidden")) {
				hidden.push({ child, over })
				return true
			}
			if (!text && child.attrs.has("data-layer")) {
				return false
			}
			const read = readStyles(child.attrs.get("style") ?? "")
			const own = [...read.styles].filter(([prop]) => RUN_PROPS.has(prop))
			if (own.length < read.styles.size) {
				if (!text) {
					return false
				}
				left.push(
					...[...read.styles].flatMap(([prop, value]) =>
						RUN_PROPS.has(prop) ? [] : [`${prop}: ${value}`],
					),
				)
			}
			left.push(...read.left)
			const styles = new Map([...over, ...looks, ...own])
			// a word underlined within one struck through is both, as a page draws it
			const line = over.get("text-decoration-line")
			const its = styles.get("text-decoration-line")
			if (line !== undefined && its !== undefined && its !== "none" && !line.includes(its)) {
				styles.set("text-decoration-line", `${line} ${its}`)
			}
			return visit(child, styles)
		})
	return visit(element, new Map())
		? { rich: richOf(literal ? pieces : collapsed(pieces)), left, hidden }
		: undefined
}

/**
 * Whether an element is one text though it holds elements: it has words of its own beside them,
 * or is a tag for text, and does not lay them out itself. `<div><span>Hi</span></div>` is a box
 * with a text in it.
 */
const isText = (element: Element, styles: ReadonlyMap<string, string>): boolean =>
	element.children.every((each) => each._tag === "Words" || each.tag === "br") ||
	(!LAYS_OUT.test(styles.get("display") ?? "") &&
		(TEXT_TAG.test(element.tag) ||
			element.children.some((each) => each._tag === "Words" && each.text.trim() !== "")))

/** A tag that says how words look, or breaks a line: words with none are taken as they are. */
const MARKED = /<(?:span|b|strong|i|em|u|s|br)(?:\s[^<>]*)?\/?>/iu

/**
 * A text's words as an agent writes them: plain, or marked up to draw part of them differently.
 * What may not be drawn is named in `left`, and markup that is more than words with it.
 */
export const readWords = (written: string): Rich & Pick<WordsRead, "left"> => {
	if (!MARKED.test(written)) {
		return { content: written, left: [] }
	}
	// its own line ends are kept: here they are the writer's, not the markup's
	const nodes = read(`<p>${written.replaceAll("\n", "<br>")}</p>`, NODE_LIMIT)
	const [only, more] = typeof nodes === "string" ? [] : nodes
	const words = only?._tag === "Element" && more === undefined ? onlyWords(only, true) : undefined
	return words === undefined
		? { content: written, left: ["markup other than span, b, i, u, s and br in its text"] }
		: {
				...words.rich,
				left:
					words.hidden.length === 0 ? words.left : [...words.left, "a hidden layer in its text"],
			}
}

/** The one svg an element holds, with nothing but space beside it; none otherwise. */
const onlyDrawing = (element: Element): Element | undefined => {
	const held = element.children.filter((each) => each._tag === "Element" || each.text.trim() !== "")
	const [only] = held
	return held.length === 1 && only?._tag === "Element" && only.tag === "svg" ? only : undefined
}

/** Words that sit straight in a frame, as a text of their own; none when they are only space. */
const loose = (text: string): ReadonlyArray<Drawn> => {
	const content = trimmed(collapse(text))
	return content === ""
		? []
		: [
				{
					kind: "text",
					name: "",
					content: content.slice(0, CONTENT_LIMIT),
					styles: new Map(),
					inside: [],
				},
			]
}

/**
 * HTML as layers to add. Refused whole only when the markup cannot be read or is too much;
 * a style that is not allowed is left out and named in `left`.
 */
export const fromHtml = (
	html: string,
	mayLoad: MayLoad = loadsNothing,
	/** the most elements it is read with */
	most = NODE_LIMIT,
): Read | ReadFailure => {
	const nodes = read(html, most)
	if (typeof nodes === "string") {
		return nodes
	}
	const left: Array<string> = []
	const layer = (element: Element): ReadonlyArray<Drawn> => {
		if (
			element.tag === "br" ||
			element.tag === "hr" ||
			element.tag === "html" ||
			element.tag === "body"
		) {
			// html and body are the page around the design: what is in them is the design
			return element.tag === "html" || element.tag === "body" ? element.children.flatMap(draw) : []
		}
		const read = readStyles(element.attrs.get("style") ?? "", mayLoad)
		left.push(...read.left)
		// what the tag looks like with no style sheet, under what its own style says
		// (a layer the canvas wrote says all of its look itself)
		const type = (element.attrs.get("type") ?? "").toLowerCase()
		const control = controlFrom(element)
		if (control !== undefined && control.note !== undefined) {
			left.push(control.note)
		}
		const looks = element.attrs.has("data-kind")
			? new Map<string, string>()
			: readStyles(control === undefined ? tagLooks(element.tag) : controlLook(control.is._tag))
					.styles
		const press: ReadonlyArray<readonly [string, string]> =
			element.tag === "button"
				? [["press", element.attrs.has("disabled") ? "disabled" : "button"]]
				: []
		const styles = new Map([...looks, ...read.styles, ...press])
		const named = element.attrs.get("data-name") ?? (element.tag === "div" ? "" : element.tag)
		const name = named.slice(0, NAME_LIMIT)
		if (element.tag === "input" && (type === "hidden" || PRESSED.has(type))) {
			// one that is only told of draws nothing, and one that is pressed is a button of its words
			return type === "hidden"
				? []
				: layer({
						...element,
						tag: "button",
						children: [{ _tag: "Words", text: element.attrs.get("value") ?? "Submit" }],
					})
		}
		if (control !== undefined) {
			return [
				{
					kind: "control",
					name: (element.attrs.get("data-name") ?? element.attrs.get("aria-label") ?? "").slice(
						0,
						NAME_LIMIT,
					),
					content: controlText(control.is),
					styles,
					inside: [],
				},
			]
		}
		if (element.tag === "svg") {
			// an icon asked for by name is drawn before this reads it (Icons.ts): one still empty is none
			if (asksForIcons(element.raw)) {
				left.push(`the icon ${element.attrs.get("data-icon") ?? ""}, which there is none of`)
				return []
			}
			return element.raw.length > CONTENT_LIMIT
				? []
				: [
						{
							kind: "vector",
							name,
							content: stillMarkup(placeless(element.raw)),
							styles,
							inside: [],
						},
					]
		}
		// a drawing as the canvas writes one: its look on a div, its markup the svg in it
		const drawing = element.attrs.get("data-kind") === "vector" ? onlyDrawing(element) : undefined
		if (drawing !== undefined) {
			return drawing.raw.length > CONTENT_LIMIT
				? []
				: [
						{
							kind: "vector",
							name,
							content: stillMarkup(placeless(drawing.raw)),
							styles,
							inside: [],
						},
					]
		}
		if (element.tag === "img") {
			for (const side of ["width", "height"]) {
				const size = element.attrs.get(side)
				if (size !== undefined && /^[0-9]+$/u.test(size) && !styles.has(side)) {
					styles.set(side, `${size}px`)
				}
			}
			return [
				{
					kind: "image",
					name: element.attrs.get("alt")?.slice(0, NAME_LIMIT) ?? name,
					// only a stored file's address is kept: the board says whether it is this design's
					content: isStoredFile(element.attrs.get("src") ?? "")
						? (element.attrs.get("src") ?? "")
						: "",
					styles,
					inside: [],
				},
			]
		}
		const kind = element.attrs.get("data-kind")
		if (kind === "shader") {
			const content = element.attrs.get("data-shader") ?? ""
			if (shaderIn(content) !== undefined) {
				// its still look is written from its settings each time, and is no style of its own
				styles.delete("background-image")
				// a file saved with its picture stretched it to fit: that is the saving's, not the layer's
				if (styles.get("background-size") === "100% 100%") {
					styles.delete("background-size")
				}
				return [{ kind: "shader", name, content, styles, inside: [] }]
			}
			left.push("a shader whose data-shader is not settings it takes")
		}
		const text =
			kind === "frame" || !(kind === "text" || isText(element, styles))
				? undefined
				: onlyWords(element, kind === "text")
		if (text !== undefined && text.rich.content !== "") {
			left.push(...text.left)
			const wrapped = element.tag === "button" || text.hidden.length > 0
			const wordsLook = wrapped ? new Map<string, string>() : styles
			// a line break is kept as one in the words, which are drawn on one line without this
			if (text.rich.content.includes("\n")) {
				wordsLook.set("white-space", styles.get("white-space") ?? "pre-wrap")
			}
			const textStyle = element.attrs.get("data-text-style") ?? ""
			const words = {
				kind: "text",
				...cutTo(text.rich, CONTENT_LIMIT),
				styles: wordsLook,
				inside: [],
				...(textStyle === "" ? {} : { textStyle }),
			} as const
			if (!wrapped) {
				return [{ ...words, name: (element.attrs.get("data-name") ?? "").slice(0, NAME_LIMIT) }]
			}
			const hidden = text.hidden.flatMap(({ child, over }) =>
				draw(child).map((part) => ({ ...part, styles: new Map([...over, ...part.styles]) })),
			)
			return [
				{ kind: "frame", name, content: "", styles, inside: [{ ...words, name: "" }, ...hidden] },
			]
		}
		const of = element.attrs.get("data-instance-of") ?? ""
		const id = element.attrs.get("data-layer") ?? ""
		const slots: Array<{ slot: string; inside: Array<Drawn> }> = []
		for (const child of element.children) {
			if (child._tag !== "Element" || of === "") {
				continue
			}
			const slot = child.attrs.get("data-slot") ?? ""
			if (slot === "") {
				continue
			}
			const held = slots.find((each) => each.slot === slot)
			const drawnInto = child.children.flatMap(draw)
			if (held === undefined) {
				slots.push({ slot, inside: drawnInto })
			} else {
				held.inside = [...held.inside, ...drawnInto]
			}
		}
		// what the instance was given and what it changed is read with their schemas: an
		// attribute that is not that (foreign HTML, words in its place) names nothing
		const given = of === "" ? undefined : attribute(Given, element.attrs.get("data-props"))
		const overrides =
			of === "" ? undefined : attribute(Overrides, element.attrs.get("data-overrides"))
		return [
			{
				kind: "frame",
				name,
				content: "",
				styles,
				inside: element.children.flatMap(draw),
				...(of === ""
					? {}
					: {
							instance: {
								of,
								words: instanceWords(element, id),
								...(given !== undefined && { given }),
								...(overrides !== undefined && { overrides }),
								...(slots.length > 0 && { slots }),
							},
						}),
			},
		]
	}
	const draw = (node: Node): ReadonlyArray<Drawn> =>
		node._tag === "Words" ? loose(node.text) : marked(node, linked(node, layer(node)), mayLoad)
	const layers = nodes.flatMap(draw)
	const sheets = sheetsIn(html)
	const { tokens, skipped } = readTheme(sheets.filter((css) => css.includes("@theme")).join("\n"))
	if (skipped > 0) {
		left.push(`${skipped} of the theme's names, which no token can have`)
	}
	const moved = readMotions(sheets.join("\n"))
	return { layers, left: [...left, ...moved.left], tokens, motions: moved.motions }
}

/** The words in an element, as they are written, its own elements' too. */
const said = (element: Element): string =>
	element.children.map((each) => (each._tag === "Words" ? each.text : said(each))).join("")

const optionsIn = (element: Element): ReadonlyArray<Element> =>
	element.children.flatMap((each) =>
		each._tag === "Words" ? [] : each.tag === "option" ? [each] : optionsIn(each),
	)

/** An input that is pressed, as a button is. */
const PRESSED: ReadonlySet<string> = new Set(["submit", "button", "reset"])

/** What an input, a textarea or a select is as a control; undefined for any other element. */
const controlFrom = (
	element: Element,
): { readonly is: Control; readonly note?: string } | undefined => {
	const { tag, attrs } = element
	const words = (name: string, most = 200) => (attrs.get(name) ?? "").slice(0, most)
	const disabled = attrs.has("disabled")
	if (tag === "textarea") {
		const value = said(element).replace(/^\n/u, "").slice(0, 2000)
		return { is: { _tag: "Area", placeholder: words("placeholder"), value, disabled } }
	}
	if (tag === "select") {
		const all = optionsIn(element).map((each) => ({
			label: said(each).replaceAll(/\s+/gu, " ").trim().slice(0, 200),
			picked: each.attrs.has("selected"),
		}))
		const options = [...new Set(all.map(({ label }) => label))].slice(0, 100)
		const picked = all.find((each) => each.picked && options.includes(each.label))?.label
		return {
			is: {
				_tag: "Select",
				options: options.length === 0 ? [""] : options,
				value: picked ?? options[0] ?? "",
				disabled,
			},
		}
	}
	const type = words("type").toLowerCase()
	if (tag !== "input" || type === "hidden" || PRESSED.has(type)) {
		return undefined
	}
	const checked = attrs.has("checked")
	switch (type) {
		case "checkbox":
			return {
				is: { _tag: attrs.get("role") === "switch" ? "Switch" : "Check", checked, disabled },
			}
		case "radio":
			return { is: { _tag: "Radio", group: words("name"), checked, disabled } }
		case "range": {
			const number = (name: string, otherwise: number) => {
				const read = Number.parseFloat(attrs.get(name) ?? "")
				return Number.isFinite(read) ? read : otherwise
			}
			const min = number("min", 0)
			const most = number("max", 100)
			// as a browser does: a most that is under its least is its least, which can't be moved
			const max = most > min ? most : min + 1
			const value = Math.min(max, Math.max(min, number("value", (min + max) / 2)))
			return { is: { _tag: "Range", min, max, value, disabled } }
		}
		default: {
			const known = FIELD_TYPES.find((each) => each === type)
			return {
				is: {
					_tag: "Field",
					type: known ?? "text",
					placeholder: words("placeholder"),
					value: words("value"),
					disabled,
				},
				...(known === undefined && type !== ""
					? { note: `an input of type ${type}, which is drawn as a text field` }
					: {}),
			}
		}
	}
}

/** What is in each style element, in order. One that never ends is none, and nor is any after it. */
const sheetsIn = (html: string): ReadonlyArray<string> => {
	const sheets: Array<string> = []
	const tagEnd = nextAt(html, />/gu)
	const nextEnd = nextAt(html, /<\/style>/giu)
	let past = 0
	for (const { index } of html.matchAll(/<style\b/giu)) {
		if (index < past) {
			continue
		}
		const from = tagEnd(index) + 1
		const to = nextEnd(from)
		if (to < html.length) {
			sheets.push(html.slice(from, to))
			past = to
		}
	}
	return sheets
}

/** An element's link (data-link) kept on the one layer it became; the board says whether it goes anywhere. */
const linked = (element: Element, drawn: ReadonlyArray<Drawn>): ReadonlyArray<Drawn> => {
	const link = element.attrs.get("data-link") ?? ""
	const [only] = drawn
	return link === "" || only === undefined || drawn.length !== 1 ? drawn : [{ ...only, link }]
}

/** A prop whose options change only what a layer's own styles may say. */
const lookable = (def: PropDef, mayLoad: MayLoad): PropDef =>
	def._tag === "Choice"
		? {
				...def,
				options: def.options.map((option) => ({
					...option,
					parts: Object.fromEntries(
						Object.entries(option.parts).map(([path, { styles, ...change }]) => [
							path,
							{
								...change,
								...(styles !== undefined && {
									styles: Object.fromEntries(
										Object.entries(styles).filter(([prop, value]) =>
											checkStyle(prop, value, mayLoad),
										),
									),
								}),
							},
						]),
					),
				})),
			}
		: def

/** What an element says of the one layer it became, besides its look. */
const marked = (
	element: Element,
	drawn: ReadonlyArray<Drawn>,
	mayLoad: MayLoad,
): ReadonlyArray<Drawn> => {
	const [only] = drawn
	if (only === undefined || drawn.length !== 1) {
		return drawn
	}
	const was = element.attrs.get("data-layer") ?? ""
	const component = element.attrs.get("data-component") ?? ""
	const frame = only.kind === "frame"
	const named = frame && component !== "" && only.instance === undefined
	const defs = named
		? attribute(Defs, element.attrs.get("data-prop-defs"))?.map((def) => lookable(def, mayLoad))
		: undefined
	return [
		{
			...only,
			...(was !== "" && { was }),
			...(element.attrs.has("hidden") && { hidden: true }),
			...(frame && element.attrs.has("data-around") && { around: true }),
			// the canvas writes a component with no name here, and one copied is a frame like any other
			...(named && { component }),
			...(defs !== undefined && { defs }),
			...(frame && element.attrs.has("data-slot") && { opening: true }),
		},
	]
}

/** Whether a property is one the canvas keeps: for a caller checking a name before it asks. */
export const keeps = (prop: string): boolean => PROPERTIES.has(prop)
