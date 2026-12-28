/** How many backticks there are together from here. */
export const ticksAt = (source: string, from: number): number => {
	let end = from
	while (source[end] === "`") {
		end += 1
	}
	return end - from
}

/**
 * The runs of backticks in a text. Answers where the first run of exactly `length` is that begins at
 * or after a place: what closes the code a run as long opened. The text is gone through once, however
 * many runs ask.
 */
export const codeRuns = (text: string): ((length: number, from: number) => number | undefined) => {
	const byLength = new Map<number, Array<number>>()
	for (const { 0: run, index } of text.matchAll(/`+/gu)) {
		const places = byLength.get(run.length)
		if (places === undefined) {
			byLength.set(run.length, [index])
		} else {
			places.push(index)
		}
	}
	return (length, from) => {
		const places = byLength.get(length) ?? []
		let low = 0
		let high = places.length
		while (low < high) {
			const middle = Math.floor((low + high) / 2)
			if ((places[middle] ?? 0) < from) {
				low = middle + 1
			} else {
				high = middle
			}
		}
		return places[low]
	}
}
