import type { Shape } from "./Whiteboards.ts"

/**
 * An item of the whiteboard library put on a whiteboard at the door, as the screen puts one down:
 * a copy of its shapes under ids of its own, what is inside what and which arrow is on which shape
 * kept, its top left corner where it was asked for.
 */

const num = (value: Shape[string] | undefined) => (typeof value === "number" ? value : 0)

const isFields = (value: Shape[string] | undefined): value is Shape =>
	typeof value === "object" && value !== null && !Array.isArray(value)

/** The shapes of an item that are inside none of its others. */
const topOf = (shapes: ReadonlyArray<Shape>) => {
	const ids = new Set(shapes.map((shape) => shape["id"]))
	return shapes.filter((shape) => !ids.has(shape["parent"] ?? null))
}

/** The box around an item: that of the shapes that are inside none of its others. */
export const itemBox = (shapes: ReadonlyArray<Shape>) => {
	const top = topOf(shapes)
	const x = Math.min(...top.map((shape) => num(shape["x"])))
	const y = Math.min(...top.map((shape) => num(shape["y"])))
	return {
		x,
		y,
		w: Math.max(...top.map((shape) => num(shape["x"]) + num(shape["w"]))) - x,
		h: Math.max(...top.map((shape) => num(shape["y"]) + num(shape["h"]))) - y,
	}
}

/** An item's shapes as they are drawn, and the ids of the outermost. */
interface Placed {
	readonly shapes: ReadonlyArray<Shape>
	readonly top: ReadonlyArray<string>
}

/** The copy of an item to draw: its shapes, and the ids of those inside none of its others. */
export const placedItem = (
	shapes: ReadonlyArray<Shape>,
	stem: string,
	at: { readonly x: number; readonly y: number; readonly into?: string | undefined },
): Placed => {
	const from = itemBox(shapes)
	const dx = at.x - from.x
	const dy = at.y - from.y
	const ids = new Map(shapes.map((shape, index) => [shape["id"], `${stem}${index}`]))
	// an end on a shape that is not in the item stays where it is, on nothing
	const end = (value: Shape[string] | undefined) => {
		if (!isFields(value)) {
			return undefined
		}
		const { shape, ...point } = value
		const on = ids.get(shape)
		return {
			...point,
			x: num(point["x"]) + dx,
			y: num(point["y"]) + dy,
			...(on === undefined ? {} : { shape: on }),
		}
	}
	const copied = shapes.map((shape, index): Shape => {
		const start = end(shape["from"])
		const finish = end(shape["to"])
		return {
			...shape,
			id: `${stem}${index}`,
			parent: ids.get(shape["parent"]) ?? at.into ?? null,
			x: num(shape["x"]) + dx,
			y: num(shape["y"]) + dy,
			...(start === undefined ? {} : { from: start }),
			...(finish === undefined ? {} : { to: finish }),
		}
	})
	return { shapes: copied, top: topOf(shapes).flatMap((shape) => ids.get(shape["id"]) ?? []) }
}
