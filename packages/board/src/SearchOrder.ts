/** Where what holds the words somewhere other than its title stands: a message's body, a description. */
export const BY_WORDS = 2

/**
 * The one order a search shows what it found in, within a kind and across kinds: a title that is
 * the words asked, then a title that starts with them, then what holds them anywhere else; and
 * anything archived after everything that is not, in that same order among itself.
 */
export const searchRank = (
	found: { readonly title: string; readonly archived: boolean },
	words: string,
): number => {
	const title = found.title.trim().toLowerCase()
	const asked = words.trim().toLowerCase()
	const byTitle =
		asked === "" ? BY_WORDS : title === asked ? 0 : title.startsWith(asked) ? 1 : BY_WORDS
	return found.archived ? byTitle + 3 : byTitle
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
