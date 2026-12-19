/** Where one text differs from the base: one run of the base, and what stands in its place. */
interface Change {
	readonly start: number
	readonly end: number
	readonly put: string
}

/** The one run where `text` differs from `base`, read from both ends. */
const changeOf = (base: string, text: string): Change => {
	const most = Math.min(base.length, text.length)
	let start = 0
	while (start < most && base[start] === text[start]) {
		start += 1
	}
	let back = 0
	while (back < most - start && base[base.length - 1 - back] === text[text.length - 1 - back]) {
		back += 1
	}
	return { start, end: base.length - back, put: text.slice(start, text.length - back) }
}

/**
 * Two people's words for one block, each written from the same `base`: both, where their changes
 * are apart; undefined where they meet, which only a person can settle.
 */
export const mergedWords = (base: string, mine: string, theirs: string): string | undefined => {
	if (mine === theirs || theirs === base) {
		return mine
	}
	if (mine === base) {
		return theirs
	}
	const one = changeOf(base, mine)
	const other = changeOf(base, theirs)
	const [first, second] = one.start <= other.start ? [one, other] : [other, one]
	if (first.end >= second.start) {
		return undefined
	}
	return `${base.slice(0, first.start)}${first.put}${base.slice(first.end, second.start)}${second.put}${base.slice(second.end)}`
}
