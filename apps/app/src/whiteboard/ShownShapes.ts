// The shapes a link asks the board to show: their ids joined by commas, then a colon and a count
// that asks again. Every one is picked and brought into view together.

/** Each shape named, and the ask the viewport is given to fit them all. */
export const shownShapes = (shown: string | null | undefined) => {
	if (shown === null || shown === undefined) {
		return { ids: [] as ReadonlyArray<string>, reveal: null }
	}
	const colon = shown.lastIndexOf(":")
	const list = colon < 0 ? shown : shown.slice(0, colon)
	const asked = colon < 0 ? "" : shown.slice(colon)
	const ids = list.split(",").filter((id) => id !== "")
	return { ids, reveal: ids.length === 0 ? null : `${ids.join(",")}${asked}` }
}
