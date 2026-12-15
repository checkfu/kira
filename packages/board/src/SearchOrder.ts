/**
 * The places a hit can stand, the lower the higher up: a live title that is the words asked, an
 * archived one that is, a live title that starts with them, what holds them anywhere else (a
 * message's body, a description), and then the archived of those two, last.
 */
const EXACT = 0
const ARCHIVED_EXACT = 1
const STARTS = 2
/** Where what holds the words somewhere other than its title stands: a message's body, a description. */
export const BY_WORDS = 3
const ARCHIVED_STARTS = 4
/** Where what is archived and holds the words somewhere other than its title stands: last. */
export const ARCHIVED_BY_WORDS = 5

/**
 * The one order a search shows what it found in, within a kind and across kinds: a title that is
 * the words asked, then a title that starts with them, then what holds them anywhere else; and
 * what is archived after what is not, except that an archived title that is exactly the words comes
 * straight after the live ones that are, ahead of anything that only holds them.
 */
export const searchRank = (
	found: { readonly title: string; readonly archived: boolean },
	words: string,
): number => {
	const title = found.title.trim().toLowerCase()
	const asked = words.trim().toLowerCase()
	if (asked === "") {
		return found.archived ? ARCHIVED_BY_WORDS : BY_WORDS
	}
	if (title === asked) {
		return found.archived ? ARCHIVED_EXACT : EXACT
	}
	if (title.startsWith(asked)) {
		return found.archived ? ARCHIVED_STARTS : STARTS
	}
	return found.archived ? ARCHIVED_BY_WORDS : BY_WORDS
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
