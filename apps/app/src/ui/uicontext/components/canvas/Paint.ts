import { parseHex, toCss, toHex } from "./Color.ts"
import type { Gradient, Paint } from "./Scene.ts"

// Paints as values: turn a color into a gradient and back, edit a gradient's stops and angle, and
// write one as CSS or as the line an SVG gradient runs along. Pure and host-free: the browser's
// canvas, the phone's and the SVG export draw a paint from the same numbers.

export type PaintKind = "solid" | "linear" | "radial" | "angular"
export type GradientKind = Exclude<PaintKind, "solid">

export const paintKind = (paint: Paint): PaintKind =>
	paint.gradient === undefined ? "solid" : (paint.gradient.kind ?? "linear")

/** The color with no alpha: a gradient's default end fades the color out. */
const clear = (hex: string) => {
	const c = parseHex(hex)
	return c === null ? "#FFFFFF00" : toHex({ ...c, a: 0 })
}

/** The paint as a gradient of `kind`: a color runs from itself to clear; a gradient keeps its stops and angle. */
export const toGradient = (paint: Paint, kind: GradientKind = "linear"): Paint => {
	const gradient = paint.gradient ?? {
		angle: 180,
		stops: [
			{ color: paint.color, at: 0 },
			{ color: clear(paint.color), at: 1 },
		],
	}
	const { kind: _kind, ...rest } = gradient
	return { ...withoutToken(paint), gradient: kind === "linear" ? rest : { ...rest, kind } }
}

/** The paint as a linear gradient: top to bottom, from its color to clear. A gradient stays as it is. */
export const toLinear = (paint: Paint): Paint =>
	paint.gradient !== undefined ? paint : toGradient(paint)

/** The paint as one color: a gradient keeps its first stop. */
export const toSolid = (paint: Paint): Paint => {
	if (paint.gradient === undefined) {
		return paint
	}
	const { gradient: _gradient, ...rest } = paint
	return rest
}

const withoutToken = (paint: Paint): Paint => {
	const { token: _token, ...rest } = paint
	return rest
}

/** The stops from the start of the line to its end. */
export const sortedStops = (gradient: Gradient) => [...gradient.stops].sort((a, b) => a.at - b.at)

const withGradient = (paint: Paint, gradient: Gradient): Paint => {
	const stops = sortedStops(gradient)
	return {
		...withoutToken(paint),
		color: stops[0]?.color ?? paint.color,
		gradient: { ...gradient, stops },
	}
}

/** The angle, kept within 0 to 359. */
export const withAngle = (paint: Paint, angle: number): Paint =>
	paint.gradient === undefined
		? paint
		: withGradient(paint, { ...paint.gradient, angle: ((Math.round(angle) % 360) + 360) % 360 })

/** One stop's color; on a solid paint, its color. */
export const withStopColor = (paint: Paint, index: number, color: string): Paint =>
	paint.gradient === undefined
		? { ...withoutToken(paint), color }
		: withGradient(paint, {
				...paint.gradient,
				stops: paint.gradient.stops.map((s, i) => (i === index ? { ...s, color } : s)),
			})

/** One stop moved along the line, from 0 to 1. */
export const withStopAt = (paint: Paint, index: number, at: number): Paint => {
	if (paint.gradient === undefined) {
		return paint
	}
	// the stops keep their order here, so a stop being dragged keeps its index
	const gradient = {
		...paint.gradient,
		stops: paint.gradient.stops.map((s, i) =>
			i === index ? { ...s, at: Math.min(1, Math.max(0, at)) } : s,
		),
	}
	return { ...paint, color: sortedStops(gradient)[0]?.color ?? paint.color, gradient }
}

/** A stop added in the widest gap, colored as the gradient is there. */
export const addStop = (paint: Paint): Paint => {
	if (paint.gradient === undefined) {
		return paint
	}
	const stops = sortedStops(paint.gradient)
	let gap = 0,
		widest = -1
	for (let i = 1; i < stops.length; i++) {
		if (stops[i]!.at - stops[i - 1]!.at > widest) {
			widest = stops[i]!.at - stops[i - 1]!.at
			gap = i - 1
		}
	}
	const a = stops[gap]!,
		b = stops[gap + 1] ?? a
	return withGradient(paint, {
		...paint.gradient,
		stops: [...stops, { color: a.color, at: (a.at + b.at) / 2 }],
	})
}

/** A stop taken out; a gradient keeps at least two. */
export const removeStop = (paint: Paint, index: number): Paint =>
	paint.gradient === undefined || paint.gradient.stops.length <= 2
		? paint
		: withGradient(paint, {
				...paint.gradient,
				stops: paint.gradient.stops.filter((_, i) => i !== index),
			})

/** The paint as a CSS image, its opacity folded in: a flat color is a one-color gradient, so paints stack. */
export const paintImage = (
	paint: Paint,
	css: (hex: string, opacity?: number) => string = toCss,
): string => {
	const opacity = paint.opacity ?? 1
	if (paint.image !== undefined) {
		return `url("${paint.image.replaceAll('"', "%22")}")`
	}
	if (paint.gradient === undefined) {
		const c = css(paint.color, opacity)
		return `linear-gradient(${c}, ${c})`
	}
	return gradientCss(paint.gradient, (hex) => css(hex, opacity))
}

/** A gradient as CSS: linear at its angle, radial to the ellipse inside the box, angular from its angle. */
export const gradientCss = (gradient: Gradient, css: (hex: string) => string = toCss) => {
	const stops = sortedStops(gradient)
		.map((s) => `${css(s.color)} ${Math.round(s.at * 1000) / 10}%`)
		.join(", ")
	const kind = gradient.kind ?? "linear"
	return kind === "radial"
		? `radial-gradient(closest-side, ${stops})`
		: kind === "angular"
			? `conic-gradient(from ${gradient.angle}deg, ${stops})`
			: `linear-gradient(${gradient.angle}deg, ${stops})`
}

/** Between two colors, `t` of the way from `a` to `b`. */
const mix = (a: string, b: string, t: number) => {
	const x = parseHex(a),
		y = parseHex(b)
	if (x === null || y === null) {
		return t < 0.5 ? a : b
	}
	const at = (p: number, q: number) => p + (q - p) * t
	return toHex({
		r: Math.round(at(x.r, y.r)),
		g: Math.round(at(x.g, y.g)),
		b: Math.round(at(x.b, y.b)),
		a: at(x.a, y.a),
	})
}

/** The gradient's color at `t` from 0 to 1 along it, as hex with alpha. */
export const colorAt = (gradient: Gradient, t: number): string => {
	const stops = sortedStops(gradient)
	if (stops.length === 0) {
		return "#00000000"
	}
	if (t <= stops[0]!.at) {
		return stops[0]!.color
	}
	for (let i = 1; i < stops.length; i++) {
		const a = stops[i - 1]!,
			b = stops[i]!
		if (t <= b.at) {
			return mix(a.color, b.color, b.at === a.at ? 1 : (t - a.at) / (b.at - a.at))
		}
	}
	return stops.at(-1)!.color
}

const thousandths = (v: number) => Math.round(v * 1000) / 1000 + 0

/**
 * An angular gradient as wedges about the centre of a box `w` by `h`, each a flat color: for what draws no
 * conic gradient (SVG, PDF). An opaque wedge laps a little onto the next so no seam shows between them.
 */
export const angularWedges = (
	gradient: Gradient,
	w: number,
	h: number,
	count = 90,
): ReadonlyArray<{ readonly d: string; readonly color: string }> => {
	const cx = w / 2,
		cy = h / 2,
		r = Math.hypot(w, h) / 2 + 1
	// CSS angles: 0 up, turning clockwise; the screen's y points down
	const at = (deg: number) => {
		const a = (deg * Math.PI) / 180
		return `${thousandths(cx + r * Math.sin(a))} ${thousandths(cy - r * Math.cos(a))}`
	}
	const step = 360 / count
	return Array.from({ length: count }, (_, i) => {
		const from = gradient.angle + i * step
		const color = colorAt(gradient, (i + 0.5) / count)
		// an opaque wedge laps onto the next one; a see-through one can't, or the lap would show darker
		const lap = i === count - 1 || (parseHex(color)?.a ?? 1) < 1 ? 0 : step / 2
		return {
			d: `M${thousandths(cx)} ${thousandths(cy)}L${at(from)}L${at(from + step + lap)}Z`,
			color,
		}
	})
}

// rounded, so a right angle gives whole ends rather than 1e-15 off them
const millionths = (v: number) => Math.round(v * 1e6) / 1e6 + 0

/**
 * Where a gradient runs in a box `w` by `h`, as CSS draws it: through the centre at the angle, long
 * enough that the corners land on its ends. For an SVG gradient in the box's own units.
 */
export const gradientLine = (angle: number, w: number, h: number) => {
	const r = (angle * Math.PI) / 180
	const dx = Math.sin(r),
		dy = -Math.cos(r)
	const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2
	return {
		x1: millionths(w / 2 - dx * half),
		y1: millionths(h / 2 - dy * half),
		x2: millionths(w / 2 + dx * half),
		y2: millionths(h / 2 + dy * half),
	}
}
