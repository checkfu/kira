import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { SHAPE_BYTES, SHAPES } from "../src/Whiteboards.ts"
import type { Shape, WhiteboardChange } from "../src/Whiteboards.ts"
import { memory } from "./sqlite.ts"

// A whiteboard on a real board: a row of docs with shapes for a body.

const ADA = "ada@example.com"
const ada = (at = 1000): Actor => person(ADA, at)

const board = (sql = memory()) => {
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.docs.create({ id: "w", kind: "whiteboard", title: "Sketches" }, ada(10), "create")
	return made
}

const refusedAs = <A>(work: () => A): string => {
	try {
		work()
	} catch (error) {
		if (isRefused(error)) {
			return `${error.tag}: ${error.message}`
		}
		throw error
	}
	return "not refused"
}

const shape = (id: string, parent: string | null = null, more: Shape = {}): Shape => ({
	id,
	kind: "note",
	parent,
	...more,
})

const create = (...shapes: ReadonlyArray<Shape>): WhiteboardChange => ({ _tag: "Create", shapes })

/** The ids of a whiteboard's shapes, in the order it is read. */
const ids = (made: ReturnType<typeof board>) =>
	made.whiteboards.read("w").shapes.map((each) => String(each["id"]))

describe("a whiteboard", () => {
	it("is a doc of its own kind: listed, found and put away as one, with no text and no shapes yet", () => {
		const made = board()
		assert.deepStrictEqual(
			made.docs.list({ kind: "whiteboard" }).map((doc) => `${doc.id}: ${doc.kind}`),
			["w: whiteboard"],
		)
		assert.deepStrictEqual(
			made.docs.found("Sketches").map((doc) => doc.id),
			["w"],
		)
		assert.deepStrictEqual(made.whiteboards.read("w"), { shapes: [], mark: 0 })
		assert.match(
			refusedAs(() => made.docs.editBody("w", 0, [], ada(20), "ops")),
			/^NotAllowedHere: A whiteboard holds no text/u,
		)
		assert.match(
			refusedAs(() =>
				made.docs.create(
					{ id: "x", kind: "whiteboard", title: "Words", text: "Hi." },
					ada(20),
					"x",
				),
			),
			/^BadInput: A whiteboard holds no text/u,
		)
		// only a whiteboard has shapes
		made.docs.create({ id: "d", title: "A doc" }, ada(20), "d")
		assert.match(
			refusedAs(() => made.whiteboards.read("d")),
			/^NotAllowedHere/u,
		)
		assert.match(
			refusedAs(() => made.whiteboards.read("none")),
			/^NotFound/u,
		)
	})

	it("keeps a shape as it was given, and reads them in paint order: a parent, then what is inside it", () => {
		const made = board()
		const ink = { points: [0, 1, 2.5], style: { width: 2, dash: null }, done: true }
		const step = made.whiteboards.change(
			"w",
			[
				create(shape("frame", null, { kind: "frame" }), shape("a", "frame", ink)),
				create(shape("b"), shape("c", "frame")),
			],
			ada(20),
			"one",
		)
		assert.deepStrictEqual(step, { mark: 1 })
		// a reader that holds this count is sent no shapes; one that holds an older count, all
		assert.deepStrictEqual(made.whiteboards.read("w", 1), { shapes: [], mark: 1, same: true })
		assert.strictEqual(made.whiteboards.read("w", 0).shapes.length, 4)
		const read = made.whiteboards.read("w")
		assert.strictEqual(read.mark, 1)
		assert.deepStrictEqual(
			read.shapes.map((each) => each["id"]),
			["frame", "a", "c", "b"],
		)
		assert.deepStrictEqual(read.shapes[1], { id: "a", kind: "note", parent: "frame", ...ink })
	})

	it("is one step for a key: sent again it changes nothing, and a refused call changes nothing", () => {
		const made = board()
		made.whiteboards.change("w", [create(shape("a"))], ada(20), "one")
		assert.deepStrictEqual(made.whiteboards.change("w", [create(shape("a"))], ada(21), "one"), {
			mark: 1,
		})
		// all of a call or none of it
		assert.match(
			refusedAs(() =>
				made.whiteboards.change("w", [create(shape("b")), create(shape("a"))], ada(22), "two"),
			),
			/^IdTaken/u,
		)
		assert.deepStrictEqual(ids(made), ["a"])
		assert.strictEqual(made.whiteboards.read("w").mark, 1)
		// a call with no changes is no step
		assert.deepStrictEqual(made.whiteboards.change("w", [], ada(23), "three"), { mark: 1 })
	})

	it("patches the fields named: one given as null is removed, and id, kind and parent stay", () => {
		const made = board()
		made.whiteboards.change(
			"w",
			[create(shape("a", null, { x: 1, y: 2, text: "Hi", style: { fill: "red" } }))],
			ada(20),
			"one",
		)
		made.whiteboards.change(
			"w",
			[
				{
					_tag: "Patch",
					patches: [{ id: "a", patch: { x: 10, text: null, style: { stroke: "blue" } } }],
				},
			],
			ada(21),
			"two",
		)
		// a field is replaced whole, not merged into
		assert.deepStrictEqual(made.whiteboards.read("w").shapes, [
			{ id: "a", kind: "note", parent: null, x: 10, y: 2, style: { stroke: "blue" } },
		])
		for (const patch of [{ id: "z" }, { kind: "ink" }, { parent: null }]) {
			assert.match(
				refusedAs(() =>
					made.whiteboards.change(
						"w",
						[{ _tag: "Patch", patches: [{ id: "a", patch }] }],
						ada(22),
						`no:${Object.keys(patch).join("")}`,
					),
				),
				/^BadInput/u,
			)
		}
		assert.match(
			refusedAs(() =>
				made.whiteboards.change(
					"w",
					[{ _tag: "Patch", patches: [{ id: "gone", patch: { x: 1 } }] }],
					ada(23),
					"three",
				),
			),
			/^NotFound/u,
		)
	})

	it("removes a shape with everything inside it, and leaves out one already gone", () => {
		const made = board()
		made.whiteboards.change(
			"w",
			[
				create(
					shape("frame", null, { kind: "frame" }),
					shape("group", "frame", { kind: "group" }),
					shape("a", "group"),
					shape("b"),
				),
			],
			ada(20),
			"one",
		)
		made.whiteboards.change("w", [{ _tag: "Remove", ids: ["frame", "never"] }], ada(21), "two")
		assert.deepStrictEqual(ids(made), ["b"])
		// its id is free again
		made.whiteboards.change("w", [create(shape("a"))], ada(22), "three")
		assert.deepStrictEqual(ids(made), ["b", "a"])
	})

	it("moves shapes into a parent or onto the board, under the one named or on top", () => {
		const made = board()
		made.whiteboards.change(
			"w",
			[create(shape("frame", null, { kind: "frame" }), shape("a"), shape("b"), shape("c"))],
			ada(20),
			"one",
		)
		const move = (
			key: string,
			moved: ReadonlyArray<string>,
			parent: string | null,
			before: string | null,
		) =>
			made.whiteboards.change("w", [{ _tag: "Reparent", ids: moved, parent, before }], ada(21), key)
		move("in", ["a", "b"], "frame", null)
		assert.deepStrictEqual(ids(made), ["frame", "a", "b", "c"])
		assert.strictEqual(made.whiteboards.read("w").shapes[1]?.["parent"], "frame")
		// to the bottom of the board, under the frame
		move("out", ["b"], null, "frame")
		assert.deepStrictEqual(ids(made), ["b", "frame", "a", "c"])
		assert.strictEqual(made.whiteboards.read("w").shapes[0]?.["parent"], null)
		// in place: among those beside it
		move("up", ["b"], null, null)
		assert.deepStrictEqual(ids(made), ["frame", "a", "c", "b"])
		assert.match(
			refusedAs(() => move("self", ["frame"], "a", null)),
			/^BadInput: The shape frame cannot go inside itself/u,
		)
		assert.match(
			refusedAs(() => move("lost", ["c"], "frame", "b")),
			/^NotFound/u,
		)
		assert.match(
			refusedAs(() => move("none", ["c"], "nowhere", null)),
			/^NotFound/u,
		)
	})

	it("refuses a shape with no id or kind, one inside nothing, one too large, and one too many", () => {
		const made = board()
		const sent = (key: string, ...shapes: ReadonlyArray<Shape>) =>
			refusedAs(() => made.whiteboards.change("w", [create(...shapes)], ada(20), key))
		assert.match(sent("a", { kind: "note" }), /^BadInput/u)
		assert.match(sent("b", { id: "a" }), /^BadInput/u)
		assert.match(sent("c", { id: "a".repeat(65), kind: "note" }), /^BadInput/u)
		assert.match(sent("d", shape("a", "nowhere")), /^NotFound/u)
		assert.match(
			sent("e", shape("ink", null, { points: "1".repeat(SHAPE_BYTES) })),
			/^BadInput: The shape ink is too large to keep: a shape holds at most 256 KB/u,
		)
		// a patch may not grow one past it either
		made.whiteboards.change("w", [create(shape("ink"))], ada(21), "f")
		assert.match(
			refusedAs(() =>
				made.whiteboards.change(
					"w",
					[{ _tag: "Patch", patches: [{ id: "ink", patch: { points: "1".repeat(SHAPE_BYTES) } }] }],
					ada(22),
					"g",
				),
			),
			/^BadInput: The shape ink is too large/u,
		)
		const many = Array.from({ length: SHAPES - 1 }, (_, i) => shape(`s${i}`))
		made.whiteboards.change("w", [create(...many)], ada(23), "h")
		assert.strictEqual(made.whiteboards.read("w").shapes.length, SHAPES)
		assert.match(sent("i", shape("over")), /^TooMany: A whiteboard holds at most 5000 shapes/u)
		// a few thousand small patches are one call
		made.whiteboards.change(
			"w",
			[
				{
					_tag: "Patch",
					patches: many.map((each, x) => ({ id: String(each["id"]), patch: { x } })),
				},
			],
			ada(24),
			"j",
		)
		assert.strictEqual(made.whiteboards.read("w").shapes.at(-1)?.["x"], SHAPES - 2)
	})

	it("leaves alone the shapes a step does not touch: one that cannot be read stops no other step", () => {
		const sql = memory()
		const made = board(sql)
		made.whiteboards.change("w", [create(shape("a"), shape("b"), shape("c"))], ada(20), "one")
		// were every shape read on every step, this one would stop them all
		sql.run("UPDATE whiteboard_shapes SET shape = 'not json' WHERE doc = 'w' AND id = 'b'")
		made.whiteboards.change(
			"w",
			[
				{ _tag: "Patch", patches: [{ id: "a", patch: { x: 1 } }] },
				{ _tag: "Reparent", ids: ["c"], parent: null, before: "a" },
				create(shape("d")),
			],
			ada(21),
			"two",
		)
		made.whiteboards.change("w", [{ _tag: "Remove", ids: ["b"] }], ada(22), "three")
		assert.deepStrictEqual(made.whiteboards.read("w").shapes, [
			{ id: "c", kind: "note", parent: null },
			{ id: "a", kind: "note", parent: null, x: 1 },
			{ id: "d", kind: "note", parent: null },
		])
	})

	it("says in the doc's history who changed it, and refuses a change once put away", () => {
		const made = board()
		made.whiteboards.change("w", [create(shape("a"))], ada(20), "one")
		made.whiteboards.change("w", [create(shape("b"))], ada(30), "two")
		const steps = made
			.history("doc", "w")
			.filter((line) => line.field === "canvas")
			.map((line) => `${line.by} ${line.at}`)
		assert.deepStrictEqual(steps.toSorted(), [`${ADA} 20`, `${ADA} 30`])
		made.docs.edit("w", "archived", false, true, ada(40), "away")
		assert.match(
			refusedAs(() => made.whiteboards.change("w", [create(shape("c"))], ada(41), "three")),
			/^Archived/u,
		)
		// still read while put away
		assert.deepStrictEqual(ids(made), ["a", "b"])
	})
})
