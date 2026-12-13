/**
 * A linear gradient as the inspector edits it: an angle and its color stops. Read from and
 * written back to the CSS a layer keeps, so what an agent or a paste wrote stays the truth.
 */
export interface Gradient {
	/** in degrees: 0 runs up, 90 to the right, 180 down */
	readonly angle: number
	readonly stops: ReadonlyArray<{ readonly color: string; readonly at: number }>
}

/** What a new gradient starts as: white above, the app's own blue below. */
export const FIRST_GRADIENT: Gradient = {
	angle: 180,
	stops: [
		{ color: "#ffffff", at: 0 },
		{ color: "#3b82f6", at: 100 },
	],
}

/** The sides CSS names a direction by, as angles. */
const SIDES = new Map([
	["to top", 0],
	["to right", 90],
	["to bottom", 180],
	["to left", 270],
])

/** The parts of a list split at its commas, but not those inside parentheses. */
export const partsOf = (inner: string): ReadonlyArray<string> => {
	const parts: Array<string> = []
	let depth = 0
	let start = 0
	for (let at = 0; at < inner.length; at++) {
		const char = inner[at]
		if (char === "(") {
			depth += 1
		} else if (char === ")") {
			depth -= 1
		} else if (char === "," && depth === 0) {
			parts.push(inner.slice(start, at).trim())
			start = at + 1
		}
	}
	parts.push(inner.slice(start).trim())
	return parts
}

const ANGLE = /^(-?\d+(?:\.\d+)?)deg$/u
const STOP = /^(.+?)(?:\s+(-?\d+(?:\.\d+)?)%)?$/u

/**
 * The gradient a background is, when it is one linear gradient of two or more stops; anything
 * else (a picture, several layers, a radial one) is left to the field that writes CSS.
 */
export const readGradient = (css: string): Gradient | undefined => {
	const found = /^linear-gradient\((.*)\)$/su.exec(css.trim())
	if (found === null) {
		return undefined
	}
	const parts = partsOf(found[1] ?? "")
	const first = parts[0] ?? ""
	const turned = ANGLE.exec(first)
	const side = SIDES.get(first)
	const angle = turned !== null ? Number(turned[1]) : (side ?? 180)
	const listed = turned !== null || side !== undefined ? parts.slice(1) : parts
	const stops = listed.map((part, index) => {
		const stop = STOP.exec(part)
		const given = stop?.[2]
		return {
			color: (stop?.[1] ?? part).trim(),
			// a stop without a place sits evenly along the line, as CSS puts it
			at:
				given === undefined
					? Math.round((index / Math.max(1, listed.length - 1)) * 100)
					: Number(given),
		}
	})
	return stops.length < 2 || stops.some((stop) => stop.color === "") ? undefined : { angle, stops }
}

/** The CSS of a gradient, every stop placed. */
export const writeGradient = (gradient: Gradient): string =>
	`linear-gradient(${gradient.angle}deg, ${gradient.stops.map((stop) => `${stop.color} ${stop.at}%`).join(", ")})`

/** The gradient with one stop's color changed. */
export const recolored = (gradient: Gradient, index: number, color: string): Gradient => ({
	...gradient,
	stops: gradient.stops.map((stop, at) => (at === index ? { ...stop, color } : stop)),
})
