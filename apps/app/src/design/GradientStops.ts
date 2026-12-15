import type { Gradient, GradientStop } from "./Gradient.ts"

// What can be done to a gradient's stops and to how it lies, each a plain change of the gradient:
// one more stop, one carried along, one taken away, and the whole turned, reversed or evened out.
// The stops are kept in their order along the gradient, as CSS draws them.

/** The fewest stops a gradient has: one color alone is not a gradient. */
const FEWEST = 2

const within = (at: number) => Math.round(Math.min(100, Math.max(0, at)) * 10) / 10

const inOrder = (stops: ReadonlyArray<GradientStop>): ReadonlyArray<GradientStop> =>
	stops.toSorted((one, other) => one.at - other.at)

/** A hex color's red, green, blue and alpha; undefined for a color written any other way. */
const channels = (color: string): ReadonlyArray<number> | undefined => {
	const read = /^#([0-9a-f]{3,8})$/iu.exec(color)?.[1]
	if (read === undefined || read.length === 5 || read.length === 7) {
		return undefined
	}
	const whole = read.length < 6 ? read.replaceAll(/./gu, "$&$&") : read
	return (whole.length === 6 ? `${whole}ff` : whole)
		.match(/../gu)
		?.map((pair) => Number.parseInt(pair, 16))
}

const hexOf = (parts: ReadonlyArray<number>): string => {
	const hex = parts.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")
	return `#${hex.endsWith("ff") && hex.length === 8 ? hex.slice(0, 6) : hex}`
}

/**
 * The color a new stop starts as: what is drawn there between two hex colors. Between colors
 * written another way, a token's among them, it is the nearer one's.
 */
export const colorAt = (stops: ReadonlyArray<GradientStop>, at: number): string => {
	const before = stops.findLast((stop) => stop.at <= at)
	const after = stops.find((stop) => stop.at > at)
	if (before === undefined || after === undefined) {
		return (before ?? after)?.color ?? "#ffffff"
	}
	const part = (at - before.at) / (after.at - before.at)
	const from = channels(before.color)
	const to = channels(after.color)
	return from === undefined || to === undefined
		? (part < 0.5 ? before : after).color
		: hexOf(from.map((each, index) => each + ((to[index] ?? each) - each) * part))
}

/** One more stop, in the color that is drawn there. */
export const stopAdded = (gradient: Gradient, at: number): Gradient => ({
	...gradient,
	stops: inOrder([...gradient.stops, { color: colorAt(gradient.stops, at), at: within(at) }]),
})

/** One stop carried to another place, past others when it goes past them. */
export const stopMoved = (gradient: Gradient, index: number, at: number): Gradient => ({
	...gradient,
	stops: inOrder(
		gradient.stops.map((stop, each) => (each === index ? { ...stop, at: within(at) } : stop)),
	),
})

export const stopsSpare = (gradient: Gradient): boolean => gradient.stops.length > FEWEST

/** One stop taken away, unless that would leave too few. */
export const stopRemoved = (gradient: Gradient, index: number): Gradient =>
	stopsSpare(gradient)
		? { ...gradient, stops: gradient.stops.filter((_, each) => each !== index) }
		: gradient

/** The same colors from the other end. */
export const reversed = (gradient: Gradient): Gradient => ({
	...gradient,
	stops: gradient.stops.toReversed().map((stop) => ({ ...stop, at: within(100 - stop.at) })),
})

/** The stops as far from each other as they can be, from end to end. */
export const distributed = (gradient: Gradient): Gradient => ({
	...gradient,
	stops: gradient.stops.map((stop, index) => ({
		...stop,
		at: within((index / Math.max(1, gradient.stops.length - 1)) * 100),
	})),
})

/** The gradient turned a quarter clockwise; one that runs out from a center has its reach turned. */
export const quarterTurned = (gradient: Gradient): Gradient => {
	const { shape } = gradient
	return {
		...gradient,
		shape:
			shape._tag === "Radial"
				? { ...shape, radius: { x: shape.radius.y, y: shape.radius.x } }
				: shape._tag === "Circle"
					? shape
					: { ...shape, angle: (((shape.angle + 90) % 360) + 360) % 360 },
	}
}
