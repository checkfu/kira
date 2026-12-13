// Lining picked layers up: their left edges, centers or right edges, or their tops, middles or
// bottoms, on the outermost of them. Measured where each is drawn, so a layer's size needn't be
// written in pixels; moved by its offsets, so only layers placed by offsets move.

/** Where the picked layers line up. */
export const ALIGNMENTS = ["left", "center", "right", "top", "middle", "bottom"] as const
export type Alignment = (typeof ALIGNMENTS)[number]

interface Drawn {
	readonly id: string
	/** where it is drawn on the stage, in the stage's pixels */
	readonly box: {
		readonly x: number
		readonly y: number
		readonly width: number
		readonly height: number
	}
	readonly styles: Readonly<Record<string, string>>
	readonly locked: boolean
}

interface SetStyle {
	readonly _tag: "SetStyle"
	readonly layer: string
	readonly prop: string
	readonly value: string
}

const px = (value: string | undefined) => {
	const read = /^(-?\d+(?:\.\d+)?)px$/u.exec(value ?? "")
	return read === null ? undefined : Number(read[1])
}

/**
 * The changes that line the layers up, the stage drawn at `zoom`. Each layer placed by offsets in
 * pixels, and not locked, moves; the others stay, but still count in where the line is. Fewer
 * than two layers line up with nothing.
 */
export const aligned = (
	layers: ReadonlyArray<Drawn>,
	how: Alignment,
	zoom: number,
): ReadonlyArray<SetStyle> => {
	if (layers.length < 2) {
		return []
	}
	const across = how === "left" || how === "center" || how === "right"
	const start = (each: Drawn) => (across ? each.box.x : each.box.y)
	const size = (each: Drawn) => (across ? each.box.width : each.box.height)
	const low = Math.min(...layers.map(start))
	const high = Math.max(...layers.map((each) => start(each) + size(each)))
	// where each layer's own start goes, on the stage
	const to = (each: Drawn) =>
		how === "left" || how === "top"
			? low
			: how === "right" || how === "bottom"
				? high - size(each)
				: (low + high) / 2 - size(each) / 2
	const prop = across ? "left" : "top"
	return layers.flatMap((each) => {
		const placed = each.styles.position === "absolute" || each.styles.position === "fixed"
		const now = px(each.styles[prop])
		if (!placed || each.locked || now === undefined) {
			return []
		}
		const value = Math.round(now + (to(each) - start(each)) / zoom)
		return value === now
			? []
			: [{ _tag: "SetStyle" as const, layer: each.id, prop, value: `${value}px` }]
	})
}
