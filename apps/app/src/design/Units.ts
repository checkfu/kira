// A number typed alone in a style field: CSS reads `font-size: 56` as nothing, and a designer typing
// 56 means 56 pixels. Where the property is a length the number gets its pixels, and a turn gets
// degrees; a property that takes a plain number (line height, opacity, grow, weight) keeps it.

import { readKey } from "@kira/board/States"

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
	"border-width",
	"border-top-width",
	"border-right-width",
	"border-bottom-width",
	"border-left-width",
	"outline-width",
	"outline-offset",
	"text-decoration-thickness",
	"text-underline-offset",
	"-webkit-text-stroke-width",
])

/**
 * Above this a line height typed alone is pixels: no one means a line 24 times its letters' size,
 * and a designer typing 24 means a 24 pixel line; 1.5 stays a multiple of the letters.
 */
const LINE_MULTIPLE = 4

/**
 * A letter spacing this small typed alone is a share of the letters' size: no one means a fiftieth
 * of a pixel, and a designer typing -0.02 means -0.02em; 0.5 stays half a pixel.
 */
const SPACING_SHARE = 0.2

const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)$/u

/** A share typed alone or as a percentage, as Opacity takes one: 50 and 50% are both half. */
const SHARE = /^(-?(?:\d+\.?\d*|\.\d+))%?$/u

/**
 * An opacity as its field shows it, a percentage: 0.5 and 50% are 50. What is no number, a token
 * among them, is shown as it is written.
 */
export const asPercent = (value: string): string => {
	const read = /^(-?(?:\d+\.?\d*|\.\d+))(%?)$/u.exec(value.trim())
	if (read === null) {
		return value
	}
	const share = read[2] === "%" ? Number(read[1]) : Number(read[1]) * 100
	return String(Math.round(share * 100) / 100)
}

/** `value` as CSS reads what was meant: a lone number with the unit its property needs. */
export const withUnit = (key: string, value: string): string => {
	const { prop } = readKey(key)
	if (prop === "line-height" && value.toLowerCase() === "auto") {
		return "normal"
	}
	// SEEN (KIR-1326): 50 typed into Opacity was written as opacity: 50, drawn fully opaque. The
	// field is a percentage: 50 is half, kept between none and all, and written as CSS's share
	const share = prop === "opacity" ? SHARE.exec(value) : null
	if (share !== null) {
		return String(Math.round(Math.min(100, Math.max(0, Number(share[1]))) * 100) / 10_000)
	}
	if (!NUMBER.test(value)) {
		return value
	}
	if (
		prop === "letter-spacing" &&
		Number(value) !== 0 &&
		Math.abs(Number(value)) <= SPACING_SHARE
	) {
		return `${value}em`
	}
	if (prop === "rotate") {
		return `${value}deg`
	}
	if (prop === "line-height") {
		return Number(value) > LINE_MULTIPLE ? `${value}px` : value
	}
	return !LENGTHS.has(prop) || Number(value) === 0 ? value : `${value}px`
}

// A field over each side of a box (its paddings, its corners, its borders' widths) or over a gap's
// row and column reads and writes as CSS's own shorthand: "8 16" is 8 above and below and 16 at
// the sides; the sides are shown the same way, in the fewest words that write them.

/** The words of a value, a parenthesised part (rgb(0 0 0)) kept whole. */
const words = (value: string): ReadonlyArray<string> => {
	const found: Array<string> = []
	let depth = 0
	let word = ""
	for (const char of value.trim()) {
		depth += char === "(" ? 1 : char === ")" ? -1 : 0
		if (depth === 0 && /\s/u.test(char)) {
			if (word !== "") {
				found.push(word)
			}
			word = ""
		} else {
			word += char
		}
	}
	return word === "" ? found : [...found, word]
}

/** Which of the words typed each side takes, by how many there are (one to four): CSS's order. */
const FOUR_FROM: ReadonlyArray<ReadonlyArray<number>> = [
	[0, 0, 0, 0],
	[0, 1, 0, 1],
	[0, 1, 2, 1],
	[0, 1, 2, 3],
]

/** What each property of a field takes from what was typed into it. */
export const sidesOf = (props: ReadonlyArray<string>, value: string): ReadonlyArray<string> => {
	const typed = words(value)
	const from =
		props.length === 4
			? FOUR_FROM[typed.length - 1]
			: props.length === 2 && typed.length <= 2
				? [0, typed.length - 1]
				: undefined
	return from === undefined || typed.length === 0
		? props.map(() => value.trim())
		: props.map((_, index) => typed[from[index] ?? 0] ?? "")
}

/** The sides' values as the fewest words that write them; "" when a side is not set. */
export const gathered = (sides: ReadonlyArray<string>): string => {
	if (sides.some((side) => side === "")) {
		return ""
	}
	const [top = "", right = top, bottom = top, left = right] = sides
	if (sides.length === 2) {
		return top === right ? top : `${top} ${right}`
	}
	return top === right && top === bottom && top === left
		? top
		: top === bottom && right === left
			? `${top} ${right}`
			: right === left
				? `${top} ${right} ${bottom}`
				: `${top} ${right} ${bottom} ${left}`
}
