/**
 * How many letters of one word, and how many words, a search looks for. Each letter is looked at from
 * every place a text could hold the word, and each word in every row of a table: a word of a thousand
 * letters, or a thousand words, would take seconds.
 */
const TERM_MOST = 100
/** as many as the 200 letters of a person's search hold */
const TERMS_MOST = 100

/** The words of a search that are looked for, each once; no half of a character where one is cut. */
export const termsWithin = (terms: ReadonlyArray<string>): ReadonlyArray<string> =>
	[...new Set(terms.map((term) => term.slice(0, TERM_MOST).replace(/\p{Cs}$/u, "")))].slice(
		0,
		TERMS_MOST,
	)

/** Final ς and medial σ are the same letter when matching without case. */
export const searchFold = (text: string): string => text.toLowerCase().replaceAll("ς", "σ")
