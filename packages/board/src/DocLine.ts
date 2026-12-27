/** The most characters of a line a search shows, with the dots that say it goes on. */
const SHOWN = 120

const MARKS = /^(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)+/u

const wordsOf = (asked: string): ReadonlyArray<string> =>
	asked
		.trim()
		.toLowerCase()
		.split(/\s+/u)
		.filter((word) => word !== "")

/** A line as it reads: without the marks markdown puts before it. */
const readAs = (line: string): string => line.trim().replace(MARKS, "").trim()

/** Keeps a long line to the stretch that holds its first word asked. */
const keptTo = (line: string, words: ReadonlyArray<string>): string => {
	if (line.length <= SHOWN) {
		return line
	}
	const held = line.toLowerCase()
	const at = Math.min(...words.flatMap((word) => (held.includes(word) ? [held.indexOf(word)] : [])))
	const from = Math.max(0, Math.min(at - 40, line.length - SHOWN))
	const to = Math.min(line.length, from + SHOWN)
	return `${from > 0 ? "…" : ""}${line.slice(from, to).trim()}${to < line.length ? "…" : ""}`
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
		const held = line.toLowerCase()
		return every
			? words.every((word) => held.includes(word))
			: words.some((word) => held.includes(word))
	}
	const line = lines.find((each) => holds(each, true)) ?? lines.find((each) => holds(each, false))
	return line === undefined ? undefined : keptTo(line, words)
}

/** A line cut into the parts that are the words asked and the parts that are not, in order. */
export const markedParts = (
	line: string,
	asked: string,
): ReadonlyArray<{ readonly text: string; readonly marked: boolean }> => {
	const words = wordsOf(asked)
	const held = line.toLowerCase()
	const marked = Array.from({ length: line.length }, () => false)
	for (const word of words) {
		for (let at = held.indexOf(word); at >= 0; at = held.indexOf(word, at + word.length)) {
			for (let i = at; i < at + word.length; i++) {
				marked[i] = true
			}
		}
	}
	const parts: Array<{ text: string; marked: boolean }> = []
	for (let i = 0; i < line.length; i++) {
		const last = parts.at(-1)
		if (last !== undefined && last.marked === marked[i]) {
			last.text += line.charAt(i)
		} else {
			parts.push({ text: line.charAt(i), marked: marked[i] === true })
		}
	}
	return parts
}
