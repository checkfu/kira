import { namedColors } from "./NamedColors.ts"
import { isPlain, plain, readKey } from "./States.ts"

// What a style that is a color may be set to. A design's fill, its text and its borders are colors:
// a gradient, a url or a stray word written there draws nothing, so the field and the door both
// turn it away, in one set of words.

/** Why a value was not taken, said the same at the field and at the door. */
export const NOT_A_COLOUR =
	"That is not a color. Write one such as #3b82f6, rgb(59 130 246) or tomato, or one of the design's tokens."

/** The properties whose value is one color. */
export const COLOUR_PROPS: ReadonlySet<string> = new Set([
	"background-color",
	"color",
	"border-top-color",
	"border-right-color",
	"border-bottom-color",
	"border-left-color",
	"outline-color",
	"text-decoration-color",
	"accent-color",
	"caret-color",
	"-webkit-text-stroke-color",
])

/** Words that are a color's place and no color of their own. */
const KEYWORDS = new Set(["currentcolor", "inherit", "initial", "unset", "revert", "revert-layer"])

const HEX = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/iu
/** One of the functions CSS writes a color with, and nothing after its closing bracket. */
const FUNCTION =
	/^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\([^()]*(?:\([^()]*\)[^()]*)*\)$/iu
/** A token, with the fallback CSS lets it have. */
const TOKEN = /^var\(\s*--[a-z][\w-]*\s*(?:,[^()]*(?:\([^()]*\)[^()]*)*)?\)$/iu

/** Whether this text is a color: a hex, a name, a color function, a token, or one of CSS's own words. */
export const isColourText = (value: string): boolean => {
	const text = value.trim()
	return (
		HEX.test(text) ||
		FUNCTION.test(text) ||
		TOKEN.test(text) ||
		KEYWORDS.has(text.toLowerCase()) ||
		namedColors.has(text.toLowerCase())
	)
}

/**
 * A layer's styles as they are drawn: a color's property holding what is no color is left out, as a
 * browser leaves out a declaration it cannot read, so the layer is drawn as it would be with none.
 * Kept as written in the file; only what is drawn leaves it out, with how it looks in its states.
 */
export const drawnStyles = (
	styles: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> => {
	const said = Object.entries(styles)
	return said.every(([prop, value]) => isPlain(prop) && !notAColour(prop, value))
		? styles
		: Object.fromEntries([...plain(said)].filter(([prop, value]) => !notAColour(prop, value)))
}

/** Whether a property takes a color and this is not one. */
export const notAColour = (prop: string, value: string): boolean =>
	COLOUR_PROPS.has(readKey(prop).prop) && !isColourText(value)
