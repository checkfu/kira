import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { WhiteboardChange } from "@kira/board/Whiteboards"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { changesBetween, forBoard } from "../src/whiteboard/Sync.ts"

// The screen sends the board the difference between two scenes; the board applies it. This
// checks the two halves agree: after any step, the board holds the scene the screen has.

const ADA = "ada@example.com"
const decode = Schema.decodeUnknownSync(Schema.Array(WhiteboardChange))

const shape = (id: string, parent: string | null = null, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent,
	x: 0,
	y: 0,
	w: 10,
	h: 10,
	...more,
})

/** A shape read field by field, as the screen holds it or as the board gives it. */
interface Fields {
	readonly [field: string]: Held | undefined
}

/** Anything a shape's field holds. */
type Held =
	| string
	| number
	| boolean
	| null
	| ReadonlyArray<Held>
	| { readonly [key: string]: Held | undefined }

const parentOf = (each: Fields) => (typeof each["parent"] === "string" ? each["parent"] : "")

/** A scene as it is compared: each parent's children in order, and each shape's fields. */
const shown = (scene: ReadonlyArray<Fields>) => ({
	order: Object.fromEntries(
		[...new Set(scene.map(parentOf))]
			.toSorted()
			.map((parent) => [
				parent,
				scene.flatMap((each) => (parentOf(each) === parent ? [String(each["id"])] : [])),
			]),
	),
	// as JSON carries it: a field holding nothing is not there, and no parent is null
	shapes: Object.fromEntries(
		scene
			.map(
				(each) =>
					[
						String(each["id"]),
						JSON.stringify(
							Object.entries({ ...each, parent: each["parent"] ?? null })
								.filter(([, value]) => value !== undefined)
								.toSorted(([a], [b]) => (a < b ? -1 : 1)),
						),
					] as const,
			)
			.toSorted(([a], [b]) => (a < b ? -1 : 1)),
	),
})

/** A board that is walked through scenes, a step each, as the screen would send them. */
const walked = (scenes: ReadonlyArray<ReadonlyArray<Shape>>) => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.docs.create({ id: "w", kind: "whiteboard", title: "Flow" }, person(ADA, 2), "create")
	let before: ReadonlyArray<Shape> = []
	scenes.forEach((after, at) => {
		const changes = decode(forBoard(changesBetween(before, after)))
		made.whiteboards.change("w", changes, person(ADA, 10 + at), `step:${at}`)
		assert.deepStrictEqual(
			shown(made.whiteboards.read("w").shapes),
			shown(after),
			`after step ${at}`,
		)
		before = after
	})
	return made
}

describe("the screen's steps, applied by the board", () => {
	it("give the scene the screen holds: drawn, changed, reordered and removed", () => {
		walked([
			[shape("a"), shape("b")],
			[shape("a", null, { x: 5, text: "Hi" }), shape("b"), shape("c")],
			// a field dropped, and the order turned over
			[shape("c"), shape("b"), shape("a", null, { x: 5 })],
			[shape("c")],
			[],
		])
	})

	it("give the scene after a group is made around shapes, and after it is taken apart", () => {
		const group = shape("g", null, { kind: "group", name: "Group" })
		walked([
			[shape("a"), shape("b"), shape("c")],
			// grouped: the group takes the place of its first shape, the two inside it
			[group, shape("a", "g"), shape("b", "g"), shape("c")],
			// ungrouped: the group goes, and what was inside stays on the board
			[shape("a"), shape("b"), shape("c")],
		])
	})

	it("give the scene after a shape moves out of a frame that is then removed in the same step", () => {
		const frame = shape("f", null, { kind: "frame", name: "Frame" })
		walked([[frame, shape("a", "f"), shape("b", "f")], [shape("a")]])
	})

	it("give the scene after a shape becomes another kind", () => {
		walked([
			[shape("a"), shape("b")],
			[shape("a", null, { kind: "ellipse" }), shape("b")],
		])
	})
})
