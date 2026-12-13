// Measuring between two layers, as alt held over one shows from the selected: the gap between
// them on each axis where they don't overlap, or, when one holds the other, how far each edge
// of the inner one is from the outer's. Drawn in the stage's pixels, said in the canvas's.

interface Box {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

/** A distance drawn: the line, and what it says. */
export interface Measure {
	readonly x1: number
	readonly y1: number
	readonly x2: number
	readonly y2: number
	readonly label: string
}

const holds = (outer: Box, inner: Box) =>
	inner.x >= outer.x &&
	inner.y >= outer.y &&
	inner.x + inner.width <= outer.x + outer.width &&
	inner.y + inner.height <= outer.y + outer.height

const said = (pixels: number, zoom: number) => String(Math.round(pixels / zoom))

/** The distances between `from` and `to`, the stage drawn at `zoom`; none that would be 0. */
export const distances = (from: Box, to: Box, zoom: number): ReadonlyArray<Measure> => {
	const line = (x1: number, y1: number, x2: number, y2: number): ReadonlyArray<Measure> => {
		const length = Math.abs(x2 - x1) + Math.abs(y2 - y1)
		return length < 1 ? [] : [{ x1, y1, x2, y2, label: said(length, zoom) }]
	}
	const inside = holds(to, from)
		? { inner: from, outer: to }
		: holds(from, to)
			? { inner: to, outer: from }
			: null
	if (inside !== null) {
		const { inner, outer } = inside
		const middleX = inner.x + inner.width / 2
		const middleY = inner.y + inner.height / 2
		return [
			...line(outer.x, middleY, inner.x, middleY),
			...line(inner.x + inner.width, middleY, outer.x + outer.width, middleY),
			...line(middleX, outer.y, middleX, inner.y),
			...line(middleX, inner.y + inner.height, middleX, outer.y + outer.height),
		]
	}
	// across: the gap between their sides, level with the middle of where they share rows
	const top = Math.max(from.y, to.y)
	const bottom = Math.min(from.y + from.height, to.y + to.height)
	const levelY = top < bottom ? (top + bottom) / 2 : from.y + from.height / 2
	const across =
		from.x + from.width <= to.x
			? line(from.x + from.width, levelY, to.x, levelY)
			: to.x + to.width <= from.x
				? line(to.x + to.width, levelY, from.x, levelY)
				: []
	const left = Math.max(from.x, to.x)
	const right = Math.min(from.x + from.width, to.x + to.width)
	const levelX = left < right ? (left + right) / 2 : from.x + from.width / 2
	const down =
		from.y + from.height <= to.y
			? line(levelX, from.y + from.height, levelX, to.y)
			: to.y + to.height <= from.y
				? line(levelX, to.y + to.height, levelX, from.y)
				: []
	return [...across, ...down]
}
