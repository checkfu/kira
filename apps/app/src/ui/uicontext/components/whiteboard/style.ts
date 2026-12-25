import { heldBy, holdsLabel as outlined } from "../canvas/Labels.ts"
import { descendantsOf, indexScene, isConnector, patch } from "../canvas/Scene.ts"
import type {
	ArrowHead,
	CanvasChange,
	FillStyle,
	Shape,
	ShapePatch,
	VerticalAlign,
} from "../canvas/Scene.ts"
import { isLoop } from "../canvas/Line.ts"
import { ROUND, SKETCH_LEADING, sketchFonts } from "../canvas/Sketch.ts"
import type { DrawStyle } from "../canvas/Viewport.core.ts"

// The board's style: what the next shape takes, and what a pick in the Style panel changes on the
// selection. Every pick sets the style and patches the selected shapes it fits, in one undo step, so
// people set it once and keep drawing. The panel shows the selection's own style while something is
// selected.

export const strokeWidths = [
	{ value: 1, label: "Thin" },
	{ value: 2, label: "Bold" },
	{ value: 4, label: "Extra bold" },
] as const
export const fontSizes = [
	{ value: 16, label: "S" },
	{ value: 20, label: "M" },
	{ value: 28, label: "L" },
	{ value: 36, label: "XL" },
] as const
/** The option nearest a value: a shape kept with a width or a size no longer offered still shows one picked. */
export const nearest = (options: ReadonlyArray<{ readonly value: number }>, value: number) =>
	options.reduce(
		(best, each) => (Math.abs(each.value - value) < Math.abs(best - value) ? each.value : best),
		options[0]?.value ?? value,
	)
export const fonts = [
	{ value: sketchFonts.hand, label: "Hand-drawn" },
	{ value: sketchFonts.sans, label: "Normal" },
	{ value: sketchFonts.mono, label: "Code" },
] as const

export const boardStyle: DrawStyle = {
	stroke: "#1E1E1E",
	fill: null,
	strokeWidth: 2,
	dash: "solid",
	fontSize: 20,
	sticky: "#FFEC99",
	route: "curved",
	fillStyle: "solid",
	opacity: 1,
	font: sketchFonts.hand,
	startHead: "none",
	endHead: "arrow",
}

export type StylePick =
	| { readonly _tag: "stroke"; readonly color: string }
	| { readonly _tag: "background"; readonly color: string | null }
	| { readonly _tag: "fillStyle"; readonly fillStyle: FillStyle }
	| { readonly _tag: "strokeWidth"; readonly width: number }
	| { readonly _tag: "dash"; readonly dash: DrawStyle["dash"] }
	| { readonly _tag: "font"; readonly font: string }
	| { readonly _tag: "fontSize"; readonly size: number }
	| { readonly _tag: "route"; readonly route: DrawStyle["route"] }
	| { readonly _tag: "startHead"; readonly head: ArrowHead }
	| { readonly _tag: "endHead"; readonly head: ArrowHead }
	| { readonly _tag: "sticky"; readonly color: string }
	| { readonly _tag: "opacity"; readonly opacity: number }
	| { readonly _tag: "roughness"; readonly roughness: number }
	| { readonly _tag: "edges"; readonly edges: "sharp" | "round" }
	| { readonly _tag: "align"; readonly align: "left" | "center" | "right" }
	| { readonly _tag: "valign"; readonly valign: VerticalAlign }

export const withPick = (style: DrawStyle, pick: StylePick): DrawStyle => {
	switch (pick._tag) {
		case "stroke":
			return { ...style, stroke: pick.color }
		case "background":
			return { ...style, fill: pick.color }
		case "fillStyle":
			return { ...style, fillStyle: pick.fillStyle }
		case "strokeWidth":
			return { ...style, strokeWidth: pick.width }
		case "dash":
			return { ...style, dash: pick.dash }
		case "font":
			return { ...style, font: pick.font }
		case "fontSize":
			return { ...style, fontSize: pick.size }
		case "route":
			return { ...style, route: pick.route }
		case "startHead":
			return { ...style, startHead: pick.head }
		case "endHead":
			return { ...style, endHead: pick.head }
		case "sticky":
			return { ...style, sticky: pick.color }
		case "opacity":
			return { ...style, opacity: pick.opacity }
		case "roughness":
			return { ...style, roughness: pick.roughness }
		case "edges":
			return { ...style, edges: pick.edges }
		case "align":
			return { ...style, align: pick.align }
		case "valign":
			return { ...style, valign: pick.valign }
	}
}

const cornered = (s: Shape) => s.kind === "rect" || s.kind === "diamond"
/** The arrow type after this one, as pressing the Arrow tool's key again goes through them: sharp, round, elbow. */
export const nextRoute = (route: DrawStyle["route"]): DrawStyle["route"] =>
	route === "straight" ? "curved" : route === "curved" ? "elbow" : "straight"

const textual = (s: Shape) => s.kind === "text" || s.kind === "sticky"
const defaultFont = {
	family: sketchFonts.hand,
	size: 20,
	weight: 400,
	lineHeight: SKETCH_LEADING,
	letterSpacing: 0,
	align: "left" as const,
}

/** The shapes a pick reaches: the selection, what's inside its groups, and the labels of its shapes. */
export const styleTargets = (
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
): ReadonlyArray<Shape> => {
	const index = indexScene(shapes)
	const out = new Map<string, Shape>()
	for (const id of ids) {
		const s = index.byId.get(id)
		if (s === undefined) {
			continue
		}
		const inner =
			s.kind === "group"
				? descendantsOf(index, id)
				: outlined(s)
					? (index.children.get(id) ?? []).filter((c) => c.kind === "text")
					: []
		for (const t of [s, ...inner]) {
			if (t.locked !== true && t.kind !== "group" && t.kind !== "frame") {
				out.set(t.id, t)
			}
		}
	}
	return [...out.values()]
}

/** What one pick changes on one shape, or nothing when it doesn't apply. `held`: it is the words inside a shape. */
const patchFor = (s: Shape, pick: StylePick, held: boolean): ShapePatch | null => {
	switch (pick._tag) {
		case "stroke":
			if (s.kind === "text") {
				return { fills: [{ id: `${s.id}-f`, color: pick.color }] }
			}
			return s.kind === "sticky" || s.kind === "image"
				? null
				: { strokes: [{ id: `${s.id}-s`, color: pick.color }] }
		case "background":
			return outlined(s) || isLoop(s)
				? { fills: pick.color === null ? [] : [{ id: `${s.id}-f`, color: pick.color }] }
				: null
		case "fillStyle":
			return outlined(s) || isLoop(s) ? { fillStyle: pick.fillStyle } : null
		case "strokeWidth":
			return outlined(s) || isConnector(s) || s.kind === "draw" ? { strokeWidth: pick.width } : null
		case "dash":
			return outlined(s) || isConnector(s) ? { dash: pick.dash } : null
		case "font":
			return textual(s) || isConnector(s)
				? { font: { ...(s.font ?? defaultFont), family: pick.font } }
				: null
		case "fontSize":
			if (s.kind === "text") {
				return {
					font: { ...(s.font ?? defaultFont), size: pick.size },
					h: Math.max(s.h, Math.ceil(pick.size * (s.font?.lineHeight ?? 1.3))),
				}
			}
			return isConnector(s) || s.kind === "sticky"
				? { font: { ...(s.font ?? defaultFont), size: pick.size } }
				: null
		case "route":
			return isConnector(s) ? { route: pick.route } : null
		case "startHead":
			return s.kind === "arrow" ? { startHead: pick.head } : null
		case "endHead":
			return s.kind === "arrow" ? { endHead: pick.head } : null
		case "sticky":
			return s.kind === "sticky" ? { fills: [{ id: `${s.id}-f`, color: pick.color }] } : null
		case "opacity":
			return { opacity: pick.opacity }
		case "roughness":
			return outlined(s) || isConnector(s) ? { roughness: pick.roughness } : null
		case "edges":
			return cornered(s) ? { radius: pick.edges === "round" ? ROUND : 0 } : null
		case "align":
			// a note's words are always drawn centred: nothing is kept that would not show
			return s.kind === "text" ? { font: { ...(s.font ?? defaultFont), align: pick.align } } : null
		case "valign":
			return held ? { font: { ...(s.font ?? defaultFont), valign: pick.valign } } : null
	}
}

/** The style after a pick, and the changes it makes to the picked shapes. */
interface AppliedPick {
	readonly style: DrawStyle
	readonly changes: ReadonlyArray<CanvasChange>
}

/** The style after a pick, and the changes it makes to the selection as one step. */
export const applyPick = (
	style: DrawStyle,
	shapes: ReadonlyArray<Shape>,
	ids: ReadonlyArray<string>,
	pick: StylePick,
): AppliedPick => {
	const index = indexScene(shapes)
	const patches = styleTargets(shapes, ids).flatMap((s) => {
		const p = patchFor(s, pick, heldBy(index, s) !== undefined)
		return p === null ? [] : [{ id: s.id, patch: p }]
	})
	return { style: withPick(style, pick), changes: patches.length === 0 ? [] : [patch(patches)] }
}

/**
 * The style the panel shows: in each row the first selected shape's that has it, over the board's.
 * `reached` is what a pick would change (`styleTargets`): a box's words give the alignment shown for
 * the box.
 */
export const styleOf = (
	style: DrawStyle,
	selected: ReadonlyArray<Shape>,
	reached: ReadonlyArray<Shape> = selected,
): DrawStyle => {
	const [s] = selected
	if (s === undefined) {
		return style
	}
	const words = [s, ...reached].find((each) => each.kind === "text")
	const inked = selected.find((each) => each.kind === "text" || each.strokes?.[0] !== undefined)
	const filled = selected.find((each) => outlined(each) || isLoop(each))
	const drawn = selected.find((each) => outlined(each) || isConnector(each))
	const lined = selected.find((each) => each.strokeWidth !== undefined)
	const written = selected.find((each) => each.font !== undefined)
	const joining = selected.find(isConnector)
	// the heads shown are an arrow's: a line picked with it has none to show
	const headed = selected.find((each) => each.kind === "arrow")
	const note = selected.find((each) => each.kind === "sticky")
	const corners = selected.find(cornered)
	const stroke = (inked?.kind === "text" ? inked.fills : inked?.strokes)?.[0]?.color
	return {
		...style,
		stroke: stroke ?? style.stroke,
		fill: filled === undefined ? style.fill : (filled.fills?.[0]?.color ?? null),
		fillStyle: filled === undefined ? style.fillStyle : (filled.fillStyle ?? "solid"),
		strokeWidth: lined?.strokeWidth ?? style.strokeWidth,
		dash: drawn === undefined ? style.dash : (drawn.dash ?? "solid"),
		font: written?.font?.family ?? style.font,
		fontSize: written?.font?.size ?? style.fontSize,
		route: joining?.route ?? style.route,
		startHead: headed === undefined ? style.startHead : (headed.startHead ?? "none"),
		endHead: headed === undefined ? style.endHead : (headed.endHead ?? "arrow"),
		sticky: note?.fills?.[0]?.color ?? style.sticky,
		opacity: s.opacity ?? 1,
		roughness: drawn === undefined ? style.roughness : (drawn.roughness ?? 1),
		edges: corners === undefined ? style.edges : (corners.radius ?? 0) > 0 ? "round" : "sharp",
		align:
			words === undefined
				? style.align
				: words.font?.align === "center" || words.font?.align === "right"
					? words.font.align
					: "left",
		valign: words?.font?.valign ?? "middle",
	}
}

/**
 * Which rows of the Style panel apply: to what's selected, or to what the tool draws. `reached` is
 * what a pick would change (`styleTargets`): a box holding words offers their alignment.
 */
export const styleRows = (
	tool: string,
	selected: ReadonlyArray<Shape>,
	reached: ReadonlyArray<Shape> = selected,
) => {
	const kinds = new Set(selected.flatMap((s) => (s.kind === "group" ? [] : [s.kind])))
	if (selected.length === 0) {
		if (tool === "rect" || tool === "ellipse" || tool === "diamond") {
			kinds.add(tool)
		}
		if (tool === "arrow" || tool === "line") {
			kinds.add(tool)
		}
		if (tool === "pen") {
			kinds.add("draw")
		}
		if (tool === "text") {
			kinds.add("text")
		}
		if (tool === "sticky") {
			kinds.add("sticky")
		}
	}
	const has = (...k: ReadonlyArray<string>) => k.some((x) => (kinds as ReadonlySet<string>).has(x))
	return {
		stroke: has("rect", "ellipse", "diamond", "arrow", "line", "draw", "text"),
		// a line has an inside once it goes all the way round, as one about to be drawn may
		background:
			has("rect", "ellipse", "diamond") ||
			(selected.length === 0 ? tool === "line" : selected.some(isLoop)),
		strokeWidth: has("rect", "ellipse", "diamond", "arrow", "line", "draw"),
		dash: has("rect", "ellipse", "diamond", "arrow", "line"),
		font: has("text", "sticky", "arrow", "line"),
		arrow: has("arrow", "line"),
		// a line has no heads: an arrow is the line that has them
		heads: has("arrow"),
		sticky: has("sticky"),
		roughness: has("rect", "ellipse", "diamond", "arrow", "line"),
		// an ellipse has no corners
		edges: has("rect", "diamond"),
		// a note's words are always drawn centred: offering to align them would be a control that does nothing
		align: has("text") || reached.some((s) => s.kind === "text"),
		// only words inside a shape have room above and below them to move in
		valign: reached.some(
			(s) => s.kind === "text" && selected.some((each) => outlined(each) && each.id === s.parent),
		),
		any: kinds.size > 0,
	}
}
