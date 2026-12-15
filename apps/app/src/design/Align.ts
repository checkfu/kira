// Lining picked layers up: their left edges, centers or right edges, or their tops, middles or
// bottoms, on the outermost of them. Measured where each is drawn, so a layer's size needn't be
// written in pixels; moved by its offsets, so only layers placed by offsets move.

import { constraintOf, shifted } from "./Constraints.ts"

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
	return layers.flatMap((each) => moved(each, across, to(each) - start(each), zoom))
}

/** Where picked layers are spread out: along the row, or down the column. */
export const SPREADS = ["across", "down"] as const
export type Spread = (typeof SPREADS)[number]

/**
 * The changes that spread the layers out evenly between the first and the last of them, the
 * same gap between each two, in the order they are drawn. The first and last stay; those
 * between move if placed by offsets in pixels and not locked. Fewer than three spread nothing.
 */
export const spread = (
	layers: ReadonlyArray<Drawn>,
	how: Spread,
	zoom: number,
): ReadonlyArray<SetStyle> => {
	if (layers.length < 3) {
		return []
	}
	const across = how === "across"
	const start = (each: Drawn) => (across ? each.box.x : each.box.y)
	const size = (each: Drawn) => (across ? each.box.width : each.box.height)
	const ordered = [...layers].sort((a, b) => start(a) - start(b))
	const first = ordered[0]
	const last = ordered.at(-1)
	if (first === undefined || last === undefined) {
		return []
	}
	const room = start(last) + size(last) - start(first)
	const gap = (room - ordered.reduce((sum, each) => sum + size(each), 0)) / (ordered.length - 1)
	let at = start(first)
	return ordered.flatMap((each) => {
		const to = at
		at += size(each) + gap
		return each === first || each === last ? [] : moved(each, across, to - start(each), zoom)
	})
}

/** What a person is told when the layers they would line up are laid out by their frame. */
export const HELD_BY_FRAME =
	"Their frame lays these out. Pick the frame and set how it lines them up."

/** Whether a layer is placed by an offset in pixels along the axis `how` moves it on. */
const offsetOn = (each: Drawn, how: Alignment | Spread) => {
	const across = how === "left" || how === "center" || how === "right" || how === "across"
	const placed = each.styles.position === "absolute" || each.styles.position === "fixed"
	return (
		placed &&
		(constraintOf(each.styles, across ? "x" : "y") !== "start" ||
			px(each.styles[across ? "left" : "top"]) !== undefined)
	)
}

/**
 * Whether lining these up can move none of them because their frame lays them out: no layer of
 * them is locked, and none is placed by an offset on that axis. Then the buttons do nothing, and
 * the page says where the lining up is set instead.
 */
export const heldByFrame = (layers: ReadonlyArray<Drawn>, how: Alignment | Spread): boolean =>
	layers.length > 1 && layers.every((each) => !each.locked && !offsetOn(each, how))

/** A layer moved `by` stage pixels along one axis, by its offset: none unless placed by one. */
const moved = (each: Drawn, across: boolean, by: number, zoom: number): ReadonlyArray<SetStyle> => {
	const prop = across ? "left" : "top"
	const placed = each.styles.position === "absolute" || each.styles.position === "fixed"
	const now = px(each.styles[prop])
	if (!placed || each.locked) {
		return []
	}
	const axis = across ? "x" : "y"
	if (constraintOf(each.styles, axis) !== "start") {
		const far = Math.round(by / zoom)
		return far === 0
			? []
			: Object.entries(shifted(each.styles, axis, far, far)).map(([own, value]) => ({
					_tag: "SetStyle" as const,
					layer: each.id,
					prop: own,
					value,
				}))
	}
	if (now === undefined) {
		return []
	}
	const value = Math.round(now + by / zoom)
	return value === now ? [] : [{ _tag: "SetStyle", layer: each.id, prop, value: `${value}px` }]
}
