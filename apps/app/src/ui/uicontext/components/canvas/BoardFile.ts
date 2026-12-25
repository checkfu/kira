import { BOARD_FONTS } from "./BoardPaste.ts"
import type { BoardExtra } from "./BoardPaste.ts"
import { parseHex, toHex } from "./Color.ts"
import { sceneToSvg, svgDataUrl } from "./Export.ts"
import { box, center, rotatePoint } from "@kira/board/SketchGeometry"
import type { Point } from "@kira/board/SketchGeometry"
import { seen, turned, turnOver } from "@kira/board/SketchTurn"
import { connectorLine } from "./Hit.ts"
import { labelLines, labelOf } from "./Labels.ts"
import { isLoop } from "./Line.ts"
import { ancestorsOf, indexScene, isConnector, isHidden, isLocked } from "./Scene.ts"
import type { ArrowHead, Paint, SceneIndex, Shape, TextStyle } from "./Scene.ts"
import { SKETCH_LEADING, sketchFonts } from "./Sketch.ts"
import { textBoxOf, textLines } from "./TextBox.ts"

/** A value an element of the file holds, as JSON writes it. */
type FileValue =
	| string
	| number
	| boolean
	| null
	| undefined
	| ReadonlyArray<FileValue>
	| { readonly [key: string]: FileValue }
/** What one kind of element writes beside what every element has. */
type OwnFields = { readonly [key: string]: FileValue }

// A whiteboard as a file: the layout of `elements` BoardPaste.ts reads, written. A shape is one
// element; its words, a note's and a line's are another, bound to it; a group is an id its members
// share. What that layout has no place for goes in the element's `customData`, which other
// whiteboards leave alone, so a file opened here again is the board it was.

/** What a board's file calls itself, and how its name ends. */
export const BOARD_FILE = { type: "whiteboard", ending: ".whiteboard.json" } as const

const r2 = (n: number) => Math.round(n * 100) / 100

const shown = (paints: ReadonlyArray<Paint> | undefined) =>
	(paints ?? []).filter((p) => p.visible !== false).at(-1)
const inkOf = (paints: ReadonlyArray<Paint> | undefined, none = "transparent") => {
	const paint = shown(paints)
	const hex = paint === undefined ? null : parseHex(paint.color)
	return hex === null ? none : toHex({ ...hex, a: hex.a * (paint?.opacity ?? 1) })
}

const headNames: Readonly<Record<ArrowHead, string | null>> = {
	none: null,
	arrow: "arrow",
	triangle: "triangle",
	"triangle-outline": "triangle_outline",
	dot: "circle",
	"circle-outline": "circle_outline",
	diamond: "diamond",
	"diamond-outline": "diamond_outline",
	bar: "bar",
	one: "cardinality_one",
	many: "cardinality_many",
	"one-or-many": "cardinality_one_or_many",
	"exactly-one": "cardinality_exactly_one",
	"zero-or-one": "cardinality_zero_or_one",
	"zero-or-many": "cardinality_zero_or_many",
}

const familyNumber = (font: TextStyle | undefined) =>
	font?.family === sketchFonts.sans
		? BOARD_FONTS.sans
		: font?.family === sketchFonts.mono
			? BOARD_FONTS.mono
			: BOARD_FONTS.hand

/** The groups a shape is in, the nearest first, up to the frame that holds it, and that frame. */
const homeOf = (index: SceneIndex, s: Shape) => {
	const above = ancestorsOf(index, s.id)
	const at = above.findIndex((a) => a.kind === "frame")
	return {
		groupIds: (at === -1 ? above : above.slice(0, at))
			.filter((a) => a.kind === "group")
			.map((a) => a.id),
		// a frame in a frame stands on its own in the file: frames there hold no frames
		frameId: at === -1 || s.kind === "frame" ? null : (above[at]?.id ?? null),
	}
}

const shareAlong = (v: number, size: number) =>
	Math.round(Math.max(0, Math.min(1, size === 0 ? 0.5 : v / size)) * 10_000) / 10_000

/** A share of a shape's box, across and down, before it is turned. */
const shareOf = (s: Shape, p: Point): readonly [number, number] => {
	const q = rotatePoint(p, center(box(s.x, s.y, s.w, s.h)), -(s.rotation ?? 0))
	return [shareAlong(q.x - s.x, s.w), shareAlong(q.y - s.y, s.h)]
}

/** A picture's kind, as its data says it. */
const kindOf = (data: string) => /^data:([^;,]+)/u.exec(data)?.[1] ?? "image/png"

const wordsId = (s: Shape) => `${s.id}-words`

const ownWords = (s: Shape) => (s.kind === "sticky" || isConnector(s)) && (s.text ?? "") !== ""

/**
 * The board as a file's text. `pictures` holds each picture's data by its address: one whose data
 * is missing is left out of the file.
 */
export const boardFile = (
	shapes: ReadonlyArray<Shape>,
	pictures: ReadonlyMap<string, string>,
): string => {
	const index = indexScene(shapes)
	const files = new Map<string, string>()
	const fileOf = (data: string) => {
		const id = [...files].find(([, held]) => held === data)?.[0] ?? `file-${files.size + 1}`
		files.set(id, data)
		return id
	}
	// what is tied to each shape: its words, and the lines on it
	const tied = new Map<string, Array<{ readonly id: string; readonly type: "text" | "arrow" }>>()
	const tie = (shape: string | undefined, id: string, type: "text" | "arrow") => {
		if (shape !== undefined && index.byId.has(shape)) {
			tied.set(shape, [...(tied.get(shape) ?? []), { id, type }])
		}
	}
	for (const s of shapes) {
		const label = labelOf(index, s)
		if (label !== undefined) {
			tie(s.id, label.id, "text")
		}
		if (ownWords(s)) {
			tie(s.id, wordsId(s), "text")
		}
		if (isConnector(s)) {
			for (const on of new Set([s.from?.shape, s.to?.shape])) {
				tie(on, s.id, "arrow")
			}
		}
	}

	/** An element with what each has, and its own after. */
	const element = (s: Shape, type: string, own: OwnFields, extra: BoardExtra = {}, id = s.id) => {
		const hidden = isHidden(index, s)
		// a group's fade and a shape's reach what is in them; the file says each element's own
		const opacity = [s, ...ancestorsOf(index, s.id).filter((a) => a.kind !== "frame")].reduce(
			(all, a) => all * (a.opacity ?? 1),
			1,
		)
		const kept: BoardExtra = {
			...extra,
			name: s.name,
			...(hidden && { hidden: true, opacity: s.opacity ?? 1 }),
		}
		// each element of the file stands on the board by itself
		const at = isConnector(s) ? s : seen(index, s)
		return {
			id,
			type,
			x: r2(at.x),
			y: r2(at.y),
			width: r2(s.w),
			height: r2(s.h),
			angle: isConnector(s) ? 0 : ((at.rotation ?? 0) * Math.PI) / 180,
			strokeColor: inkOf(s.strokes),
			backgroundColor: inkOf(s.fills),
			fillStyle: s.fillStyle ?? "solid",
			strokeWidth: s.strokeWidth ?? 2,
			strokeStyle: s.dash ?? "solid",
			roughness: s.roughness ?? 1,
			opacity: hidden ? 0 : Math.round(opacity * 100),
			...homeOf(index, s),
			roundness: null,
			seed:
				Array.from(id).reduce((n, c) => (Math.imul(n, 31) + (c.codePointAt(0) ?? 0)) >>> 0, 7) %
				2_147_483_647,
			version: 1,
			versionNonce: 0,
			isDeleted: false,
			boundElements: id === s.id ? (tied.get(s.id) ?? []) : [],
			updated: 1,
			link: null,
			locked: isLocked(index, s),
			customData: kept,
			...own,
		}
	}
	const words = (
		s: Shape,
		text: string,
		lines: ReadonlyArray<string>,
		containerId: string | null,
		own: OwnFields = {},
		id = s.id,
	) => {
		const font = s.font
		return element(
			s,
			"text",
			{
				strokeColor: inkOf(s.fills, "#1E1E1E"),
				backgroundColor: "transparent",
				strokeWidth: 1,
				text: lines.join("\n"),
				originalText: text,
				fontSize: font?.size ?? 16,
				fontFamily: familyNumber(font),
				lineHeight: font?.lineHeight ?? SKETCH_LEADING,
				textAlign: font?.align ?? "left",
				verticalAlign: containerId === null ? "top" : (font?.valign ?? "middle"),
				containerId,
				autoResize: containerId !== null || textBoxOf(s) === "hug",
				...own,
			},
			{},
			id,
		)
	}
	const line = (s: Shape) => {
		const run = connectorLine(index, {
			...s,
			...(s.route === "curved" && { route: "straight" as const }),
		})
		const [first = { x: s.x, y: s.y }] = run
		const last = run.at(-1) ?? first
		const points = isLoop(s) ? [...run.slice(0, -1), first] : run
		const xs = points.map((p) => p.x),
			ys = points.map((p) => p.y)
		const hold = (end: Shape["from"], p: Point) => {
			const shape = index.byId.get(end?.shape ?? "")
			return shape === undefined
				? null
				: {
						elementId: shape.id,
						fixedPoint: end?.fixed ?? shareOf(seen(index, shape), p),
						mode: end?.mode ?? "orbit",
						focus: 0,
						gap: 5,
					}
		}
		const slides = (["from", "to"] as const).filter(
			(k) => s[k]?.shape !== undefined && s[k]?.fixed === undefined,
		)
		return element(
			s,
			s.kind,
			{
				x: r2(first.x),
				y: r2(first.y),
				width: r2(Math.max(...xs) - Math.min(...xs)),
				height: r2(Math.max(...ys) - Math.min(...ys)),
				angle: 0,
				points: points.map((p) => [r2(p.x - first.x), r2(p.y - first.y)]),
				lastCommittedPoint: null,
				startBinding: hold(s.from, first),
				endBinding: hold(s.to, last),
				startArrowhead: headNames[s.startHead ?? "none"],
				endArrowhead: headNames[s.endHead ?? (s.kind === "arrow" ? "arrow" : "none")],
				roundness: s.route === "curved" ? { type: 2 } : null,
				...(s.kind === "arrow"
					? {
							elbowed: s.route === "elbow",
							...(s.route === "elbow" && {
								fixedSegments: null,
								startIsSpecial: null,
								endIsSpecial: null,
							}),
						}
					: { polygon: isLoop(s) }),
			},
			{
				...(slides.length > 0 && { slides }),
				...(s.kind === "line" && s.route === "elbow" && { elbow: true }),
			},
		)
	}
	const write = (s: Shape): ReadonlyArray<object> => {
		const kids = (index.children.get(s.id) ?? []).flatMap(write)
		const picture = (data: string, extra: BoardExtra = {}) =>
			element(
				s,
				"image",
				{
					strokeColor: "transparent",
					backgroundColor: "transparent",
					fileId: fileOf(data),
					status: "saved",
					scale: [1, 1],
					crop: null,
				},
				extra,
			)
		switch (s.kind) {
			case "rect":
			case "ellipse":
			case "diamond":
				return [
					element(s, s.kind === "rect" ? "rectangle" : s.kind, {
						...((s.radius ?? 0) > 0 &&
							s.kind !== "ellipse" && { roundness: { type: s.kind === "rect" ? 3 : 2 } }),
					}),
					...kids,
				]
			case "sticky":
				return [
					element(s, "rectangle", { strokeColor: "transparent", roughness: 0 }, { note: true }),
					...(ownWords(s)
						? [
								words(
									{
										...s,
										fills: [],
										font: {
											...(s.font ?? {
												family: sketchFonts.hand,
												size: 18,
												weight: 400,
												lineHeight: SKETCH_LEADING,
												letterSpacing: 0,
											}),
											align: "center",
										},
									},
									s.text ?? "",
									labelLines({ ...s, kind: "rect" }, s),
									s.id,
									{},
									wordsId(s),
								),
							]
						: []),
					...kids,
				]
			case "text": {
				const holder = index.byId.get(s.parent ?? "")
				const held = holder !== undefined && labelOf(index, holder)?.id === s.id
				return [
					words(
						s,
						s.text ?? "",
						held ? labelLines(holder, s) : textLines(s),
						held ? holder.id : null,
					),
					...kids,
				]
			}
			case "line":
			case "arrow": {
				const of = line(s)
				if (!ownWords(s)) {
					return [of]
				}
				const font: TextStyle = {
					...(s.font ?? {
						family: sketchFonts.hand,
						size: 16,
						weight: 400,
						lineHeight: SKETCH_LEADING,
						letterSpacing: 0,
					}),
					align: "center",
				}
				const lines = (s.text ?? "").split("\n")
				const w = Math.max(...lines.map((each) => each.length)) * font.size * 0.55,
					h = lines.length * font.size * font.lineHeight
				const middle = turned(turnOver(index, s), center(s))
				const label = {
					...s,
					x: middle.x - w / 2,
					y: middle.y - h / 2,
					w,
					h,
					fills: s.strokes ?? [],
					font,
				}
				return [of, words(label, s.text ?? "", lines, s.id, {}, wordsId(s))]
			}
			case "draw":
				return [
					element(
						s,
						"freedraw",
						{
							backgroundColor: "transparent",
							points: s.points ?? [],
							pressures: s.pressures ?? [],
							simulatePressure: s.pressures === undefined,
							lastCommittedPoint: null,
						},
						{ ...(s.highlight === true && { highlight: true }) },
					),
				]
			case "image": {
				const data =
					s.src === undefined ? undefined : s.src.startsWith("data:") ? s.src : pictures.get(s.src)
				// the layout has a crop in the picture's own pixels, which are not known here: it is kept beside it
				return data === undefined
					? []
					: [picture(data, { ...(s.crop !== undefined && { crop: s.crop }) })]
			}
			// curves the layout has no element for: their picture, with the curves beside it
			case "path": {
				const { path, subpaths, fillRule, fills, strokes, strokeWidth } = s
				const out = sceneToSvg([{ ...s, parent: null, rotation: 0, opacity: 1, hidden: false }], {
					sketch: true,
					background: null,
					padding: 0,
				})
				return out === null
					? []
					: [
							picture(svgDataUrl(out.svg), {
								curves: { path, subpaths, fillRule, fills, strokes, strokeWidth },
							}),
						]
			}
			case "frame":
				return [
					element(s, "frame", {
						name: s.name,
						strokeColor: "#bbbbbb",
						backgroundColor: "transparent",
						roughness: 0,
					}),
					...kids,
				]
			default:
				return kids
		}
	}
	return JSON.stringify({
		type: BOARD_FILE.type,
		version: 2,
		source: "whiteboard",
		elements: (index.children.get(null) ?? []).flatMap(write),
		appState: { viewBackgroundColor: "#ffffff", gridSize: 20 },
		files: Object.fromEntries(
			[...files].map(([id, dataURL]) => [
				id,
				{ id, mimeType: kindOf(dataURL), dataURL, created: 1 },
			]),
		),
	})
}
