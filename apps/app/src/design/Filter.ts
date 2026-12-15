import { wordsOf } from "./Shadow.ts"

// A layer's filters as the inspector edits them: the functions of its `filter` or
// `backdrop-filter`, in the order they are drawn. One it has no fields for (drop-shadow(), a blur
// in em) keeps its place as the CSS it is.

/** Each filter offered: its CSS function, what it is measured in, the amount that changes nothing, how far its slider goes, and what it starts at. */
export const FILTER_KINDS = [
	{ kind: "blur", word: "Blur", unit: "px", neutral: 0, most: 50, first: 4 },
	{ kind: "brightness", word: "Brightness", unit: "%", neutral: 100, most: 200, first: 120 },
	{ kind: "contrast", word: "Contrast", unit: "%", neutral: 100, most: 200, first: 120 },
	{ kind: "grayscale", word: "Grayscale", unit: "%", neutral: 0, most: 100, first: 100 },
	{ kind: "hue-rotate", word: "Hue rotate", unit: "deg", neutral: 0, most: 360, first: 90 },
	{ kind: "invert", word: "Invert", unit: "%", neutral: 0, most: 100, first: 100 },
	{ kind: "saturate", word: "Saturate", unit: "%", neutral: 100, most: 200, first: 150 },
	{ kind: "sepia", word: "Sepia", unit: "%", neutral: 0, most: 100, first: 100 },
] as const

export type FilterShape = (typeof FILTER_KINDS)[number]

export type Filter =
	| {
			readonly _tag: "Known"
			readonly shape: FilterShape
			/** in the shape's own unit */
			readonly amount: number
			readonly hidden: boolean
	  }
	| { readonly _tag: "Css"; readonly css: string }

export const firstFilter = (shape: FilterShape): Extract<Filter, { readonly _tag: "Known" }> => ({
	_tag: "Known",
	shape,
	amount: shape.first,
	hidden: false,
})

const AMOUNT = /^(-?\d*\.?\d+)(px|%|deg|turn)?$/u
/** One that is hidden: the amount that changes nothing, with its own beside it counted as none. */
const HIDDEN = /^calc\((?:100% \+ )?0 \* (-?\d*\.?\d+(?:px|%|deg))\)$/u

/** An amount as CSS writes it, in the shape's unit; undefined for one measured in something else. */
const amountOf = (shape: FilterShape, written: string): number | undefined => {
	if (written === "") {
		// nothing between the brackets is the whole effect, which for a blur or a turn is none
		return shape.unit === "%" ? 100 : 0
	}
	const [, number, unit] = AMOUNT.exec(written) ?? []
	const value = Number(number)
	if (number === undefined) {
		return undefined
	}
	if (unit === shape.unit || (unit === undefined && value === 0)) {
		return value
	}
	// 1.2 is 120%
	if (shape.unit === "%" && unit === undefined) {
		return Math.round(value * 10_000) / 100
	}
	return shape.unit === "deg" && unit === "turn" ? value * 360 : undefined
}

const readOne = (css: string): Filter => {
	const [, name, inside = ""] = /^([a-z-]+)\((.*)\)$/su.exec(css) ?? []
	const shape = FILTER_KINDS.find((each) => each.kind === name)
	const put = HIDDEN.exec(inside.trim())?.[1]
	const amount = shape === undefined ? undefined : amountOf(shape, put ?? inside.trim())
	return shape === undefined || amount === undefined
		? { _tag: "Css", css }
		: { _tag: "Known", shape, amount, hidden: put !== undefined }
}

/** The filters a `filter` is: none for an empty one. */
export const readFilters = (css: string): ReadonlyArray<Filter> => {
	const value = css.trim()
	return value === "" || value === "none" ? [] : wordsOf(value).map(readOne)
}

const writeOne = (filter: Filter): string => {
	if (filter._tag === "Css") {
		return filter.css
	}
	const { kind, unit, neutral } = filter.shape
	const amount = `${Math.round(filter.amount * 100) / 100}${unit}`
	return filter.hidden
		? `${kind}(calc(${neutral === 0 ? "" : `${neutral}% + `}0 * ${amount}))`
		: `${kind}(${amount})`
}

/** The `filter` of these: empty when there are none. */
export const writeFilters = (filters: ReadonlyArray<Filter>): string =>
	filters.map(writeOne).join(" ")
