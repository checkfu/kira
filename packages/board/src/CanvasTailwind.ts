import { alone, within } from "./Alone.ts"
import { motionRules } from "./CanvasHtml.ts"
import { motionsIn } from "./Motion.ts"
import { layersIn, ownMode, tokensFor } from "./Canvas.ts"
import { bareOf, controlIn } from "./Control.ts"
import { drawnOf } from "./Instances.ts"
import { layerJsx, styleOf } from "./CanvasReact.ts"
import type { Canvas, Layer } from "./Canvas.ts"
import { buttonsIn, changedIn, plain, STATES } from "./States.ts"
import type { State } from "./States.ts"
import { TOKEN_KINDS } from "./TokenKinds.ts"

/**
 * A layer as a React component dressed in Tailwind v4 classes: the same elements the React
 * writer writes, each style as the utility that says it. A value on Tailwind's own scale takes
 * its name (`p-4`), any other is written as it is (`w-[390px]`), and a property with no utility
 * is an arbitrary one (`[transform:skewX(4deg)]`). Only a value no class can hold stays a style.
 *
 * A token named as Tailwind names its theme (`--color-brand`) is used by its short name
 * (`bg-brand`), and the component says above itself what to add to the theme. Any other token
 * is a variable on the outermost element, used as `bg-(--brand)`.
 *
 * Pure: no document, no clock.
 */

/** The steps of the spacing scale that have always had a name; a step is 4px. */
const STEPS: ReadonlySet<number> = new Set([
	0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44,
	48, 52, 56, 60, 64, 72, 80, 96,
])

const PARTS: ReadonlyMap<string, string> = new Map([
	["50%", "1/2"],
	["25%", "1/4"],
	["75%", "3/4"],
	["20%", "1/5"],
	["40%", "2/5"],
	["60%", "3/5"],
	["80%", "4/5"],
	["100%", "full"],
])

const SIZES: ReadonlyMap<string, string> = new Map([
	["auto", "auto"],
	["none", "none"],
	["fit-content", "fit"],
	["min-content", "min"],
	["max-content", "max"],
])

/** Properties whose every common value has a class of its own. */
const NAMED: ReadonlyMap<string, Readonly<Record<string, string>>> = new Map([
	["position", { static: "static", relative: "relative", absolute: "absolute" }],
	[
		"display",
		{
			flex: "flex",
			"inline-flex": "inline-flex",
			block: "block",
			"inline-block": "inline-block",
			inline: "inline",
			grid: "grid",
			none: "hidden",
		},
	],
	["visibility", { visible: "visible", hidden: "invisible" }],
	[
		"flex-direction",
		{
			row: "flex-row",
			column: "flex-col",
			"row-reverse": "flex-row-reverse",
			"column-reverse": "flex-col-reverse",
		},
	],
	["flex-wrap", { wrap: "flex-wrap", nowrap: "flex-nowrap", "wrap-reverse": "flex-wrap-reverse" }],
	[
		"justify-content",
		{
			"flex-start": "justify-start",
			"flex-end": "justify-end",
			center: "justify-center",
			"space-between": "justify-between",
			"space-around": "justify-around",
			"space-evenly": "justify-evenly",
			stretch: "justify-stretch",
		},
	],
	[
		"align-items",
		{
			"flex-start": "items-start",
			"flex-end": "items-end",
			center: "items-center",
			baseline: "items-baseline",
			stretch: "items-stretch",
		},
	],
	[
		"align-content",
		{
			"flex-start": "content-start",
			"flex-end": "content-end",
			center: "content-center",
			"space-between": "content-between",
			"space-around": "content-around",
			"space-evenly": "content-evenly",
			stretch: "content-stretch",
		},
	],
	[
		"align-self",
		{
			auto: "self-auto",
			"flex-start": "self-start",
			"flex-end": "self-end",
			center: "self-center",
			baseline: "self-baseline",
			stretch: "self-stretch",
		},
	],
	["grid-auto-flow", { row: "grid-flow-row", column: "grid-flow-col", dense: "grid-flow-dense" }],
	["box-sizing", { "border-box": "box-border", "content-box": "box-content" }],
	["background-size", { auto: "bg-auto", cover: "bg-cover", contain: "bg-contain" }],
	["background-position", { center: "bg-center", top: "bg-top", bottom: "bg-bottom" }],
	[
		"background-repeat",
		{
			repeat: "bg-repeat",
			"no-repeat": "bg-no-repeat",
			"repeat-x": "bg-repeat-x",
			"repeat-y": "bg-repeat-y",
		},
	],
	[
		"background-clip",
		{
			"border-box": "bg-clip-border",
			"padding-box": "bg-clip-padding",
			"content-box": "bg-clip-content",
			text: "bg-clip-text",
		},
	],
	["isolation", { isolate: "isolate", auto: "isolation-auto" }],
	[
		"font-weight",
		{
			"100": "font-thin",
			"200": "font-extralight",
			"300": "font-light",
			"400": "font-normal",
			normal: "font-normal",
			"500": "font-medium",
			"600": "font-semibold",
			"700": "font-bold",
			bold: "font-bold",
			"800": "font-extrabold",
			"900": "font-black",
		},
	],
	["font-style", { italic: "italic", normal: "not-italic" }],
	[
		"text-align",
		{
			left: "text-left",
			center: "text-center",
			right: "text-right",
			justify: "text-justify",
			start: "text-start",
			end: "text-end",
		},
	],
	[
		"text-decoration-line",
		{
			underline: "underline",
			overline: "overline",
			"line-through": "line-through",
			none: "no-underline",
		},
	],
	[
		"text-transform",
		{
			uppercase: "uppercase",
			lowercase: "lowercase",
			capitalize: "capitalize",
			none: "normal-case",
		},
	],
	["text-overflow", { ellipsis: "text-ellipsis", clip: "text-clip" }],
	[
		"text-wrap",
		{ wrap: "text-wrap", nowrap: "text-nowrap", balance: "text-balance", pretty: "text-pretty" },
	],
	[
		"white-space",
		{
			normal: "whitespace-normal",
			nowrap: "whitespace-nowrap",
			pre: "whitespace-pre",
			"pre-line": "whitespace-pre-line",
			"pre-wrap": "whitespace-pre-wrap",
			"break-spaces": "whitespace-break-spaces",
		},
	],
	["word-break", { "break-all": "break-all", "keep-all": "break-keep" }],
	[
		"object-fit",
		{
			contain: "object-contain",
			cover: "object-cover",
			fill: "object-fill",
			none: "object-none",
			"scale-down": "object-scale-down",
		},
	],
	["object-position", { center: "object-center", top: "object-top", bottom: "object-bottom" }],
])

const RADII: ReadonlyMap<string, string> = new Map([
	["0", "none"],
	["0px", "none"],
	["2px", "xs"],
	["4px", "sm"],
	["6px", "md"],
	["8px", "lg"],
	["12px", "xl"],
	["16px", "2xl"],
	["24px", "3xl"],
	["32px", "4xl"],
	["9999px", "full"],
])

/** The named text sizes: each sets a line height too, so a name is used only where one is set. */
const TEXT_SIZES: ReadonlyMap<string, string> = new Map([
	["12px", "xs"],
	["14px", "sm"],
	["16px", "base"],
	["18px", "lg"],
	["20px", "xl"],
	["24px", "2xl"],
	["30px", "3xl"],
	["36px", "4xl"],
	["48px", "5xl"],
	["60px", "6xl"],
	["72px", "7xl"],
	["96px", "8xl"],
	["128px", "9xl"],
])

const SIZE_NAMES: ReadonlySet<string> = new Set(TEXT_SIZES.values())

const LEADINGS: ReadonlyMap<string, string> = new Map([
	["1", "none"],
	["1.25", "tight"],
	["1.375", "snug"],
	["1.5", "normal"],
	["1.625", "relaxed"],
	["2", "loose"],
])

const TRACKINGS: ReadonlyMap<string, string> = new Map([
	["-0.05em", "tighter"],
	["-0.025em", "tight"],
	["0em", "normal"],
	["0.025em", "wide"],
	["0.05em", "wider"],
	["0.1em", "widest"],
])

/** Short names that would be read as a text's size or an edge's width, not as a color. */
const NOT_A_COLOR = /^(?:xs|sm|base|lg|xl|[0-9]+(?:xl)?|none|left|center|right|clip)$/u

/** The token a value is, and nothing else: "brand" of `var(--brand)`. */
const tokenOf = (value: string): string | undefined => /^var\(\s*--([\w-]+)\s*\)$/u.exec(value)?.[1]

/**
 * A value as it stands between a class's square brackets: no space, and single quotes. A space is
 * written `_` and an underscore `\_`, but for what is in `url()`, which Tailwind leaves as it is.
 * Nothing when a class can't hold it: it stays a style.
 */
const held = (value: string): string | undefined => {
	const quoted = value.trim().replaceAll('"', "'")
	if ((value.includes('"') && value.includes("'")) || /[`\\[\]{};&<>]/u.test(quoted)) {
		return undefined
	}
	return quoted
		.split(/(url\([^)]*\)|'[^']*')/u)
		.map((part) =>
			part.startsWith("url(")
				? part
				: (part.startsWith("'") ? part : part.replaceAll(/,\s+/gu, ","))
						.replaceAll("_", String.raw`\_`)
						.replaceAll(/\s+/gu, "_"),
		)
		.join("")
}

/** Values Tailwind can tell the kind of by themselves: no hint is written before these. */
const CLEAR: ReadonlyMap<string, RegExp> = new Map([
	["color", /^(?:#|(?:rgb|hsl|lab|lch|oklab|oklch)a?\()/u],
	["length", /^[0-9.]+(?:px|rem|em)$/u],
	["image", /^(?:url|linear-gradient|radial-gradient|conic-gradient)\((?:[^()]|\([^()]*\))*\)$/u],
])

/**
 * A value as it is, after the class it goes with: `w-[390px]`, `w-(--wide)`. Where a class says
 * more than one thing (a text's size or its color), `kind` says which, unless the value does.
 * A bare token after one of those is read as a color.
 */
const other = (prefix: string, value: string, kind = ""): string | undefined => {
	const token = tokenOf(value)
	if (token !== undefined) {
		return `${prefix}-(${kind === "" || kind === "color" ? "" : `${kind}:`}--${token})`
	}
	const text = held(value)
	const hint = kind === "" || CLEAR.get(kind)?.test(value) === true ? "" : `${kind}:`
	return text === undefined ? undefined : `${prefix}-[${hint}${text}]`
}

/** A length as a step of the spacing scale, when it is one: "4" of 16px, "px" of 1px. */
const step = (value: string): string | undefined => {
	const found = /^([0-9.]+)px$/u.exec(value === "0" ? "0px" : value)
	if (found === null) {
		return undefined
	}
	const steps = Number(found[1]) / 4
	return steps === 0.25 ? "px" : STEPS.has(steps) ? String(steps) : undefined
}

/** The styles of one layer not written yet: each writer takes those it has a class for. */
interface Left {
	readonly styles: Map<string, string>
	readonly classes: Array<string>
	/** the tokens the theme names: their short names may be used */
	readonly theme: ReadonlySet<string>
}

/** The short names a kind of token can't be used by: a class of that name says something else. */
const TAKEN = {
	spacing: /^(?:auto|px|full|fit|min|max|none|screen|reverse|[0-9]+\/[0-9]+)$/u,
	container: /^(?:auto|px|full|fit|min|max|none|screen|[0-9.]+|[0-9]+\/[0-9]+)$/u,
	radius: /^(?:none|full|[tblrse]|[tbse][lres])$/u,
	font: /^(?:features-.+)$/u,
	"font-weight": /^(?:features-.+)$/u,
	text: /^(?:left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|shadow.*|transparent|current|inherit|white|black)$/u,
	leading: /^(?:none)$/u,
	tracking: /^$/u,
	opacity: /^$/u,
	ease: /^(?:initial)$/u,
} as const satisfies Readonly<Record<string, RegExp>>

/** Kinds whose classes begin alike: a name both have says neither. */
const ALIKE: ReadonlyMap<string, string> = new Map([
	["text", "color"],
	["font", "font-weight"],
	["font-weight", "font"],
	["container", "spacing"],
])

/** The short name of the theme's token a value is: "card" of `var(--radius-card)`. */
const themed = (
	theme: ReadonlySet<string>,
	kind: keyof typeof TAKEN,
	value: string,
): string | undefined => {
	const token = tokenOf(value)
	const short = token?.startsWith(`${kind}-`) === true ? token.slice(kind.length + 1) : undefined
	const alike = ALIKE.get(kind)
	return short === undefined ||
		!theme.has(`${kind}-${short}`) ||
		TAKEN[kind].test(short) ||
		(alike !== undefined && theme.has(`${alike}-${short}`))
		? undefined
		: short
}

/** A name Tailwind has for a value, unless the theme's own token of that name says another. */
const unlessThemed = (
	theme: ReadonlySet<string>,
	kind: string,
	name: string | undefined,
): string | undefined => (name === undefined || theme.has(`${kind}-${name}`) ? undefined : name)

/** The classes that take a container's width as well as a step of the spacing scale. */
const CONTAINED: ReadonlySet<string> = new Set(["w", "min-w", "max-w", "basis"])

/** A length's class: a step or its negative, a word or part where `words` says, else as it is. */
const length = (
	left: Left,
	prefix: string,
	value: string,
	...words: ReadonlyArray<ReadonlyMap<string, string>>
): string | undefined => {
	const word = words.map((each) => each.get(value)).find((each) => each !== undefined)
	const plain =
		word ??
		themed(left.theme, "spacing", value) ??
		(CONTAINED.has(prefix) ? themed(left.theme, "container", value) : undefined) ??
		unlessThemed(left.theme, "spacing", step(value))
	if (plain !== undefined) {
		return `${prefix}-${plain}`
	}
	const back = value.startsWith("-")
		? unlessThemed(left.theme, "spacing", step(value.slice(1)))
		: undefined
	return back === undefined ? other(prefix, value) : `-${prefix}-${back}`
}

/** Writes one property by `as`, when it is set and `as` has a class for it. */
const one = (left: Left, prop: string, as: (value: string) => string | undefined): void => {
	const value = left.styles.get(prop)
	const name = value === undefined ? undefined : as(value)
	if (name !== undefined) {
		left.styles.delete(prop)
		left.classes.push(name)
	}
}

/** Writes several properties as one class, when all are set to the same value. */
const same = (
	left: Left,
	props: ReadonlyArray<string>,
	as: (value: string) => string | undefined,
): void => {
	const [first, ...rest] = props.map((prop) => left.styles.get(prop))
	const name = first === undefined || rest.some((each) => each !== first) ? undefined : as(first)
	if (name !== undefined) {
		for (const prop of props) {
			left.styles.delete(prop)
		}
		left.classes.push(name)
	}
}

const color =
	(left: Left, prefix: string) =>
	(value: string): string | undefined => {
		const token = tokenOf(value)
		const short = token?.startsWith("color-") === true ? token.slice("color-".length) : undefined
		if (
			short !== undefined &&
			left.theme.has(token ?? "") &&
			!NOT_A_COLOR.test(short) &&
			!(prefix === "text" && left.theme.has(`text-${short}`))
		) {
			return `${prefix}-${short}`
		}
		const plain = value.toLowerCase()
		return plain === "transparent"
			? `${prefix}-transparent`
			: plain === "currentcolor"
				? `${prefix}-current`
				: (plain === "#fff" || plain === "#ffffff") && !left.theme.has("color-white")
					? `${prefix}-white`
					: (plain === "#000" || plain === "#000000") && !left.theme.has("color-black")
						? `${prefix}-black`
						: other(prefix, value, "color")
	}

/** Four sides as one class, two, or one each. */
const sides = (
	left: Left,
	prop: (side: string) => string,
	prefix: string,
	as: (prefix: string, value: string) => string | undefined,
): void => {
	const top = prop("top")
	const right = prop("right")
	const bottom = prop("bottom")
	const far = prop("left")
	same(left, [top, right, bottom, far], (value) => as(prefix, value))
	same(left, [far, right], (value) => as(`${prefix}x`, value))
	same(left, [top, bottom], (value) => as(`${prefix}y`, value))
	one(left, top, (value) => as(`${prefix}t`, value))
	one(left, right, (value) => as(`${prefix}r`, value))
	one(left, bottom, (value) => as(`${prefix}b`, value))
	one(left, far, (value) => as(`${prefix}l`, value))
}

const SIDES = ["top", "right", "bottom", "left"]

const width = (prefix: string, value: string) =>
	value === "1px"
		? prefix
		: /^[0-9]+px$/u.test(value)
			? `${prefix}-${value.slice(0, -2)}`
			: other(prefix, value, "length")

/** A side's width or color under the name its class has. */
const sideNamed =
	(prefix: string, as: (name: string, value: string) => string | undefined) =>
	(each: string, value: string) =>
		as(each === prefix ? "border" : `border-${each.slice(prefix.length)}`, value)

/**
 * A layer's edges. A width's class draws its edge solid unless a style's class says otherwise, so
 * they are used only where every drawn edge has one style; any other mix is written plainly.
 */
const edges = (left: Left): void => {
	const styleAt = (side: string) => left.styles.get(`border-${side}-style`)
	const drawn = SIDES.filter((side) => (styleAt(side) ?? "none") !== "none")
	// an edge with no style isn't drawn, as it isn't in Tailwind until a class gives it a width
	for (const side of SIDES.filter((each) => !drawn.includes(each))) {
		for (const part of ["width", "style", "color"]) {
			left.styles.delete(`border-${side}-${part}`)
		}
	}
	const looks = new Set(drawn.map(styleAt))
	const [look] = looks
	if (
		looks.size !== 1 ||
		look === undefined ||
		!["solid", "dashed", "dotted", "double"].includes(look) ||
		!drawn.every((side) => left.styles.has(`border-${side}-width`))
	) {
		return
	}
	for (const side of drawn) {
		left.styles.delete(`border-${side}-style`)
	}
	if (look !== "solid") {
		left.classes.push(`border-${look}`)
	}
	sides(left, (side) => `border-${side}-width`, "e", sideNamed("e", width))
	sides(
		left,
		(side) => `border-${side}-color`,
		"e",
		sideNamed("e", (name, value) => color(left, name)(value)),
	)
}

const at = (place: string) => `border-${place}-radius`

const inset = (left: Left, prefix: string, value: string) =>
	length(left, prefix, value, SIZES, PARTS)

const spill = (prefix: string) => (value: string) =>
	["visible", "hidden", "clip", "auto", "scroll"].includes(value) ? `${prefix}-${value}` : undefined

const whole =
	(prefix: string) =>
	(value: string): string | undefined =>
		/^[0-9]+$/u.test(value)
			? `${prefix}-${value}`
			: /^-[0-9]+$/u.test(value)
				? `-${prefix}-${value.slice(1)}`
				: other(prefix, value)

/** A layer's styles said in utility classes, and those that no class says. */
interface Classed {
	readonly classes: ReadonlyArray<string>
	readonly styles: ReadonlyMap<string, string>
}

/** The classes a layer's styles are, and the styles no class can say. */
export const classesOf = (
	styles: ReadonlyMap<string, string>,
	theme: ReadonlySet<string> = new Set(),
): Classed => {
	const left: Left = { styles: new Map(styles), classes: [], theme }
	const word = (prop: string) => one(left, prop, (value) => NAMED.get(prop)?.[value])

	// where it is, and how it lays out what is in it
	word("position")
	same(left, SIDES, (value) => inset(left, "inset", value))
	same(left, ["left", "right"], (value) => inset(left, "inset-x", value))
	same(left, ["top", "bottom"], (value) => inset(left, "inset-y", value))
	for (const side of SIDES) {
		one(left, side, (value) => inset(left, side, value))
	}
	one(left, "z-index", (value) => (value === "auto" ? "z-auto" : whole("z")(value)))
	one(left, "order", whole("order"))
	for (const prop of ["display", "visibility", "flex-direction", "flex-wrap"]) {
		word(prop)
	}
	const grown = ["flex-grow", "flex-shrink", "flex-basis"].map((prop) => left.styles.get(prop))
	const flex = new Map([
		["1 1 0%", "flex-1"],
		["1 1 auto", "flex-auto"],
		["0 0 auto", "flex-none"],
	]).get(grown.join(" "))
	if (flex !== undefined) {
		for (const prop of ["flex-grow", "flex-shrink", "flex-basis"]) {
			left.styles.delete(prop)
		}
		left.classes.push(flex)
	}
	one(left, "flex-grow", (value) => (value === "1" ? "grow" : whole("grow")(value)))
	one(left, "flex-shrink", (value) => (value === "1" ? "shrink" : whole("shrink")(value)))
	one(left, "flex-basis", (value) =>
		length(left, "basis", value, PARTS, new Map([["auto", "auto"]])),
	)
	for (const [prop, prefix] of [
		["grid-template-columns", "grid-cols"],
		["grid-template-rows", "grid-rows"],
	] as const) {
		one(left, prop, (value) => {
			const equal = /^repeat\(([0-9]+),\s*minmax\(0(?:px)?,\s*1fr\)\)$/u.exec(value)
			return equal === null
				? value === "none"
					? `${prefix}-none`
					: other(prefix, value)
				: `${prefix}-${equal[1]}`
		})
	}
	for (const [prop, prefix] of [
		["grid-column-start", "col-start"],
		["grid-column-end", "col-end"],
		["grid-row-start", "row-start"],
		["grid-row-end", "row-end"],
	] as const) {
		one(left, prop, (value) => (value === "auto" ? `${prefix}-auto` : whole(prefix)(value)))
	}
	for (const prop of [
		"grid-auto-flow",
		"justify-content",
		"align-items",
		"align-content",
		"align-self",
	]) {
		word(prop)
	}
	same(left, ["row-gap", "column-gap"], (value) => length(left, "gap", value))
	one(left, "row-gap", (value) => length(left, "gap-y", value))
	one(left, "column-gap", (value) => length(left, "gap-x", value))

	// its size and spacing
	word("box-sizing")
	same(left, ["width", "height"], (value) => length(left, "size", value, SIZES, PARTS))
	for (const [prop, prefix] of [
		["width", "w"],
		["height", "h"],
		["min-width", "min-w"],
		["min-height", "min-h"],
		["max-width", "max-w"],
		["max-height", "max-h"],
	] as const) {
		one(left, prop, (value) => length(left, prefix, value, SIZES, PARTS))
	}
	one(left, "aspect-ratio", (value) => {
		const ratio = value.replaceAll(/\s/gu, "")
		return ratio === "1/1" || ratio === "1"
			? "aspect-square"
			: ratio === "16/9"
				? "aspect-video"
				: ratio === "auto"
					? "aspect-auto"
					: other("aspect", ratio)
	})
	sides(
		left,
		(side) => `padding-${side}`,
		"p",
		(prefix, value) => length(left, prefix, value),
	)
	sides(
		left,
		(side) => `margin-${side}`,
		"m",
		(prefix, value) => length(left, prefix, value, new Map([["auto", "auto"]])),
	)
	same(left, ["overflow-x", "overflow-y"], spill("overflow"))
	one(left, "overflow-x", spill("overflow-x"))
	one(left, "overflow-y", spill("overflow-y"))

	// its paint
	one(left, "background-color", color(left, "bg"))
	one(left, "background-image", (value) =>
		value === "none" ? "bg-none" : other("bg", value, "image"),
	)
	for (const prop of [
		"background-size",
		"background-position",
		"background-repeat",
		"background-clip",
	]) {
		word(prop)
	}
	const corner = (prefix: string) => (value: string) => {
		const name =
			themed(left.theme, "radius", value) ?? unlessThemed(left.theme, "radius", RADII.get(value))
		return name === undefined ? other(prefix, value) : `${prefix}-${name}`
	}
	same(left, ["top-left", "top-right", "bottom-right", "bottom-left"].map(at), corner("rounded"))
	for (const [edge, ...places] of [
		["t", "top-left", "top-right"],
		["b", "bottom-left", "bottom-right"],
		["l", "top-left", "bottom-left"],
		["r", "top-right", "bottom-right"],
	] as const) {
		same(left, places.map(at), corner(`rounded-${edge}`))
	}
	for (const [edge, place] of [
		["tl", "top-left"],
		["tr", "top-right"],
		["br", "bottom-right"],
		["bl", "bottom-left"],
	] as const) {
		one(left, at(place), corner(`rounded-${edge}`))
	}
	edges(left)
	one(left, "box-shadow", (value) =>
		value === "none"
			? "shadow-none"
			: other("shadow", value, value.startsWith("var(") ? "shadow" : ""),
	)
	one(left, "opacity", (value) => {
		const percent = Number((Number(value) * 100).toFixed(4))
		const whole = /^[0-9.]+$/u.test(value) && Number.isInteger(percent)
		const name =
			themed(left.theme, "opacity", value) ??
			unlessThemed(left.theme, "opacity", whole ? String(percent) : undefined)
		return name === undefined ? other("opacity", value) : `opacity-${name}`
	})
	word("isolation")
	moving(left)
	playing(left)
	one(left, "rotate", (value) => {
		const degrees = /^(-?)([0-9]+)deg$/u.exec(value)
		return degrees === null ? undefined : `${degrees[1]}rotate-${degrees[2]}`
	})

	// its words
	one(left, "font-family", (value) => {
		const name = themed(left.theme, "font", value)
		return name === undefined ? other("font", value, "family-name") : `font-${name}`
	})
	one(left, "font-size", (value) => {
		const lined = left.styles.has("line-height")
		const own = themed(left.theme, "text", value)
		const name =
			// a token named as Tailwind names a size still sets that size's line height
			(lined || !SIZE_NAMES.has(own ?? "") ? own : undefined) ??
			unlessThemed(left.theme, "text", lined ? TEXT_SIZES.get(value) : undefined)
		return name === undefined ? other("text", value, "length") : `text-${name}`
	})
	one(left, "line-height", (value) => {
		const name =
			themed(left.theme, "leading", value) ??
			unlessThemed(left.theme, "leading", LEADINGS.get(value))
		return name === undefined ? length(left, "leading", value) : `leading-${name}`
	})
	one(left, "font-weight", (value) => {
		const own = themed(left.theme, "font-weight", value)
		if (own !== undefined) {
			return `font-${own}`
		}
		const name = NAMED.get("font-weight")?.[value]
		const short = name?.slice("font-".length) ?? ""
		return name === undefined
			? tokenOf(value) === undefined
				? undefined
				: other("font", value, "weight")
			: left.theme.has(`font-weight-${short}`) || left.theme.has(`font-${short}`)
				? `font-[${value === "normal" ? 400 : value === "bold" ? 700 : value}]`
				: name
	})
	word("font-style")
	one(left, "letter-spacing", (value) => {
		const name =
			themed(left.theme, "tracking", value) ??
			unlessThemed(left.theme, "tracking", TRACKINGS.get(value))
		return name === undefined ? other("tracking", value) : `tracking-${name}`
	})
	one(left, "color", color(left, "text"))
	for (const prop of [
		"text-align",
		"text-decoration-line",
		"text-transform",
		"text-overflow",
		"text-wrap",
		"white-space",
		"word-break",
		"object-fit",
		"object-position",
	]) {
		word(prop)
	}
	one(left, "fill", (value) => (value === "none" ? "fill-none" : color(left, "fill")(value)))
	one(left, "stroke", (value) => (value === "none" ? "stroke-none" : color(left, "stroke")(value)))

	// what no utility says is a property of its own in brackets; what that can't hold stays a style
	for (const [prop, value] of left.styles) {
		const text = held(value)
		if (text !== undefined) {
			left.styles.delete(prop)
			left.classes.push(`[${prop}:${text}]`)
		}
	}
	return { classes: left.classes, styles: left.styles }
}

const time = (prefix: string) => (value: string) => {
	const whole = /^([0-9]+)ms$/u.exec(value)?.[1] ?? (/^0s$/u.test(value) ? "0" : undefined)
	return whole === undefined ? other(prefix, value) : `${prefix}-${whole}`
}

/**
 * How it goes from one look to another. Tailwind's transition brings a time and a curve of its own,
 * where CSS has none and `ease`: what is left out is said as CSS has it.
 */
const moving = (left: Left): void => {
	const of = left.styles.get("transition-property")
	if (of !== undefined) {
		for (const [prop, unsaid] of [
			["transition-duration", "0s"],
			["transition-timing-function", "ease"],
		] as const) {
			if (!left.styles.has(prop)) {
				left.styles.set(prop, unsaid)
			}
		}
	}
	one(left, "transition-property", (value) =>
		value === "all" || value === "none" ? `transition-${value}` : other("transition", value),
	)
	one(left, "transition-duration", time("duration"))
	one(left, "transition-timing-function", (value) => {
		const own = themed(left.theme, "ease", value)
		return own !== undefined
			? `ease-${own}`
			: value === "linear" && !left.theme.has("ease-linear")
				? "ease-linear"
				: other("ease", value)
	})
	one(left, "transition-delay", time("delay"))
}

/** The motion it plays, as one class once it says which and for how long; what is as CSS has it is left out. */
const playing = (left: Left): void => {
	const props = ANIMATED.filter(([prop]) => left.styles.has(prop))
	const lists = props.map(([prop, rest]) => ({
		prop,
		rest,
		each: (left.styles.get(prop) ?? "").split(/,(?![^(]*\))/u).map((value) => value.trim()),
	}))
	const names = lists.find(({ prop }) => prop === "animation-name")?.each ?? []
	if (names.length === 0 || !left.styles.has("animation-duration")) {
		return
	}
	if (names.every((name) => name === "none")) {
		left.classes.push("animate-none")
	} else {
		const value = names
			.map((_, index) =>
				lists
					.flatMap(({ prop, rest, each }) => {
						const said = each[index % each.length] ?? rest
						return said === rest && prop !== "animation-duration" ? [] : [said]
					})
					.join(" "),
			)
			.join(", ")
		const name = other("animate", value)
		if (name === undefined) {
			return
		}
		left.classes.push(name)
	}
	for (const { prop } of lists) {
		left.styles.delete(prop)
	}
}
/** What an animation says, in the order its shorthand reads best, and each as CSS has it unsaid. */
const ANIMATED = [
	["animation-name", ""],
	["animation-duration", "0s"],
	["animation-timing-function", "ease"],
	["animation-delay", "0s"],
	["animation-iteration-count", "1"],
	["animation-direction", "normal"],
	["animation-fill-mode", "none"],
] as const

/** The tokens a layer and what is in it are drawn with, and those their values name. */
const tokensIn = (canvas: Canvas, layer: Layer): ReadonlyMap<string, string> => {
	const all = new Map(tokensFor(canvas, layer).map((token) => [token.name, token.value]))
	const used = new Map<string, string>()
	const read = (value: string): void => {
		for (const [, name = ""] of value.matchAll(/var\(\s*--([\w-]+)/gu)) {
			const its = all.get(name)
			if (its !== undefined && !used.has(name)) {
				used.set(name, its)
				read(its)
			}
		}
	}
	const visit = (each: Layer): void => {
		for (const value of each.styles.values()) {
			read(value)
		}
		for (const { steps } of motionsIn([each.styles], canvas.motions)) {
			steps.forEach(({ styles }) => Object.values(styles).forEach(read))
		}
		for (const run of each.runs ?? []) {
			Object.values(run.styles).forEach(read)
		}
		for (const inner of layersIn(canvas, { parent: each.id })) {
			visit(inner)
		}
	}
	visit(layer)
	return used
}

/** What Tailwind calls each state: of a layer's own, of a button, and of the button a layer is in. */
const VARIANTS = {
	placeholder: { own: "placeholder:", button: "placeholder:", within: "placeholder:" },
	checked: { own: "checked:", button: "checked:", within: "group-checked:" },
	hover: { own: "hover:", button: "enabled:hover:", within: "group-enabled:group-hover:" },
	focus: { own: "focus-visible:", button: "focus-visible:", within: "group-focus-visible:" },
	pressed: { own: "active:", button: "enabled:active:", within: "group-enabled:group-active:" },
	disabled: { own: "disabled:", button: "disabled:", within: "group-disabled:" },
} as const satisfies Record<State, Readonly<Record<"own" | "button" | "within", string>>>

/** What Tailwind's reset leaves of a browser's own button. */
const BARE = [
	["display", ["grid", "content-start"]],
	["text-align", ["[text-align:inherit]"]],
] as const

/** What makes a control's element a plain box, beyond what Tailwind's reset does (Control.ts). */
const controlClasses = (layer: Layer): ReadonlyArray<string> => {
	const control = layer.kind === "control" ? controlIn(layer.content) : undefined
	return control === undefined
		? []
		: [
				...(bareOf(control, layer.styles).has("appearance") ? ["appearance-none"] : []),
				...(control._tag === "Area" ? ["resize-none"] : []),
				...(layer.styles.has("vertical-align") ? [] : ["align-top"]),
			]
}

/** The classes of a layer's states, and of a button what makes it a plain box others can follow. */
const stateClasses = (
	styles: ReadonlyMap<string, string>,
	layer: Layer,
	button: Layer | undefined,
	named: ReadonlySet<string>,
): ReadonlyArray<string> => {
	const as = button === undefined ? "own" : button.id === layer.id ? "button" : "within"
	return [
		...(as === "button"
			? ["group", ...BARE.flatMap(([prop, bare]) => (styles.has(prop) ? [] : bare))]
			: []),
		...STATES.flatMap((state) =>
			classesOf(changedIn(styles, state), named).classes.map(
				(each) => `${VARIANTS[state][as]}${each}`,
			),
		),
	]
}

/**
 * One layer and what is in it, as a React component in Tailwind v4 classes, to paste into a
 * project that has it. Its stored pictures are read from `origin`, as the React writer's are.
 */
export const layerTailwind = (canvas: Canvas, layer: Layer, origin = ""): string => {
	const whole = drawnOf(canvas, layer.id)
	// Tailwind's own reset has a size take in its padding
	const { canvas: drawn, layer: root } = alone(whole, whole.layers.get(layer.id) ?? layer, {
		boxes: false,
	})
	const tokens = tokensIn(drawn, root)
	// a token whose value names another can't be the theme's: the other is defined further in
	const theme = new Map(
		[...tokens].filter(
			([name, value]) =>
				TOKEN_KINDS.some(({ prefix }) => name.startsWith(`${prefix}-`)) && !value.includes("var("),
		),
	)
	const named = new Set(theme.keys())
	const defined = new Map(
		[...tokens].flatMap(([name, value]) =>
			named.has(name) ? [] : [[`--${name}`, value] as const],
		),
	)
	const component = layerJsx(
		drawn,
		root,
		origin,
		(styles, each) => {
			const own = plain(styles)
			const base = classesOf(
				new Map([
					...(each.id === root.id
						? defined
						: each.id !== "" && ownMode(drawn, each) !== undefined
							? // in a mode of its own every token it is drawn with is defined again, the theme's too
								[...tokensIn(drawn, each)].map(([name, value]) => [`--${name}`, value] as const)
							: []),
					...own,
				]),
				named,
			)
			const button = buttonsIn(drawn.layers, root)(each)
			const said = {
				...base,
				classes: [
					...controlClasses(each),
					...base.classes,
					...stateClasses(styles, each, button, named),
				],
			}
			const classes =
				// Tailwind keeps every picture within what holds it; a design's is the size it says
				each.kind === "image" && !styles.has("max-width")
					? [...said.classes, "max-w-none"]
					: said.classes
			return (
				(classes.length === 0 ? "" : ` className="${classes.join(" ")}"`) + styleOf(said.styles)
			)
		},
		root.props ?? [],
	)
	const motions = motionRules(drawn, within(drawn, root))
	return theme.size === 0 && motions === ""
		? component
		: [
				'/* Add to your CSS, after @import "tailwindcss":',
				...(theme.size === 0
					? []
					: ["@theme {", ...[...theme].map(([name, value]) => `  --${name}: ${value};`), "}"]),
				...(motions === "" ? [] : [motions]),
				"*/",
				component,
			].join("\n")
}
