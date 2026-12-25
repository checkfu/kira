import { spokenAnswer } from "./Spoken.ts"

// What is said and heard in a call with a bot, as words: an answer in sentences, said while it is
// still being written, and what a person said over it, told from the bot's own voice in their mic.

/** Where a sentence ends and another begins. */
const BETWEEN = /(?<=[.!?…。！？])\s+/u

/** A mark in a line still being written that may yet change how what follows it reads. */
const UNSETTLED = /\*\*|[`[|]/u

/**
 * The sentences of an answer that can be said now. While it is still coming in (`whole` false), its
 * last line is held back from the first mark that may yet close, and its last sentence until another
 * begins, so nothing is said that the next words would change.
 */
export const sentencesOf = (markdown: string, whole: boolean): ReadonlyArray<string> => {
	const lines = spokenAnswer(markdown).split("\n")
	const settled = whole ? lines : lines.slice(0, -1)
	const open = whole ? "" : (lines.at(-1) ?? "")
	const mark = open.search(UNSETTLED)
	const sure = mark === -1 ? open : open.slice(0, mark)
	return [...settled.flatMap((line) => line.split(BETWEEN)), ...sure.split(BETWEEN).slice(0, -1)]
		.map((sentence) => sentence.trim())
		.filter((sentence) => sentence !== "")
}

/** A word, or one character of a script written without spaces. */
const WORD =
	/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[\p{L}\p{N}'’]+/gu

const plain = (word: string) => word.toLowerCase().replaceAll("’", "'")

/**
 * What a person said over a bot, from what their microphone heard while it spoke: a device's speaker
 * is heard too. Words the bot was saying are taken for its own, so theirs begin where two in a row
 * are not among them, or are all of it when none is. Empty when it may all be the bot. This would
 * rather miss a word said over it than have a bot answer itself.
 */
export const saidOver = (heard: string, saying: string): string => {
	const own = new Set([...saying.matchAll(WORD)].map(([word]) => plain(word)))
	const words = [...heard.matchAll(WORD)].map((match) => ({
		at: match.index,
		theirs: !own.has(plain(match[0])),
	}))
	const from = words.every(({ theirs }) => theirs)
		? words[0]
		: words.find(({ theirs }, index) => theirs && words[index + 1]?.theirs === true)
	return from === undefined ? "" : heard.slice(from.at).trim()
}
