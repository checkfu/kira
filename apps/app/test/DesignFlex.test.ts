import { assert, describe, it } from "vitest"
import { addFlex, keptPlaces, layoutOf, removeFlex, wrapped } from "../src/design/Flex.ts"
import type { Holding, Spot } from "../src/design/Flow.ts"
import { cellOf, cellStyles, layoutKind } from "../src/design/InspectorLayout.ts"
import type { Layer } from "../src/design/StageTypes.ts"

// A frame that starts to lay its layers out, or stops, looks as it did; so do layers put in one.

const layer = (id: string, place: string, styles: Layer["styles"] = {}): Layer => ({
	id,
	kind: "frame",
	page: "p",
	parent: "frame",
	place,
	name: id,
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
	styles,
})

const spot = (id: string, left: number, top: number, width = 100, height = 40): Spot => ({
	layer: id,
	left,
	top,
	width,
	height,
	wide: false,
	tall: false,
	slot: null,
})

const holding = (...spots: ReadonlyArray<Spot>): Holding => ({
	frame: "frame",
	width: 302,
	height: 402,
	inner: { width: 300, height: 400 },
	spots,
})

const at = (left: number, top: number) => ({
	position: "absolute",
	left: `${left}px`,
	top: `${top}px`,
	width: "100px",
	height: "40px",
})

type Changes = ReturnType<typeof addFlex>
/** What these changes set on a layer. */
const on = (changes: Changes, id: string) =>
	Object.fromEntries(
		changes.flatMap((change) =>
			change._tag === "SetStyle" && change.layer === id ? [[change.prop, change.value]] : [],
		),
	)
const moves = (changes: Changes) =>
	changes
		.flatMap((change) => (change._tag === "MoveLayer" ? [change] : []))
		.toSorted((a, b) => (a.place < b.place ? -1 : 1))
		.map((change) => change.layer)

describe("the layout layers look to be in", () => {
	it("is a column of those under one another, with the gap between most of them", () => {
		const { order, styles } = layoutOf([spot("b", 20, 72), spot("a", 20, 20), spot("c", 20, 124)])
		assert.deepStrictEqual(order, ["a", "b", "c"])
		assert.deepInclude(styles, {
			"flex-direction": "column",
			"row-gap": "12px",
			"column-gap": "12px",
			"align-items": "flex-start",
		})
	})

	it("is a row of those beside one another, lined up as they are", () => {
		const row = [spot("a", 0, 30, 50, 40), spot("b", 60, 20, 50, 60)]
		assert.deepInclude(layoutOf(row).styles, { "flex-direction": "row", "align-items": "center" })
		const foot = [spot("a", 0, 40, 50, 40), spot("b", 60, 20, 50, 60)]
		assert.strictEqual(layoutOf(foot).styles["align-items"], "flex-end")
	})

	it("is the longer way where they overlap, or stand corner to corner", () => {
		assert.strictEqual(
			layoutOf([spot("a", 0, 0), spot("b", 10, 30)]).styles["flex-direction"],
			"column",
		)
		const steps = [spot("a", 0, 0), spot("b", 120, 50)]
		assert.strictEqual(layoutOf(steps).styles["flex-direction"], "row")
		// overlapping ones have no gap to keep
		assert.strictEqual(layoutOf([spot("a", 0, 0), spot("b", 10, 30)]).styles["row-gap"], "0px")
	})
})

describe("add flex and remove flex", () => {
	const boxes = [
		layer("a", "b", at(20, 16)),
		layer("b", "d", at(20, 68)),
		layer("c", "f", at(20, 120)),
	]
	const measured = holding(spot("a", 20, 16), spot("b", 20, 68), spot("c", 20, 120))
	const frame = { ...layer("frame", "a", { width: "300px" }), parent: null }

	it("turns three stacked boxes into a column with their gap and the room around them", () => {
		const changes = addFlex(frame, boxes, measured)
		assert.deepInclude(on(changes, "frame"), {
			display: "flex",
			"flex-direction": "column",
			"row-gap": "12px",
			"padding-top": "16px",
			"padding-left": "20px",
			"padding-right": "20px",
			"padding-bottom": "16px",
		})
		assert.deepInclude(on(changes, "a"), { position: null, left: null, top: null })
		// they are in that order already
		assert.deepStrictEqual(moves(changes), [])
	})

	// SEEN building a page: a page stacked with its header in it got 944 pixels of padding at its foot,
	// and the next layer put in it squashed the header
	it("has no more room after its layers than before them, and less where there was less", () => {
		const low = holding(spot("a", 20, 16), spot("b", 20, 68), spot("c", 20, 350))
		assert.deepInclude(on(addFlex(frame, boxes, low), "frame"), { "padding-bottom": "10px" })
		const row = [spot("a", 20, 16), spot("b", 132, 16)]
		assert.deepInclude(on(addFlex(frame, boxes.slice(0, 2), holding(...row)), "frame"), {
			"flex-direction": "row",
			"padding-right": "20px",
			"padding-bottom": "16px",
		})
	})

	it("keeps the room beside layers lined up by their middles or their ends, which stand by it", () => {
		const middles = holding(spot("a", 20, 16, 100), spot("b", 45, 68, 50))
		assert.deepInclude(on(addFlex(frame, boxes.slice(0, 2), middles), "frame"), {
			"align-items": "center",
			"padding-left": "20px",
			"padding-right": "180px",
			"padding-bottom": "16px",
		})
	})

	// SEEN building a page: a header fixed at 80 high was drawn at 53 once the page it is in was full
	it("keeps each at the size fixed on it along its way, and lets one that fits go on shrinking", () => {
		const fits = {
			...layer("b", "d", at(20, 68)),
			styles: { ...at(20, 68), height: "fit-content" },
		}
		const changes = addFlex(frame, [layer("a", "b", at(20, 16)), fits], measured)
		assert.strictEqual(on(changes, "a")["flex-shrink"], "0")
		assert.notProperty(on(changes, "b"), "flex-shrink")
	})

	it("puts them in the order they are seen in", () => {
		const turned = holding(spot("a", 20, 120), spot("b", 20, 68), spot("c", 20, 16))
		assert.deepStrictEqual(moves(addFlex(frame, boxes, turned)), ["c", "b", "a"])
	})

	it("leaves each where the layout put it, and the frame as large as it was", () => {
		const flowing = boxes.map((each) => ({ ...each, styles: { width: "100px", height: "40px" } }))
		const laid = {
			...frame,
			styles: { display: "flex", "flex-direction": "column", "row-gap": "12px", width: "300px" },
		}
		const changes = removeFlex(laid, flowing, measured)
		assert.deepStrictEqual(on(changes, "b"), { position: "absolute", left: "20px", top: "68px" })
		assert.deepStrictEqual(on(changes, "frame"), {
			display: "block",
			"flex-direction": null,
			"row-gap": null,
			// its own width is kept, the height what it held gave it is now its own
			height: "402px",
			position: "relative",
		})
	})
})

const added = (changes: Changes) =>
	changes.flatMap((each) => (each._tag === "AddLayer" ? [each] : []))[0]

describe("a frame put around layers", () => {
	const frame = { ...layer("frame", "a"), parent: null }
	const a = layer("a", "b", at(40, 60))
	const b = layer("b", "d", at(40, 120))
	const all = [frame, a, b]
	const spots = [spot("a", 40, 60), spot("b", 40, 120)]
	it("is as large as they are together, where they are, and leaves each in its place", () => {
		const changes = wrapped(all, ["a", "b"], spots, { id: "new", flex: false })
		assert.strictEqual(added(changes)?.name, "Frame")
		assert.deepInclude(added(changes)?.styles, {
			display: "block",
			position: "absolute",
			left: "40px",
			top: "60px",
			width: "100px",
			height: "100px",
		})
		assert.deepInclude(on(changes, "b"), { position: "absolute", left: "0px", top: "60px" })
		assert.deepStrictEqual(moves(changes), ["a", "b"])
	})

	it("takes their place in a flow when they are in one", () => {
		const flowing = [frame, { ...a, styles: {} }, { ...b, styles: {} }]
		const styles = added(wrapped(flowing, ["a", "b"], spots, { id: "new", flex: false }))?.styles
		assert.strictEqual(styles?.["position"], "relative")
		assert.isUndefined(styles?.["left"])
	})

	it("lays them out as they look to be, or as their frame did when they are not measured", () => {
		const flex = added(wrapped(all, ["a", "b"], spots, { id: "new", flex: true }))?.styles
		assert.deepInclude(flex, { display: "flex", "row-gap": "20px", left: "40px", top: "60px" })
		const blind = added(wrapped(all, ["a", "b"], [], { id: "new", flex: true }))?.styles
		assert.deepInclude(blind, { display: "flex", "flex-direction": "column", "row-gap": "8px" })
		assert.deepStrictEqual(wrapped(all, ["a", "b"], [], { id: "new", flex: false }), [])
	})

	it("leaves what it held where it is once it is taken away", () => {
		const changes = keptPlaces(frame, [a, layer("c", "f")], [spot("frame", 100, 200)])
		assert.deepStrictEqual(on(changes, "a"), { left: "140px", top: "260px" })
		assert.deepStrictEqual(on(changes, "c"), {})
	})
})

describe("the square of nine", () => {
	it("is across and down whichever way the frame runs", () => {
		assert.deepStrictEqual(cellStyles({ "flex-direction": "row" }, 2, 1), [
			["justify-content", "flex-end"],
			["align-items", "center"],
		])
		assert.deepStrictEqual(cellStyles({ "flex-direction": "column" }, 2, 1), [
			["justify-content", "center"],
			["align-items", "flex-end"],
		])
	})

	it("reads back each square it wrote, in every direction", () => {
		for (const direction of ["row", "column", "row-reverse", "column-reverse"]) {
			for (const x of [0, 1, 2]) {
				for (const y of [0, 1, 2]) {
					const own = { "flex-direction": direction }
					const written = { ...own, ...Object.fromEntries(cellStyles(own, x, y)) }
					assert.deepStrictEqual(cellOf(written), { x, y }, `${direction} ${x} ${y}`)
				}
			}
		}
	})

	// SEEN building a page: a header's words and links spread to its two ends were pushed together
	// again by lining them up in its middle
	it("leaves layers spread out along the frame so, and lines them up across it alone", () => {
		const spread = { "flex-direction": "row", "justify-content": "space-between" }
		assert.deepStrictEqual(cellStyles(spread, 0, 1), [["align-items", "center"]])
		const down = { "flex-direction": "column", "justify-content": "space-between" }
		assert.deepStrictEqual(cellStyles(down, 2, 1), [["align-items", "flex-end"]])
	})

	it("is no one square where they are spread out or stretched", () => {
		assert.deepStrictEqual(
			cellOf({ "justify-content": "space-between", "align-items": "center" }),
			{
				x: null,
				y: 1,
			},
		)
		// not said, they start at the start and fill the way across
		assert.deepStrictEqual(cellOf({ "flex-direction": "column" }), { x: null, y: 0 })
	})

	it("knows how a frame holds its layers", () => {
		assert.strictEqual(layoutKind({}), "freeform")
		assert.strictEqual(layoutKind({ display: "block" }), "freeform")
		assert.strictEqual(layoutKind({ display: "inline-flex" }), "flex")
		assert.strictEqual(layoutKind({ display: "grid" }), "grid")
	})
})
