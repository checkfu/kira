// Marks in a plain Markdown field: a textarea whose text is kept as typed, such as a record's
// description. Mod+B, Mod+I and Mod+K write the marks around the selection, as the block editor
// puts them on its text, and take them off again when the selection is already marked. The marks
// are written so that a doc's reader reads them back (see `toMarkdown` in Blocks.ts): a space at
// either end of the selection stays outside them, and italic in the middle of a word is `*`,
// where `_` would be read as text.

/** A mark a field writes around its selection. */
export type FieldMark = "bold" | "italic" | "link"

/** A field's text after a mark, and what is selected in it. */
export interface Wrapped {
	readonly text: string
	readonly start: number
	readonly end: number
}

const inWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char)

/** How many of `char` run back from `at` (before it), or on from it (after it). */
const runOf = (text: string, at: number, char: string, step: 1 | -1) => {
	let count = 0
	while (text[step === 1 ? at + count : at - 1 - count] === char) count += 1
	return count
}

/**
 * Whether the words between `start` and `end` are marked with `char` delimiters: for bold two of
 * them on each side (`**`, or `***` with italic too), for italic one (`*`, or `***` with bold too).
 */
const markedBy = (text: string, start: number, end: number, char: string, mark: "bold" | "italic") => {
	const before = runOf(text, start, char, -1)
	const after = runOf(text, end, char, 1)
	return mark === "bold" ? before >= 2 && after >= 2 : before % 2 === 1 && after % 2 === 1
}

/** A link's text and address, when `inner` is a whole link. */
const WHOLE_LINK = /^\[([^\]]*)\]\([^)\s]*\)$/u
/** What follows a link's text: its address. */
const ADDRESS = /^\]\([^)\s]*\)/u

/**
 * The text after Mod+B (bold), Mod+I (italic) or Mod+K (link) with `start` to `end` selected. A
 * selection is wrapped and stays selected, so a second press takes the marks off; a selection
 * already marked (its delimiters just outside it, or its first and last characters) loses them.
 * With nothing selected, the pair goes in with the caret between. A link's address is left for
 * the person to type: the caret goes between its parentheses.
 */
export const wrapped = (text: string, start: number, end: number, mark: FieldMark): Wrapped => {
	const from = Math.min(start, end)
	const chosen = text.slice(from, Math.max(start, end))
	// the spaces at either end of the selection stay outside the marks
	const lead = chosen.length - chosen.trimStart().length
	const s = from + lead
	const e = s + chosen.trim().length
	const inner = text.slice(s, e)
	const before = text.slice(0, s)
	const after = text.slice(e)
	if (mark === "link") {
		const address = ADDRESS.exec(after)
		if (text[s - 1] === "[" && address !== null) {
			return { text: `${text.slice(0, s - 1)}${inner}${after.slice(address[0].length)}`, start: s - 1, end: e - 1 }
		}
		const whole = WHOLE_LINK.exec(inner)
		if (whole !== null) {
			return { text: `${before}${whole[1]}${after}`, start: s, end: s + whole[1]!.length }
		}
		const caret = s === e ? s + 1 : e + 3
		return { text: `${before}[${inner}]()${after}`, start: caret, end: caret }
	}
	const width = mark === "bold" ? 2 : 1
	for (const char of ["*", "_"]) {
		if (s !== e && markedBy(text, s, e, char, mark)) {
			return { text: `${text.slice(0, s - width)}${inner}${text.slice(e + width)}`, start: s - width, end: e - width }
		}
		const opens = char.repeat(width)
		if (inner.length > 2 * width && inner.startsWith(opens) && inner.endsWith(opens) && markedBy(inner, width, inner.length - width, char, mark)) {
			const words = inner.slice(width, -width)
			return { text: `${before}${words}${after}`, start: s, end: s + words.length }
		}
	}
	// `_` can't open or close against a letter or a digit: italic there is `*`
	const delimiter = mark === "bold" ? "**" : inWord(before.at(-1)) || inWord(after[0]) ? "*" : "_"
	return {
		text: `${before}${delimiter}${inner}${delimiter}${after}`,
		start: s + delimiter.length,
		end: e + delimiter.length,
	}
}
