import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { SHAPES_READ, SHAPES_READ_UNSAID } from "../src/WhiteboardOldPages.ts"
import type { Shape, WhiteboardChange } from "../src/Whiteboards.ts"
import { memory } from "./sqlite.ts"

// A page left open through a deploy: what it can't read stays on the board through its changes.

const ADA = "ada@example.com"

/** A board with a box and an arrow in a group; the arrow has a head the old page can't read. */
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.docs.create({ id: "w", kind: "whiteboard", title: "Sketches" }, person(ADA, 2), "create")
	let key = 0
	const change = (reads: number, ...changes: ReadonlyArray<WhiteboardChange>) => {
		key += 1
		made.whiteboards.change("w", changes, person(ADA, 10 + key), `step-${key}`, reads)
	}
	change(SHAPES_READ, {
		_tag: "Create",
		shapes: [
			{ id: "group", kind: "group", parent: null },
			{ id: "box", kind: "rect", parent: "group", x: 0, link: "https://example.com" },
			{ id: "arrow", kind: "arrow", parent: "group", endHead: "many" },
			{
				id: "line",
				kind: "arrow",
				parent: null,
				to: { x: 1, y: 1, shape: "box", fixed: [0, 0.5], mode: "orbit" },
			},
		],
	})
	const shape = (id: string): Shape | undefined => made.whiteboards.shape("w", id)
	return {
		old: (...changes: ReadonlyArray<WhiteboardChange>) => change(SHAPES_READ_UNSAID, ...changes),
		before: (...changes: ReadonlyArray<WhiteboardChange>) => change(SHAPES_READ - 1, ...changes),
		now: (...changes: ReadonlyArray<WhiteboardChange>) => change(SHAPES_READ, ...changes),
		shape,
	}
}

const ungroup: ReadonlyArray<WhiteboardChange> = [
	{ _tag: "Reparent", ids: ["box"], parent: null, before: null },
	{ _tag: "Remove", ids: ["group"] },
]
/** What the old page draws again: its own copy, without the link and without the arrow. */
const copy: WhiteboardChange = {
	_tag: "Create",
	shapes: [
		{ id: "group", kind: "group", parent: null },
		{ id: "box", kind: "rect", parent: "group", x: 0 },
	],
}

describe("a change from a page older than the shapes", () => {
	it("takes a group apart and leaves the arrow it can't read on the board", () => {
		const made = board()
		made.old(...ungroup)
		assert.isUndefined(made.shape("group"))
		assert.deepInclude(made.shape("arrow"), { parent: null, endHead: "many" })
	})

	it("draws again what it removed with every field, and the arrow inside", () => {
		const made = board()
		made.old({ _tag: "Remove", ids: ["group"] })
		assert.isUndefined(made.shape("arrow"))
		made.old(copy)
		assert.deepInclude(made.shape("box"), { parent: "group", link: "https://example.com" })
		assert.deepInclude(made.shape("arrow"), { parent: "group", endHead: "many" })
	})

	it("draws a picture again with the crop the page before this build's didn't read", () => {
		const made = board()
		const crop = { x: 0.5, y: 0, w: 0.5, h: 1 }
		made.now({ _tag: "Create", shapes: [{ id: "photo", kind: "image", parent: null, crop }] })
		made.before({ _tag: "Remove", ids: ["photo"] })
		made.before({ _tag: "Create", shapes: [{ id: "photo", kind: "image", parent: null }] })
		assert.deepStrictEqual(made.shape("photo")?.["crop"], crop)
	})

	it("moves an arrow's end and keeps its place on the shape, but not on another", () => {
		const made = board()
		const to = (end: Shape): WhiteboardChange => ({
			_tag: "Patch",
			patches: [{ id: "line", patch: { to: end } }],
		})
		made.old(to({ x: 5, y: 5, shape: "box" }))
		assert.deepStrictEqual(made.shape("line")?.["to"], {
			x: 5,
			y: 5,
			shape: "box",
			fixed: [0, 0.5],
			mode: "orbit",
		})
		made.old(to({ x: 5, y: 5, shape: "group" }))
		assert.deepStrictEqual(made.shape("line")?.["to"], { x: 5, y: 5, shape: "group" })
	})
})

describe("a change from a page that reads all of them", () => {
	it("does what it says: what it leaves inside goes, and a field it leaves out is gone", () => {
		const apart = board()
		apart.now(...ungroup)
		assert.isUndefined(apart.shape("arrow"))
		const again = board()
		again.now({ _tag: "Remove", ids: ["group"] })
		again.now(copy)
		assert.isUndefined(again.shape("arrow"))
		assert.notProperty(again.shape("box"), "link")
	})
})
