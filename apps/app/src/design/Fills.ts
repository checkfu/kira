import { FIRST_GRADIENT, partsOf, readGradient, runAs, writeGradient } from "./Gradient.ts"
import type { Gradient, GradientKind } from "./Gradient.ts"

// What a layer is painted with, as a stack of fills, the one on top first. It is read from and
// written back to the CSS the layer keeps, and nothing else is stored:
//
// - the solid at the bottom is `background-color`; every fill over it is one layer of
//   `background-image`, with its size, place and repeat in the lists beside it. A solid over
//   another fill is a gradient of one color.
// - a text is painted by its `color` while that is all it has. With more, its fills are its
//   background, cut to its letters, and its color is transparent.
// - a hidden fill stays in its place in the stack with a width of nothing, which CSS draws as
//   nothing. Its own size is written inside that one (see `hiddenSize`), so it is in whatever
//   is copied or exported, and comes back as it was.

/** What one fill paints with. */
export type Paint =
	| { readonly _tag: "Solid"; readonly color: string }
	| { readonly _tag: "Gradient"; readonly gradient: Gradient }
	/** one of the design's files, by its address */
	| { readonly _tag: "Image"; readonly address: string }
	/** CSS the inspector does not show as one of the others */
	| { readonly _tag: "Css"; readonly css: string }

export interface Fill {
	readonly paint: Paint
	readonly hidden: boolean
	/** how large it is drawn, where, and whether it repeats, as CSS writes each */
	readonly size: string
	readonly position: string
	readonly repeat: string
}

/** What CSS takes for a layer of a background that says none of its own. */
const PLAIN = { size: "auto", position: "0% 0%", repeat: "repeat" } as const

type Styles = Readonly<Record<string, string>>

/** The properties a layer's fills are kept in. */
export const FILL_PROPS = [
	"background-color",
	"background-image",
	"background-size",
	"background-position",
	"background-repeat",
] as const
/** Those a text's are: its color, and the cut to its letters. */
export const TEXT_FILL_PROPS = [...FILL_PROPS, "color", "background-clip"] as const

export const solid = (color: string): Fill => ({
	paint: { _tag: "Solid", color },
	hidden: false,
	...PLAIN,
})

export const graded = (gradient: Gradient): Fill => ({
	paint: { _tag: "Gradient", gradient },
	hidden: false,
	...PLAIN,
})

/** A picture covering the layer. */
export const pictured = (address: string): Fill => ({
	paint: { _tag: "Image", address },
	hidden: false,
	size: "cover",
	position: "center",
	repeat: "no-repeat",
})

// ---- A hidden fill's size -------------------------------------------------------------------

/** The sizes that are one word: hidden, each is a width of nothing and its number as the height. */
const SIZE_WORDS = ["cover", "contain", "auto"]

/**
 * The size of a fill that is hidden: nothing wide, with its own size kept in it. A word is its
 * number as the height ("0px 1px" is cover); a width is multiplied by nothing.
 */
const hiddenSize = (size: string): string => {
	const word = SIZE_WORDS.indexOf(size)
	if (word !== -1) {
		return `0px ${word + 1}px`
	}
	const [width = "auto", height = "auto"] = size.split(/\s+(?![^(]*\))/u)
	return width === "auto" ? `0px calc(1 * ${height})` : `calc(0 * ${width}) ${height}`
}

/** The size a hidden fill keeps; undefined for one that is not hidden. */
const shownSize = (size: string): string | undefined => {
	const word = /^0px (\d)px$/u.exec(size)
	if (word !== null) {
		return SIZE_WORDS[Number(word[1]) - 1]
	}
	const tall = /^0px calc\(1 \* (.+)\)$/u.exec(size)
	if (tall !== null) {
		return `auto ${tall[1] ?? "auto"}`
	}
	const wide = /^calc\(0 \* (.+)\) (\S.*)$/u.exec(size)
	return wide === null
		? undefined
		: wide[2] === "auto"
			? (wide[1] ?? "auto")
			: `${wide[1] ?? "auto"} ${wide[2] ?? "auto"}`
}

// ---- Reading --------------------------------------------------------------------------------

const IMAGE = /^url\("(\/api\/files\/[\w-]{1,80})"\)$/u

const paintOf = (css: string): Paint => {
	const address = IMAGE.exec(css)?.[1]
	if (address !== undefined) {
		return { _tag: "Image", address }
	}
	const flat = /^linear-gradient\((.*)\)$/su.exec(css)
	const [color = "", again, ...more] = flat === null ? [] : partsOf(flat[1] ?? "")
	if (color !== "" && color === again && more.length === 0) {
		return { _tag: "Solid", color }
	}
	const gradient = readGradient(css)
	return gradient === undefined ? { _tag: "Css", css } : { _tag: "Gradient", gradient }
}

/** The fill CSS written where a color goes is, when it is a gradient: one pasted there is that gradient. */
export const pastedPaint = (css: string): Paint | undefined =>
	/^(?:repeating-)?(?:linear|radial|conic)-gradient\(.*\)$/isu.test(css.trim())
		? paintOf(css.trim())
		: undefined

const listed = (value: string | undefined): ReadonlyArray<string> =>
	value === undefined || value === "" || value === "none" ? [] : partsOf(value)

/** Whether a text's background is cut to its letters: what it is painted with is its background. */
const cutToLetters = (styles: Styles): boolean => styles["background-clip"] === "text"

// a list shorter than the layers starts over, as CSS has it
const nth = (list: ReadonlyArray<string>, index: number, plain: string) =>
	list[index % Math.max(1, list.length)] ?? plain

/** A layer's fills, the one on top first. */
export const readFills = (styles: Styles, text: boolean): ReadonlyArray<Fill> => {
	const bottom = styles[text && !cutToLetters(styles) ? "color" : "background-color"] ?? ""
	const under = bottom === "" ? [] : [solid(bottom)]
	if (text && !cutToLetters(styles)) {
		return under
	}
	const sizes = listed(styles["background-size"])
	const positions = listed(styles["background-position"])
	const repeats = listed(styles["background-repeat"])
	return [
		...listed(styles["background-image"]).map((css, index): Fill => {
			const size = nth(sizes, index, PLAIN.size)
			const kept = shownSize(size)
			return {
				paint: paintOf(css),
				hidden: kept !== undefined,
				size: kept ?? size,
				position: nth(positions, index, PLAIN.position),
				repeat: nth(repeats, index, PLAIN.repeat),
			}
		}),
		...under,
	]
}

// ---- Writing --------------------------------------------------------------------------------

/** What a paint is as one layer of `background-image`. */
export const paintCss = (paint: Paint): string => {
	switch (paint._tag) {
		case "Solid":
			return `linear-gradient(${paint.color}, ${paint.color})`
		case "Gradient":
			return writeGradient(paint.gradient)
		case "Image":
			return `url("${paint.address}")`
		case "Css":
			return paint.css
	}
}

/** A list for every layer: one value where they agree, and none where that is what CSS takes. */
const listOf = (values: ReadonlyArray<string>, plain: string): string => {
	const [first = plain] = values
	return values.some((each) => each !== first) ? values.join(", ") : first === plain ? "" : first
}

/** The color at the bottom of the stack, when a shown solid is there: it is not an image's layer. */
const bottomOf = (fills: ReadonlyArray<Fill>): string | undefined => {
	const last = fills.at(-1)
	return last === undefined || last.hidden || last.paint._tag !== "Solid"
		? undefined
		: last.paint.color
}

/** The styles that paint a layer with these fills, each property they are kept in; "" clears one. */
export const writeFills = (
	fills: ReadonlyArray<Fill>,
	text: boolean,
): ReadonlyArray<readonly [string, string]> => {
	const bottom = bottomOf(fills)
	const over = bottom === undefined ? fills : fills.slice(0, -1)
	if (text && over.length === 0) {
		return TEXT_FILL_PROPS.map((prop) => [prop, prop === "color" ? (bottom ?? "") : ""] as const)
	}
	const background = [
		["background-color", bottom ?? ""],
		["background-image", over.map((fill) => paintCss(fill.paint)).join(", ")],
		[
			"background-size",
			listOf(
				over.map((fill) => (fill.hidden ? hiddenSize(fill.size) : fill.size)),
				PLAIN.size,
			),
		],
		[
			"background-position",
			listOf(
				over.map((fill) => fill.position),
				PLAIN.position,
			),
		],
		[
			"background-repeat",
			listOf(
				over.map((fill) => fill.repeat),
				PLAIN.repeat,
			),
		],
	] as const
	return text ? [...background, ["color", "transparent"], ["background-clip", "text"]] : background
}

/** The one property a fill's paint is kept in: what changes when only its color does. */
export const homeOf = (
	fills: ReadonlyArray<Fill>,
	index: number,
	text: boolean,
): "color" | "background-color" | "background-image" =>
	index !== fills.length - 1 || bottomOf(fills) === undefined
		? "background-image"
		: text && fills.length === 1
			? "color"
			: "background-color"

/** One fill painted another way: the property that changes, and what it then holds. */
export const repainted = (
	fills: ReadonlyArray<Fill>,
	index: number,
	paint: Paint,
	text: boolean,
) => {
	const home = homeOf(fills, index, text)
	const kept = writeFills(refilled(fills, index, { paint }), text)
	return { home, value: kept.find(([prop]) => prop === home)?.[1] ?? "" }
}

/** Which fill is open, when what is open in the inspector is one (`fill:1`) or a part of one. */
export const fillOpen = (picking: string | null): number | undefined => {
	const index = /^fill:(\d+)(?::|$)/u.exec(picking ?? "")?.[1]
	return index === undefined ? undefined : Number(index)
}

// ---- Changing -------------------------------------------------------------------------------

/** The fills with one of them changed. */
export const refilled = (
	fills: ReadonlyArray<Fill>,
	index: number,
	change: Partial<Fill>,
): ReadonlyArray<Fill> => fills.map((fill, at) => (at === index ? { ...fill, ...change } : fill))

/** One more fill, on top. Over others it lets them through, so adding it does not cover them. */
export const added = (fills: ReadonlyArray<Fill>): ReadonlyArray<Fill> => [
	solid(fills.length === 0 ? "#d4d4d8" : "#00000033"),
	...fills,
]

/** The fills painted this color: the one on top takes it when it is a color, else one more goes over it. */
export const paintedOver = (fills: ReadonlyArray<Fill>, color: string): ReadonlyArray<Fill> => {
	const top = fills.findIndex((fill) => !fill.hidden)
	return fills[top]?.paint._tag === "Solid"
		? refilled(fills, top, { paint: { _tag: "Solid", color } })
		: [solid(color), ...fills]
}

/** The list with the one at `from` carried to `to`. */
export const carried = <A>(list: ReadonlyArray<A>, from: number, to: number): ReadonlyArray<A> => {
	const moved = list[from]
	return moved === undefined || to < 0 || to >= list.length
		? list
		: list.filter((_, index) => index !== from).toSpliced(to, 0, moved)
}

/** The kinds a fill can be turned into; a picture is added as one. */
export const FILL_KINDS = ["Solid", "Linear", "Radial", "Circle", "Conic"] as const
export type FillKind = (typeof FILL_KINDS)[number]

/** Which of them a paint is; undefined for a picture and for CSS. */
export const fillKindOf = (paint: Paint): FillKind | undefined =>
	paint._tag === "Solid"
		? "Solid"
		: paint._tag === "Gradient"
			? paint.gradient.shape._tag
			: undefined

const gradientOf = (paint: Paint, kind: GradientKind): Gradient => {
	if (paint._tag === "Gradient") {
		return runAs(paint.gradient, kind)
	}
	const [first, ...rest] = FIRST_GRADIENT.stops
	return runAs(
		paint._tag === "Solid" && first !== undefined
			? { ...FIRST_GRADIENT, stops: [{ ...first, color: paint.color }, ...rest] }
			: FIRST_GRADIENT,
		kind,
	)
}

/** The same fill as another kind, keeping what colors it has. */
export const paintedAs = (paint: Paint, kind: FillKind): Paint =>
	fillKindOf(paint) === kind
		? paint
		: kind === "Solid"
			? {
					_tag: "Solid",
					color:
						(paint._tag === "Gradient" ? paint.gradient.stops[0]?.color : undefined) ?? "#d4d4d8",
				}
			: { _tag: "Gradient", gradient: gradientOf(paint, kind) }
