// The shapes a link asks the board to show: their ids joined by commas, then a colon and a count
// that asks again. The first is brought into view; every one is picked.

/** Each shape named, and the one to bring into view, as the viewport is asked for it. */
export const shownShapes = (
	shown: string | null | undefined,
): { readonly ids: ReadonlyArray<string>; readonly reveal: string | null } => {
	if (shown === null || shown === undefined) {
		return { ids: [], reveal: null }
	}
	const colon = shown.lastIndexOf(":")
	const list = colon < 0 ? shown : shown.slice(0, colon)
	const asked = colon < 0 ? "" : shown.slice(colon)
	const ids = list.split(",").filter((id) => id !== "")
	const first = ids.at(0)
	return { ids, reveal: first === undefined ? null : `${first}${asked}` }
}
