import type { Layer } from "./StageTypes.ts"

// What a layer at an absolute position keeps to when its frame changes size, one for each axis: the
// near edge, the far edge, both, the middle, or its share of the room. It is read from the layer's
// own CSS and written as CSS, so nothing else is stored. Whatever moves or sizes such a layer goes
// through here, and leaves it kept the same way.
//
// An offset is a share of the frame and so many pixels, `calc(50% + 12px)`. A layer can then be
// moved, or stay put while its frame grows, without knowing how large the frame is.

type Styles = Layer["styles"]

export const CONSTRAINTS = ["start", "end", "inset", "center", "stretch"] as const
export type Constraint = (typeof CONSTRAINTS)[number]
export type Axis = "x" | "y"

const PROPS = {
	x: { near: "left", far: "right", size: "width" },
	y: { near: "top", far: "bottom", size: "height" },
} as const

interface Offset {
	/** a share of the frame, in percent */
	readonly share: number
	readonly px: number
}

const NUMBER = String.raw`-?\d+(?:\.\d+)?`
const PIXELS = new RegExp(`^(${NUMBER})(?:px)?$`, "u")
const SHARE = new RegExp(`^(${NUMBER})%$`, "u")
const BOTH = new RegExp(`^calc\\((${NUMBER})% ([+-]) (\\d+(?:\\.\\d+)?)px\\)$`, "u")

/** An offset as it is written; null for one that is not said, or said some other way. */
export const readOffset = (value: string | undefined): Offset | null => {
	const said = (value ?? "").trim()
	const pixels = PIXELS.exec(said)
	if (pixels !== null) {
		return said.endsWith("px") || Number(pixels[1]) === 0
			? { share: 0, px: Number(pixels[1]) }
			: null
	}
	const share = SHARE.exec(said)
	if (share !== null) {
		return { share: Number(share[1]), px: 0 }
	}
	const both = BOTH.exec(said)
	return both === null
		? null
		: { share: Number(both[1]), px: Number(both[3]) * (both[2] === "-" ? -1 : 1) }
}

const inPixels = (px: number): Offset => ({ share: 0, px })

const short = (value: number, digits: number) => {
	const round = Number(value.toFixed(digits))
	// never "-0"
	return round === 0 ? 0 : round
}

const writeOffset = ({ share, px }: Offset, asShare: boolean): string => {
	const part = short(share, 4)
	const rest = short(px, 2)
	return part === 0 && !asShare
		? `${rest}px`
		: rest === 0
			? `${part}%`
			: `calc(${part}% ${rest < 0 ? "-" : "+"} ${Math.abs(rest)}px)`
}

const said = (value: string | undefined) => value !== undefined && value !== "" && value !== "auto"

/** How far a layer is moved by its own size, across and down: `translate`, as it is written. */
const movesOf = (own: Styles) => {
	const [x = "0", y = "0"] = (own["translate"] ?? "").trim().split(/\s+/u)
	return { x: x === "" || x === "none" ? "0" : x, y }
}

const isNone = (length: string) => Number.parseFloat(length) === 0

const moving = (own: Styles, axis: Axis, by: string): string => {
	const moves = { ...movesOf(own), [axis]: by }
	return isNone(moves.y) ? (isNone(moves.x) ? "" : moves.x) : `${moves.x} ${moves.y}`
}

/** The size that reaches between two offsets: for a picture, which does not stretch by itself. */
const between = (near: Offset, far: Offset): string =>
	writeOffset({ share: 100 - near.share - far.share, px: -near.px - far.px }, true)

/** What a layer keeps to along an axis. One with a size of its own does not reach both edges. */
export const constraintOf = (own: Styles, axis: Axis): Constraint => {
	const { near, far, size } = PROPS[axis]
	const start = readOffset(own[near])
	if (movesOf(own)[axis] === "-50%" && start?.share === 50) {
		return "center"
	}
	if (!said(own[far])) {
		return "start"
	}
	if (!said(own[near])) {
		return "end"
	}
	const end = readOffset(own[far])
	const reaches =
		!said(own[size]) || (start !== null && end !== null && own[size] === between(start, end))
	return !reaches
		? "start"
		: [own[near], own[far]].some((each) => each?.includes("%"))
			? "stretch"
			: "inset"
}

/** Whether all that a layer's `translate` does is keep it to the middle of its frame. */
export const onlyCenters = (own: Styles): boolean => {
	const moves = movesOf(own)
	return (["x", "y"] as const).every(
		(axis) => constraintOf(own, axis) === "center" || Number.parseFloat(moves[axis]) === 0,
	)
}

/** Where a layer is along an axis of its frame, in the frame's pixels, and how large each is. */
export interface Room {
	readonly near: number
	readonly size: number
	readonly room: number
}

/** A layer's own size, where reaching between two edges gave it one. */
const ownSize = (own: Styles, axis: Axis, size: number): Styles => {
	const kept = constraintOf(own, axis)
	return kept === "inset" || kept === "stretch" ? { [PROPS[axis].size]: `${short(size, 2)}px` } : {}
}

/**
 * The styles that keep a layer to something else along an axis, where it is now and as large.
 * "" takes one off. `picture`: it needs its size written to reach between two edges.
 */
export const constrained = (
	own: Styles,
	axis: Axis,
	as: Constraint,
	at: Room,
	picture: boolean,
): Styles => {
	const { near, far, size } = PROPS[axis]
	const end = at.room - at.near - at.size
	const moves = constraintOf(own, axis) === "center" ? { translate: moving(own, axis, "0") } : {}
	const share = (px: number): Offset => ({ share: at.room === 0 ? 0 : (px / at.room) * 100, px: 0 })
	const reaching = (from: Offset, to: Offset, asShare: boolean): Styles => ({
		...moves,
		[near]: writeOffset(from, asShare),
		[far]: writeOffset(to, asShare),
		[size]: picture ? between(from, to) : "",
	})
	switch (as) {
		case "start":
			return {
				...moves,
				...ownSize(own, axis, at.size),
				[near]: writeOffset(inPixels(at.near), false),
				[far]: "",
			}
		case "end":
			return {
				...moves,
				...ownSize(own, axis, at.size),
				[near]: "",
				[far]: writeOffset(inPixels(end), false),
			}
		case "center":
			return {
				...ownSize(own, axis, at.size),
				[near]: writeOffset({ share: 50, px: at.near + at.size / 2 - at.room / 2 }, true),
				[far]: "",
				translate: moving(own, axis, "-50%"),
			}
		case "inset":
			return reaching(inPixels(at.near), inPixels(end), false)
		case "stretch":
			// rounded as it will be written, so a picture's size is worked out from the same
			return reaching(
				{ share: short(share(at.near).share, 4), px: 0 },
				{ share: short(share(end).share, 4), px: 0 },
				true,
			)
	}
}

/** A layer no longer kept to anything but its near edge, as large as it is: it is placed anew. */
export const loosened = (own: Styles, axis: Axis, size: number | null): Styles => {
	const kept = constraintOf(own, axis)
	return {
		...(own[PROPS[axis].far] === undefined ? {} : { [PROPS[axis].far]: "" }),
		...(kept === "center" ? { translate: moving(own, axis, "0") } : {}),
		...(size === null ? {} : ownSize(own, axis, size)),
	}
}

const withOffsets = (
	own: Styles,
	axis: Axis,
	to: (offset: Offset, edge: "near" | "far") => Offset,
): Styles => {
	const props = PROPS[axis]
	const kept = constraintOf(own, axis)
	const edges =
		kept === "end"
			? (["far"] as const)
			: kept === "inset" || kept === "stretch"
				? (["near", "far"] as const)
				: (["near"] as const)
	const now = edges.map((edge) => readOffset(own[props[edge]]))
	if (now.some((each) => each === null)) {
		return {}
	}
	const next = edges.map((edge, at) => to(now[at] ?? { share: 0, px: 0 }, edge))
	const [near, far] = next
	const sized = said(own[props.size]) && near !== undefined && far !== undefined
	return Object.fromEntries(
		[
			...edges.map((edge, at): readonly [string, string] => [
				props[edge],
				writeOffset(next[at] ?? { share: 0, px: 0 }, own[props[edge]]?.includes("%") === true),
			]),
			...(sized ? [[props.size, between(near, far)] as const] : []),
		].filter(([prop, value]) => own[prop] !== value),
	)
}

/**
 * The styles that move a layer's two edges along an axis, kept to what it was: the same distance
 * for one moved, different ones for one sized. Its size is not among them, but for a picture that
 * reaches between two edges. Nothing for an offset that isn't a share and pixels.
 */
export const shifted = (own: Styles, axis: Axis, start: number, end: number): Styles => {
	const middle = constraintOf(own, axis) === "center"
	return withOffsets(own, axis, (offset, edge) => ({
		...offset,
		px: offset.px + (middle ? (start + end) / 2 : edge === "near" ? start : -end),
	}))
}

/**
 * The styles that leave a layer where it is on the canvas when its frame's near edge moves by
 * `start` and the frame grows by `grown`.
 */
export const heldStill = (own: Styles, axis: Axis, start: number, grown: number): Styles => {
	const { size } = PROPS[axis]
	const part = readOffset(own[size])
	const share = (offset: Offset) => (offset.share * grown) / 100
	return {
		...(part !== null && part.share !== 0
			? { [size]: writeOffset({ ...part, px: part.px - share(part) }, true) }
			: {}),
		...withOffsets(own, axis, (offset, edge) => ({
			...offset,
			px: offset.px - share(offset) + (edge === "near" ? -start : start + grown),
		})),
	}
}
