import { searchFold } from "./SearchTerms.ts"

/** The most characters of a line a search shows, with the dots that say it goes on. */
const SHOWN = 120

const MARKS = /^(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)+/u

const wordsOf = (asked: string): ReadonlyArray<string> =>
	searchFold(asked.trim())
		.split(/\s+/u)
		.filter((word) => word !== "")

/** A line as it reads: without the marks markdown puts before it. */
const readAs = (line: string): string => line.trim().replace(MARKS, "").trim()

// Lowercase can be longer than the original, as in İ → i plus a combining dot.
export const matchOffset = (line: string, asked: string | ReadonlyArray<string>): number => {
	const held = searchFold(line)
	const terms = typeof asked === "string" ? wordsOf(asked) : asked.map(searchFold)
	const places = terms.map((word) => held.indexOf(word)).filter((at) => at >= 0)
	const offset = places.length === 0 ? 0 : Math.min(...places)
	if (held.length === line.length) {
		return offset
	}
	let original = 0
	let lower = 0
	for (const letter of line) {
		lower += letter.toLowerCase().length
		if (lower > offset) {
			break
		}
		original += letter.length
	}
	return original
}

export const previewSlice = (line: string, from: number, to: number): string =>
	`${from > 0 ? "…" : ""}${line
		.slice(from, to)
		.replaceAll(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/gu, "")
		.trim()}${to < line.length ? "…" : ""}`

/** Keeps a long line to the stretch that holds its first word asked. */
const keptTo = (line: string, asked: string): string => {
	if (line.length <= SHOWN) {
		return line
	}
	const from = Math.max(0, Math.min(matchOffset(line, asked) - 40, line.length - SHOWN))
	return previewSlice(line, from, from + SHOWN)
}

/**
 * The line of a doc's text a search shows under its title: the first that holds each word asked,
 * else the first that holds any of them. None when no line does (the title was what matched).
 */
export const lineHolding = (
	text: string,
	asked: string,
	format: "markdown" | "plain" = "markdown",
): string | undefined => {
	const words = wordsOf(asked)
	if (words.length === 0) {
		return undefined
	}
	const lines = text
		.split("\n")
		.map((line) => (format === "markdown" ? readAs(line) : line.trim()))
		.filter((line) => line !== "")
	const holds = (line: string, every: boolean) => {
		const held = searchFold(line)
		return every
			? words.every((word) => held.includes(word))
			: words.some((word) => held.includes(word))
	}
	const line = lines.find((each) => holds(each, true)) ?? lines.find((each) => holds(each, false))
	return line === undefined ? undefined : keptTo(line, asked)
}

/** A line cut into the parts that are the words asked and the parts that are not, in order. */
export const markedParts = (
	line: string,
	asked: string,
): ReadonlyArray<{ readonly text: string; readonly marked: boolean }> => {
	const words = wordsOf(asked)
	const held = searchFold(line)
	const marked = Array.from({ length: held.length }, () => false)
	for (const word of words) {
		for (let at = held.indexOf(word); at >= 0; at = held.indexOf(word, at + word.length)) {
			for (let i = at; i < at + word.length; i++) {
				marked[i] = true
			}
		}
	}
	const parts: Array<{ text: string; marked: boolean }> = []
	let offset = 0
	for (const letter of line) {
		const end = offset + letter.toLowerCase().length
		const match = marked[offset] === true || (end > offset + 1 && marked[end - 1] === true)
		offset = end
		const last = parts.at(-1)
		if (last !== undefined && last.marked === match) {
			last.text += letter
		} else {
			parts.push({ text: letter, marked: match })
		}
	}
	return parts
}
