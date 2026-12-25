import { nextAt } from "./NextAt.ts"
import { readKey } from "./States.ts"
import { isColourText, NOT_A_COLOUR } from "./ColourText.ts"
import {
	DEFAULT_MODE,
	isModeName,
	kindOf,
	MODE_LIMIT,
	modesOf,
	resolved,
	tokensInMode,
	valueIn,
} from "./TokenKinds.ts"
import type { Tokened } from "./TokenKinds.ts"

// What a layer's sizes, type, corners and turn may be set to, and what a token of each kind may
// be. A value a browser cannot read is dropped where it is drawn, so the design looks the same
// while the saved value is wrong: the field and the door both turn it away, in one set of words.

/** Why a size was not taken, said the same at the field and at the door. */
export const NOT_A_SIZE =
	"A width or a height is a length of 0 or more, such as 240px, 50% or 12rem, or auto, fit-content or one of the design's tokens."

/** A number of nothing or more, with no unit. */
const NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)$/u
const UNITS =
	"(?:px|%|r?em|r?lh|ex|ch|cap|ic|[sld]?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max)|pt|pc|in|cm|mm|q)"
/** A length of nothing or more: a number with a unit CSS has, or a percentage. */
const LENGTH = new RegExp(String.raw`^(?:\d+(?:\.\d*)?|\.\d+)${UNITS}$`, "iu")
/** A length that may be below nothing. */
const SIGNED_LENGTH = new RegExp(String.raw`^[-+]?(?:\d+(?:\.\d*)?|\.\d+)${UNITS}$`, "iu")
/** An angle, either way round. */
const ANGLE = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:deg|rad|grad|turn)$/iu
/** One of the functions a value is worked out with, or a token, and nothing after its closing bracket. */
const FUNCTION = /^(?:var|calc|min|max|clamp|fit-content)\([^()]*(?:\([^()]*\)[^()]*)*\)$/iu
/** A length of time. */
const TIME = /^(?:\d+(?:\.\d*)?|\.\d+)m?s$/iu
const EASINGS = new Set([
	"linear",
	"ease",
	"ease-in",
	"ease-out",
	"ease-in-out",
	"step-start",
	"step-end",
])
const DIRECTIONS = new Set(["normal", "reverse", "alternate", "alternate-reverse"])
const FILLS = new Set(["none", "forwards", "backwards", "both"])
/** A curve written out, or a token, and nothing after its closing bracket. */
const CURVE = /^(?:cubic-bezier|steps|linear|var)\([^()]*(?:\([^()]*\)[^()]*)*\)$/iu

/** The values of a list, one for each thing that moves: a comma in brackets is within one. */
export const listed = (text: string): ReadonlyArray<string> => {
	const parts: Array<string> = []
	const nextBracket = nextAt(text, /[()]/gu)
	let from = 0
	for (const { index } of text.matchAll(/,/gu)) {
		if (text[nextBracket(index)] !== ")") {
			parts.push(text.slice(from, index).trim())
			from = index + 1
		}
	}
	return [...parts, text.slice(from).trim()]
}

/** Words every property takes. */
const WIDE = new Set(["inherit", "initial", "unset", "revert", "revert-layer"])

const isLength = (text: string) => text === "0" || LENGTH.test(text)

/** What one group of properties takes, and the words a value it can't take is turned away with. */
interface Takes {
	readonly props: ReadonlySet<string>
	readonly takes: (text: string, word: string, prop: string) => boolean
	readonly words: string
}

const SIDES = ["top", "right", "bottom", "left"]
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"]
const SIZE_WORDS = new Set(["auto", "min-content", "max-content", "fit-content", "stretch"])
const NO_LIMIT = new Set(["max-width", "max-height"])
const FONT_SIZE_WORDS = new Set([
	"xx-small",
	"x-small",
	"small",
	"medium",
	"large",
	"x-large",
	"xx-large",
	"xxx-large",
	"smaller",
	"larger",
	"math",
])
const WEIGHT_WORDS = new Set(["normal", "bold", "bolder", "lighter"])

/** Each group of properties a value is checked for. A property in none takes what CSS lets it. */
const GROUPS: ReadonlyArray<Takes> = [
	{
		props: new Set(["width", "height", "min-width", "min-height", "max-width", "max-height"]),
		takes: (text, word, prop) =>
			isLength(text) || SIZE_WORDS.has(word) || (word === "none" && NO_LIMIT.has(prop)),
		words: NOT_A_SIZE,
	},
	{
		props: new Set(["font-size"]),
		takes: (text, word) => isLength(text) || FONT_SIZE_WORDS.has(word),
		words:
			"A font size is a length of 0 or more, such as 16px or 1.25rem, or one of the design's tokens.",
	},
	{
		props: new Set(["line-height"]),
		takes: (text, word) => NUMBER.test(text) || isLength(text) || word === "normal",
		words: "A line height is a number or a length of 0 or more, such as 1.5 or 24px, or normal.",
	},
	{
		props: new Set(["letter-spacing", "word-spacing"]),
		takes: (text, word) => text === "0" || SIGNED_LENGTH.test(text) || word === "normal",
		words: "Letter spacing is a length, such as 0.02em or -1px, or normal.",
	},
	{
		props: new Set(["font-weight"]),
		takes: (text, word) =>
			WEIGHT_WORDS.has(word) || (NUMBER.test(text) && Number(text) >= 1 && Number(text) <= 1000),
		words: "A font weight is a number from 1 to 1000, such as 400 or 700, or normal or bold.",
	},
	{
		props: new Set(["rotate"]),
		takes: (text, word) => text === "0" || ANGLE.test(text) || word === "none",
		words: "A rotation is an angle, such as 45deg or -0.25turn.",
	},
	{
		props: new Set(["transition-duration", "animation-duration"]),
		takes: (text) => listed(text).every((each) => TIME.test(each) || FUNCTION.test(each)),
		words: "How long it takes is a time of 0 or more, such as 150ms or 0.2s.",
	},
	{
		props: new Set(["transition-delay", "animation-delay"]),
		takes: (text) =>
			listed(text).every((each) => TIME.test(each.replace(/^[-+]/u, "")) || FUNCTION.test(each)),
		words: "A delay is a time, such as 100ms.",
	},
	{
		props: new Set(["transition-timing-function", "animation-timing-function"]),
		takes: (text) =>
			listed(text).every((each) => EASINGS.has(each.toLowerCase()) || CURVE.test(each)),
		words:
			"An easing is ease, linear, ease-in, ease-out or ease-in-out, a curve such as cubic-bezier(0.2, 0, 0, 1), or one of the design's tokens.",
	},
	{
		props: new Set(["animation-iteration-count"]),
		takes: (text) =>
			listed(text).every((each) => each === "infinite" || NUMBER.test(each) || FUNCTION.test(each)),
		words: "How often it plays is a number of 0 or more, or infinite.",
	},
	{
		props: new Set(["animation-direction"]),
		takes: (text) => listed(text).every((each) => DIRECTIONS.has(each)),
		words: "Which way it plays is normal, reverse, alternate or alternate-reverse.",
	},
	{
		props: new Set(["animation-fill-mode"]),
		takes: (text) => listed(text).every((each) => FILLS.has(each)),
		words: "What it keeps before and after is none, forwards, backwards or both.",
	},
	{
		props: new Set(["animation-name"]),
		// as a page names one: whether the design has it is for the canvas to say (Canvas.ts)
		takes: (text) => listed(text).every((each) => /^[a-z_-][\w-]*$/iu.test(each)),
		words: "An animation is none, or the name of one of the design's motions.",
	},
	{
		props: new Set(["transition-property"]),
		takes: (text) => listed(text).every((each) => /^-?[a-z]+(?:-[a-z]+)*$/iu.test(each)),
		words:
			"What eases is all, none, or properties with commas between them, such as color, opacity.",
	},
	{
		props: new Set([
			...CORNERS.map((corner) => `border-${corner}-radius`),
			...SIDES.map((side) => `padding-${side}`),
			"row-gap",
			"column-gap",
		]),
		// a corner may be two lengths, across and down
		takes: (text, _word, prop) =>
			text.split(/\s+/u).every((part) => isLength(part) || FUNCTION.test(part)) &&
			(prop.endsWith("-radius") ? text.split(/\s+/u).length <= 2 : !text.includes(" ")),
		words:
			"A radius, padding or gap is a length of 0 or more, such as 8px or 50%, or one of the design's tokens.",
	},
]

/**
 * Why a property can't take this value, in the words the field and the door both say; undefined
 * when it can, or when it is a property no check is kept for.
 */
export const refusedValue = (key: string, value: string): string | undefined => {
	const { prop } = readKey(key)
	const group = GROUPS.find((each) => each.props.has(prop))
	const text = value.trim()
	const word = text.toLowerCase()
	return group === undefined ||
		WIDE.has(word) ||
		FUNCTION.test(text) ||
		group.takes(text, word, prop)
		? undefined
		: group.words
}

/** The property a token of each kind stands for, as its value is checked; a family is any words. */
const STANDS_FOR = {
	radius: "border-top-left-radius",
	spacing: "padding-top",
	container: "width",
	breakpoint: "width",
	weight: "font-weight",
	size: "font-size",
	leading: "line-height",
	tracking: "letter-spacing",
	easing: "transition-timing-function",
} as const

/** The tokens CSS names, with a fallback or none. */
const named = (css: string) =>
	[...css.matchAll(/var\(\s*--([a-z][a-z0-9-]*)/gu)].flatMap(([, each]) =>
		each === undefined ? [] : [each],
	)

/** Whether a token comes back to itself through the tokens its value names. */
const loops = (name: string, value: string, tokens: ReadonlyArray<Tokened>): boolean => {
	const valueOf = (each: string) =>
		each === name ? value : tokens.find((token) => token.name === each)?.value
	const seen = new Set<string>()
	const walk = (css: string): boolean =>
		named(css).some((each) => {
			if (each === name) {
				return true
			}
			if (seen.has(each)) {
				return false
			}
			seen.add(each)
			return walk(valueOf(each) ?? "")
		})
	return walk(value)
}

/**
 * Why a token can't be this value among the design's other tokens: one of its kind's, read from
 * its name, and not one that names itself through others. Undefined when it can.
 */
export const refusedToken = (
	name: string,
	value: string,
	tokens: ReadonlyArray<Tokened>,
): string | undefined => {
	if (loops(name, value, tokens)) {
		return `The token ${name} would come back to itself through the tokens it names: give it a value of its own.`
	}
	const kind = kindOf({ name, value }, tokens)
	if (kind === undefined) {
		return "A token's name starts with its kind, such as color-, spacing-, radius- or text-, or its value is a color."
	}
	if (kind === "color") {
		return isColourText(value) ? undefined : `A color token's value is a color. ${NOT_A_COLOUR}`
	}
	if (kind === "opacity") {
		const text = value.trim()
		return (NUMBER.test(text) && Number(text) <= 1) ||
			(text.endsWith("%") && NUMBER.test(text.slice(0, -1)) && Number(text.slice(0, -1)) <= 100) ||
			FUNCTION.test(text)
			? undefined
			: "An opacity token is a number from 0 to 1, or a percentage up to 100%."
	}
	return kind === "family" ? undefined : refusedValue(STANDS_FOR[kind], value)
}

/**
 * Why the tokens can't have the values they have in their modes: each is one of its token's kind,
 * and names none that comes back to it in that mode. Undefined when they can.
 */
export const refusedModes = (tokens: ReadonlyArray<Tokened>): string | undefined => {
	const modes = modesOf(tokens)
	if (modes.length > MODE_LIMIT) {
		return `A design has at most ${MODE_LIMIT} modes, dark among them.`
	}
	for (const mode of modes) {
		if (!isModeName(mode)) {
			return `A mode's name is lower case words joined by hyphens, such as compact or brand-b, and not ${DEFAULT_MODE}.`
		}
		// a default alias can close a cycle only in one mode's values
		const palette = tokensInMode(tokens, mode)
		for (const token of tokens) {
			const value = valueIn(token, mode)
			if (value === undefined) {
				continue
			}
			const wrong = refusedToken(token.name, value, palette)
			if (wrong !== undefined) {
				return wrong
			}
			if (kindOf(token, tokens) === "color" && !isColourText(resolved(value, palette))) {
				return NOT_A_COLOUR
			}
		}
	}
	return undefined
}
