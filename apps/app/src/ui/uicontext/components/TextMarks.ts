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
	while (text[step === 1 ? at + count : at - 1 - count] === char) {
		count += 1
	}
	return count
}

/**
 * Whether the words between `start` and `end` are marked with `char` delimiters: for bold two of
 * them on each side (`**`, or `***` with italic too), for italic one (`*`, or `***` with bold too).
 */
const markedBy = (
	text: string,
	start: number,
	end: number,
	char: string,
	mark: "bold" | "italic",
) => {
	const before = runOf(text, start, char, -1)
	const after = runOf(text, end, char, 1)
	return mark === "bold" ? before >= 2 && after >= 2 : before % 2 === 1 && after % 2 === 1
}

/** A run of one delimiter character in a line: where it starts and how long it is. */
interface Run {
	readonly at: number
	readonly length: number
}

/** Whether a run of `char` can stand for `mark`: two or more for bold, an odd count for italic. */
const runIsMark = (length: number, mark: "bold" | "italic") =>
	mark === "bold" ? length >= 2 : length % 2 === 1

/**
 * The runs of `char` in `line` that open or close `mark`, paired left to right. A `_` between two
 * letters is a word's, and a `*` that starts a line before a space is a list's: neither is a mark.
 * Spaces just inside a pair do not stop it pairing: a field's "** word**" is a pair typed with a
 * space in it, which `tidied` and the next press put right.
 */
const pairsIn = (line: string, char: string, mark: "bold" | "italic") => {
	const pairs: Array<{ readonly open: Run; readonly close: Run }> = []
	let open: Run | null = null
	let at = 0
	while (at < line.length) {
		if (line[at] !== char) {
			at += 1
			continue
		}
		const length = runOf(line, at, char, 1)
		const inWords = char === "_" && inWord(line[at - 1]) && inWord(line[at + length])
		const bullet =
			char === "*" && length === 1 && line.slice(0, at).trim() === "" && line[at + 1] === " "
		if (runIsMark(length, mark) && !inWords && !bullet) {
			if (open === null) {
				open = { at, length }
			} else {
				pairs.push({ open, close: { at, length } })
				open = null
			}
		}
		at += length
	}
	return { pairs, open }
}

/** The line `at` is in: where it starts in `text`, and its text up to `at`. */
const lineBefore = (text: string, at: number) => {
	const start = text.lastIndexOf("\n", at - 1) + 1
	return { start, line: text.slice(start, at) }
}

/**
 * A press with nothing selected, the caret just before the closing delimiter of a pair of this
 * mark: the caret steps past it, so the words typed next are plain. A pair with nothing in it (the
 * mark pressed twice, or around spaces only) goes, its spaces kept; spaces just inside a pair are
 * moved outside it, as a reader would not read "** word**" as bold. Null when the caret is not at
 * a pair's end.
 */
const steppedOut = (text: string, at: number, mark: "bold" | "italic"): Wrapped | null => {
	const width = mark === "bold" ? 2 : 1
	for (const char of ["*", "_"]) {
		const closing = runOf(text, at, char, 1)
		if (closing === 0 || !runIsMark(closing, mark)) {
			continue
		}
		const { start, line } = lineBefore(text, at)
		const { open } = pairsIn(line, char, mark)
		if (open === null) {
			continue
		}
		const opens = start + open.at
		if (open.length !== width || closing !== width) {
			// bold and italic together: past this mark's part of the run, or past the whole run for
			// italic, which closes outside bold
			const past = mark === "bold" ? width : closing
			return { text, start: at + past, end: at + past }
		}
		const inner = text.slice(opens + width, at)
		const words = inner.trim()
		const rest = text.slice(at + width)
		if (words === "") {
			const next = `${text.slice(0, opens)}${inner}${rest}`
			const caret = opens + inner.length
			return { text: next, start: caret, end: caret }
		}
		const lead = inner.slice(0, inner.length - inner.trimStart().length)
		const trail = inner.slice(inner.trimEnd().length)
		const delimiter = char.repeat(width)
		const kept = `${text.slice(0, opens)}${lead}${delimiter}${words}${delimiter}${trail}`
		return { text: `${kept}${rest}`, start: kept.length, end: kept.length }
	}
	return null
}

/** A link's text open before the caret: "[" and what follows it, up to the caret. */
const LINK_TEXT_OPEN = /\[[^\]\n]*$/u
/** A link's address open before the caret: its text, "](" and what follows it, up to the caret. */
const LINK_ADDRESS_OPEN = /\[[^\]\n]*\]\([^)\s]*$/u

/**
 * Mod+K with nothing selected inside a link, as `steppedOut` does for bold and italic: at the end
 * of its text the caret goes on into its address, and at the end of its address past it. A link
 * with neither text nor address ("[]()", Mod+K pressed twice) goes. Null anywhere else.
 */
const linkSteppedOut = (text: string, at: number): Wrapped | null => {
	const { line } = lineBefore(text, at)
	const after = text.slice(at)
	if (after.startsWith("](") && LINK_TEXT_OPEN.test(line)) {
		if (text[at - 1] === "[" && after.startsWith("]()")) {
			return { text: `${text.slice(0, at - 1)}${after.slice(3)}`, start: at - 1, end: at - 1 }
		}
		return { text, start: at + 2, end: at + 2 }
	}
	if (after.startsWith(")") && LINK_ADDRESS_OPEN.test(line)) {
		return { text, start: at + 1, end: at + 1 }
	}
	return null
}

/** A line of delimiters and spaces only: a rule across the page, not marks. */
const RULE = /^\s*([*_])(\s*\1){2,}\s*$/u

/**
 * A field's text with its mistyped pairs put right, as it is left: a pair with nothing in it, or
 * spaces only, goes (its spaces kept), and a pair with spaces just inside it at one end has them
 * moved outside. A pair with spaces inside at both ends is left as it is: "a * b * c" is
 * arithmetic, not italic.
 */
export const tidied = (text: string): string =>
	text
		.split("\n")
		.map((line) => {
			if (RULE.test(line)) {
				return line
			}
			// a bold pair with nothing in it reads as one run of four, between spaces
			let next = line.replaceAll(/(^|\s)(?:\*{4}|_{4})(?=\s|$)/gu, "$1")
			for (const mark of ["bold", "italic"] as const) {
				const width = mark === "bold" ? 2 : 1
				for (const char of ["*", "_"]) {
					// from the last pair back, so the places of the ones before stay where they are
					for (const { open, close } of pairsIn(next, char, mark).pairs.toReversed()) {
						if (open.length !== width || close.length !== width) {
							continue
						}
						const inner = next.slice(open.at + width, close.at)
						const words = inner.trim()
						const lead = inner.slice(0, inner.length - inner.trimStart().length)
						const trail = inner.slice(inner.trimEnd().length)
						const put =
							words === ""
								? inner
								: lead !== "" && trail !== ""
									? null
									: lead === "" && trail === ""
										? null
										: `${lead}${char.repeat(width)}${words}${char.repeat(width)}${trail}`
						if (put !== null) {
							next = `${next.slice(0, open.at)}${put}${next.slice(close.at + width)}`
						}
					}
				}
			}
			return next
		})
		.join("\n")

/** A link's text and address, when `inner` is a whole link. */
const WHOLE_LINK = /^\[([^\]]*)\]\([^)\s]*\)$/u
/** What follows a link's text: its address. */
const ADDRESS = /^\]\([^)\s]*\)/u

/**
 * The text after Mod+B (bold), Mod+I (italic) or Mod+K (link) with `start` to `end` selected. A
 * selection is wrapped and stays selected, so a second press takes the marks off; a selection
 * already marked (its delimiters just outside it, or its first and last characters) loses them.
 * With nothing selected, the pair goes in with the caret between; at the end of a pair of this
 * mark, the caret steps out of it instead (see `steppedOut`). A link's address is left for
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
	if (mark === "link" && s === e) {
		const out = linkSteppedOut(text, s)
		if (out !== null) {
			return out
		}
	}
	if (mark === "link") {
		const address = ADDRESS.exec(after)
		if (text[s - 1] === "[" && address !== null) {
			return {
				text: `${text.slice(0, s - 1)}${inner}${after.slice(address[0].length)}`,
				start: s - 1,
				end: e - 1,
			}
		}
		const whole = WHOLE_LINK.exec(inner)
		if (whole !== null) {
			return { text: `${before}${whole[1]}${after}`, start: s, end: s + (whole[1] ?? "").length }
		}
		const caret = s === e ? s + 1 : e + 3
		return { text: `${before}[${inner}]()${after}`, start: caret, end: caret }
	}
	if (s === e) {
		const out = steppedOut(text, s, mark)
		if (out !== null) {
			return out
		}
	}
	const width = mark === "bold" ? 2 : 1
	for (const char of ["*", "_"]) {
		if (s !== e && markedBy(text, s, e, char, mark)) {
			return {
				text: `${text.slice(0, s - width)}${inner}${text.slice(e + width)}`,
				start: s - width,
				end: e - width,
			}
		}
		const opens = char.repeat(width)
		if (
			inner.length > 2 * width &&
			inner.startsWith(opens) &&
			inner.endsWith(opens) &&
			markedBy(inner, width, inner.length - width, char, mark)
		) {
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
