import type { TextStyle } from "./Scene.ts"

// How wide words are, and where their lines break: one answer for the canvas, for what a shape
// must hold and for an export, so a line never breaks in one place and not in another. A browser
// measures with the font itself; with no browser (a test, a server) an average glyph width stands in.

type Measured = Pick<TextStyle, "family" | "size" | "weight" | "letterSpacing"> & {
	readonly italic?: boolean | undefined
}

/** The average glyph's share of the font size, where the font can't be asked. */
const AVERAGE = 0.52

/** How many measured texts are kept: typing in one label asks for the others' again at every key. */
const KEPT = 5000

let pen: CanvasRenderingContext2D | null | undefined
const widths = new Map<string, number>()
const wraps = new Map<string, ReadonlyArray<string>>()

/** The browser's own measure, made when first asked for; null where there is none. */
const measurer = () => {
	if (pen !== undefined) {
		return pen
	}
	pen = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d")
	return pen
}

/** Measures everything afresh: a font has arrived, and what stood in for it was measured till now. */
export const forgetMeasures = () => {
	widths.clear()
	wraps.clear()
}

/** Keeps an answer, starting over once there are too many. */
const keep = <A>(held: Map<string, A>, key: string, value: A): A => {
	if (held.size >= KEPT) {
		held.clear()
	}
	held.set(key, value)
	return value
}

// the same stack the canvas draws words in, so a missing font falls back to the same one
const fontOf = (font: Measured) =>
	`${font.italic === true ? "italic " : ""}${font.weight} ${font.size}px ${font.family}, Inter, ui-sans-serif, system-ui, sans-serif`

/** How wide one line of text is, in the canvas's units. */
export const textWidth = (text: string, font: Measured): number => {
	if (text === "") {
		return 0
	}
	const spacing = Array.from(text).length * font.letterSpacing
	const ctx = measurer()
	if (ctx === null) {
		return text.length * font.size * AVERAGE + spacing
	}
	const face = fontOf(font)
	const key = `${face}\n${text}`
	const known = widths.get(key)
	if (known !== undefined) {
		return known + spacing
	}
	ctx.font = face
	return keep(widths, key, ctx.measureText(text).width) + spacing
}

// what a line may break after: a run of spaces, a hyphen before a letter, any ideograph
const PIECES =
	/[぀-ヿ㐀-鿿가-힯]\s*|(?:[^\s\-぀-ヿ㐀-鿿가-힯]|-(?!\p{L}))+(?:-(?=\p{L}))?\s*|-\s*|\s+/gu

/**
 * The lines `text` breaks into to fit `width`: at spaces, after a hyphen, and inside a word only
 * when the word alone is wider than the line. Spaces at a break are left off its end.
 */
export const wrapLines = (text: string, width: number, font: Measured): ReadonlyArray<string> => {
	const key = `${width} ${font.letterSpacing} ${fontOf(font)}\n${text}`
	const known = wraps.get(key)
	if (known !== undefined) {
		return known
	}
	const fits = (line: string) => textWidth(line.trimEnd(), font) <= width
	const lines = text.split("\n").flatMap((para) => {
		const out: Array<string> = []
		let line = ""
		for (const piece of para.match(PIECES) ?? []) {
			if (fits(line + piece)) {
				line += piece
				continue
			}
			if (line.trim() !== "") {
				out.push(line.trimEnd())
				line = ""
			}
			if (fits(line + piece)) {
				line += piece
				continue
			}
			// a word wider than the line breaks where it must; a line holds one letter at least
			for (const letter of piece) {
				if (line !== "" && !fits(line + letter)) {
					out.push(line.trimEnd())
					line = ""
				}
				line += letter
			}
		}
		return [...out, line.trimEnd()]
	})
	return keep(wraps, key, lines)
}
