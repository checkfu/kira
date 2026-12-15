import {
	defaultInk,
	defaultSticky,
	inDark,
	inkOn,
	isLight,
	parseHex,
	toCss,
	toHex,
} from "./Color.ts"
import { mainCluster, union } from "./Geometry.ts"
import type { Box } from "./Geometry.ts"
import { angularWedges, gradientLine, sortedStops } from "./Paint.ts"
import { outlinesData, outlinesOf } from "./Path.ts"
import { arrowLabel } from "./ArrowLabel.ts"
import { boundsOf, connectorRoute, indexScene, isConnector, isHidden } from "./Scene.ts"
import type { Paint, SceneIndex, Shape } from "./Scene.ts"
import { headedLine } from "./Heads.ts"
import { heldBy, labelLines } from "./Labels.ts"
import { wrapLines } from "./Measure.ts"
import { textLines } from "./TextBox.ts"
import { isLoop } from "./Line.ts"
import { wholeOf } from "./Crop.ts"
import {
	BOARD_FRAME,
	dashArray,
	inkOutline,
	inkSize,
	loopHatch,
	routePath,
	shapePaths,
	sketchFonts,
	sketchRoute,
	stickyHeight,
} from "./Sketch.ts"

// A scene as an SVG file: the shapes the canvas draws, written out as text, so an export looks like
// the canvas. A board's hand-drawn or clean paths, or a design's frames and boxes with their stacked
// fills, inside strokes, corner radius, clipping, shadows and blur. It's pure, with no host: an
// export dialog previews it, a library draws thumbnails with it, and a download writes it to a file
// or paints it onto a PNG, in the browser or on a phone.

export interface SvgOptions {
	readonly sketch: boolean
	/**
	 * How boxes draw: "board" (default) as a whiteboard's shapes, named frames included; "design" as
	 * a design tool's layers: frames and boxes with every fill, strokes inside, effects, no names.
	 */
	// eslint-disable-next-line props/names -- an export format that saved files and the file library store as `look`
	readonly look?: "board" | "design"
	/** the page color behind the shapes, as it is in the light; null leaves it transparent */
	readonly background: string | null
	/** a dark export: each color as the board shows it in the dark (`inDark`), pictures as they are */
	readonly dark?: boolean
	/** space around the shapes, in board units */
	readonly padding?: number
}

const esc = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
const n = (v: number) => String(Math.round(v * 100) / 100)

const paint = (paints: Shape["fills"]) => {
	const p = (paints ?? []).filter((x) => x.visible !== false).at(-1)
	return p === undefined ? null : toCss(p.color, p.opacity ?? 1)
}

/** The font a text is measured in: what it is drawn in on the canvas. */
const faceOf = (s: Shape, size: number) =>
	s.font ?? { family: "Inter", size, weight: 400, letterSpacing: 0 }

const textBlock = (
	lines: ReadonlyArray<string>,
	x: number,
	y: number,
	size: number,
	lh: number,
	anchor: "start" | "middle" | "end",
	fill: string,
	family: string,
	weight: number,
	spacing = 0,
	font?: Shape["font"],
) =>
	`<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" font-family="${esc(family)}" font-weight="${weight}"${spacing === 0 ? "" : ` letter-spacing="${n(spacing)}"`}${
		font?.italic === true ? ` font-style="italic"` : ""
	}${font?.decoration === "underline" ? ` text-decoration="underline"` : font?.decoration === "strike" ? ` text-decoration="line-through"` : ""} fill="${fill}" text-anchor="${anchor}" dominant-baseline="hanging">${lines
		.map((line, i) => `<tspan x="${n(x)}" dy="${i === 0 ? 0 : n(lh)}">${esc(line)}</tspan>`)
		.join("")}</text>`

// the app's own face: what a frame's name is written in on the canvas
const appSans = '"Inter Variable", Inter, ui-sans-serif, system-ui, sans-serif'

// a reader without the font still gets a sans face, not the default serif
const familyOf = (shape: Shape, sketch: boolean) => {
	const family = shape.font?.family ?? (sketch ? sketchFonts.hand : appSans)
	return family.includes(",") ? family : `${family}, ui-sans-serif, system-ui, sans-serif`
}

interface Context {
	clips: number
	defs: Array<string>
	/** the frame a picture is of, and of nothing else */ alone: string | null
	/** a fixed color, as this export shows it */ tone: (hex: string) => string
}

const opaque = (hex: string) => {
	const c = parseHex(hex)
	return c === null ? hex : toHex({ ...c, a: 1 })
}

/** A paint as an SVG fill: a color, or a gradient in the defs that runs across the box as CSS draws it. */
const svgPaint = (p: Paint, w: number, h: number, ctx: Context) => {
	if (p.gradient === undefined) {
		return toCss(p.color, p.opacity ?? 1)
	}
	const id = `paint-${ctx.clips++}`
	const kind = p.gradient.kind ?? "linear"
	// SVG draws no conic gradient: an angular one is wedges of flat color, filling the shape as a pattern
	if (kind === "angular") {
		// the wedges are opaque, lapped so no seam shows: see-through wedges side by side would let the
		// background through where their edges meet. One opacity all over fades them together as one
		// group; stops of different opacities fade them through a mask of those opacities, drawn as
		// gray wedges lapped the same way
		const opacity = p.opacity ?? 1
		const alphas = p.gradient.stops.map((s) => parseHex(s.color)?.a ?? 1)
		const even = alphas.every((a) => Math.abs(a - alphas[0]!) < 0.001)
		const solid = {
			...p.gradient,
			stops: p.gradient.stops.map((s) => ({ ...s, color: opaque(s.color) })),
		}
		const wedges = angularWedges(solid, w, h)
			.map((x) => `<path d="${x.d}" fill="${toCss(x.color)}"/>`)
			.join("")
		const box = `x="0" y="0" width="${n(Math.max(w, 1e-3))}" height="${n(Math.max(h, 1e-3))}"`
		let body = wedges
		if (!even) {
			const gray = (a: number) => toHex({ r: a * 255, g: a * 255, b: a * 255, a: 1 })
			const fades = {
				...p.gradient,
				stops: p.gradient.stops.map((s, i) => ({ ...s, color: gray(alphas[i]! * opacity) })),
			}
			ctx.defs.push(
				`<mask id="${id}-fade" maskUnits="userSpaceOnUse" ${box}>${angularWedges(fades, w, h)
					.map((x) => `<path d="${x.d}" fill="${x.color}"/>`)
					.join("")}</mask>`,
			)
			body = `<g mask="url(#${id}-fade)">${wedges}</g>`
		} else if (alphas[0]! * opacity < 1) {
			body = `<g opacity="${n(alphas[0]! * opacity)}">${wedges}</g>`
		}
		ctx.defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" ${box}>${body}</pattern>`)
		return `url(#${id})`
	}
	const stops = sortedStops(p.gradient)
		.map((s) => `<stop offset="${n(s.at)}" stop-color="${toCss(s.color, p.opacity ?? 1)}"/>`)
		.join("")
	if (kind === "radial") {
		// the unit circle, stretched to the ellipse inside the box
		ctx.defs.push(
			`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="matrix(${n(w / 2)} 0 0 ${n(h / 2)} ${n(w / 2)} ${n(h / 2)})">${stops}</radialGradient>`,
		)
		return `url(#${id})`
	}
	const line = gradientLine(p.gradient.angle, w, h)
	ctx.defs.push(
		`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(line.x1)}" y1="${n(line.y1)}" x2="${n(line.x2)}" y2="${n(line.y2)}">${stops}</linearGradient>`,
	)
	return `url(#${id})`
}

/** What a design draws as a box: frames, components and plain shapes with solid fills. */
const isBox = (s: Shape) =>
	s.kind === "frame" ||
	s.kind === "component" ||
	s.kind === "instance" ||
	((s.kind === "rect" || s.kind === "ellipse") && (s.fillStyle ?? "solid") === "solid")

/** A design layer: its fills bottom first, its stroke inside, its corners, shadows and blur; a clipping frame cuts its children. */
const designBox = (
	index: SceneIndex,
	s: Shape,
	o: SvgOptions,
	ctx: Context,
	kids: string,
): string => {
	const w = Math.max(0, s.w),
		h = Math.max(0, s.h)
	const ellipse = s.kind === "ellipse"
	const r = ellipse ? 0 : Math.min(s.radius ?? 0, Math.min(w, h) / 2)
	const shape = (inset: number, attrs: string) =>
		ellipse
			? `<ellipse cx="${n(w / 2)}" cy="${n(h / 2)}" rx="${n(Math.max(0, w / 2 - inset))}" ry="${n(Math.max(0, h / 2 - inset))}" ${attrs}/>`
			: `<rect x="${n(inset)}" y="${n(inset)}" width="${n(Math.max(0, w - inset * 2))}" height="${n(Math.max(0, h - inset * 2))}"${r > 0 ? ` rx="${n(Math.max(0, r - inset))}"` : ""} ${attrs}/>`
	const fills = (s.fills ?? [])
		.filter((p) => p.visible !== false)
		.map((p) => {
			if (p.image === undefined) {
				return shape(0, `fill="${svgPaint(p, w, h, ctx)}"`)
			}
			// a picture covers the box, cut to its shape
			const clip = `fill-${ctx.clips++}`
			ctx.defs.push(`<clipPath id="${clip}">${shape(0, "")}</clipPath>`)
			return `<image href="${esc(p.image)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="xMidYMid slice"${(p.opacity ?? 1) < 1 ? ` opacity="${n(p.opacity!)}"` : ""} clip-path="url(#${clip})"/>`
		})
		.join("")
	const ink = (s.strokes ?? []).filter((p) => p.visible !== false)[0]
	const width = s.strokeWidth ?? 1
	const dashes = dashArray(s.dash, width)
	const dash = dashes === undefined ? "" : ` stroke-dasharray="${dashes}"`
	const stroke =
		ink === undefined || width <= 0
			? ""
			: shape(
					width / 2,
					`fill="none" stroke="${toCss(ink.color, ink.opacity ?? 1)}" stroke-width="${n(width)}"${dash}`,
				)
	const effects = (s.effects ?? []).filter((e) => e.visible !== false)
	// inner shadows have no plain SVG filter; they're left out of the file
	const filter = effects
		.filter((e) => e.kind !== "inner-shadow")
		.map((e) =>
			e.kind === "blur"
				? `<feGaussianBlur stdDeviation="${n(e.blur / 2)}"/>`
				: `<feDropShadow dx="${n(e.x)}" dy="${n(e.y)}" stdDeviation="${n(e.blur / 2)}" flood-color="${toCss(e.color)}"/>`,
		)
	const filterId = filter.length === 0 ? null : `fx-${ctx.clips++}`
	if (filterId !== null) {
		ctx.defs.push(
			`<filter id="${filterId}" x="-50%" y="-50%" width="200%" height="200%">${filter.join("")}</filter>`,
		)
	}
	const opacity = s.opacity !== undefined && s.opacity < 1 ? ` opacity="${n(s.opacity)}"` : ""
	const turn = (s.rotation ?? 0) !== 0 ? ` rotate(${n(s.rotation!)} ${n(w / 2)} ${n(h / 2)})` : ""
	const body = `<g transform="translate(${n(s.x)} ${n(s.y)})${turn}"${filterId === null ? "" : ` filter="url(#${filterId})"`}>${fills}${stroke}</g>`
	if (kids === "") {
		return `<g${opacity}>${body}</g>`
	}
	if (s.clip !== true) {
		return `<g${opacity}>${body}${kids}</g>`
	}
	const clip = `clip-${ctx.clips++}`
	ctx.defs.push(
		`<clipPath id="${clip}"><rect x="${n(s.x)}" y="${n(s.y)}" width="${n(w)}" height="${n(h)}"${r > 0 ? ` rx="${n(r)}"` : ""}/></clipPath>`,
	)
	return `<g${opacity}>${body}<g clip-path="url(#${clip})">${kids}</g></g>`
}

const shapeSvg = (index: SceneIndex, s: Shape, o: SvgOptions, ctx: Context): string => {
	if (isHidden(index, s)) {
		return ""
	}
	const kids = (index.children.get(s.id) ?? []).map((k) => shapeSvg(index, k, o, ctx)).join("")
	const opacity = s.opacity !== undefined && s.opacity < 1 ? ` opacity="${n(s.opacity)}"` : ""
	const turn =
		(s.rotation ?? 0) !== 0 ? ` rotate(${n(s.rotation!)} ${n(s.w / 2)} ${n(s.h / 2)})` : ""
	const at = `transform="translate(${n(s.x)} ${n(s.y)})${turn}"`
	const ink = paint(s.strokes)
	const fill = paint(s.fills)
	const width = s.strokeWidth ?? 2
	const dashes = dashArray(s.dash, width)
	const dash = dashes === undefined ? "" : ` stroke-dasharray="${dashes}"`
	if (isConnector(s)) {
		const { a, b, via } = connectorRoute(index, s)
		const { path, heads: ends, ink: drawn } = headedLine(s, a, b, via, width)
		const color = ink ?? ctx.tone(defaultInk)
		const heads = ends
			.map(
				(h) =>
					`<path d="${h.d}" fill="${h.filled ? color : "none"}" stroke="${color}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/>`,
			)
			.join("")
		const text = s.text ?? ""
		const size = s.font?.size ?? 16
		const words = text === "" ? null : arrowLabel(s, { a, b, via }, path.mid, text)
		const label =
			words === null
				? ""
				: textBlock(
						words.lines,
						path.mid.x,
						path.mid.y - (words.lines.length * words.leading) / 2,
						size,
						words.leading,
						"middle",
						color,
						familyOf(s, o.sketch),
						400,
					)
		// the line is left out where its words are
		const cut = words === null ? null : `cut-${ctx.clips++}`
		if (cut !== null && words !== null) {
			ctx.defs.push(`<clipPath id="${cut}"><path d="${words.rest}"/></clipPath>`)
		}
		// a line that goes all the way round is filled inside, as on the canvas
		const inside =
			!isLoop(s) || fill === null
				? ""
				: (() => {
						const hatch = loopHatch(s, o.sketch, s.roughness ?? 1)
						if (hatch === "") {
							return `<path d="${path.d}" fill="${fill}"/>`
						}
						const clip = `wb-clip-${ctx.clips++}`
						return `<clipPath id="${clip}"><path d="${path.d}"/></clipPath><g clip-path="url(#${clip})"><path d="${hatch}" transform="translate(${n(s.x)} ${n(s.y)})" fill="none" stroke="${fill}" stroke-width="${n(Math.max(1, Math.min(2, width / 2 + 0.5)))}" stroke-linecap="round"/></g>`
					})()
		return `<g${opacity}>${inside}<path d="${o.sketch ? sketchRoute(s.id, drawn.a, drawn.b, drawn.route, s.roughness ?? 1, drawn.via) : routePath(drawn.a, drawn.b, drawn.route, drawn.via).d}" fill="none" stroke="${color}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"${dash}${cut === null ? "" : ` clip-path="url(#${cut})"`}/>${heads}${label}</g>`
	}
	if (o.look === "design" && isBox(s)) {
		return designBox(index, s, o, ctx, kids)
	}
	switch (s.kind) {
		case "group":
			return `<g${opacity}>${kids}</g>`
		case "frame": {
			const inside =
				kids === ""
					? ""
					: (() => {
							const clip = `clip-${ctx.clips++}`
							ctx.defs.push(
								`<clipPath id="${clip}"><rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}" rx="${BOARD_FRAME.radius}"/></clipPath>`,
							)
							return `<g clip-path="url(#${clip})">${kids}</g>`
						})()
			// a picture of one frame is of what it holds
			if (ctx.alone === s.id) {
				return inside
			}
			const label = textBlock(
				[s.name],
				0,
				-20,
				BOARD_FRAME.name,
				17,
				"start",
				o.dark === true ? BOARD_FRAME.nameDark : BOARD_FRAME.nameColor,
				appSans,
				400,
			)
			return `<g ${at}${opacity}>${label}<rect width="${n(s.w)}" height="${n(s.h)}" rx="${BOARD_FRAME.radius}" fill="none" stroke="${BOARD_FRAME.color}" stroke-width="${BOARD_FRAME.line}"/></g>${inside}`
		}
		case "rect":
		case "ellipse":
		case "diamond": {
			const paths = shapePaths(s, o.sketch, s.roughness ?? 1)
			const hatch = paths.hatch !== "" && fill !== null
			const clip = `wb-clip-${ctx.clips++}`
			const drawn = `<g ${at}>${
				hatch
					? `<clipPath id="${clip}"><path d="${paths.area}"/></clipPath><path d="${paths.hatch}" fill="none" stroke="${fill}" stroke-width="${n(Math.max(1, Math.min(2, width / 2 + 0.5)))}" stroke-linecap="round" clip-path="url(#${clip})"/>`
					: fill !== null
						? `<path d="${paths.area}" fill="${fill}"/>`
						: ""
			}${
				ink !== null && width > 0
					? `<path d="${paths.stroke}" fill="none" stroke="${ink}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`
					: ""
			}</g>`
			// what a shape holds turns and fades with it, as on the canvas
			const spun =
				kids !== "" && (s.rotation ?? 0) !== 0
					? `<g transform="rotate(${n(s.rotation!)} ${n(s.x + s.w / 2)} ${n(s.y + s.h / 2)})">${kids}</g>`
					: kids
			return `<g${opacity}>${drawn}${spun}</g>`
		}
		case "text": {
			const size = s.font?.size ?? 16
			const lh = size * (s.font?.lineHeight ?? 1.3)
			const align = s.font?.align ?? "left"
			const x = align === "center" ? s.w / 2 : align === "right" ? s.w : 0
			const held = heldBy(index, s)
			const lines = held === undefined ? textLines(s) : labelLines(held, s)
			return `<g ${at}${opacity}>${textBlock(lines, x, (lh - size) / 2, size, lh, align === "center" ? "middle" : align === "right" ? "end" : "start", fill ?? ctx.tone(defaultInk), familyOf(s, o.sketch), s.font?.weight ?? 400, s.font?.letterSpacing ?? 0, s.font)}</g>${kids}`
		}
		case "sticky": {
			const size = s.font?.size ?? 18
			const lh = size * (s.font?.lineHeight ?? 1.35)
			const color = fill ?? ctx.tone(defaultSticky)
			const paper =
				(s.fills ?? []).filter((p) => p.visible !== false).at(-1)?.color ?? ctx.tone(defaultSticky)
			// a paper turned over for the dark takes the ink it had, turned over with it
			const words =
				o.dark === true ? ctx.tone(isLight(paper) ? "#FFFFFF" : defaultInk) : inkOn(paper)
			const lines = wrapLines(s.text ?? "", s.w - 32, faceOf(s, size))
			const h = Math.max(s.h, stickyHeight(s, s.text ?? ""))
			const top = Math.max(16, (h - lines.length * lh) / 2)
			return `<g ${at}${opacity}><rect y="3" width="${n(s.w)}" height="${n(h)}" fill="#000" opacity="0.08" rx="2"/><rect width="${n(s.w)}" height="${n(h)}" fill="${color}" rx="2"/>${textBlock(
				lines,
				s.w / 2,
				top + (lh - size) / 2,
				size,
				lh,
				"middle",
				words,
				familyOf(s, o.sketch),
				s.font?.weight ?? 400,
			)}</g>${kids}`
		}
		case "draw": {
			const color = ink ?? ctx.tone(defaultInk)
			if (s.highlight === true) {
				const d = (s.points ?? [])
					.map(([x, y], i) => `${i === 0 ? "M" : "L"}${n(x)} ${n(y)}`)
					.join(" ")
				return `<g ${at}${opacity}><path d="${d}" fill="none" stroke="${color}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/></g>`
			}
			return `<g ${at}${opacity}><path d="${inkOutline(s.points ?? [], inkSize(width), s.pressures)}" fill="${color}"/></g>`
		}
		case "path": {
			if (s.path === undefined) {
				return kids
			}
			const paint = outlinesOf(s).some((p) => p.closed)
				? (s.fills ?? []).filter((f) => f.visible !== false).at(-1)
				: undefined
			const line = (s.strokes ?? []).filter((f) => f.visible !== false).at(-1)
			const w = s.strokeWidth ?? (line === undefined ? 0 : 1)
			const stroke =
				line === undefined || w <= 0
					? ""
					: ` stroke="${toCss(line.color, line.opacity ?? 1)}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"`
			return `<g ${at}${opacity}><path d="${outlinesData(outlinesOf(s))}" fill="${paint === undefined ? "none" : toCss(paint.color, paint.opacity ?? 1)}"${s.fillRule === "evenodd" ? ` fill-rule="evenodd"` : ""}${stroke}/></g>`
		}
		case "image":
			if (s.src !== undefined && s.crop !== undefined) {
				const all = wholeOf(s)
				return `<g ${at}${opacity}><svg width="${n(s.w)}" height="${n(s.h)}" overflow="hidden"><image href="${esc(s.src)}" x="${n(all.x - s.x)}" y="${n(all.y - s.y)}" width="${n(all.w)}" height="${n(all.h)}" preserveAspectRatio="xMidYMid slice"/></svg></g>`
			}
			return s.src === undefined
				? ""
				: `<g ${at}${opacity}><image href="${esc(s.src)}" width="${n(s.w)}" height="${n(s.h)}" preserveAspectRatio="xMidYMid slice"/></g>`
		default:
			return kids
	}
}

const paintsDark = (paints: ReadonlyArray<Paint>): ReadonlyArray<Paint> =>
	paints.map((p) => ({
		...p,
		color: inDark(p.color),
		...(p.gradient !== undefined && {
			gradient: {
				...p.gradient,
				stops: p.gradient.stops.map((at) => ({ ...at, color: inDark(at.color) })),
			},
		}),
	}))

/** A shape with the colors it shows in the dark. */
const shownDark = (s: Shape): Shape => ({
	...s,
	...(s.fills !== undefined && { fills: paintsDark(s.fills) }),
	...(s.strokes !== undefined && { strokes: paintsDark(s.strokes) }),
})

/** The one frame of a whiteboard a picture is asked for: it is drawn without its line and its name, to its edges. */
const aloneIn = (
	index: SceneIndex,
	ids: ReadonlyArray<string> | undefined,
	look: SvgOptions["look"],
): string | null =>
	look !== "design" && ids?.length === 1 && index.byId.get(ids[0]!)?.kind === "frame"
		? ids[0]!
		: null

/** The box an export covers: everything, or what's listed. */
export const exportBounds = (
	shapes: ReadonlyArray<Shape>,
	ids?: ReadonlyArray<string>,
	look: SvgOptions["look"] = "board",
): Box | null => {
	const index = indexScene(shapes)
	const roots =
		ids === undefined || ids.length === 0
			? (index.children.get(null) ?? [])
			: ids.flatMap((id) => {
					const s = index.byId.get(id)
					return s === undefined ? [] : [s]
				})
	return union(
		roots
			.filter((s) => !isHidden(index, s))
			.map((s) => {
				const b = boundsOf(index, s)
				// a board frame's name sits above it
				return s.kind === "frame" && look === "board" && aloneIn(index, ids, look) === null
					? { ...b, y: b.y - 24, h: b.h + 24 }
					: b
			}),
	)
}

/**
 * The top-level shapes a file's cover shows: all of them, but a stray one left far from the rest
 * (`mainCluster`), which would shrink the rest to a speck. Undefined when it would show all.
 */
export const coverIds = (shapes: ReadonlyArray<Shape>): ReadonlyArray<string> | undefined => {
	const index = indexScene(shapes)
	const roots = (index.children.get(null) ?? []).filter((s) => !isHidden(index, s))
	const kept = mainCluster(roots.map((s) => boundsOf(index, s)))
	return kept.length === roots.length ? undefined : kept.map((i) => roots[i]!.id)
}

/**
 * The shapes as an SVG document. `ids` exports just those shapes (and what's inside them); left out,
 * the whole scene. Returns null for nothing to export.
 */
export const sceneToSvg = (
	shapes: ReadonlyArray<Shape>,
	options: SvgOptions,
	ids?: ReadonlyArray<string>,
): { readonly svg: string; readonly w: number; readonly h: number } | null => {
	const tone = options.dark === true ? inDark : (hex: string) => hex
	const all = indexScene(options.dark === true ? shapes.map(shownDark) : shapes)
	const keep = ids === undefined || ids.length === 0 ? null : new Set(ids)
	const roots =
		keep === null
			? (all.children.get(null) ?? [])
			: [...all.byId.values()].filter((s) => keep.has(s.id))
	const bounds = exportBounds(shapes, ids, options.look)
	if (bounds === null) {
		return null
	}
	const alone = aloneIn(all, ids, options.look)
	const pad = alone === null ? (options.padding ?? 32) : 0
	const view = {
		x: bounds.x - pad,
		y: bounds.y - pad,
		w: bounds.w + pad * 2,
		h: bounds.h + pad * 2,
	}
	const ctx: Context = { clips: 0, defs: [], alone, tone }
	const body = roots.map((s) => shapeSvg(all, s, options, ctx)).join("")
	const bg =
		options.background === null
			? ""
			: `<rect x="${n(view.x)}" y="${n(view.y)}" width="${n(view.w)}" height="${n(view.h)}" fill="${tone(options.background)}"/>`
	const defs = ctx.defs.length === 0 ? "" : `<defs>${ctx.defs.join("")}</defs>`
	const w = Math.ceil(view.w),
		h = Math.ceil(view.h)
	return {
		svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${n(view.x)} ${n(view.y)} ${n(view.w)} ${n(view.h)}">${defs}${bg}${body}</svg>`,
		w,
		h,
	}
}

/** An SVG document as an address an <img> can show. */
export const svgDataUrl = (svg: string) =>
	`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

/** `svg` as a base64 data URL: a file a phone's share sheet can send, to save or open elsewhere. */
export const svgFileUrl = (svg: string) => {
	const bytes = new TextEncoder().encode(svg)
	let out = ""
	for (let i = 0; i < bytes.length; i += 3) {
		const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
		out +=
			BASE64[n >> 18]! +
			BASE64[(n >> 12) & 63]! +
			(i + 1 < bytes.length ? BASE64[(n >> 6) & 63]! : "=") +
			(i + 2 < bytes.length ? BASE64[n & 63]! : "=")
	}
	return `data:image/svg+xml;base64,${out}`
}
