import { assert, describe, it } from "vitest"
import type { Guide } from "@kira/board/LayerGuides"
import { copiesOf } from "../src/design/Copies.ts"
import { comingOf } from "../src/design/DesignPageRead.ts"
import type { Layer } from "../src/design/StageTypes.ts"
import { guidedFrame } from "../src/design/GuideOverlay.ts"
import { guideLines, guideTracks, newGuide, withField } from "../src/design/Guides.ts"

// a 400 by 200 frame, drawn at twice its size, its top-left corner at 10, 20 on the stage
const frame = { x: 10, y: 20, width: 800, height: 400 }
const columns: Guide = { id: "g1", pattern: "columns", count: 2, gutter: 20, margin: 10, size: 8 }

describe("the tracks of a guide", () => {
	it("share what is left between the margins and the gutters, when stretched", () => {
		// 400 wide: margin 10, two columns of 180 with 20 between
		assert.deepStrictEqual(guideTracks(columns, 400), [
			{ at: 10, size: 180 },
			{ at: 210, size: 180 },
		])
		assert.deepStrictEqual(
			guideTracks({ ...columns, align: "stretch" }, 400),
			guideTracks(columns, 400),
		)
	})

	it("have the size they are given, and sit at the start, the middle or the end", () => {
		const sized: Guide = { ...columns, size: 50 }
		// two of 50 with 20 between: 120 of the 400
		assert.deepStrictEqual(guideTracks({ ...sized, align: "start" }, 400), [
			{ at: 10, size: 50 },
			{ at: 80, size: 50 },
		])
		assert.deepStrictEqual(guideTracks({ ...sized, align: "center" }, 400), [
			{ at: 140, size: 50 },
			{ at: 210, size: 50 },
		])
		assert.deepStrictEqual(guideTracks({ ...sized, align: "end" }, 400), [
			{ at: 270, size: 50 },
			{ at: 340, size: 50 },
		])
	})

	it("are none when they do not fit, and for a square grid", () => {
		assert.deepStrictEqual(guideTracks({ ...columns, margin: 200 }, 400), [])
		assert.deepStrictEqual(guideTracks({ ...columns, align: "start", size: 300 }, 400), [])
		assert.deepStrictEqual(guideTracks({ ...columns, pattern: "grid" }, 400), [])
	})
})

describe("what a frame's guides offer a carried layer", () => {
	it("is each column's edges, in the stage's pixels", () => {
		// 10-190 and 210-390 of the frame, doubled and moved by its place
		assert.deepStrictEqual(guideLines(frame, 2, [columns]), {
			xs: [30, 390, 430, 790],
			ys: [],
		})
	})

	it("is the rows' edges for rows, and a square grid's lines for both", () => {
		const rows: Guide = { ...columns, id: "g2", pattern: "rows", count: 1, margin: 0 }
		assert.deepStrictEqual(guideLines(frame, 2, [rows]), { xs: [], ys: [20, 420] })
		const squares: Guide = { ...columns, id: "g3", pattern: "grid", size: 100 }
		assert.deepStrictEqual(guideLines(frame, 2, [squares]), {
			xs: [210, 410, 610],
			ys: [220],
		})
	})

	it("is nothing when they are hidden, none, or too fine to meet", () => {
		assert.deepStrictEqual(guideLines(frame, 2, []), { xs: [], ys: [] })
		assert.deepStrictEqual(guideLines(frame, 2, [{ ...columns, visible: false }]), {
			xs: [],
			ys: [],
		})
		assert.deepStrictEqual(
			guideLines({ ...frame, width: 2000, height: 2000 }, 2, [
				{ ...columns, pattern: "grid", size: 2 },
			]),
			{
				xs: [],
				ys: [],
			},
		)
	})
})

describe("making and changing guides", () => {
	it("makes columns that suit the frame's width, and the others plainer", () => {
		assert.strictEqual(newGuide("a", "columns", 1200).count, 12)
		assert.strictEqual(newGuide("a", "columns", 700).count, 8)
		assert.strictEqual(newGuide("a", "columns", 390).count, 4)
		assert.deepStrictEqual(
			[newGuide("b", "rows", 390).pattern, newGuide("c", "grid", 390).pattern],
			["rows", "grid"],
		)
	})

	it("keeps a field in range: whole numbers, a column at least, no negative space", () => {
		assert.strictEqual(withField(columns, "count", 0).count, 1)
		assert.strictEqual(withField(columns, "count", 500).count, 100)
		assert.strictEqual(withField(columns, "count", 3.6).count, 4)
		assert.strictEqual(withField(columns, "gutter", -5).gutter, 0)
		assert.strictEqual(withField(columns, "size", 0).size, 1)
		assert.strictEqual(withField(columns, "margin", Number.NaN).margin, 10)
	})
})

describe("the frame whose guides are shown", () => {
	const kept = JSON.stringify([columns])
	const layers = [
		{ id: "page", parent: null, guides: kept },
		{ id: "card", parent: "page", guides: null },
		{ id: "title", parent: "card" },
		{ id: "side", parent: null, guides: "[]" },
	]

	it("is the layer picked when it has some, else the nearest frame around it that does", () => {
		assert.strictEqual(guidedFrame(layers, "page", false)?.id, "page")
		assert.strictEqual(guidedFrame(layers, "title", false)?.id, "page")
		assert.strictEqual(
			guidedFrame(
				[
					{ id: "card", parent: "page", guides: kept },
					...layers.filter((each) => each.id !== "card"),
				],
				"title",
				false,
			)?.id,
			"card",
		)
	})

	it("is none when nothing is picked, none around has any, or they are hidden", () => {
		assert.strictEqual(guidedFrame(layers, null, false), undefined)
		assert.strictEqual(guidedFrame(layers, "side", false), undefined)
		assert.strictEqual(guidedFrame(layers, "title", true), undefined)
		assert.strictEqual(guidedFrame(layers, "gone", false), undefined)
	})
})

describe("a copy of a frame", () => {
	const frame: Layer = {
		id: "page",
		kind: "frame",
		page: "p",
		parent: null,
		place: "i",
		name: "page",
		content: "",
		deleted: false,
		hidden: false,
		locked: false,
		component: false,
		opening: false,
		master: null,
		around: false,
		textStyle: null,
		link: null,
		guides: JSON.stringify([columns]),
		styles: {},
	}

	it("has the guides the frame has", () => {
		const spot = { home: { page: "p" }, place: "k", styles: {} }
		const { changes } = copiesOf([frame], [{ layer: frame, spot }], "copy")
		const [copy] = comingOf(changes)
		assert.deepStrictEqual(JSON.parse(copy?.guides ?? "null"), [columns])
	})

	it("has none where the frame has none", () => {
		const spot = { home: { page: "p" }, place: "k", styles: {} }
		const plain: Layer = { ...frame, guides: null }
		const { changes } = copiesOf([plain], [{ layer: plain, spot }], "copy")
		assert.strictEqual(comingOf(changes)[0]?.guides ?? null, null)
	})
})
