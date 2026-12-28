import { searchFold } from "./SearchTerms.ts"

/**
 * The places a hit can stand, the lower the higher up: a live title that is the words asked, an
 * archived one that is, a live title that starts with them, one that holds each of them, a live
 * record that holds them elsewhere (a description, a doc's text), the archived titles that start
 * with or hold them, then what was only said (a message), and last the archived of the rest.
 */
const EXACT = 0
const ARCHIVED_EXACT = 1
const STARTS = 2
const HOLDS = 3
/** Where a record that holds the words somewhere other than its title stands. */
export const BY_WORDS = 4
const ARCHIVED_STARTS = 5
const ARCHIVED_HOLDS = 6
/** Where a message stands: after every record whose title holds the words. */
export const SAID = 7
/** Where an archived record that holds the words somewhere other than its title stands. */
export const ARCHIVED_BY_WORDS = 8
/** Where a message said on an archived record stands: last. */
export const ARCHIVED_SAID = 9

/** Whether a title holds each word asked, in any order; none for no words. */
export const holdsEachWord = (title: string, asked: string): boolean => {
	const words = searchFold(asked.trim())
		.split(/\s+/u)
		.filter((word) => word !== "")
	const held = searchFold(title)
	return words.length > 0 && words.every((word) => held.includes(word))
}

/**
 * The one order a search shows what it found in, within a kind and across kinds: a title that is
 * the words asked, then one that starts with them, then one that holds each of them, then what
 * holds them anywhere else; and what is archived after what is not, except that an archived title
 * that is exactly the words comes straight after the live ones that are, and that any archived
 * title that holds them comes ahead of messages.
 */
export const searchRank = (
	found: { readonly title: string; readonly archived: boolean },
	words: string,
): number => {
	const title = searchFold(found.title.trim())
	const asked = searchFold(words.trim())
	if (!holdsEachWord(title, asked)) {
		return found.archived ? ARCHIVED_BY_WORDS : BY_WORDS
	}
	if (title === asked) {
		return found.archived ? ARCHIVED_EXACT : EXACT
	}
	if (title.startsWith(asked)) {
		return found.archived ? ARCHIVED_STARTS : STARTS
	}
	return found.archived ? ARCHIVED_HOLDS : HOLDS
}

/** What a search found, in search order; equals keep the order they were read in. */
export const inSearchOrder = <A extends { readonly title: string; readonly archived: boolean }>(
	found: ReadonlyArray<A>,
	words: string,
): ReadonlyArray<A> => found.toSorted((a, b) => searchRank(a, words) - searchRank(b, words))

/**
 * How many of each kind a search reads before it orders them and keeps the first few: enough
 * that a title that is the words asked is not left behind newer things that only hold them.
 */
export const SEARCH_READS = 200
