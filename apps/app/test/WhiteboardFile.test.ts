import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { boardFile } from "../src/ui/uicontext/components/canvas/BoardFile.ts"
import { readBoard } from "../src/ui/uicontext/components/canvas/BoardPaste.ts"
import { connectorLine } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { indexScene, settle } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { sketchFonts } from "../src/ui/uicontext/components/canvas/Sketch.ts"

// A whiteboard saved as a file and opened again: every shape is as it was, under new ids. And a file
// made elsewhere: its groups, its labels and what is tied to what.

const PHOTO = "data:image/png;base64,aGk="
const font = { weight: 400, lineHeight: 1.25, letterSpacing: 0, size: 20 } as const
const hand = { ...font, family: sketchFonts.hand }
const ink = (id: string) => [{ id, color: "#E03131" }]

const board: ReadonlyArray<Shape> = settle([
	{
		id: "r",
		kind: "rect",
		name: "Box",
		parent: "g",
		x: 0,
		y: 0,
		w: 200,
		h: 100,
		rotation: 30,
		opacity: 0.5,
		radius: 32,
		fills: [{ id: "f", color: "#FFC9C9", opacity: 0.5 }],
		fillStyle: "cross-hatch",
		strokes: ink("s"),
		strokeWidth: 4,
		dash: "dashed",
		roughness: 2,
	},
	{
		id: "words",
		kind: "text",
		name: "Label",
		parent: "r",
		x: 0,
		y: 0,
		w: 10,
		h: 10,
		text: "Ship it when it is ready, not before",
		fills: ink("s"),
		font: { ...font, family: sketchFonts.sans, align: "left", valign: "top" },
	},
	{ id: "g", kind: "group", name: "Group", parent: "g0", x: 0, y: 0, w: 0, h: 0 },
	{ id: "g0", kind: "group", name: "Group", parent: null, x: 0, y: 0, w: 0, h: 0 },
	{
		id: "d",
		kind: "diamond",
		name: "Diamond",
		parent: "g0",
		x: 400,
		y: 0,
		w: 100,
		h: 100,
		fills: [],
		strokes: ink("s"),
		strokeWidth: 2,
		locked: true,
	},
	{
		id: "fr",
		kind: "frame",
		name: "Checkout",
		parent: null,
		x: 0,
		y: 400,
		w: 400,
		h: 300,
		fills: [],
		clip: true,
	},
	{
		id: "n",
		kind: "sticky",
		name: "Sticky",
		parent: "fr",
		x: 20,
		y: 420,
		w: 200,
		h: 200,
		text: "Ask",
		fills: [{ id: "f", color: "#FFE58F" }],
		font: { ...hand, align: "center" },
	},
	{
		id: "a",
		kind: "arrow",
		name: "Arrow",
		parent: null,
		x: 0,
		y: 0,
		w: 10,
		h: 10,
		from: { x: 0, y: 0, shape: "r" },
		to: { x: 9, y: 9, shape: "d", fixed: [0.5, 1], mode: "orbit" },
		route: "elbow",
		startHead: "zero-or-many",
		endHead: "dot",
		strokes: ink("s"),
		strokeWidth: 2,
		text: "then",
		font: { ...hand, size: 16, align: "center" },
	},
	{
		id: "l",
		kind: "line",
		name: "Line",
		parent: null,
		x: 600,
		y: 0,
		w: 100,
		h: 100,
		from: { x: 600, y: 0 },
		to: { x: 700, y: 100 },
		points: [[80, 20]],
		route: "curved",
		startHead: "none",
		endHead: "none",
		fills: [],
		strokes: ink("s"),
		strokeWidth: 2,
	},
	{
		id: "p",
		kind: "draw",
		name: "Drawing",
		parent: null,
		x: 800,
		y: 0,
		w: 50,
		h: 20,
		points: [
			[0, 0],
			[50, 20],
		],
		highlight: true,
		strokes: [{ id: "s", color: "#FFEC99", opacity: 0.6 }],
		strokeWidth: 20,
	},
	{
		id: "t",
		kind: "text",
		name: "Text",
		parent: null,
		x: 900,
		y: 0,
		w: 120,
		h: 25,
		text: "Some words that wrap",
		textBox: "wrap",
		hidden: true,
		fills: ink("s"),
		font: { ...font, family: sketchFonts.mono, align: "right" },
	},
	{
		id: "i",
		kind: "image",
		name: "Photo",
		parent: null,
		x: 0,
		y: 800,
		w: 100,
		h: 80,
		src: "/files/1",
	},
	{
		id: "v",
		kind: "path",
		name: "Arc",
		parent: null,
		x: 300,
		y: 800,
		w: 40,
		h: 40,
		path: {
			nodes: [
				{ x: 0, y: 0 },
				{ x: 40, y: 40 },
			],
			closed: false,
		},
		strokes: ink("s"),
		strokeWidth: 2,
	},
])

/** A shape without its ids: what it is, what holds it, and where a line runs. */
const plain = (shapes: ReadonlyArray<Shape>) => {
	const index = indexScene(shapes)
	const named = (id: string | null | undefined) => index.byId.get(id ?? "")?.name ?? null
	const round = (n: number) => Math.round(n)
	return shapes
		.map((s) => {
			const { id: _id, parent, fills, strokes, from, to, x, y, w, h, points, ...rest } = s
			const paints = (list: Shape["fills"]) =>
				(list ?? []).map(({ color, opacity }) => [color, opacity ?? 1])
			const end = (at: Shape["from"]) => [named(at?.shape), at?.fixed ?? null, at?.mode ?? null]
			return {
				...rest,
				in: named(parent),
				fills: paints(fills),
				strokes: paints(strokes),
				...(s.kind === "arrow" || s.kind === "line"
					? {
							ends: [end(from), end(to)],
							run: connectorLine(index, s).map((p) => [round(p.x), round(p.y)]),
						}
					: { at: [x, y, w, h].map(round), points: points ?? [] }),
			}
		})
		.toSorted((a, b) => `${a.name} ${a.in}`.localeCompare(`${b.name} ${b.in}`))
}

const File = Schema.fromJsonString(
	Schema.Struct({
		elements: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				type: Schema.String,
				groupIds: Schema.Array(Schema.String),
				frameId: Schema.NullOr(Schema.String),
				opacity: Schema.Number,
				angle: Schema.Number,
				containerId: Schema.optional(Schema.NullOr(Schema.String)),
				boundElements: Schema.Array(Schema.Struct({ id: Schema.String, type: Schema.String })),
			}),
		),
		files: Schema.Record(Schema.String, Schema.Struct({ mimeType: Schema.String })),
	}),
)

describe("a whiteboard as a file", () => {
	it("opens as the board it was", () => {
		const read = readBoard(boardFile(board, new Map([["/files/1", PHOTO]])))
		assert.strictEqual(read?.left, 0)
		const [was, is] = [plain(board), plain(settle(read?.shapes ?? []))]
		const photo = was.find((each) => each.name === "Photo")
		assert.deepStrictEqual(
			is,
			was.map((each) => (each === photo ? { ...each, src: PHOTO } : each)),
		)
	})

	it("says what is in what, and what is tied to what, as other whiteboards do", () => {
		const { elements, files } = Schema.decodeUnknownSync(File)(
			boardFile(board, new Map([["/files/1", PHOTO]])),
		)
		const of = (id: string) => elements.find((each) => each.id === id)
		assert.deepStrictEqual(of("r")?.groupIds, ["g", "g0"])
		assert.deepStrictEqual(of("d")?.groupIds, ["g0"])
		assert.strictEqual(of("n")?.frameId, "fr")
		assert.deepStrictEqual(of("r")?.boundElements, [
			{ id: "words", type: "text" },
			{ id: "a", type: "arrow" },
		])
		assert.deepStrictEqual(
			[of("words")?.containerId, of("a-words")?.containerId, of("n-words")?.containerId],
			["r", "a", "n"],
		)
		// words in a shape say its turn and its fade for themselves
		assert.deepStrictEqual([of("words")?.angle, of("words")?.opacity], [of("r")?.angle, 50])
		assert.strictEqual(of("t")?.opacity, 0)
		assert.deepStrictEqual(
			Object.values(files).map((each) => each.mimeType),
			["image/png", "image/svg+xml"],
		)
		assert.isUndefined(of("g"))
	})

	it("leaves out a picture that can't be read", () => {
		const read = readBoard(boardFile(board, new Map()))
		assert.isFalse(read?.shapes.some((each) => each.kind === "image"))
	})
})

describe("a file from another whiteboard", () => {
	const at = { x: 0, y: 0, width: 100, height: 100 }
	const file = (elements: ReadonlyArray<object>) =>
		JSON.stringify({ type: "elsewhere", version: 2, elements, files: {} })

	it("comes with its groups and its ties", () => {
		const read = readBoard(
			file([
				{ ...at, id: "a", type: "rectangle", groupIds: ["in", "out"] },
				{ ...at, id: "b", type: "ellipse", x: 300, groupIds: ["in", "out"] },
				{ ...at, id: "c", type: "diamond", y: 300, groupIds: ["out"] },
				{
					id: "d",
					type: "arrow",
					x: 100,
					y: 50,
					width: 200,
					height: 0,
					points: [
						[0, 0],
						[200, 0],
					],
					startBinding: { elementId: "a", fixedPoint: [1, 0.5], mode: "orbit" },
					endBinding: { elementId: "b", fixedPoint: [0.4, 0.5], mode: "orbit" },
				},
				{ id: "e", type: "text", containerId: "d", text: "yes", originalText: "yes" },
			]),
		)
		const shapes = read?.shapes ?? []
		const [outer, inner] = shapes.filter((each) => each.kind === "group")
		const of = (kind: string) => shapes.find((each) => each.kind === kind)
		assert.strictEqual(inner?.parent, outer?.id)
		assert.deepStrictEqual(
			[of("rect")?.parent, of("ellipse")?.parent, of("diamond")?.parent],
			[inner?.id, inner?.id, outer?.id],
		)
		const arrow = of("arrow")
		assert.deepStrictEqual(arrow?.from?.fixed, [1, 0.5])
		assert.strictEqual(arrow?.to?.shape, of("ellipse")?.id)
		assert.isUndefined(arrow?.to?.fixed)
		assert.strictEqual(arrow?.text, "yes")
		assert.isUndefined(of("text"))
		assert.strictEqual(read?.left, 0)
	})

	it("counts what it had that a board here has no place for", () => {
		const read = readBoard(
			file([
				{ ...at, id: "a", type: "rectangle", link: "https://example.com" },
				{ ...at, id: "b", type: "embeddable" },
				{ ...at, id: "c", type: "ellipse" },
				{ ...at, id: "d", type: "ellipse", isDeleted: true },
			]),
		)
		assert.strictEqual(read?.shapes.length, 2)
		assert.strictEqual(read?.left, 2)
	})

	it("takes a picture as data only, never from an address", () => {
		const of = (dataURL: string) =>
			readBoard(
				JSON.stringify({
					type: "elsewhere",
					version: 2,
					elements: [
						{ ...at, id: "c", type: "ellipse" },
						{ ...at, id: "p", type: "image", fileId: "f", src: "https://example.com/a.png" },
					],
					files: { f: { dataURL } },
				}),
			)
		assert.strictEqual(of(PHOTO)?.shapes.length, 2)
		assert.deepStrictEqual(
			[of("https://example.com/b.png")?.shapes.length, of("https://example.com/b.png")?.left],
			[1, 1],
		)
	})

	it("is told from other JSON", () => {
		assert.isNull(readBoard(JSON.stringify({ type: "x", elements: [{ type: "rectangle" }] })))
		assert.isNull(readBoard(file([])))
		assert.isNull(readBoard("{"))
	})
})
