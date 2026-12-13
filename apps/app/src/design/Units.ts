// A number typed alone in a style field: CSS reads `font-size: 56` as nothing, and a designer typing
// 56 means 56 pixels. Where the property is a length the number gets its pixels, and a turn gets
// degrees; a property that takes a plain number (line height, opacity, grow, weight) keeps it.

/** The properties a lone number is a length of. */
const LENGTHS = new Set([
	"font-size",
	"letter-spacing",
	"row-gap",
	"column-gap",
	"gap",
	"width",
	"height",
	"min-width",
	"min-height",
	"max-width",
	"max-height",
	"left",
	"top",
	"right",
	"bottom",
	"padding",
	"padding-top",
	"padding-right",
	"padding-bottom",
	"padding-left",
	"border-radius",
	"border-top-left-radius",
	"border-top-right-radius",
	"border-bottom-right-radius",
	"border-bottom-left-radius",
])

const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)$/u

/** `value` as CSS reads what was meant: a lone number with the unit its property needs. */
export const withUnit = (prop: string, value: string): string => {
	if (!NUMBER.test(value)) {
		return value
	}
	if (prop === "rotate") {
		return `${value}deg`
	}
	return !LENGTHS.has(prop) || Number(value) === 0 ? value : `${value}px`
}
