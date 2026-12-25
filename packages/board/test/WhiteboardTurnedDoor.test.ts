import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { shapesForDoor } from "../src/WhiteboardDoor.ts"
import type { Shape } from "../src/Whiteboards.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

/** A board with a frame a quarter turned about 200, 100, and one that is not turned. */
const door = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
	let ids = 0
	const call: DoorCall = {
		actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(ids += 1)}`,
	}
	const { act } = makeDoor(board, false)
	let keys = 0
	const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
		act({ command, input, key: `k${(keys += 1)}` }, call)
	const id = run("WhiteboardCreate", { title: "Flow" }).doc?.id ?? ""
	const kept = (shape: string): Shape => board.whiteboards.shape(id, shape) ?? {}
	const read = (shape: string): Shape =>
		shapesForDoor(board.whiteboards.read(id).shapes).shapes.find((s) => s["id"] === shape) ?? {}
	run("WhiteboardDraw", {
		whiteboard: id,
		shapes: [
			{ id: "turned", kind: "frame", x: 0, y: 0, w: 400, h: 200 },
			{ id: "level", kind: "frame", x: 900, y: 0, w: 400, h: 200 },
		],
	})
	const change = (changes: Parameters<typeof board.whiteboards.change>[1]) =>
		board.whiteboards.change(id, changes, person(ADA, 2), `turn${(keys += 1)}`)
	change([{ _tag: "Patch", patches: [{ id: "turned", patch: { rotation: 90 } }] }])
	return { id, run, kept, read, change }
}

const place = ({ x, y, w, h, rotation }: Shape) => ({ x, y, w, h, rotation: rotation ?? 0 })
const BOX = { x: 180, y: -40, w: 60, h: 40 }

describe("a shape in a turned frame, at the door", () => {
	it("is drawn where the agent said, and reads back there", () => {
		const { id, run, kept, read } = door()
		run("WhiteboardDraw", {
			whiteboard: id,
			shapes: [
				{ id: "r", kind: "rect", ...BOX, text: "Hi", into: "turned" },
				{ id: "l", kind: "line", from: { x: 150, y: 0 }, to: { x: 250, y: 0 }, into: "turned" },
			],
		})
		assert.deepEqual(place(read("r")), { ...BOX, rotation: 0 })
		assert.deepEqual(place(kept("r")), { x: 50, y: 70, w: 60, h: 40, rotation: -90 })
		assert.deepEqual(read("l")["from"], { x: 150, y: 0 })
		assert.deepEqual(read("l")["to"], { x: 250, y: 0 })
		// its words are kept in its middle
		const label = kept("r-label")
		assert.strictEqual(Number(label["x"]) + Number(label["w"]) / 2, 80)
	})

	it("goes where an edit puts it, and stays where it is seen when moved out and in", () => {
		const { id, run, kept, read } = door()
		run("WhiteboardDraw", {
			whiteboard: id,
			shapes: [{ id: "r", kind: "rect", ...BOX, into: "turned" }],
		})
		run("WhiteboardEdit", { whiteboard: id, shape: "r", set: { x: 200 } })
		assert.deepEqual(place(read("r")), { ...BOX, x: 200, rotation: 0 })
		run("WhiteboardMove", { whiteboard: id, shapes: ["r"], into: "level" })
		assert.deepEqual(place(kept("r")), { ...BOX, x: 200, rotation: 0 })
		run("WhiteboardMove", { whiteboard: id, shapes: ["r"], into: "turned" })
		assert.deepEqual(place(read("r")), { ...BOX, x: 200, rotation: 0 })
		assert.strictEqual(kept("r")["rotation"], -90)
	})

	it("is written as given where nothing is turned", () => {
		const { id, run, kept } = door()
		run("WhiteboardDraw", {
			whiteboard: id,
			shapes: [{ id: "r", kind: "rect", ...BOX, into: "level" }],
		})
		run("WhiteboardMove", { whiteboard: id, shapes: ["r"] })
		assert.notProperty(kept("r"), "rotation")
		assert.deepEqual(place(kept("r")), { ...BOX, rotation: 0 })
	})
})

/** The board with a group kept turned from before: two boxes and a group turned too, with a third. */
const withOldGroup = () => {
	const made = door()
	const { id, change } = made
	const box = { kind: "rect", name: "Box", w: 100, h: 60 }
	change([
		{
			_tag: "Create",
			shapes: [
				{ id: "g", kind: "group", name: "G", x: 0, y: 400, w: 400, h: 300, rotation: 40 },
				{ ...box, id: "a", parent: "g", x: 0, y: 400 },
				{ ...box, id: "b", parent: "g", x: 300, y: 640 },
				{
					id: "in",
					kind: "group",
					name: "In",
					parent: "g",
					x: 150,
					y: 450,
					w: 100,
					h: 60,
					rotation: 20,
				},
				{ ...box, id: "c", parent: "in", x: 150, y: 450 },
			],
		},
	])
	const seen = () => new Map(["a", "b", "c"].map((shape) => [shape, place(made.read(shape))]))
	const stands = (was: ReadonlyMap<string, Shape>, but: string) => {
		for (const [shape, at] of was) {
			if (shape !== but) {
				const now = place(made.read(shape))
				for (const key of ["x", "y", "w", "h", "rotation"] as const) {
					assert.closeTo(Number(now[key]), Number(at[key]), 1, `${shape} ${key}`)
				}
			}
		}
		assert.strictEqual(made.kept("g")["rotation"], 0)
		assert.strictEqual(made.kept("in")["rotation"], 0)
	}
	return { ...made, id, seen, stands }
}

describe("a turned group kept from before, at the door", () => {
	it("has its turn taken off by an edit in it, and only what was edited moves", () => {
		const { id, run, read, seen, stands } = withOldGroup()
		const was = seen()
		assert.strictEqual(was.get("a")?.["rotation"], 40)
		run("WhiteboardEdit", { whiteboard: id, shape: "a", set: { x: 77 } })
		stands(was, "a")
		assert.closeTo(Number(read("a")["x"]), 77, 1)
		assert.closeTo(Number(read("a")["y"]), Number(was.get("a")?.["y"]), 1)
	})

	it("has its turn taken off by what is moved out, drawn beside it or removed", () => {
		const out = withOldGroup()
		const was = out.seen()
		out.run("WhiteboardMove", { whiteboard: out.id, shapes: ["b"] })
		out.stands(was, "")
		assert.closeTo(Number(out.kept("b")["rotation"]), 40, 0.1)
		const gone = withOldGroup()
		gone.run("WhiteboardRemove", { whiteboard: gone.id, shapes: ["b"] })
		gone.stands(was, "b")
		// a change elsewhere leaves it
		const apart = withOldGroup()
		apart.run("WhiteboardDraw", {
			whiteboard: apart.id,
			shapes: [{ id: "r", kind: "rect", ...BOX }],
		})
		assert.strictEqual(apart.kept("g")["rotation"], 40)
		assert.deepEqual(apart.seen(), was)
	})
})
