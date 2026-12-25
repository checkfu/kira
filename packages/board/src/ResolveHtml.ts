/**
 * A page's style sheets worked into its elements: HTML whose every look is a `style` attribute, as
 * `fromHtml` (CanvasHtml.ts) reads it. A browser that has laid the page out does the cascade, so
 * there is no CSS engine here; what it computed is read back.
 *
 * Paint and type are what the browser computed. Sizes, margins and tracks are what the winning rule
 * says, since the computed ones are the pixels they came to and would fix every box. A value written
 * with one of the page's custom properties keeps it, and the page offers it as a token.
 *
 * This imports nothing, so it can be put in a page that is not this one.
 */

/** What the resolver is told of a design, as plain data. */
export interface ResolveGiven {
	/** the properties a layer keeps */
	readonly props: ReadonlyArray<string>
	/** those a part of a text keeps */
	readonly inWords: ReadonlyArray<string>
	/** the displays a layer may have */
	readonly displays: ReadonlyArray<string>
	/** what a token's name may start with */
	readonly prefixes: ReadonlyArray<string>
	/** the page as one frame, as wide as it was laid out; otherwise what is in it */
	readonly whole: boolean
	/** where that frame is put on a design's page; null for wherever there is room */
	readonly at: { readonly x: number; readonly y: number } | null
	readonly name: string
}

export interface Resolved {
	readonly html: string
	/** what the page draws that a design can't, each kind once, in words */
	readonly left: ReadonlyArray<string>
}

/** A rule's part in the cascade: the later of two that say the same wins, compared part by part. */
type Weight = ReadonlyArray<number>
interface Said {
	readonly style: CSSStyleDeclaration
	readonly weight: Weight
}
/** A rule as any realm's: a frame's classes are not this page's. */
interface AnyRule {
	readonly selectorText?: string
	readonly style?: CSSStyleDeclaration
	readonly media?: MediaList
	readonly conditionText?: string
	readonly containerQuery?: string
	readonly name?: string | null
	readonly nameList?: ReadonlyArray<string>
	readonly cssRules?: ArrayLike<AnyRule>
	readonly cssText: string
}

const splitAt = (text: string, mark: RegExp): ReadonlyArray<string> => {
	const parts: Array<string> = [""]
	let depth = 0
	let quote = ""
	for (const letter of text) {
		if (quote !== "") {
			quote = letter === quote ? "" : quote
		} else if (letter === '"' || letter === "'") {
			quote = letter
		} else if (letter === "(" || letter === "[") {
			depth += 1
		} else if (letter === ")" || letter === "]") {
			depth -= 1
		} else if (depth === 0 && mark.test(letter)) {
			parts.push("")
			continue
		}
		parts[parts.length - 1] += letter
	}
	return parts.flatMap((each) => (each.trim() === "" ? [] : [each.trim()]))
}
const heaviest = (weights: ReadonlyArray<Weight>): Weight =>
	weights.reduce<Weight>((one, other) => (heavier(other, one) ? other : one), [0, 0, 0])
const heavier = (one: Weight, other: Weight) => {
	const at = one.findIndex((part, nth) => part !== other[nth])
	return at !== -1 && (one[at] ?? 0) > (other[at] ?? 0)
}
/** How specific one selector is: its ids, its classes, its tags. */
const specific = (selector: string): Weight => {
	let [ids, classes, tags] = [0, 0, 0]
	let rest = selector
	// what is in brackets first, the innermost told as nothing but its weight
	const calls = /:(is|not|has|matches|where|nth-child|nth-last-child)\(/iu
	for (let found = calls.exec(rest); found !== null; found = calls.exec(rest)) {
		let depth = 1
		let end = found.index + found[0].length
		while (end < rest.length && depth > 0) {
			depth += rest[end] === "(" ? 1 : rest[end] === ")" ? -1 : 0
			end += 1
		}
		const inner = rest.slice(found.index + found[0].length, end - 1)
		const name = (found[1] ?? "").toLowerCase()
		if (name.startsWith("nth")) {
			classes += 1
		} else if (name !== "where") {
			const [a = 0, b = 0, c = 0] = heaviest(splitAt(inner, /,/u).map(specific))
			ids += a
			classes += b
			tags += c
		}
		rest = `${rest.slice(0, found.index)}${rest.slice(end)}`
	}
	rest = rest.replaceAll(/\[[^\]]*\]/gu, () => {
		classes += 1
		return ""
	})
	rest = rest.replaceAll(/::[\w-]+(?:\([^)]*\))?|:(?:before|after)\b/giu, () => {
		tags += 1
		return ""
	})
	rest = rest.replaceAll(/#(?:\\.|[\w-]|\P{ASCII})+/gu, () => {
		ids += 1
		return ""
	})
	rest = rest.replaceAll(/[.:](?:\\.|[\w-]|\P{ASCII})+(?:\([^)]*\))?/gu, () => {
		classes += 1
		return ""
	})
	tags += (rest.match(/[a-z][\w-]*/giu) ?? []).length
	return [ids, classes, tags]
}

const STATES: ReadonlyArray<readonly [RegExp, string]> = [
	[/::placeholder/u, "placeholder"],
	[/:hover/u, "hover"],
	[/:focus(?:-visible|-within)?/u, "focus"],
	[/:active/u, "pressed"],
	[/:disabled/u, "disabled"],
	[/:checked/u, "checked"],
]

const keep = <S extends Said>(into: Map<Element, Array<S>>, element: Element, one: S) => {
	const held = into.get(element)
	if (held === undefined) {
		into.set(element, [one])
	} else {
		held.push(one)
	}
}

const isStyled = (element: Element): element is Element & ElementCSSInlineStyle =>
	"style" in element
const inline = (element: Element): ReadonlyArray<Said> =>
	isStyled(element) && element.style.length > 0
		? [
				{
					style: element.style,
					weight: [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 0, 0, 0],
				},
			]
		: []

const PLAIN = /^[\w\s.,%#()\-+*/"'!]{1,200}$/u
const kindFor = (prop: string) =>
	/color$|^fill$|^stroke$/u.test(prop)
		? "color"
		: prop.endsWith("radius")
			? "radius"
			: /^(?:padding|margin)-|-gap$/u.test(prop)
				? "spacing"
				: prop === "font-family"
					? "font"
					: prop === "font-size"
						? "text"
						: prop === "font-weight"
							? "font-weight"
							: prop === "line-height"
								? "leading"
								: prop === "letter-spacing"
									? "tracking"
									: undefined

/** Whether a list of times is all of none. */
const still = (list: string) => list.split(",").every((each) => Number.parseFloat(each) === 0)

const escaped = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
const attr = (name: string, value: string | null | undefined) =>
	value === null || value === undefined || value === "" ? "" : ` ${name}="${escaped(value)}"`
const styleOf = (look: Look) =>
	attr("style", [...look].map(([prop, value]) => `${prop}: ${value}`).join("; "))

const NOT_DRAWN = new Set([
	"script",
	"style",
	"template",
	"noscript",
	"head",
	"link",
	"meta",
	"title",
	"datalist",
])
const OF_ITS_OWN = new Map([
	["iframe", "a page within the page"],
	["video", "a video"],
	["audio", "a sound"],
	["canvas", "a drawing a script made"],
	["object", "a plug-in"],
	["embed", "a plug-in"],
])
const isElement = (node: Node): node is HTMLElement => node.nodeType === 1

const clear = (tint: string) => tint === "rgba(0, 0, 0, 0)" || tint === "transparent"

const SIDES = ["top", "right", "bottom", "left"]

/** What the browser answers in the pixels it came to: read as it was written. */
const AS_WRITTEN = new Set([
	"width",
	"height",
	"min-width",
	"min-height",
	"max-width",
	"max-height",
	...SIDES,
	...SIDES.flatMap((side) => [`margin-${side}`, `padding-${side}`]),
	"row-gap",
	"column-gap",
	"flex-basis",
	"grid-template-columns",
	"grid-template-rows",
	"transform",
	"transform-origin",
])
const HANDED_DOWN = new Set([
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
	"text-indent",
	"text-shadow",
	"text-wrap",
	"white-space",
	"word-break",
	"overflow-wrap",
	"visibility",
	"color-scheme",
	"paint-order",
	"fill",
	"stroke",
	"stroke-width",
	"accent-color",
	"caret-color",
	"text-underline-offset",
	"text-decoration-skip-ink",
	"-webkit-text-stroke-width",
	"-webkit-text-stroke-color",
])
/** What a design's words are not when they say nothing: said at the top, whatever it is. */
const SAID_FIRST = new Set(["color", "font-size", "line-height"])
const UNSET = new Set(["", "auto", "initial", "unset", "inherit", "revert", "revert-layer"])
const DRAWN = new Set(["svg", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon"])

type Look = Map<string, string>

const CALL = /var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\((?:[^()]|\([^()]*\))*\))*))?\)/gu

/** A side's own part of a shorthand written with custom properties, where it is one for four sides. */
const sideOf = (style: CSSStyleDeclaration, prop: string): string => {
	const [, whole = "", side = ""] =
		/^(?:(padding|margin)-)?(top|right|bottom|left)$/u.exec(prop) ?? []
	const [a = "", b = a, c = a, d = b] = splitAt(
		side === "" ? "" : style.getPropertyValue(whole || "inset"),
		/\s/u,
	)
	return side === "top" ? a : side === "right" ? b : side === "bottom" ? c : d
}

/** A size, a space or a place said by the way words run, as the side it is for these words. */
const physical = (prop: string, look: CSSStyleDeclaration): string => {
	if (look.writingMode !== "horizontal-tb") {
		return prop
	}
	const [, most = "", size] = /^(min-|max-)?(inline|block)-size$/u.exec(prop) ?? []
	if (size !== undefined) {
		return `${most}${size === "inline" ? "width" : "height"}`
	}
	const [, what, axis, end] =
		/^(margin|padding|inset)-(inline|block)-(start|end)$/u.exec(prop) ?? []
	if (what === undefined) {
		return prop
	}
	const side =
		axis === "block"
			? end === "start"
				? "top"
				: "bottom"
			: (end === "start") === (look.direction === "ltr")
				? "left"
				: "right"
	return what === "inset" ? side : `${what}-${side}`
}

/** Leaves out what draws nothing: a line with no width, how a thing moves that doesn't. */
const tidied = (kept: Look, look: CSSStyleDeclaration) => {
	for (const side of [...SIDES.map((each) => `border-${each}`), "outline"]) {
		const none =
			look.getPropertyValue(`${side}-style`) === "none" ||
			look.getPropertyValue(`${side}-width`) === "0px"
		for (const part of ["width", "style", "color"]) {
			if (none) {
				kept.delete(`${side}-${part}`)
			} else {
				kept.set(
					`${side}-${part}`,
					kept.get(`${side}-${part}`) ?? look.getPropertyValue(`${side}-${part}`),
				)
			}
		}
	}
	if (look.getPropertyValue("outline-style") === "none") {
		kept.delete("outline-offset")
	}
	for (const moving of ["transition", "animation"]) {
		if (still(look.getPropertyValue(`${moving}-duration`))) {
			for (const prop of [...kept.keys()].filter((each) => each.startsWith(`${moving}-`))) {
				kept.delete(prop)
			}
		}
	}
	if (look.getPropertyValue("text-decoration-line") === "none") {
		for (const prop of [...kept.keys()].filter((each) => each.startsWith("text-decoration-"))) {
			kept.delete(prop)
		}
	}
	if (look.getPropertyValue("background-image") === "none") {
		for (const part of ["size", "position", "repeat", "origin"]) {
			kept.delete(`background-${part}`)
		}
	}
	if (Number.parseFloat(look.getPropertyValue("-webkit-text-stroke-width")) === 0) {
		kept.delete("-webkit-text-stroke-color")
	}
	if (look.getPropertyValue("caret-color") === look.color) {
		kept.delete("caret-color")
	}
	if (!kept.has("transform") && !kept.has("rotate") && !kept.has("scale")) {
		kept.delete("transform-origin")
	}
}

/** So far across a box is so far across the drawing in it too. */
const back = (at: string) => (at.endsWith("%") ? `${-Number.parseFloat(at)}%` : "0px")

/** An address that is a drawing's, by its kind or its name. */
const DRAWING_AT = /^data:image\/svg|^[^?#]*\.svg(?:[?#]|$)/iu
const LENGTH = /^-?[\d.]+(?:px|%)$/u
/**
 * A background that is one drawing, as the place it is drawn at: a design's background is a file,
 * and a drawing is none, so it is a layer behind what is in the box. Undefined for one that is cut
 * to fill the box, or placed by a sum.
 */
const drawingBehind = (look: CSSStyleDeclaration) => {
	const src = /^url\("((?:[^"\\]|\\.)*)"\)$/u
		.exec(look.backgroundImage)?.[1]
		?.replaceAll(/\\(.)/gu, "$1")
	const size = look.backgroundSize === "contain" ? "100% 100%" : look.backgroundSize
	const [width = "", height = "auto"] = size.split(" ")
	const [left = "", top = "", ...more] = look.backgroundPosition.split(" ")
	if (
		src === undefined ||
		!DRAWING_AT.test(src) ||
		![width, height].every((each) => each === "auto" || LENGTH.test(each)) ||
		![left, top].every((each) => LENGTH.test(each)) ||
		more.length > 0
	) {
		return undefined
	}
	const place: Look = new Map([
		["position", "absolute"],
		["left", left],
		["top", top],
		["translate", `${back(left)} ${back(top)}`],
	])
	for (const [side, says] of [
		["width", width],
		["height", height],
	] as const) {
		if (says !== "auto") {
			place.set(side, says)
		}
	}
	// in an attribute that is read again: nothing in it may end the tag
	const plain = src.replaceAll(/["'<>]/gu, (each) => `%${each.charCodeAt(0).toString(16)}`)
	return {
		src: plain,
		place,
		repeats: look.backgroundRepeat !== "no-repeat" && size !== "100% 100%",
	}
}

/** An attribute that says a size, as a style would. */
const sizedBy = (element: Element, look: Look) => {
	for (const side of ["width", "height"]) {
		const size = element.getAttribute(side) ?? ""
		if (!look.has(side) && /^\d+(?:\.\d+)?(?:px|%)?$/u.test(size)) {
			look.set(side, /\d$/u.test(size) ? `${size}px` : size)
		}
	}
}

export const resolveHtml = (page: Document, given: ResolveGiven): Resolved => {
	const view = page.defaultView
	if (view === null) {
		return { html: "", left: [] }
	}
	const left = new Set<string>()

	// ---- The rules ------------------------------------------------------------------------------

	const said = new Map<Element, Array<Said>>()
	const saidIn = new Map<Element, Array<Said & { readonly state: string }>>()
	const keyframes = new Map<string, string>()
	/** the cascade layers, in the order they were first named */
	const layers: Array<string> = []
	const layerAt = (name: string) => {
		const at = layers.indexOf(name)
		return at === -1 ? layers.push(name) - 1 : at
	}
	const found = (selector: string): ReadonlyArray<Element> => {
		try {
			return [...page.querySelectorAll(selector)]
		} catch {
			return []
		}
	}
	let order = 0
	const styled = (selectorText: string, style: CSSStyleDeclaration, layer: number) => {
		order += 1
		for (const selector of splitAt(selectorText, /,/u)) {
			const weight = [layer, ...specific(selector), order]
			for (const element of found(selector)) {
				keep(said, element, { style, weight })
			}
			// a look in one state is a layer's own when the state is the element's, not one around it
			const last = splitAt(selector, /[\s>+~]/u).at(-1) ?? ""
			const states = STATES.filter(([mark]) => mark.test(last))
			const [state] = states
			if (state === undefined || states.length > 1) {
				continue
			}
			const from = selector.lastIndexOf(last)
			const plain = last.replace(state[0], "")
			for (const element of found(`${selector.slice(0, from)}${plain === "" ? "*" : plain}`)) {
				keep(saidIn, element, { style, weight, state: state[1] })
			}
		}
	}
	/** Whether what a group of rules asks of the page holds; undefined when it can't be told. */
	const holds = (rule: AnyRule): boolean =>
		rule.media !== undefined && rule.media !== null
			? view.matchMedia(rule.media.mediaText).matches
			: rule.containerQuery === undefined &&
				(rule.conditionText === undefined || CSS.supports(rule.conditionText))
	const walk = (rules: ArrayLike<AnyRule>, layer: string, around: string) => {
		for (const rule of Array.from(rules)) {
			if (rule.nameList !== undefined) {
				rule.nameList.forEach((name) => layerAt(`${layer}${name}.`))
				continue
			}
			if (rule.cssText.startsWith("@keyframes") && typeof rule.name === "string") {
				keyframes.set(rule.name, rule.cssText)
				continue
			}
			if (rule.selectorText !== undefined && rule.style !== undefined) {
				const own =
					around === ""
						? rule.selectorText
						: rule.selectorText.includes("&")
							? rule.selectorText.replaceAll("&", `:is(${around})`)
							: splitAt(rule.selectorText, /,/u)
									.map((each) => `:is(${around}) ${each}`)
									.join(", ")
				styled(own, rule.style, layer === "" ? Number.MAX_SAFE_INTEGER : layerAt(layer))
				walk(rule.cssRules ?? [], layer, own)
				continue
			}
			// declarations beside nested rules are a rule of their own, of the selector around them
			if (rule.style !== undefined && rule.cssRules === undefined && around !== "") {
				if (!rule.cssText.startsWith("@")) {
					styled(around, rule.style, layer === "" ? Number.MAX_SAFE_INTEGER : layerAt(layer))
				}
				continue
			}
			if (rule.cssRules === undefined) {
				continue
			}
			if (rule.cssText.startsWith("@layer")) {
				const named = `${layer}${rule.name || `#${order}`}.`
				layerAt(named)
				walk(rule.cssRules, named, around)
			} else if (holds(rule)) {
				walk(rule.cssRules, layer, around)
			}
		}
	}
	for (const sheet of Array.from(page.styleSheets)) {
		if (sheet.media.mediaText === "" || view.matchMedia(sheet.media.mediaText).matches) {
			try {
				walk(sheet.cssRules, "", "")
			} catch {
				// a sheet of another site's isn't told
			}
		}
	}

	// ---- What wins ------------------------------------------------------------------------------

	interface Won {
		readonly value: string
		/** what was written, for one said by a shorthand with a custom property in it */
		readonly written: string
	}
	/** What each longhand is declared as on an element, of the rule that wins. */
	const wonBy = (
		rules: ReadonlyArray<Said>,
		look: CSSStyleDeclaration,
	): ReadonlyMap<string, Won> => {
		const won = new Map<string, Won & { readonly important: boolean }>()
		const sorted = rules.toSorted((one, other) => (heavier(one.weight, other.weight) ? 1 : -1))
		for (const { style } of sorted) {
			for (const name of Array.from(style)) {
				const prop = physical(name, look)
				const important = style.getPropertyPriority(name) === "important"
				if (won.get(prop)?.important === true && !important) {
					continue
				}
				const value = style.getPropertyValue(name).trim() || sideOf(style, prop)
				won.set(prop, { value, written: value === "" ? style.cssText : value, important })
			}
		}
		return won
	}
	const declared = (element: Element) =>
		wonBy([...(said.get(element) ?? []), ...inline(element)], view.getComputedStyle(element))

	// ---- Tokens ---------------------------------------------------------------------------------

	const root = page.documentElement
	const rootLook = view.getComputedStyle(root)
	const rootSays = new Set([...declared(root).keys()].filter((prop) => prop.startsWith("--")))
	const rem = Number.parseFloat(rootLook.fontSize) || 16
	/** the page's custom properties in use, by the name they had, and the token each is */
	const tokens = new Map<string, { readonly name: string; readonly value: string }>()
	/** The token a custom property is, for a value of `prop`; undefined for one that can't be a token. */
	const tokenOf = (written: string, prop: string): string | undefined => {
		const had = tokens.get(written)
		if (had !== undefined) {
			return had.name
		}
		const value = rootLook.getPropertyValue(written).trim()
		if (!rootSays.has(written) || !PLAIN.test(value) || /url\(|\benv\(/iu.test(value)) {
			return undefined
		}
		const base = written
			.slice(2)
			.replaceAll(/([a-z0-9])([A-Z])/gu, "$1-$2")
			.toLowerCase()
			.replaceAll(/[^a-z0-9]+/gu, "-")
			.replaceAll(/^-+|-+$/gu, "")
		const kind = kindFor(prop)
		const known = given.prefixes.some((prefix) => base.startsWith(`${prefix}-`))
		const stem = (known || kind === undefined ? base : `${kind}-${base}`).slice(0, 36)
		if (!/^[a-z]/u.test(stem)) {
			return undefined
		}
		const taken = new Set([...tokens.values()].map((each) => each.name))
		let name = stem
		for (let nth = 2; taken.has(name); nth += 1) {
			name = `${stem}-${nth}`
		}
		tokens.set(written, { name, value: inPixels(value) })
		return name
	}
	/** Lengths told by the page around it, as pixels: a design's page is another size. */
	const inPixels = (value: string): string =>
		value.replaceAll(
			/(?<![\w#.-])(-?(?:\d+\.?\d*|\.\d+))(rem|[sld]?vw|[sld]?vh|vmin|vmax)\b/giu,
			(_whole, number: string, unit: string) => {
				const one = unit.toLowerCase()
				const { innerWidth: width, innerHeight: height } = view
				const of = one.endsWith("rem")
					? rem
					: (one.endsWith("vw")
							? width
							: one.endsWith("vh")
								? height
								: one === "vmin"
									? Math.min(width, height)
									: Math.max(width, height)) / 100
				return `${Math.round(Number(number) * of * 1000) / 1000}px`
			},
		)
	/** A value with each custom property as its token, or as what it comes to on this element. */
	const written = (value: string, prop: string, look: CSSStyleDeclaration): string => {
		let now = value
		for (let turn = 0; turn < 8 && now.includes("var("); turn += 1) {
			const next = now.replaceAll(CALL, (_whole, name: string, otherwise: string = "") => {
				const own = look.getPropertyValue(name).trim()
				if (own === "") {
					return otherwise.trim()
				}
				const token =
					own === rootLook.getPropertyValue(name).trim() ? tokenOf(name, prop) : undefined
				return token === undefined ? own : `token(${token})`
			})
			if (next === now) {
				break
			}
			now = next
		}
		return inPixels(now).replaceAll("token(", "var(--")
	}

	// a place to try a value: an element that takes nothing from the page around it
	const tried = page.createElement("div")
	tried.style.setProperty("all", "initial")
	page.body.append(tried)
	const triedLook = view.getComputedStyle(tried)
	const comesTo = (prop: string, value: string): string => {
		tried.style.setProperty(prop, value)
		const come = triedLook.getPropertyValue(prop)
		tried.style.removeProperty(prop)
		tried.style.setProperty("all", "initial")
		return come
	}
	const START = new Map(
		given.props.map((prop) => [prop, triedLook.getPropertyValue(prop)] as const),
	)
	/** The one custom property in what was written that gives `prop` the value it came to. */
	const tokenFor = (
		prop: string,
		won: Won | undefined,
		come: string,
		look: CSSStyleDeclaration,
	) => {
		if (won === undefined || !won.written.includes("var(")) {
			return undefined
		}
		if (won.value.includes("var(")) {
			const value = written(won.value, prop, look)
			return value.includes("var(--") ? value : undefined
		}
		for (const [whole, name = ""] of won.written.matchAll(CALL)) {
			const own = look.getPropertyValue(name).trim()
			if (own !== "" && comesTo(prop, own) === come) {
				const value = written(whole, prop, look)
				return value.includes("var(--") ? value : undefined
			}
		}
		return undefined
	}

	// ---- An element's look ----------------------------------------------------------------------

	const lookOf = (element: Element, above: CSSStyleDeclaration | undefined): Look => {
		const look = view.getComputedStyle(element)
		const won = declared(element)
		const kept: Look = new Map()
		const drawing = DRAWN.has(element.tagName.toLowerCase())
		for (const prop of given.props) {
			if (prop === "display" || prop === "position" || prop === "mode" || prop === "press") {
				continue
			}
			const come = look.getPropertyValue(prop)
			if (AS_WRITTEN.has(prop)) {
				const says = won.get(prop)
				const value =
					says === undefined
						? undefined
						: UNSET.has(says.value) && !says.written.includes("var(")
							? says.value === "auto" && prop.startsWith("margin-")
								? "auto"
								: undefined
							: // a design has no edge of a phone to keep clear of
								/\benv\(/iu.test(says.value)
								? come
								: says.value === ""
									? (tokenFor(prop, says, come, look) ?? come)
									: written(says.value, prop, look)
				if (value !== undefined) {
					if (value !== START.get(prop)) {
						kept.set(prop, value)
					}
				} else if (
					says === undefined &&
					/^(?:margin|padding)-/u.test(prop) &&
					come !== "0px" &&
					come !== ""
				) {
					// what the browser's own sheet gives the tag
					kept.set(prop, come)
				}
				continue
			}
			if (come === "" || (!drawing && /^(?:fill|stroke)/u.test(prop))) {
				continue
			}
			const same = HANDED_DOWN.has(prop)
				? above === undefined
					? !SAID_FIRST.has(prop) && come === START.get(prop)
					: come === above.getPropertyValue(prop)
				: come === START.get(prop)
			// a picture that wasn't given with the page has no address
			if (prop === "background-image" && come.includes('url("about:')) {
				left.add("a picture that isn't beside the page")
				continue
			}
			if (!same) {
				kept.set(prop, tokenFor(prop, won.get(prop), come, look) ?? come)
			}
		}
		if (look.getPropertyValue("mask-image").includes("url(")) {
			left.add("the shape a mask cuts, so an icon made with one is a plain box")
		}
		tidied(kept, look)
		return kept
	}
	/** An element's looks in its states, each a declaration named by its state. */
	const statesOf = (element: Element): Look => {
		const look = view.getComputedStyle(element)
		const kept: Look = new Map()
		const all = saidIn.get(element) ?? []
		for (const state of new Set(all.map((each) => each.state))) {
			for (const [prop, says] of wonBy(
				all.filter((each) => each.state === state),
				look,
			)) {
				if (!given.props.includes(prop) || prop === "position" || prop === "display") {
					continue
				}
				const value =
					says.value !== "" ? written(says.value, prop, look) : wholeFor(prop, says.written, look)
				// one no different from how it always is says nothing
				if (
					value !== undefined &&
					!/^(?:inherit|unset|revert|revert-layer)$/u.test(value) &&
					comesTo(prop, says.value === "" ? value : says.value) !== look.getPropertyValue(prop)
				) {
					kept.set(`${state}:${prop}`, value === "initial" ? (START.get(prop) ?? value) : value)
				}
			}
		}
		return kept
	}
	/** A longhand of a shorthand written with custom properties: its token, or what it comes to. */
	const wholeFor = (prop: string, text: string, look: CSSStyleDeclaration): string | undefined => {
		const plain = text.replaceAll(CALL, (_whole, name: string, otherwise: string = "") => {
			const own = look.getPropertyValue(name).trim()
			return own === "" ? otherwise : own
		})
		const other = page.createElement("div")
		other.style.cssText = plain
		const come = other.style.getPropertyValue(prop)
		if (come === "") {
			return undefined
		}
		return tokenFor(prop, { value: "", written: text }, comesTo(prop, come), look) ?? come
	}

	// ---- Out ------------------------------------------------------------------------------------

	const nameOf = (element: Element) =>
		(element === page.body ? given.name : "") ||
		(element.getAttribute("data-name") ?? element.getAttribute("aria-label") ?? "").trim() ||
		// a class says what a box is when it is a word, not a utility
		([...element.classList].find((each) => /^[a-z][a-z]{2,}(?:[-_]{1,2}[a-z]+)*$/iu.test(each)) ??
			(element.id !== "" && /^[a-z][\w-]*$/iu.test(element.id)
				? element.id
				: element.tagName.toLowerCase() === "div"
					? ""
					: element.tagName.toLowerCase()))
	const isDrawn = (element: Element) =>
		element !== tried &&
		!NOT_DRAWN.has(element.tagName.toLowerCase()) &&
		view.getComputedStyle(element).display !== "none"
	/** Whether an element is only part of a line of words, with nothing in it that is more. */
	const inLine = (element: Element): boolean => {
		const tag = element.tagName.toLowerCase()
		return (
			tag === "br" ||
			tag === "wbr" ||
			(view.getComputedStyle(element).display === "inline" &&
				!["svg", "img", "input", "textarea", "select", "button", "picture"].includes(tag) &&
				!OF_ITS_OWN.has(tag) &&
				[...element.children].every((each) => !isDrawn(each) || inLine(each)))
		)
	}
	const wordsIn = (element: Element, above: CSSStyleDeclaration): string =>
		[...element.childNodes]
			.map((node): string => {
				if (node.nodeType === 3) {
					return escaped(node.textContent ?? "")
				}
				if (!isElement(node) || !isDrawn(node)) {
					return ""
				}
				if (node.tagName.toLowerCase() === "br") {
					return "<br>"
				}
				const look = lookOf(node, above)
				const own: Look = new Map([...look].filter(([prop]) => given.inWords.includes(prop)))
				if (
					look.has("background-color") ||
					[...look.keys()].some((prop) => /^border-/u.test(prop))
				) {
					left.add("a box around words in a line")
				}
				const inner = wordsIn(node, view.getComputedStyle(node))
				return own.size === 0 ? inner : `<span${styleOf(own)}>${inner}</span>`
			})
			.join("")
	/** How far apart a space in the source keeps two things on a line. */
	const spaceIn = (node: ChildNode): number => {
		const range = page.createRange()
		range.selectNodeContents(node)
		return Math.round(range.getBoundingClientRect().width * 100) / 100
	}
	const pictured = (element: Element): string => {
		const drawing = element.cloneNode(true)
		if (!isElement(drawing)) {
			return ""
		}
		const from = [element, ...element.querySelectorAll("*")]
		for (const [at, each] of [drawing, ...drawing.querySelectorAll("*")].entries()) {
			const source = from[at]
			if (source === undefined) {
				continue
			}
			if (at > 0) {
				const look = view.getComputedStyle(source)
				const won = declared(source)
				for (const prop of [
					"fill",
					"stroke",
					"stroke-width",
					"stroke-linecap",
					"stroke-linejoin",
					"stroke-dasharray",
					"fill-rule",
					"opacity",
				]) {
					if (won.has(prop)) {
						each.setAttribute(prop, look.getPropertyValue(prop))
					}
				}
			}
			each.removeAttribute("class")
			each.removeAttribute("style")
		}
		for (const use of drawing.querySelectorAll("use")) {
			const named = use.getAttribute("href") ?? use.getAttribute("xlink:href") ?? ""
			const shown = named.startsWith("#") ? page.getElementById(named.slice(1)) : null
			if (shown === null) {
				left.add("a drawing kept in another file")
				use.remove()
				continue
			}
			const group = page.createElementNS("http://www.w3.org/2000/svg", "g")
			for (const { name, value } of [...use.attributes, ...shown.attributes]) {
				if (!["href", "xlink:href", "id", "viewBox", "class", "width", "height"].includes(name)) {
					group.setAttribute(name, value)
				}
			}
			if (shown.tagName.toLowerCase() === "symbol") {
				group.append(...[...shown.childNodes].map((each) => each.cloneNode(true)))
			} else {
				group.append(shown.cloneNode(true))
			}
			const box = shown.getAttribute("viewBox")
			if (box !== null && !drawing.hasAttribute("viewBox")) {
				drawing.setAttribute("viewBox", box)
			}
			use.replaceWith(group)
		}
		return drawing.innerHTML === "" ? "" : drawing.outerHTML
	}
	const drawn = (element: Element, above: CSSStyleDeclaration | undefined, extra: Look): string => {
		const tag = element.tagName.toLowerCase()
		if (!isDrawn(element)) {
			return ""
		}
		const computed = view.getComputedStyle(element)
		const look = lookOf(element, above)
		const box = element.getBoundingClientRect()
		const name = attr("data-name", nameOf(element))
		const display = computed.display
		const strange = !given.displays.includes(display)
		const place = computed.position
		if (place === "absolute" || place === "relative") {
			look.set("position", place)
		} else if (place === "fixed" || place === "sticky") {
			look.set("position", place === "fixed" ? "absolute" : "relative")
			left.add("what stays in place as the page scrolls")
		} else {
			SIDES.forEach((side) => look.delete(side))
		}
		if (computed.float !== "none") {
			left.add("words that flow around a box")
		}
		if (strange) {
			// a table and what is like one: its rows side by side, each cell as wide as it came to be
			if (display === "table-row") {
				look.set("display", "flex")
			} else if (display === "table-cell") {
				look.set("width", `${Math.round(box.width * 100) / 100}px`)
				look.set("flex-shrink", "0")
			} else if (display === "table" || display === "inline-table") {
				look.set("width", `${Math.round(box.width * 100) / 100}px`)
			}
			if (display === "list-item" && computed.listStyleType !== "none") {
				left.add("the marks before a list's items")
			}
		} else if (display !== "block") {
			look.set("display", display)
		}
		const sized =
			look.has("width") || look.has("height") || look.has("min-height") || look.has("max-width")
		if (computed.boxSizing === "content-box" && sized && !strange) {
			look.set("box-sizing", "content-box")
		} else {
			look.delete("box-sizing")
		}
		for (const [prop, value] of statesOf(element)) {
			look.set(prop, value)
		}
		for (const [prop, value] of extra) {
			look.set(prop, value)
		}
		for (const pseudo of ["::before", "::after"]) {
			const content = view.getComputedStyle(element, pseudo).content
			if (content !== "none" && content !== "normal" && content !== '""' && content !== "") {
				left.add("words and marks a style sheet adds before or after")
			}
		}
		if (tag === "svg") {
			sizedBy(element, look)
			const drawing = pictured(element)
			return drawing === "" ? "" : `<div data-kind="vector"${name}${styleOf(look)}>${drawing}</div>`
		}
		if (tag === "img") {
			sizedBy(element, look)
			const src = element.getAttribute("src") ?? ""
			// a drawing has no size of its own once it is a layer: it is as wide as it stood
			if (/^data:image\/svg/iu.test(src) && box.width > 0 && !look.has("width")) {
				look.set("width", `${Math.round(box.width)}px`)
			}
			if (src === "") {
				left.add("a picture that isn't beside the page")
			}
			return `<img data-kind="image"${attr("alt", element.getAttribute("alt"))}${attr("src", src)}${name}${styleOf(look)}>`
		}
		const own = OF_ITS_OWN.get(tag)
		if (own !== undefined) {
			left.add(own)
			look.set("width", `${Math.round(box.width)}px`)
			look.set("height", `${Math.round(box.height)}px`)
			return `<div data-kind="frame"${attr("data-name", tag)}${styleOf(look)}></div>`
		}
		if (tag === "input" || tag === "textarea" || tag === "select") {
			// its whole look said: what is left out is the look a design's own control starts with
			for (const side of ["width", "height"]) {
				if (!look.has(side)) {
					look.set(side, `${Math.round(box[side === "width" ? "width" : "height"])}px`)
					look.delete("box-sizing")
				}
			}
			const attrs = [
				"type",
				"placeholder",
				"value",
				"name",
				"min",
				"max",
				"role",
				"aria-label",
				"data-name",
			]
				.map((each) => attr(each, element.getAttribute(each)))
				.join("")
			const flags = ["checked", "disabled"]
				.map((each) => (element.hasAttribute(each) ? ` ${each}=""` : ""))
				.join("")
			const inside =
				tag === "textarea"
					? escaped(element.textContent ?? "")
					: tag === "select"
						? [...element.querySelectorAll("option")]
								.map(
									(each) =>
										`<option${each.hasAttribute("selected") ? ' selected=""' : ""}>${escaped(each.textContent ?? "")}</option>`,
								)
								.join("")
						: ""
			return `<${tag} data-kind="control"${attrs}${flags}${styleOf(look)}>${tag === "input" ? "" : `${inside}</${tag}>`}`
		}
		const behind = strange || display === "inline" ? undefined : drawingBehind(computed)
		// a box that starts to place what is in it would move what another box places
		const placed =
			behind !== undefined &&
			(place !== "static" ||
				[...element.querySelectorAll("*")].every(
					(each) => view.getComputedStyle(each).position !== "absolute",
				))
		let backing = ""
		if (behind !== undefined && placed) {
			for (const part of ["image", "size", "position", "repeat", "origin"]) {
				look.delete(`background-${part}`)
			}
			if (!look.has("position")) {
				look.set("position", "relative")
			}
			look.set("isolation", "isolate")
			if (behind.repeats) {
				left.add("a drawing repeated behind a box, which is there once")
			}
			// no more of it shows than the box has room for: it may be one part of a sheet of them
			const cut = new Map([
				["position", "absolute"],
				...SIDES.map((side) => [side, "0px"] as const),
				["overflow", "hidden"],
				["z-index", "-1"],
			])
			backing = `<div data-kind="frame" data-name="Background"${styleOf(cut)}><img data-kind="image"${attr("src", behind.src)}${styleOf(behind.place)}></div>`
		}
		const laysOut = /flex|grid/u.test(display)
		const nodes = [...element.childNodes].filter((each) =>
			isElement(each) ? isDrawn(each) : each.nodeType === 3 && (each.textContent ?? "") !== "",
		)
		const hasWords = nodes.some((each) => (each.textContent ?? "").trim() !== "")
		const kindTag = tag === "button" ? "button" : "div"
		const disabled = tag === "button" && element.hasAttribute("disabled") ? ' disabled=""' : ""
		if (
			hasWords &&
			backing === "" &&
			!laysOut &&
			tag !== "button" &&
			nodes.every((each) => !isElement(each) || inLine(each))
		) {
			if (display === "inline") {
				// in a line of its own making: a box about it is as it was
				look.set("display", "inline")
			}
			return `<p data-kind="text"${attr("data-name", element.getAttribute("data-name"))}${styleOf(look)}>${wordsIn(element, computed)}</p>`
		}
		return `<${kindTag} data-kind="frame"${name}${disabled}${styleOf(look)}>${backing}${inside(element, computed, nodes, laysOut)}</${kindTag}>`
	}
	/** What is in a box, in order: runs of words a text of their own, the rest as they are. */
	const inside = (
		element: Element,
		computed: CSSStyleDeclaration,
		nodes: ReadonlyArray<ChildNode>,
		laysOut: boolean,
	): string => {
		const lined = nodes.some((each) =>
			isElement(each)
				? view.getComputedStyle(each).display.startsWith("inline")
				: (each.textContent ?? "").trim() !== "",
		)
		let html = ""
		let words = ""
		let space = 0
		const putWords = () => {
			if (words.trim() === "") {
				words = ""
				return
			}
			const look: Look = new Map(
				!laysOut && lined && nodes.some(isElement) ? [["display", "inline"]] : [],
			)
			if (space > 0 && look.has("display")) {
				look.set("margin-left", `${space}px`)
			}
			space = 0
			html += `<p data-kind="text"${styleOf(look)}>${words.trim()}</p>`
			words = ""
		}
		for (const node of nodes) {
			if (!isElement(node)) {
				const text = node.textContent ?? ""
				if (text.trim() === "") {
					if (words === "") {
						space = laysOut ? 0 : spaceIn(node)
					} else {
						words += " "
					}
				} else {
					// a space before the words is one the box before them no longer has after it
					if (words === "" && html !== "" && !laysOut && /^\s/u.test(text)) {
						space = Number.parseFloat(computed.fontSize) / 4
					}
					words += escaped(text)
				}
				continue
			}
			// words and what is only said of them run on as one text, unless the box lays each out
			if (!laysOut && inLine(node) && words !== "") {
				const look = lookOf(node, computed)
				const own: Look = new Map([...look].filter(([prop]) => given.inWords.includes(prop)))
				words += `<span${styleOf(own)}>${wordsIn(node, view.getComputedStyle(node))}</span>`
				continue
			}
			const spaced = /\s$/u.test(words)
			putWords()
			const inARow = view.getComputedStyle(node).display.startsWith("inline")
			const gap =
				spaced && space === 0 && inARow && !laysOut
					? Number.parseFloat(computed.fontSize) / 4
					: space
			const extra: Look = new Map()
			if (gap > 0 && inARow && !laysOut) {
				const own = Number.parseFloat(view.getComputedStyle(node).marginLeft) || 0
				extra.set("margin-left", `${own + gap}px`)
			}
			space = 0
			html += drawn(node, computed, extra)
		}
		putWords()
		return html
	}

	// ---- The page -------------------------------------------------------------------------------

	const { body } = page
	const bodyLook = view.getComputedStyle(body)
	const tops = [...body.childNodes].filter((each) =>
		isElement(each) ? isDrawn(each) : (each.textContent ?? "").trim() !== "",
	)
	const [only] = tops
	let html = ""
	if (!given.whole && tops.length === 1 && only !== undefined && isElement(only)) {
		html = drawn(only, undefined, new Map())
	} else {
		// the page is a frame as wide as it was laid out, its margin room inside it
		const extra: Look = new Map([
			["position", "relative"],
			["box-sizing", "border-box"],
			...(given.whole && given.at !== null
				? [
						["left", `${Math.round(given.at.x)}px`] as const,
						["top", `${Math.round(given.at.y)}px`] as const,
					]
				: []),
			// what the page's own width is held to is in its margins, and so in the room inside the frame
			...(given.whole
				? [
						["width", `${view.innerWidth}px`] as const,
						...(bodyLook.maxWidth === "none" ? [] : [["max-width", "none"] as const]),
						...(/^(?:auto|0px)$/u.test(bodyLook.minWidth) ? [] : [["min-width", "0px"] as const]),
					]
				: []),
			...SIDES.map(
				(side) =>
					[
						`padding-${side}`,
						`${(Number.parseFloat(bodyLook.getPropertyValue(`margin-${side}`)) || 0) + (Number.parseFloat(bodyLook.getPropertyValue(`padding-${side}`)) || 0)}px`,
					] as const,
			),
			...SIDES.map((side) => [`margin-${side}`, "0px"] as const),
			...(given.whole && clear(bodyLook.backgroundColor)
				? [
						[
							"background-color",
							clear(rootLook.backgroundColor) ? "#ffffff" : rootLook.backgroundColor,
						] as const,
					]
				: []),
		])
		html = drawn(body, undefined, extra)
	}
	tried.remove()
	const theme =
		tokens.size === 0
			? ""
			: `@theme {\n${[...tokens.values()].map(({ name, value }) => `  --${name}: ${value};`).join("\n")}\n}\n`
	const played = [...keyframes].flatMap(([name, text]) => (html.includes(name) ? [text] : []))
	const sheet = `${theme}${played.join("\n")}`
	return {
		html: `${sheet === "" ? "" : `<style>\n${sheet}\n</style>`}${html}`,
		left: [...left],
	}
}
