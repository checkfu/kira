/** An svg with nothing in it: where it is in the text, and what its tag says. */
export interface EmptySvg {
	readonly at: number
	readonly whole: string
	readonly attributes: string
}

/** Where a tag ends that is read on from a place outside its quotes; undefined where it never does. */
const tagEnds = (html: string): ((from: number) => number | undefined) => {
	const marks = Array.from(html.matchAll(/[>"']/gu), ({ index }) => index)
	/** by a mark's place among the marks: the ">" a tag read on from it ends with */
	const ends = new Map<number, number | undefined>()
	return (from) => {
		let low = 0
		let high = marks.length
		while (low < high) {
			const middle = Math.floor((low + high) / 2)
			if ((marks[middle] ?? 0) < from) {
				low = middle + 1
			} else {
				high = middle
			}
		}
		const passed: Array<number> = []
		let end: number | undefined
		// a mark another tag was read past ends this one where it ended that one: each is read once
		for (let mark = low; mark < marks.length; mark += 1) {
			if (ends.has(mark)) {
				end = ends.get(mark)
				break
			}
			passed.push(mark)
			const at = marks[mark] ?? 0
			const letter = html[at]
			if (letter === ">") {
				end = at
				break
			}
			// past what is in the quotes
			do {
				mark += 1
			} while (mark < marks.length && html[marks[mark] ?? 0] !== letter)
		}
		for (const mark of passed) {
			ends.set(mark, end)
		}
		return end
	}
}

/**
 * The svgs with nothing in them, in order: `<svg … />`, or `<svg …></svg>`. Gone through once, however
 * many never end: whoever sends the HTML may choose what is slow to read.
 */
export const emptySvgs = (html: string): ReadonlyArray<EmptySvg> => {
	const found: Array<EmptySvg> = []
	const endOf = tagEnds(html)
	const closing = />\s*<\/svg\s*>/iuy
	/** by where a tag ends: from there to the end of the svg, when nothing is in it */
	const closings = new Map<number, string | undefined>()
	const closingAt = (end: number): string | undefined => {
		if (!closings.has(end)) {
			closing.lastIndex = end
			closings.set(end, closing.exec(html)?.[0])
		}
		return closings.get(end)
	}
	let past = 0
	for (const start of html.matchAll(/<svg\b/giu)) {
		const from = start.index + start[0].length
		const end = start.index < past ? undefined : endOf(from)
		if (end === undefined) {
			continue
		}
		const selfClosed = end > from && html[end - 1] === "/"
		const closed = selfClosed ? ">" : closingAt(end)
		if (closed !== undefined) {
			past = end + closed.length
			found.push({
				at: start.index,
				whole: html.slice(start.index, past),
				attributes: html.slice(from, selfClosed ? end - 1 : end),
			})
		}
	}
	return found
}
