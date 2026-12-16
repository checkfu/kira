/** The width of the look panel on a wide screen: what the style panel itself is. */
export const LOOK_WIDTH = 228

/** The gap the look keeps from the board's edge, and from the board's shapes beside it. */
const GAP = 12

/** The screen pixels the look covers from the board's left edge: only its gap where it is not beside the board. */
export const lookCovers = (beside: boolean) => (beside ? GAP + LOOK_WIDTH + GAP : GAP)

/**
 * The shape to bring clear of the look beside the board: the one picked alone, as often as a pick is
 * made (`picks`), so one picked again is brought clear again. Nothing when none is, or the look is
 * not beside the board.
 */
export const clearOfLook = (
	beside: boolean,
	selection: ReadonlyArray<string>,
	picks: number,
): string | null => {
	const [only] = selection
	return beside && selection.length === 1 && only !== undefined ? `${only}:${picks}` : null
}
