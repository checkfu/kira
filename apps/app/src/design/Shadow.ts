import { partsOf } from "./Gradient.ts"

/**
 * A layer's shadows as the inspector edits them: each its offset, blur, spread and color. Read
 * from and written back to the `box-shadow` a layer keeps, so what an agent or a paste wrote
 * stays the truth; a value the inspector cannot read is left to the field that writes CSS.
 */
export interface Shadow {
	/** in pixels */
	readonly x: number
	readonly y: number
	readonly blur: number
	readonly spread: number
	readonly color: string
	/** drawn inside the layer's edge, not outside it */
	readonly inset: boolean
}

/** What a new shadow starts as: a soft one, just below. */
export const FIRST_SHADOW: Shadow = {
	x: 0,
	y: 4,
	blur: 12,
	spread: 0,
	color: "#00000026",
	inset: false,
}

/** A length in a shadow: a number of pixels, or a bare 0. */
const LENGTH = /^(-?\d*\.?\d+)(px)?$/u

/** The words of a value split at its spaces, but not those inside parentheses. */
const wordsOf = (value: string): ReadonlyArray<string> => {
	const words: Array<string> = []
	let depth = 0
	let word = ""
	for (const char of value) {
		if (char === "(") {
			depth += 1
		} else if (char === ")") {
			depth -= 1
		}
		if (/\s/u.test(char) && depth === 0) {
			if (word !== "") {
				words.push(word)
			}
			word = ""
		} else {
			word += char
		}
	}
	return word === "" ? words : [...words, word]
}

/** One shadow, when it is two to four pixel lengths, at most one color, and maybe `inset`. */
const readOne = (part: string): Shadow | undefined => {
	const lengths: Array<number> = []
	let color: string | undefined
	let inset = false
	for (const word of wordsOf(part)) {
		const length = LENGTH.exec(word)
		if (length !== null && (length[2] === "px" || Number.parseFloat(length[1] ?? "") === 0)) {
			lengths.push(Number.parseFloat(length[1] ?? "0"))
		} else if (word === "inset" && !inset) {
			inset = true
		} else if (color === undefined) {
			color = word
		} else {
			return undefined
		}
	}
	const [x, y, blur = 0, spread = 0] = lengths
	return x === undefined || y === undefined || lengths.length > 4 || blur < 0
		? undefined
		: { x, y, blur, spread, color: color ?? "currentcolor", inset }
}

/** The shadows a `box-shadow` is: none for an empty one, undefined for one not read. */
export const readShadows = (css: string): ReadonlyArray<Shadow> | undefined => {
	const value = css.trim()
	if (value === "" || value === "none") {
		return []
	}
	const read = partsOf(value).map(readOne)
	return read.every((each) => each !== undefined) ? read : undefined
}

const px = (length: number) => (length === 0 ? "0" : `${Math.round(length * 100) / 100}px`)

/** The `box-shadow` of these shadows: empty when there are none. */
export const writeShadows = (shadows: ReadonlyArray<Shadow>): string =>
	shadows
		.map((shadow) =>
			[
				shadow.inset ? "inset" : "",
				px(shadow.x),
				px(shadow.y),
				px(shadow.blur),
				px(shadow.spread),
				shadow.color,
			]
				.filter((word) => word !== "")
				.join(" "),
		)
		.join(", ")

/** These shadows with one of them changed. */
export const reshaped = (
	shadows: ReadonlyArray<Shadow>,
	index: number,
	change: Partial<Shadow>,
): ReadonlyArray<Shadow> =>
	shadows.map((shadow, at) => (at === index ? { ...shadow, ...change } : shadow))
