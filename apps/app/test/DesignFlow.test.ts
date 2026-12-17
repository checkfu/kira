import { assert, describe, it } from "vitest"
import {
	carriedInto,
	intoFlow,
	outOfFlow,
	placeIn,
	slotAt,
	movedAlong,
} from "../src/design/Flow.ts"
import type { Spot } from "../src/design/Flow.ts"
import type { Layer } from "../src/design/StageTypes.ts"
import { canTake } from "../src/design/Walk.ts"

// A layer in its frame's flow, or out of it at an absolute position, and going from one to the other.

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

const spot = (id: string, more: Partial<Spot> = {}): Spot => ({
	layer: id,
	left: 10.4,
	top: 20,
	width: 100,
	height: 40,
	wide: false,
	tall: false,
	slot: null,
	...more,
})

const down = { across: false, reversed: false }
const box = (id: string, left: number, top: number) => ({
	layer: id,
	box: { left, top, width: 100, height: 50 },
})

/** The ids in the order these changes leave them. */
const orderOf = (held: ReadonlyArray<Layer>, changes: ReturnType<typeof movedAlong>) =>
	held
		.map((each) => ({
			id: each.id,
			place:
				changes.flatMap((change) =>
					change._tag === "MoveLayer" && change.layer === each.id ? [change.place] : [],
				)[0] ?? each.place,
		}))
		.toSorted((a, b) => (a.place < b.place ? -1 : 1))
		.map((each) => each.id)

describe("the place in a flow nearest to a point", () => {
	it("is before or after the nearest layer, by the side of its middle", () => {
		const column = [box("a", 0, 0), box("b", 0, 60)]
		assert.deepStrictEqual(slotAt(column, { x: 50, y: 10 }, down), { beside: "a", where: "before" })
		assert.deepStrictEqual(slotAt(column, { x: 50, y: 40 }, down), { beside: "a", where: "after" })
		assert.deepStrictEqual(slotAt(column, { x: 50, y: 500 }, down), { beside: "b", where: "after" })
		assert.deepStrictEqual(slotAt([], { x: 0, y: 0 }, down), { beside: null, where: "after" })
	})

	it("finds the row of a flow that wraps, and turns round in one that runs backwards", () => {
		const across = { across: true, reversed: false }
		const rows = [box("a", 0, 0), box("b", 110, 0), box("c", 0, 60)]
		assert.deepStrictEqual(slotAt(rows, { x: 90, y: 80 }, across), { beside: "c", where: "after" })
		assert.deepStrictEqual(slotAt(rows, { x: 120, y: 20 }, across), {
			beside: "b",
			where: "before",
		})
		assert.deepStrictEqual(slotAt(rows, { x: 120, y: 20 }, { ...across, reversed: true }), {
			beside: "b",
			where: "after",
		})
	})

	it("is between the layers on either side of it", () => {
		const held = [layer("a", "b"), layer("b", "d"), layer("c", "f")]
		const before = placeIn(held, { beside: "b", where: "before" })
		assert.isTrue(before > "b" && before < "d")
		const after = placeIn(held, { beside: "b", where: "after" })
		assert.isTrue(after > "d" && after < "f")
		assert.isTrue(placeIn(held, { beside: null, where: "after" }) < "b")
		assert.isTrue(placeIn(held, { beside: "gone", where: "after" }) > "f")
	})
})

const styled = (changes: ReturnType<typeof outOfFlow>) =>
	changes.flatMap((change) => (change._tag === "SetStyle" ? [[change.prop, change.value]] : []))

describe("leaving a flow and joining it", () => {
	it("stays where it is, and as large as its frame made it", () => {
		const given = spot("a", { wide: true, tall: true })
		assert.deepStrictEqual(styled(outOfFlow([layer("a", "b")], [given])), [
			["position", "absolute"],
			["left", "10px"],
			["top", "20px"],
			["width", "100px"],
			["height", "40px"],
		])
		// a size of its own is left, a share of the frame is not: it would be another share
		assert.deepStrictEqual(
			styled(outOfFlow([layer("a", "b", { width: "90px", height: "50%" })], [given])),
			[
				["position", "absolute"],
				["left", "10px"],
				["top", "20px"],
				["height", "40px"],
			],
		)
		assert.deepStrictEqual(outOfFlow([{ ...layer("a", "b"), locked: true }], [given]), [])
	})

	it("joins at the nearest place, several to one place in their order", () => {
		const placed = { position: "absolute", left: "4px", top: "8px" }
		const held = [
			layer("a", "b"),
			layer("b", "d"),
			layer("x", "f", placed),
			layer("y", "h", placed),
		]
		const slot = { beside: "b", where: "before" } as const
		const changes = intoFlow(held.slice(2), [spot("x", { slot }), spot("y", { slot })], () => held)
		assert.deepStrictEqual(orderOf(held, changes), ["a", "x", "y", "b"])
		assert.deepStrictEqual(styled(changes).slice(0, 3), [
			["position", null],
			["left", null],
			["top", null],
		])
	})
})

describe("an arrow key on a layer in a flow", () => {
	const held = [layer("a", "b"), layer("b", "d"), layer("c", "f"), layer("d", "h")]

	it("moves it a place earlier or later, and not past the ends", () => {
		assert.deepStrictEqual(orderOf(held, movedAlong(held, ["b"], -1)), ["b", "a", "c", "d"])
		assert.deepStrictEqual(orderOf(held, movedAlong(held, ["b"], 1)), ["a", "c", "b", "d"])
		assert.deepStrictEqual(movedAlong(held, ["a"], -1), [])
		assert.deepStrictEqual(movedAlong(held, ["d"], 1), [])
	})

	it("moves several together, in their order", () => {
		assert.deepStrictEqual(orderOf(held, movedAlong(held, ["b", "c"], -1)), ["b", "c", "a", "d"])
		assert.deepStrictEqual(orderOf(held, movedAlong(held, ["a", "b"], 1)), ["c", "a", "b", "d"])
		assert.deepStrictEqual(orderOf(held, movedAlong(held, ["a", "c"], -1)), ["a", "c", "b", "d"])
	})

	it("leaves a locked one", () => {
		const locked = held.map((each) => (each.id === "b" ? { ...each, locked: true } : each))
		assert.deepStrictEqual(movedAlong(locked, ["b"], 1), [])
	})
})

describe("a layer carried into another frame", () => {
	const badge = layer("badge", "b", { position: "absolute", left: "5px", top: "5px", width: "9px" })
	const held = [layer("a", "b"), layer("b", "d")]

	it("joins the flow there at the slot, and lets go of its offsets", () => {
		const into = {
			frame: "other",
			dx: -300,
			dy: 0,
			slot: { beside: "b", where: "before" },
		} as const
		const [move, ...rest] = carriedInto(badge, { left: 320, top: 30 }, into, held)
		assert.deepInclude(move, { _tag: "MoveLayer", home: { parent: "other" } })
		assert.isTrue(move?._tag === "MoveLayer" && move.place > "b" && move.place < "d")
		assert.deepStrictEqual(
			rest.map((each) => (each._tag === "SetStyle" ? [each.prop, each.value] : [])),
			[
				["position", null],
				["left", null],
				["top", null],
			],
		)
	})

	it("stays where it was let go when it does not join, from the new frame's corner", () => {
		const into = { frame: "other", dx: -300, dy: 12.4, slot: null }
		const [, left, top] = carriedInto(badge, { left: 320, top: 30 }, into, held)
		assert.deepInclude(left, { prop: "left", value: "20px" })
		assert.deepInclude(top, { prop: "top", value: "42px" })
	})

	it("goes into a frame that holds its own layers, and never into itself", () => {
		const outer = { ...layer("outer", "a"), parent: null }
		const inner = { ...layer("inner", "a"), parent: "outer" }
		const all = [outer, inner, { ...layer("copy", "c"), parent: null, master: "outer" }]
		assert.isTrue(canTake(all, "outer", "inner"))
		assert.isFalse(canTake(all, "inner", "outer"))
		assert.isFalse(canTake(all, "outer", "outer"))
		assert.isFalse(canTake(all, "copy", "inner"))
		assert.isFalse(canTake([{ ...outer, locked: true }], "outer", "inner"))
	})

	it("goes into a slot of an instance, named by the layer's id and not its name", () => {
		const card = { ...layer("card", "a"), parent: null, component: true, name: "Card" }
		const well = { ...layer("well", "a"), parent: "card", opening: true, name: "Body" }
		const use = { ...layer("use", "b"), parent: null, master: "card", name: "Use" }
		const other = { ...layer("other", "c"), parent: null }
		const all = [card, well, use, other]
		assert.isTrue(canTake(all, "use~well", "other"))
		// a name is not a place, and an instance never goes into its own slot
		assert.isFalse(canTake(all, "use~Body", "other"))
		assert.isFalse(canTake(all, "use~well", "use"))
		assert.isFalse(canTake([card, { ...well, opening: false }, use, other], "use~well", "other"))
	})
})
