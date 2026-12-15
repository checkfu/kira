import { carried } from "./Fills.ts"
import { partsOf } from "./Gradient.ts"

/**
 * A layer's shadows as the inspector edits them: each its offset, blur, spread and color. Read
 * from and written back to the `box-shadow` a layer keeps (a text's `text-shadow`), so what an
 * agent or a paste wrote stays the truth; a value the inspector cannot read is left to the field
 * that writes CSS.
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
	/** kept in its place and not drawn */
	readonly hidden: boolean
}

/** Where shadows are kept: a text's letters have their own, with no spread and none inside. */
export type ShadowProp = "box-shadow" | "text-shadow"

/** A hidden shadow's color: none of it, so nothing is drawn and the color is still written there. */
const HIDDEN = /^color-mix\(in srgb, (.+) 0%, transparent\)$/u

/** What a new shadow starts as: a soft one, just below. */
export const FIRST_SHADOW: Shadow = {
	x: 0,
	y: 4,
	blur: 12,
	spread: 0,
	color: "#00000026",
	inset: false,
	hidden: false,
}

/** A length in a shadow: a number of pixels, or a bare 0. */
const LENGTH = /^(-?\d*\.?\d+)(px)?$/u

/** The words of a value split at its spaces, but not those inside parentheses. */
export const wordsOf = (value: string): ReadonlyArray<string> => {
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
const readOne = (part: string, prop: ShadowProp): Shadow | undefined => {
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
	const text = prop === "text-shadow"
	const put = HIDDEN.exec(color ?? "")?.[1]
	return x === undefined ||
		y === undefined ||
		lengths.length > (text ? 3 : 4) ||
		(text && inset) ||
		blur < 0
		? undefined
		: {
				x,
				y,
				blur,
				spread,
				color: put ?? color ?? "currentcolor",
				inset,
				hidden: put !== undefined,
			}
}

/** The shadows a `box-shadow` or a `text-shadow` is: none for an empty one, undefined for one not read. */
export const readShadows = (
	css: string,
	prop: ShadowProp = "box-shadow",
): ReadonlyArray<Shadow> | undefined => {
	const value = css.trim()
	if (value === "" || value === "none") {
		return []
	}
	const read = partsOf(value).map((part) => readOne(part, prop))
	return read.every((each) => each !== undefined) ? read : undefined
}

const px = (length: number) => (length === 0 ? "0" : `${Math.round(length * 100) / 100}px`)

/** These shadows as CSS: empty when there are none. */
export const writeShadows = (
	shadows: ReadonlyArray<Shadow>,
	prop: ShadowProp = "box-shadow",
): string =>
	shadows
		.map((shadow) =>
			[
				shadow.inset ? "inset" : "",
				px(shadow.x),
				px(shadow.y),
				px(shadow.blur),
				prop === "text-shadow" ? "" : px(shadow.spread),
				shadow.hidden ? `color-mix(in srgb, ${shadow.color} 0%, transparent)` : shadow.color,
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

/** One carried among those of its kind, inner or outer; the others keep their places in the list. */
export const carriedOfKind = (
	shadows: ReadonlyArray<Shadow>,
	inset: boolean,
	from: number,
	to: number,
): ReadonlyArray<Shadow> => {
	const moved = carried(
		shadows.filter((shadow) => shadow.inset === inset),
		from,
		to,
	).values()
	return shadows.map((shadow) => (shadow.inset === inset ? (moved.next().value ?? shadow) : shadow))
}
