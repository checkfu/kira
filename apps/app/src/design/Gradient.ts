/**
 * A gradient as the inspector edits it: how its colors run and its color stops. Read from and
 * written back to the CSS a layer keeps, so what an agent or a paste wrote stays the truth.
 */
export interface Gradient {
	readonly shape: GradientShape
	/** the color space its colors are mixed in, as CSS names it ("oklab"); null as CSS mixes them */
	readonly space: string | null
	readonly stops: ReadonlyArray<GradientStop>
}

export interface GradientStop {
	readonly color: string
	/** along the gradient, in percent */
	readonly at: number
}

/** A place or a size in the layer, in percent of its width and of its height. */
export interface Percents {
	readonly x: number
	readonly y: number
}

/** How a gradient's colors run; an angle is in degrees. */
export type GradientShape =
	/** along a line: 0 runs up, 90 to the right, 180 down */
	| { readonly _tag: "Linear"; readonly angle: number }
	/** out from a center, to an ellipse this far from it */
	| { readonly _tag: "Radial"; readonly center: Percents; readonly radius: Percents }
	/** out from a center, to a circle */
	| { readonly _tag: "Circle"; readonly center: Percents; readonly reach: CircleReach }
	/** around a center, starting at an angle */
	| { readonly _tag: "Conic"; readonly angle: number; readonly center: Percents }

/** How far a circle reaches when it goes by the layer's shape, as CSS names it. */
export const CIRCLE_SIZES = [
	"farthest-corner",
	"farthest-side",
	"closest-corner",
	"closest-side",
] as const
/** How far a circle reaches: by the layer's shape, or so many pixels. */
export type CircleReach = (typeof CIRCLE_SIZES)[number] | number

export const GRADIENT_KINDS = ["Linear", "Radial", "Circle", "Conic"] as const
export type GradientKind = (typeof GRADIENT_KINDS)[number]

const MIDDLE: Percents = { x: 50, y: 50 }

/** What a new gradient starts as: white above, the app's own blue below. */
export const FIRST_GRADIENT: Gradient = {
	shape: { _tag: "Linear", angle: 180 },
	space: null,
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

const GRADIENT = /^(linear|radial|conic)-gradient\((.*)\)$/su
/** What a gradient says before its first stop: its direction, its size and place, its color space. */
const PRELUDE =
	/^(?:in\s|to\s|from\s|at\s|circle\b|ellipse\b|closest-|farthest-|-?\d*\.?\d+(?:deg|turn|rad|grad|px|%))/u
const SPACE =
	/(?:^|\s)in\s+([a-z][a-z0-9-]*(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?)(?=\s|$)/u
const ANGLE = /^(-?\d*\.?\d+)(deg|turn)$/u
const RADIUS = /^(?:ellipse\s+)?(\d*\.?\d+)%\s+(\d*\.?\d+)%(?:\s+ellipse)?$/u
const PIXELS = /^(\d*\.?\d+)px$/u
const PLACE = /^(-?\d*\.?\d+)%\s+(-?\d*\.?\d+)%$/u
/** A stop: a color, which may be a function with spaces in it, and where it is. */
const STOP = /^([a-z-]+\(.*\)|[^\s()]+)(?:\s+(-?\d*\.?\d+)(%|deg))?$/iu
/** A number alone between two stops is a hint of where they meet, and not a color. */
const HINT = /^-?[\d.]/u

const tidied = (value: number) => Math.round(value * 100) / 100

const angleOf = (words: string): number | undefined => {
	const read = ANGLE.exec(words)
	return read === null ? undefined : tidied(Number(read[1]) * (read[2] === "turn" ? 360 : 1))
}

/** The places CSS has words for: one word, or one for each way in either order. */
const PLACES = new Map<string, Percents>([
	["", MIDDLE],
	["center", MIDDLE],
	["center center", MIDDLE],
	...(["left", "right"] as const).flatMap((across) => {
		const x = across === "left" ? 0 : 100
		return (["top", "center", "bottom"] as const).flatMap(
			(down): ReadonlyArray<readonly [string, Percents]> => {
				const at = { x, y: down === "top" ? 0 : down === "bottom" ? 100 : 50 }
				return [
					[`${across} ${down}`, at],
					[`${down} ${across}`, at],
					...(down === "center" ? [[across, at] as const] : []),
				]
			},
		)
	}),
	...(["top", "bottom"] as const).flatMap((down): ReadonlyArray<readonly [string, Percents]> => {
		const at = { x: 50, y: down === "top" ? 0 : 100 }
		return [
			[down, at],
			[`center ${down}`, at],
			[`${down} center`, at],
		]
	}),
])

const placeOf = (words: string): Percents | undefined => {
	const read = PLACE.exec(words)
	return read === null ? PLACES.get(words) : { x: Number(read[1]), y: Number(read[2]) }
}

/** How far a circle reaches by the words that size it; undefined for an ellipse, or another unit. */
const circleOf = (words: string): CircleReach | undefined => {
	const round = /(?:^|\s)circle(?=\s|$)/u.test(words)
	const sized = words.replace(/(?:^|\s)circle(?=\s|$)/u, "").trim()
	const pixels = PIXELS.exec(sized)
	if (pixels !== null) {
		// a length alone is a circle's: an ellipse takes two
		return Number(pixels[1])
	}
	return round ? CIRCLE_SIZES.find((size) => size === (sized || "farthest-corner")) : undefined
}

/** The words before "at" and those after it. */
const aroundAt = (prelude: string): readonly [string, string] => {
	const read = /^(.*?)(?:^|\s+)at\s+(.+)$/u.exec(prelude)
	return read === null ? [prelude, ""] : [(read[1] ?? "").trim(), (read[2] ?? "").trim()]
}

/** The shape a gradient's first words say; undefined for one the inspector does not show. */
const shapeOf = (kind: string, prelude: string): GradientShape | undefined => {
	if (kind === "linear") {
		const angle = prelude === "" ? 180 : (SIDES.get(prelude) ?? angleOf(prelude))
		return angle === undefined ? undefined : { _tag: "Linear", angle }
	}
	const [before, after] = aroundAt(prelude)
	const center = placeOf(after)
	if (center === undefined) {
		return undefined
	}
	if (kind === "conic") {
		const angle = before === "" ? 0 : angleOf(before.replace(/^from\s+/u, ""))
		return angle === undefined ? undefined : { _tag: "Conic", angle, center }
	}
	if (before === "" || before === "ellipse") {
		// with no size an ellipse reaches the farthest corner: √2 times the farthest sides
		const reach = (at: number) => tidied(Math.SQRT2 * Math.max(Math.abs(at), Math.abs(100 - at)))
		return { _tag: "Radial", center, radius: { x: reach(center.x), y: reach(center.y) } }
	}
	const reach = circleOf(before)
	if (reach !== undefined) {
		return { _tag: "Circle", center, reach }
	}
	const radius = RADIUS.exec(before)
	return radius === null
		? undefined
		: { _tag: "Radial", center, radius: { x: Number(radius[1]), y: Number(radius[2]) } }
}

/** The stops, each placed: one written without a place is spread evenly between those beside it. */
const stopsOf = (
	listed: ReadonlyArray<string>,
	turns: boolean,
): ReadonlyArray<GradientStop> | undefined => {
	const read = listed.map((part) => {
		const stop = HINT.test(part) ? null : STOP.exec(part)
		return stop === null || (stop[3] === "deg" && !turns)
			? undefined
			: {
					color: stop[1] ?? part,
					at:
						stop[2] === undefined ? null : tidied(Number(stop[2]) / (stop[3] === "deg" ? 3.6 : 1)),
				}
	})
	if (read.length < 2) {
		return undefined
	}
	const last = read.length - 1
	const placed = read.map((stop, index) =>
		stop === undefined ? undefined : (stop.at ?? (index === 0 ? 0 : index === last ? 100 : null)),
	)
	const stops = read.flatMap((stop, index) => {
		const at = placed[index]
		if (stop === undefined || at === undefined) {
			return []
		}
		if (at !== null) {
			return [{ color: stop.color, at }]
		}
		const from = placed.findLastIndex((each, where) => where < index && typeof each === "number")
		const to = placed.findIndex((each, where) => where > index && typeof each === "number")
		const start = placed[from] ?? 0
		const end = placed[to] ?? 100
		return [
			{ color: stop.color, at: tidied(start + ((end - start) * (index - from)) / (to - from)) },
		]
	})
	return stops.length === read.length ? stops : undefined
}

/**
 * The gradient one layer of a background is, when the inspector can show it whole; anything else
 * (a picture, a gradient that repeats, one sized in pixels) is left to the field that writes CSS.
 */
export const readGradient = (css: string): Gradient | undefined => {
	const found = GRADIENT.exec(css.trim())
	if (found === null) {
		return undefined
	}
	const kind = found[1] ?? ""
	const parts = partsOf(found[2] ?? "")
	const first = parts[0] ?? ""
	const said = PRELUDE.test(first)
	const prelude = said ? first : ""
	const space = SPACE.exec(prelude)
	const shape = shapeOf(kind, prelude.replace(SPACE, "").trim())
	const stops = stopsOf(said ? parts.slice(1) : parts, kind === "conic")
	return shape === undefined || stops === undefined
		? undefined
		: { shape, space: space?.[1] ?? null, stops }
}

const percents = (at: Percents) => `${at.x}% ${at.y}%`

const FUNCTIONS = {
	Linear: "linear-gradient",
	Radial: "radial-gradient",
	Circle: "radial-gradient",
	Conic: "conic-gradient",
} as const satisfies Record<GradientKind, string>

const preludeOf = (shape: GradientShape): string => {
	switch (shape._tag) {
		case "Linear":
			return `${shape.angle}deg`
		case "Radial":
			return `${percents(shape.radius)} at ${percents(shape.center)}`
		case "Circle":
			return `circle ${typeof shape.reach === "number" ? `${shape.reach}px` : shape.reach} at ${percents(shape.center)}`
		case "Conic":
			return `from ${shape.angle}deg at ${percents(shape.center)}`
	}
}

/** The CSS of a gradient, every stop placed. */
export const writeGradient = ({ shape, space, stops }: Gradient): string =>
	`${FUNCTIONS[shape._tag]}(${preludeOf(shape)}${space === null ? "" : ` in ${space}`}, ${stops
		.map((stop) => `${stop.color} ${stop.at}%`)
		.join(", ")})`

/** The gradient with one stop's color changed. */
export const recolored = (gradient: Gradient, index: number, color: string): Gradient => ({
	...gradient,
	stops: gradient.stops.map((stop, at) => (at === index ? { ...stop, color } : stop)),
})

/** The same colors run another way, keeping the angle and the center where both have one. */
export const runAs = (gradient: Gradient, kind: GradientKind): Gradient => {
	const { shape } = gradient
	if (shape._tag === kind) {
		return gradient
	}
	const center = shape._tag === "Linear" ? MIDDLE : shape.center
	switch (kind) {
		case "Linear":
			return {
				...gradient,
				shape: { _tag: "Linear", angle: shape._tag === "Conic" ? shape.angle : 180 },
			}
		case "Radial":
			return { ...gradient, shape: { _tag: "Radial", center, radius: MIDDLE } }
		case "Circle":
			return { ...gradient, shape: { _tag: "Circle", center, reach: "farthest-corner" } }
		case "Conic":
			return {
				...gradient,
				shape: { _tag: "Conic", angle: shape._tag === "Linear" ? shape.angle : 0, center },
			}
	}
}
