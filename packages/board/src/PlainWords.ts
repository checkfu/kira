import { nextAt } from "./NextAt.ts"

// A block's words without the marks of its markdown, as a comment quotes them. Each mark is closed by
// the first that can close it on its line, and a text of marks that nothing closes is gone through
// once, not once from every mark in it.

const LINE_ENDS = /[\n\r\u2028\u2029]/gu

/**
 * Each code span as its words. A run of backticks is closed by as many of them; where its line has
 * no such run, by the most there are, and the rest of the run is words.
 */
const withoutTicks = (text: string): string => {
	const runs = Array.from(text.matchAll(/`+|[\n\r\u2028\u2029]/gu), ({ 0: found, index }) => ({
		at: index,
		length: found.startsWith("`") ? found.length : 0,
		/** the longest run after it on its line */
		after: 0,
	}))
	for (let index = runs.length - 2; index >= 0; index -= 1) {
		const run = runs[index]
		const next = runs[index + 1]
		if (run !== undefined && next !== undefined && next.length > 0) {
			run.after = Math.max(next.length, next.after)
		}
	}
	const kept: Array<string> = []
	let from = 0
	let at = 0
	let start = 0
	for (let run = runs[at]; run !== undefined; run = runs[at]) {
		start = Math.max(start, run.at)
		const left = run.at + run.length - start
		// what the run can close by itself, with a backtick between
		const own = Math.floor((left - 1) / 2)
		const length = left <= run.after ? left : Math.min(left - 1, Math.max(run.after, own))
		if (length < 1) {
			at += 1
			continue
		}
		let end = start + length + 1
		if (length > own) {
			do {
				at += 1
			} while ((runs[at]?.length ?? length) < length)
			end = runs[at]?.at ?? text.length
		}
		kept.push(text.slice(from, start), text.slice(start + length, end))
		start = end + length
		from = start
	}
	return `${kept.join("")}${text.slice(from)}`
}

/** Words between two of the same mark, without them. `closing` finds each mark where it can close. */
const withoutPairs = (
	text: string,
	opening: RegExp,
	closing: ReadonlyArray<readonly [mark: string, closes: RegExp]>,
): string => {
	const lineEnd = nextAt(text, LINE_ENDS)
	const closeAt = new Map(closing.map(([mark, closes]) => [mark, nextAt(text, closes)]))
	const kept: Array<string> = []
	let from = 0
	opening.lastIndex = 0
	for (let found = opening.exec(text); found !== null; found = opening.exec(text)) {
		const mark = found[0]
		const words = found.index + mark.length
		const end = closeAt.get(mark)?.(words + 1) ?? text.length
		if (end < Math.min(lineEnd(words), text.length)) {
			kept.push(text.slice(from, found.index), text.slice(words, end))
			from = end + mark.length
			opening.lastIndex = from
		} else {
			opening.lastIndex = found.index + 1
		}
	}
	return `${kept.join("")}${text.slice(from)}`
}

const STRONG = /(?:\*\*|__|~~)(?=\S)/gu
const STRONG_ENDS = [
	["**", /(?<=\S)\*\*/gu],
	["__", /(?<=\S)__/gu],
	["~~", /(?<=\S)~~/gu],
] as const
const SLANT = /(?<![\w\\])[*_](?=\S)/gu
const SLANT_ENDS = [
	["*", /(?<=\S)\*(?!\w)/gu],
	["_", /(?<=\S)_(?!\w)/gu],
] as const

/** A picture or a link; or words in brackets alone, with no second group: read past, they are kept. */
const PICTURE_OR_LINK = /!?\[([^\]]*)(\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\))?/gu
const ESCAPED = /\\([\\`*_{}[\]()#+\-.!|<>~])/gu

/** Markdown's words without its marks: code, links and pictures, bold, struck and slanted words, escapes. */
export const plainWords = (markdown: string): string => {
	const linked = withoutTicks(markdown).replaceAll(
		PICTURE_OR_LINK,
		(found, words: string, target?: string) => (target === undefined ? found : words),
	)
	const upright = withoutPairs(withoutPairs(linked, STRONG, STRONG_ENDS), SLANT, SLANT_ENDS)
	return upright.replaceAll(ESCAPED, "$1")
}
