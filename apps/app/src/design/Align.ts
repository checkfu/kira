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

/** Tidying up: the picked layers set into rows at one gap. */
export const TIDY = "tidy" as const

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

/** How far apart tidied layers are set when no two of them have room between to show a gap: canvas pixels. */
const TIDY_GAP = 16

/**
 * The changes that tidy the layers up: read into rows by where each lies (a layer joins the row
 * its middle falls in), each row set left to right in the order it reads, tops together, and the
 * rows stacked under one another, all at one gap: the average of the gaps the layers keep now,
 * or 16 canvas pixels when none has room between it and the next. The whole starts where the
 * picked layers' top left is. Fewer than two tidy nothing; as with lining up, only layers placed
 * by offsets and not locked move, and the rest still count.
 */
export const tidied = (layers: ReadonlyArray<Drawn>, zoom: number): ReadonlyArray<SetStyle> => {
	if (layers.length < 2) {
		return []
	}
	const rows: Array<{ top: number; bottom: number; each: Array<Drawn> }> = []
	for (const each of [...layers].sort((a, b) => a.box.y - b.box.y)) {
		const middle = each.box.y + each.box.height / 2
		const row = rows.find((one) => middle >= one.top && middle <= one.bottom)
		if (row === undefined) {
			rows.push({ top: each.box.y, bottom: each.box.y + each.box.height, each: [each] })
		} else {
			row.each.push(each)
			row.bottom = Math.max(row.bottom, each.box.y + each.box.height)
		}
	}
	for (const row of rows) {
		row.each.sort((a, b) => a.box.x - b.box.x)
	}
	const between = (before: Drawn, after: Drawn) => after.box.x - (before.box.x + before.box.width)
	const gaps = [
		...rows.flatMap((row) =>
			row.each.flatMap((each, at) => (at === 0 ? [] : [between(row.each[at - 1] ?? each, each)])),
		),
		...rows.flatMap((row, at) => {
			const above = rows[at - 1]
			return above === undefined ? [] : [row.top - above.bottom]
		}),
	].filter((gap) => gap >= 0)
	const gap =
		gaps.length === 0 ? TIDY_GAP * zoom : gaps.reduce((sum, one) => sum + one, 0) / gaps.length
	const left = Math.min(...layers.map((each) => each.box.x))
	let down = Math.min(...layers.map((each) => each.box.y))
	const set: Array<{ readonly each: Drawn; readonly x: number; readonly y: number }> = []
	for (const row of rows) {
		let across = left
		for (const each of row.each) {
			set.push({ each, x: across, y: down })
			across += each.box.width + gap
		}
		down += Math.max(...row.each.map((each) => each.box.height)) + gap
	}
	return layers.flatMap((each) =>
		set.flatMap((one) =>
			one.each === each
				? [
						...moved(each, true, one.x - each.box.x, zoom),
						...moved(each, false, one.y - each.box.y, zoom),
					]
				: [],
		),
	)
}

/** What a person is told when the layers they would line up are laid out by their frame. */
export const HELD_BY_FRAME =
	"Their frame lays these out. Pick the frame and set how it lines them up."

/** Whether a layer is placed by an offset in pixels along the axis `how` moves it on. */
const offsetOn = (each: Drawn, how: Alignment | Spread | typeof TIDY) => {
	const across =
		how === "left" || how === "center" || how === "right" || how === "across" || how === TIDY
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
export const heldByFrame = (
	layers: ReadonlyArray<Drawn>,
	how: Alignment | Spread | typeof TIDY,
): boolean => layers.length > 1 && layers.every((each) => !each.locked && !offsetOn(each, how))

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
