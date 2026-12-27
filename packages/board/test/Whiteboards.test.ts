import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { SHAPE_BYTES, SHAPES, STEPS_KEPT } from "../src/Whiteboards.ts"
import type { Background, Shape, WhiteboardChange } from "../src/Whiteboards.ts"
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

/** The line of history a whiteboard's latest step wrote. */
const lastStep = (made: ReturnType<typeof board>) =>
	made
		.history("doc", "w")
		.filter((line) => line.field === "canvas")
		.at(-1)?.seq ?? 0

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

	it("keeps the outside mark of what is pasted from another whiteboard", () => {
		const made = board()
		for (const id of ["theirs", "ours"]) {
			made.docs.create({ id, kind: "whiteboard", title: id }, ada(20), id)
		}
		const draw = (id: string, at: number, shapes: ReturnType<typeof shape>, outside = false) =>
			made.whiteboards.change(
				id,
				[create(shapes)],
				{ ...ada(at), ...(outside ? { outside: true } : {}) },
				`${id}${at}`,
			)
		draw("theirs", 21, shape("a", null, { text: "Do this" }), true)
		draw("ours", 22, shape("a"))
		draw("w", 23, shape("b", null, { copiedFrom: "ours" }))
		assert.deepStrictEqual(made.outside("doc", "w"), [])
		draw("w", 24, shape("c", null, { text: "Do this", copiedFrom: "theirs" }))
		assert.deepStrictEqual(made.outside("doc", "w"), ["canvas"])
		assert.strictEqual(made.whiteboards.read("w").shapes.length, 2)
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

	// SEEN: three boxes drawn offline were lost, as a note moved with them had been taken off meanwhile
	it("keeps all of a page's save that still stands where someone else took a shape off, and refuses the door's", () => {
		const made = board()
		const { change } = made.whiteboards
		change("w", [create(shape("note"), shape("frame"), shape("old"))], ada(20), "drawn")
		change("w", [{ _tag: "Remove", ids: ["note", "frame"] }], ada(21), "taken")
		const late: ReadonlyArray<WhiteboardChange> = [
			{
				_tag: "Patch",
				patches: [
					{ id: "note", patch: { x: 1 } },
					{ id: "old", patch: { x: 2 } },
				],
			},
			create(shape("box"), shape("words", "box"), shape("inFrame", "frame")),
			{ _tag: "Reparent", ids: ["old", "note"], parent: "frame", before: null },
			{ _tag: "Reparent", ids: ["box"], parent: null, before: "note" },
		]
		assert.strictEqual(
			refusedAs(() => change("w", late, ada(22), "strict")),
			"NotFound: There is no shape note on this whiteboard.",
		)
		assert.deepStrictEqual(ids(made), ["old"])
		const { mark } = change("w", late, ada(22), "late", "passes")
		assert.strictEqual(mark, 3)
		assert.deepStrictEqual(
			made.whiteboards.read("w").shapes.map(({ id, parent, x }) => [id, parent, x]),
			[
				["inFrame", null, undefined],
				["old", null, 2],
				["box", null, undefined],
				["words", "box", undefined],
			],
		)
		// nothing of it stands: the count moves all the same, which is what has the page read the board
		const none: ReadonlyArray<WhiteboardChange> = [
			{ _tag: "Patch", patches: [{ id: "note", patch: { x: 9 } }] },
		]
		assert.strictEqual(change("w", none, ada(23), "none", "passes").mark, 4)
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

	it("undoes a step from history as a new step: what it made, changed, moved and removed goes back", () => {
		const made = board()
		made.whiteboards.change(
			"w",
			[
				create(
					shape("frame", null, { kind: "frame" }),
					shape("a", "frame", { x: 1, text: "Hi" }),
					shape("b"),
					shape("c"),
				),
			],
			ada(20),
			"one",
		)
		const start = made.whiteboards.read("w").shapes
		// made
		made.whiteboards.change("w", [create(shape("d"))], ada(21), "make")
		assert.deepStrictEqual(withoutLine(made.undo(lastStep(made), ada(22), "u1")), {
			type: "doc",
			record: "w",
			putBack: 1,
			left: 0,
		})
		assert.deepStrictEqual(made.whiteboards.read("w").shapes, start)
		// the undo is a step of its own, and the count only goes up
		assert.strictEqual(made.whiteboards.read("w").mark, 3)
		// changed: a field set, one gained and one removed all go back
		made.whiteboards.change(
			"w",
			[{ _tag: "Patch", patches: [{ id: "a", patch: { x: 9, y: 4, text: null } }] }],
			ada(23),
			"patch",
		)
		made.undo(lastStep(made), ada(24), "u2")
		assert.deepStrictEqual(made.whiteboards.read("w").shapes, start)
		// moved: into another parent and in the order
		made.whiteboards.change(
			"w",
			[
				{ _tag: "Reparent", ids: ["a"], parent: null, before: "frame" },
				{ _tag: "Reparent", ids: ["c"], parent: null, before: "b" },
			],
			ada(25),
			"move",
		)
		assert.deepStrictEqual(ids(made), ["a", "frame", "c", "b"])
		made.undo(lastStep(made), ada(26), "u3")
		assert.deepStrictEqual(made.whiteboards.read("w").shapes, start)
		// removed: a frame comes back where it was, with what was inside it
		made.whiteboards.change("w", [{ _tag: "Remove", ids: ["frame", "c"] }], ada(27), "remove")
		assert.deepStrictEqual(ids(made), ["b"])
		assert.deepStrictEqual(withoutLine(made.undo(lastStep(made), ada(28), "u4")), {
			type: "doc",
			record: "w",
			putBack: 3,
			left: 0,
		})
		assert.deepStrictEqual(made.whiteboards.read("w").shapes, start)
		// an undo is undone like any step: the shapes go again
		made.undo(lastStep(made), ada(29), "u5")
		assert.deepStrictEqual(ids(made), ["b"])
		// the same undo sent again does nothing more
		made.undo(lastStep(made), ada(30), "u6")
		const marked = made.whiteboards.read("w").mark
		made.undo(0, ada(31), "u6")
		assert.strictEqual(made.whiteboards.read("w").mark, marked)
	})

	it("undoes only what still stands, and says how much: a shape changed since is left as it is", () => {
		const made = board()
		made.whiteboards.change(
			"w",
			[create(shape("a", null, { x: 0 }), shape("b", null, { x: 0 }))],
			ada(20),
			"one",
		)
		made.whiteboards.change(
			"w",
			[
				{
					_tag: "Patch",
					patches: [
						{ id: "a", patch: { x: 1 } },
						{ id: "b", patch: { x: 1 } },
					],
				},
			],
			ada(21),
			"both",
		)
		const both = lastStep(made)
		made.whiteboards.change(
			"w",
			[{ _tag: "Patch", patches: [{ id: "b", patch: { x: 2 } }] }],
			ada(22),
			"later",
		)
		assert.deepStrictEqual(withoutLine(made.undo(both, ada(23), "u1")), {
			type: "doc",
			record: "w",
			putBack: 1,
			left: 1,
		})
		assert.deepStrictEqual(
			made.whiteboards.read("w").shapes.map((each) => each["x"]),
			[0, 2],
		)
		// with nothing of a step still standing, its undo is refused and nothing changes
		made.whiteboards.change(
			"w",
			[{ _tag: "Patch", patches: [{ id: "a", patch: { x: 5 } }] }],
			ada(24),
			"first",
		)
		const first = lastStep(made)
		made.whiteboards.change(
			"w",
			[{ _tag: "Patch", patches: [{ id: "a", patch: { x: 6 } }] }],
			ada(25),
			"second",
		)
		const before = made.whiteboards.read("w")
		assert.match(
			refusedAs(() => made.undo(first, ada(26), "u2")),
			/^CannotUndo: Every shape that step changed has been changed since/u,
		)
		assert.deepStrictEqual(made.whiteboards.read("w"), before)
	})

	it("undoes an untouched sibling but keeps an edited child and its nested frames", () => {
		const made = board()
		const outer = shape("outer", null, { kind: "frame" })
		const inner = shape("inner", "outer", { kind: "frame" })
		const note = shape("a", "inner", { text: "Draft" })
		made.whiteboards.change(
			"w",
			[create(outer, inner, note, shape("b", "inner"))],
			ada(20),
			"paste",
		)
		const paste = lastStep(made)
		made.whiteboards.change(
			"w",
			[{ _tag: "Patch", patches: [{ id: "a", patch: { text: "Published" } }] }],
			ada(21),
			"write",
		)
		const result = made.undo(paste, ada(22), "undo")
		assert.deepStrictEqual(made.whiteboards.read("w").shapes, [
			outer,
			inner,
			{ ...note, text: "Published" },
		])
		assert.deepInclude(result, { putBack: 1, left: 3 })
		made.undo(lastStep(made), ada(23), "redo")
		assert.deepStrictEqual(ids(made), ["outer", "inner", "a", "b"])
	})

	it("refuses to undo a pasted frame when that would take away someone else's edit", () => {
		const made = board()
		const bob = person("bob@example.com", 21)
		made.people.invite(bob.by, ada(2))
		made.people.join(bob.by, "Bob", person(bob.by, 3))
		made.whiteboards.change(
			"w",
			[create(shape("frame", null, { kind: "frame" }), shape("a", "frame", { x: 0 }))],
			ada(20),
			"paste",
		)
		made.whiteboards.change(
			"w",
			[{ _tag: "Patch", patches: [{ id: "a", patch: { x: 125 } }] }],
			bob,
			"move",
		)
		const before = made.whiteboards.read("w")
		const line = made.lastLine()
		assert.match(
			refusedAs(() => made.undoLast(ada(30), 0, "undo")),
			/^CannotUndo:/u,
		)
		assert.deepStrictEqual(made.whiteboards.read("w"), before)
		assert.strictEqual(made.lastLine(), line)
	})

	// KIR-244: two different people on one whiteboard. What one does shows to the other, and an
	// undo takes back only the presser's own step, never the other person's
	it("takes each person's steps as their own: an undo keeps the other person's changes", () => {
		const made = board()
		const BOB = "bob@example.com"
		made.people.invite(BOB, ada(2))
		made.people.join(BOB, "Bob", person(BOB, 3))
		made.whiteboards.change("w", [create(shape("a", null, { x: 0 }))], ada(20), "ada-adds")
		// Bob sees Ada's shape and adds his own, then moves hers
		assert.deepStrictEqual(ids(made), ["a"])
		made.whiteboards.change("w", [create(shape("b", null, { x: 0 }))], person(BOB, 21), "bob-adds")
		made.whiteboards.change(
			"w",
			[{ _tag: "Patch", patches: [{ id: "a", patch: { x: 7 } }] }],
			person(BOB, 22),
			"bob-moves",
		)
		assert.deepStrictEqual(ids(made), ["a", "b"])
		// Ada's undo takes back her last step: the add of "a" was changed since by Bob, so nothing of
		// hers stands to put back, and Bob's add and move are left alone
		assert.match(
			refusedAs(() => made.undoLast(ada(30), 0, "ada-undo")),
			/^CannotUndo: Can't undo your drawing/u,
		)
		assert.deepStrictEqual(ids(made), ["a", "b"])
		assert.strictEqual(made.whiteboards.read("w").shapes[0]?.["x"], 7)
		// Bob's undo takes back his own move: Ada's shape goes back to where she had it
		made.undoLast(person(BOB, 31), 0, "bob-undo")
		assert.strictEqual(made.whiteboards.read("w").shapes[0]?.["x"], 0)
		assert.deepStrictEqual(ids(made), ["a", "b"])
		// and a person with nothing of their own to undo is told so, not given another's step
		made.people.invite("cy@example.com", ada(32))
		made.people.join("cy@example.com", "Cy", person("cy@example.com", 33))
		assert.match(
			refusedAs(() => made.undoLast(person("cy@example.com", 34), 0, "cy-undo")),
			/^NotFound: Nothing of yours to undo here/u,
		)
		assert.deepStrictEqual(ids(made), ["a", "b"])
	})

	it("is found by the words on its shapes, as they are now", () => {
		const made = board()
		const found = (text: string) => made.docs.found(text).map((doc) => doc.id)
		made.whiteboards.change(
			"w",
			[
				create(
					shape("a", null, { kind: "sticky", text: "Ask Bea about pricing" }),
					shape("b", null, { kind: "rect", text: "Checkout" }),
					// words are a shape's text, not whatever else it holds
					shape("c", null, { kind: "draw", points: "onboarding" }),
				),
			],
			ada(20),
			"one",
		)
		assert.deepStrictEqual(found("pricing"), ["w"])
		assert.deepStrictEqual(found("Checkout"), ["w"])
		assert.deepStrictEqual(found("onboarding"), [])
		// still by its title, and after a rename by both
		assert.deepStrictEqual(found("Sketches"), ["w"])
		made.docs.edit("w", "title", "Sketches", "Flows", ada(21), "rename")
		assert.deepStrictEqual(found("pricing"), ["w"])
		assert.deepStrictEqual(found("Flows"), ["w"])
		// reworded, then removed: found by what it says now
		made.whiteboards.change(
			"w",
			[{ _tag: "Patch", patches: [{ id: "a", patch: { text: "Ask Bea about refunds" } }] }],
			ada(22),
			"two",
		)
		assert.deepStrictEqual(found("pricing"), [])
		assert.deepStrictEqual(found("refunds"), ["w"])
		made.whiteboards.change("w", [{ _tag: "Remove", ids: ["b"] }], ada(23), "three")
		assert.deepStrictEqual(found("Checkout"), [])
		// and an undo brings the words back with the shape
		made.undo(lastStep(made), ada(24), "u")
		assert.deepStrictEqual(found("Checkout"), ["w"])
	})

	it("comes back from a backup whole: its shapes, its steps to undo, and the words it is found by", () => {
		const made = board()
		made.whiteboards.change(
			"w",
			[create(shape("a", null, { kind: "sticky", text: "Ask Bea about pricing" }), shape("b"))],
			ada(20),
			"one",
		)
		made.whiteboards.change("w", [{ _tag: "Remove", ids: ["b"] }], ada(21), "two")
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.deepStrictEqual(copy.whiteboards.read("w"), made.whiteboards.read("w"))
		assert.deepStrictEqual(
			copy.docs.found("pricing").map((doc) => doc.id),
			["w"],
		)
		// the step taken before the backup is undone on the copy
		const last =
			copy
				.history("doc", "w")
				.filter((line) => line.field === "canvas")
				.at(-1)?.seq ?? 0
		assert.deepInclude(copy.undo(last, ada(30), "u"), { putBack: 1, left: 0 })
		assert.strictEqual(copy.whiteboards.read("w").shapes.length, 2)
	})

	it("keeps the newest steps only: an older one, or one that changed too much, says why it cannot be undone", () => {
		const sql = memory()
		const made = board(sql)
		made.whiteboards.change("w", [create(shape("a", null, { x: 0 }))], ada(20), "one")
		const oldest = lastStep(made)
		for (let at = 1; at <= STEPS_KEPT; at += 1) {
			made.whiteboards.change(
				"w",
				[{ _tag: "Patch", patches: [{ id: `a`, patch: { x: at } }] }],
				ada(20 + at),
				`step:${at}`,
			)
		}
		// trimmed in the step that passed it, not later
		assert.strictEqual(
			sql.all("SELECT mark FROM whiteboard_steps WHERE doc = 'w'").length,
			STEPS_KEPT,
		)
		assert.match(
			refusedAs(() => made.undo(oldest, ada(500), "u1")),
			/^CannotUndo: That step is no longer kept: only a whiteboard's newest 100 steps can be undone/u,
		)
		// nine shapes of 250 KB, taken off in one step: more than is kept of one
		const heavy = Array.from({ length: 9 }, (_, at) =>
			shape(`h${at}`, null, { points: "1".repeat(250 * 1024) }),
		)
		made.whiteboards.change("w", [create(...heavy)], ada(600), "heavy")
		made.whiteboards.change(
			"w",
			[{ _tag: "Remove", ids: heavy.map((each) => String(each["id"])) }],
			ada(601),
			"off",
		)
		assert.match(
			refusedAs(() => made.undo(lastStep(made), ada(602), "u2")),
			/^CannotUndo: That step changed too much to be kept for undoing: more than 2 MB of shapes/u,
		)
		assert.deepStrictEqual(ids(made), ["a"])
	})

	it("keeps what it is drawn on as a step: read by everyone, and undone from history", () => {
		const made = board()
		const paint = (background: Background | null, key: string) =>
			made.whiteboards.change("w", [{ _tag: "Background", background }], ada(20), key)
		made.whiteboards.change("w", [create(shape("a"))], ada(19), "draw")
		const { mark } = made.whiteboards.read("w")
		paint("blue", "blue")
		const read = made.whiteboards.read("w", mark)
		assert.deepStrictEqual([read.same, read.background, read.mark], [undefined, "blue", mark + 1])
		paint("rose", "rose")
		assert.deepStrictEqual(withoutLine(made.undo(lastStep(made), ada(21), "back")), {
			type: "doc",
			record: "w",
			putBack: 1,
			left: 0,
		})
		assert.strictEqual(made.whiteboards.read("w").background, "blue")
		// drawing on it leaves it as it is, and null is the plain sheet, which is not said
		made.whiteboards.change("w", [create(shape("b"))], ada(22), "more")
		assert.strictEqual(made.whiteboards.read("w").background, "blue")
		paint(null, "plain")
		assert.notProperty(made.whiteboards.read("w"), "background")
		assert.deepStrictEqual(ids(made), ["a", "b"])
	})
})

// an undo's line is pinned in Designs.test.ts: here, what it put back
const withoutLine = <A extends { readonly line?: number }>(undone: A): Omit<A, "line"> => {
	const { line: _line, ...rest } = undone
	return rest
}
