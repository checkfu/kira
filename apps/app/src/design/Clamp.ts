// A text cut off after so many lines, with an ellipsis where it is cut. CSS has no property of its
// own for it yet: it is these five together, so they are set, read and cleared as one.

type Styles = Readonly<Record<string, string>>

/** How many lines a text shows at most, or null when it shows them all. */
export const linesOf = (styles: Styles): number | null => {
	const lines = Number(styles["-webkit-line-clamp"])
	return styles["display"] === "-webkit-box" && Number.isInteger(lines) && lines > 0 ? lines : null
}

const CLAMP = {
	display: "-webkit-box",
	"-webkit-box-orient": "vertical",
	"overflow-x": "hidden",
	"overflow-y": "hidden",
} as const

/** The styles that cut a text after so many lines, or, for null, that let it all show again. */
export const clampedTo = (lines: number | null): ReadonlyArray<readonly [string, string]> => [
	...Object.entries(CLAMP).map(([prop, value]) => [prop, lines === null ? "" : value] as const),
	["-webkit-line-clamp", lines === null ? "" : String(lines)],
]

/** What cuts a text off; the direction its lines go in is left, and does nothing alone. */
const SHOWN_CUT = new Set(["display", "-webkit-line-clamp", "overflow-x", "overflow-y"])

/** A text's styles while it is typed in: all its lines show, so the caret is never in one cut off. */
export const unclamped = (styles: Styles): Styles => {
	if (linesOf(styles) === null) {
		return styles
	}
	return Object.fromEntries(Object.entries(styles).filter(([prop]) => !SHOWN_CUT.has(prop)))
}
