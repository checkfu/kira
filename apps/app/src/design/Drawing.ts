// A drawing's look: the stroke, its width and the fill set on its outermost svg element, which
// every shape in it takes unless it sets its own. Only that one element's attributes are read and
// written; the markup inside is left as it was.
import { stillMarkup } from "@kira/board/CanvasHtml"
import type { CanvasChange } from "@kira/board/Designs"

/** The attributes the inspector shows for a drawing. */
export const LOOKS = ["stroke", "stroke-width", "fill"] as const
export type Look = (typeof LOOKS)[number]

const ROOT = /^(\s*<svg\b)([^>]*?)(\/?>)/u
const ATTRIBUTE = /\s([^\s"'=<>/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/gu

/** What a look may be set to: a color, a number or a length, as svg reads them; nothing else. A
 * slash only between spaces, before a color's alpha, so it never makes an address. */
const SAFE = /^(?:[#a-zA-Z0-9(),.%\s-]|\s\/\s)*$/u

const unquoted = (value: string | undefined) =>
	value === undefined
		? ""
		: value.startsWith('"') || value.startsWith("'")
			? value.slice(1, -1)
			: value

/** A drawing's stroke, stroke width and fill, "" for one it doesn't set; undefined when it is no svg. */
export const lookOf = (content: string): Readonly<Record<Look, string>> | undefined => {
	const root = ROOT.exec(content)
	if (root === null) {
		return undefined
	}
	const set = new Map(
		[...(root[2] ?? "").matchAll(ATTRIBUTE)].map((each) => [
			each[1]?.toLowerCase(),
			unquoted(each[2]),
		]),
	)
	return {
		stroke: set.get("stroke") ?? "",
		"stroke-width": set.get("stroke-width") ?? "",
		fill: set.get("fill") ?? "",
	}
}

/**
 * The drawing with one look set on its outermost svg, or taken off it when "" is given. A drawing
 * that is no svg, or a value that is not a plain color, number or length, leaves it as it was.
 */
export const withLook = (content: string, look: Look, value: string): string => {
	const root = ROOT.exec(content)
	const given = value.trim()
	if (root === null || !SAFE.test(given)) {
		return content
	}
	const [whole, start = "", attributes = "", end = ""] = root
	const others = [...attributes.matchAll(ATTRIBUTE)].filter(
		(each) => each[1]?.toLowerCase() !== look,
	)
	const kept = others.map((each) => each[0]).join("")
	const added = given === "" ? "" : ` ${look}="${given}"`
	return `${start}${kept}${added}${end}${content.slice(whole.length)}`
}

/**
 * The drawing as a file of its own: its markup with the name an svg has outside a page, and with
 * `size` its width and height in pixels, in place of any it says. Undefined when it is no svg.
 */
export const standing = (
	content: string,
	size?: { readonly width: number; readonly height: number },
): string | undefined => {
	const root = ROOT.exec(content)
	if (root === null) {
		return undefined
	}
	const [whole, start = "", attributes = "", end = ""] = root
	const kept = [...attributes.matchAll(ATTRIBUTE)].filter((each) => {
		const name = each[1]?.toLowerCase()
		return name !== "xmlns" && (size === undefined || (name !== "width" && name !== "height"))
	})
	const sized =
		size === undefined ? "" : ` width="${round(size.width)}" height="${round(size.height)}"`
	return stillMarkup(
		`${start.trimStart()} xmlns="http://www.w3.org/2000/svg"${sized}${kept.map((each) => each[0]).join("")}${end}${content.slice(whole.length)}`,
	)
}

const VIEW_BOX = /\sviewBox\s*=\s*("[^"]*"|'[^']*')/u

/** A drawing's viewBox, read off its outermost svg; undefined when it has none to read. */
export const viewBoxOf = (content: string) => {
	const root = ROOT.exec(content)
	const read = VIEW_BOX.exec(root?.[2] ?? "")
	const numbers = unquoted(read?.[1])
		.trim()
		.split(/[\s,]+/u)
		.map(Number)
	const [x, y, width, height] = numbers
	return numbers.length !== 4 ||
		x === undefined ||
		y === undefined ||
		width === undefined ||
		height === undefined ||
		!numbers.every(Number.isFinite) ||
		width <= 0 ||
		height <= 0
		? undefined
		: { x, y, width, height }
}

/** svg draws a stroke 1 wide when none is set; undefined for a width it can't read as a number. */
const strokeWidthOf = (given: string | undefined) => {
	const read = Number.parseFloat(given === undefined || given === "" ? "1" : given)
	return Number.isFinite(read) && read >= 0 ? read : undefined
}

/** A drawing with its stroke width set, and how far its viewBox grew on every side. */
export interface Stroked {
	readonly content: string
	readonly by: number
}

/**
 * The drawing with its stroke width set, and its viewBox grown, or shrunk, by half the change on
 * every side, so a wider stroke isn't cut off at the drawing's edge; `by` says by how much, in
 * the drawing's own units. A stroke width svg can't read as a number leaves the viewBox as it was.
 */
export const withStrokeWidth = (content: string, value: string): Stroked => {
	const set = withLook(content, "stroke-width", value)
	const box = viewBoxOf(set)
	const was = strokeWidthOf(lookOf(content)?.["stroke-width"])
	const now = strokeWidthOf(lookOf(set)?.["stroke-width"])
	if (set === content || box === undefined || was === undefined || now === undefined) {
		return { content: set, by: 0 }
	}
	const by = Math.ceil(now / 2) - Math.ceil(was / 2)
	if (by === 0 || box.width + 2 * by <= 0 || box.height + 2 * by <= 0) {
		return { content: set, by: 0 }
	}
	const grown = `${box.x - by} ${box.y - by} ${box.width + 2 * by} ${box.height + 2 * by}`
	const root = ROOT.exec(set)
	const [whole = "", start = "", attributes = "", end = ""] = root ?? []
	return {
		content: `${start}${attributes.replace(VIEW_BOX, ` viewBox="${grown}"`)}${end}${set.slice(whole.length)}`,
		by,
	}
}

type Change = typeof CanvasChange.Type

/** A length written in pixels, as a number; undefined for any other. */
const pixels = (value: string | undefined) => {
	const read = /^(-?\d+(?:\.\d+)?)px$/u.exec(value ?? "")
	return read === null ? undefined : Number(read[1])
}

/** Kept to a hundredth of a pixel, so growing and shrinking back comes back to the same. */
const round = (value: number) => Math.round(value * 100) / 100

/**
 * The changes that give a drawing new content whose viewBox is now `box`, said in its old
 * viewBox's units from that one's corner, and its layer the size and place to match: drawn at
 * the same scale, the part that stayed in the same place. Sizes and offsets not in pixels stay.
 */
export const refitted = (
	layer: {
		readonly id: string
		readonly content: string
		readonly styles: Readonly<Record<string, string>>
	},
	content: string,
	box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): ReadonlyArray<Change> => {
	const was = viewBoxOf(layer.content)
	const placed = layer.styles.position === "absolute" || layer.styles.position === "fixed"
	const sides = [
		["width", "left", was?.width, box.x, box.width],
		["height", "top", was?.height, box.y, box.height],
	] as const
	const styled = sides.flatMap(([size, offset, units, from, span]) => {
		const now = pixels(layer.styles[size])
		const at = pixels(layer.styles[offset])
		if (units === undefined || now === undefined) {
			return []
		}
		const scale = now / units
		const style = (prop: string, value: number, old: number) =>
			round(value) === old
				? []
				: [{ _tag: "SetStyle" as const, layer: layer.id, prop, value: `${round(value)}px` }]
		return [
			...style(size, span * scale, now),
			...(placed && at !== undefined ? style(offset, at + from * scale, at) : []),
		]
	})
	return content === layer.content && styled.length === 0
		? []
		: [{ _tag: "SetLayer", layer: layer.id, slot: "content", value: content }, ...styled]
}

/**
 * The drawing with its fill and stroke changed for each other. svg fills with black when no fill
 * is set, and draws no stroke when none is: that is what each becomes when the other had none.
 */
export const lookSwapped = (content: string): string => {
	const look = lookOf(content)
	return look === undefined
		? content
		: withLook(
				withLook(content, "stroke", look.fill === "" ? "#000000" : look.fill),
				"fill",
				look.stroke === "" ? "none" : look.stroke,
			)
}
