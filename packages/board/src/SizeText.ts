// What a layer's size may be set to. A width or a height a browser cannot read, or one below
// nothing, is dropped where it is drawn and the layer goes from the canvas: the field and the door
// both turn it away, in one set of words.

/** Why a size was not taken, said the same at the field and at the door. */
export const NOT_A_SIZE =
	"A width or a height is a length of 0 or more, such as 240px, 50% or 12rem, or auto, fit-content or one of the design's tokens."

/** The properties whose value is one size. */
const SIZE_PROPS: ReadonlySet<string> = new Set([
	"width",
	"height",
	"min-width",
	"min-height",
	"max-width",
	"max-height",
])

/** Words a size may be, and none for the most a size may be: no limit. */
const KEYWORDS = new Set([
	"auto",
	"min-content",
	"max-content",
	"fit-content",
	"stretch",
	"inherit",
	"initial",
	"unset",
	"revert",
	"revert-layer",
])
const NO_LIMIT = new Set(["max-width", "max-height"])

/** A length of nothing or more: a number with a unit CSS has, or a percentage. */
const LENGTH =
	/^(?:\d+\.?\d*|\.\d+)(?:px|%|r?em|r?lh|ex|ch|cap|ic|[sld]?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max)|pt|pc|in|cm|mm|q)$/iu
/** One of the functions a size is worked out with, or a token, and nothing after its closing bracket. */
const FUNCTION = /^(?:var|calc|min|max|clamp|fit-content)\([^()]*(?:\([^()]*\)[^()]*)*\)$/iu

/** Whether this text is a size: a length of 0 or more, a size's own word, a function or a token. */
const isSizeText = (prop: string, value: string): boolean => {
	const text = value.trim()
	const word = text.toLowerCase()
	return (
		text === "0" ||
		LENGTH.test(text) ||
		FUNCTION.test(text) ||
		KEYWORDS.has(word) ||
		(word === "none" && NO_LIMIT.has(prop))
	)
}

/** Whether a property takes a size and this is not one. */
export const notASize = (prop: string, value: string): boolean =>
	SIZE_PROPS.has(prop) && !isSizeText(prop, value)
