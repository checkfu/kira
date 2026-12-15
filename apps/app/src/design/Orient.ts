import { turnOf } from "./Turn.ts"

// A layer turned a quarter or flipped over, said as the CSS that does it: `rotate` for the turn
// and `scale` for the flip. Both are kept as styles, so what is copied or exported lies the same.

/** A quarter turn clockwise, or a flip across (left for right) or down (top for bottom). */
export const ORIENTATIONS = ["quarter", "across", "down"] as const
export type Orientation = (typeof ORIENTATIONS)[number]

/** A layer's scale, across and down; undefined for one this can't read. */
const scaleOf = (scale: string | undefined): readonly [number, number] | undefined => {
	const value = (scale ?? "").trim()
	if (value === "" || value === "none") {
		return [1, 1]
	}
	const read = /^(-?\d*\.?\d+)(?:\s+(-?\d*\.?\d+))?$/u.exec(value)
	if (read === null) {
		return undefined
	}
	const across = Number(read[1])
	return [across, read[2] === undefined ? across : Number(read[2])]
}

/** Degrees as a style keeps them, within half a turn either way; "" for upright. */
const degrees = (turn: number): string => {
	const within = ((((turn + 180) % 360) + 360) % 360) - 180
	const rounded = Math.round(within * 100) / 100
	return rounded === 0 ? "" : `${rounded === -180 ? 180 : rounded}deg`
}

/**
 * The styles that turn or flip a layer from how it lies now; "" clears one. A layer is scaled
 * before it is turned, so a flip of a turned layer turns it the other way too: what is seen is
 * its mirror image. A scale this can't read is left alone: no styles.
 */
export const oriented = (
	styles: Readonly<Record<string, string>>,
	how: Orientation,
): ReadonlyArray<readonly [string, string]> => {
	const turn = turnOf(styles["rotate"])
	if (how === "quarter") {
		return [["rotate", degrees(turn + 90)]]
	}
	const scale = scaleOf(styles["scale"])
	if (scale === undefined) {
		return []
	}
	const across = how === "across" ? -scale[0] : scale[0]
	const down = how === "down" ? -scale[1] : scale[1]
	return [
		["scale", across === 1 && down === 1 ? "" : `${across} ${down}`],
		...(turn === 0 ? [] : [["rotate", degrees(-turn)] as const]),
	]
}
