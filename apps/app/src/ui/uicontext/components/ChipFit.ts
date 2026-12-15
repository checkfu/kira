// How many of a line's chips show: the rule FitChips draws by, apart from the page it measures.

export interface ChipRoom {
	/** the line's width, and the gap between two chips */
	readonly room: number
	readonly gap: number
	/** each chip's width, whole */
	readonly widths: ReadonlyArray<number>
	/** the "+N" chip's width at its widest */
	readonly moreWidth: number
}

/** a line laid out at a fraction of a pixel still fits */
const SLACK = 1

/**
 * How many chips fit whole, from the first: all of them, or as many as leave room for "+N". None is
 * ever counted that would be cut, so 0 means the line reads "+N" alone.
 */
export const chipsThatFit = ({ room, gap, widths, moreWidth }: ChipRoom): number => {
	const all = widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, widths.length - 1)
	if (all <= room + SLACK) {
		return widths.length
	}
	let used = moreWidth
	let shown = 0
	for (const width of widths) {
		used += width + gap
		if (used > room + SLACK) {
			break
		}
		shown += 1
	}
	return Math.min(shown, widths.length - 1)
}
