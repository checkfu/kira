import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { FIRST_PAGE } from "../src/Designs.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import type { Shape } from "../src/Whiteboards.ts"
import { memory } from "./sqlite.ts"

// A copy of a whiteboard or a design file: the same drawing under a new id, named "<name> copy",
// in the same place, one step of its own. The file it copies is not touched.

const ADA = "ada@example.com"
const ada = (at = 1000): Actor => person(ADA, at)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	return made
}

describe("duplicating a whiteboard", () => {
	const drawn = () => {
		const made = board()
		made.docs.create({ id: "w", kind: "whiteboard", title: "Sketches" }, ada(10), "make")
		const shapes: ReadonlyArray<Shape> = [
			{ id: "box", kind: "rect", parent: null, x: 0, y: 0 },
			{ id: "dot", kind: "ellipse", parent: null, x: 200, y: 0 },
			{
				id: "link",
				kind: "arrow",
				parent: null,
				start: { id: "box" },
				end: { id: "dot" },
			},
			{ id: "frame", kind: "frame", parent: null },
			{ id: "inside", kind: "note", parent: "frame" },
		]
		made.whiteboards.change(
			"w",
			[
				{ _tag: "Create", shapes },
				{ _tag: "Background", background: "blue" },
			],
			ada(20),
			"draw",
		)
		return made
	}

	it("copies every shape, in the same order, with the arrow still bound to its shapes", () => {
		const made = drawn()
		const copy = made.duplicates.duplicate("w", "w2", ada(30), "copy")
		assert.strictEqual(copy.id, "w2")
		assert.strictEqual(copy.kind, "whiteboard")
		assert.strictEqual(copy.title, "Sketches copy")
		const was = made.whiteboards.read("w")
		const now = made.whiteboards.read("w2")
		assert.deepStrictEqual(now.shapes, was.shapes)
		assert.strictEqual(now.background, "blue")
		const arrow = now.shapes.find((each) => each["id"] === "link")
		assert.deepStrictEqual(arrow?.["start"], { id: "box" })
		assert.deepStrictEqual(arrow?.["end"], { id: "dot" })
	})

	it("leaves the first as it was, and a change to the copy does not reach it", () => {
		const made = drawn()
		const before = made.whiteboards.read("w")
		made.duplicates.duplicate("w", "w2", ada(30), "copy")
		made.whiteboards.change("w2", [{ _tag: "Remove", ids: ["box"] }], ada(40), "remove")
		assert.deepStrictEqual(made.whiteboards.read("w"), before)
		assert.strictEqual(made.docs.get("w")?.title, "Sketches")
	})

	it("is made once for its key, however often it is sent", () => {
		const made = drawn()
		made.duplicates.duplicate("w", "w2", ada(30), "copy")
		made.duplicates.duplicate("w", "w2", ada(31), "copy")
		assert.strictEqual(made.docs.list({ kind: "whiteboard" }).length, 2)
		assert.strictEqual(made.whiteboards.read("w2").shapes.length, 5)
	})

	it("is put where the first is", () => {
		const made = board()
		made.docs.create({ id: "d", title: "Plan" }, ada(5), "doc")
		made.docs.create(
			{ id: "w", kind: "whiteboard", title: "Under", home: "doc:d" },
			ada(10),
			"make",
		)
		const copy = made.duplicates.duplicate("w", "w2", ada(30), "copy")
		assert.strictEqual(copy.home, "doc:d")
	})

	it("gives a long name room for its ending", () => {
		const made = board()
		const long = "x".repeat(256)
		made.docs.create({ id: "w", kind: "whiteboard", title: long }, ada(10), "make")
		const copy = made.duplicates.duplicate("w", "w2", ada(30), "copy")
		assert.strictEqual(copy.title, `${"x".repeat(251)} copy`)
	})

	it("is refused for a doc, which has its own Duplicate, and for what is not there", () => {
		const made = board()
		made.docs.create({ id: "d", title: "Plan" }, ada(5), "doc")
		const tryIt = (id: string) => {
			try {
				made.duplicates.duplicate(id, `${id}2`, ada(30), `copy-${id}`)
			} catch (error) {
				return isRefused(error) ? error.tag : "other"
			}
			return "not refused"
		}
		assert.strictEqual(tryIt("d"), "NotAllowedHere")
		assert.strictEqual(tryIt("nothing"), "NotFound")
	})
})

describe("duplicating a design", () => {
	const html =
		'<div style="width: 200px; height: 100px; background-color: #ff0000"><p style="color: #000000">Hello</p></div>'
	const drawn = () => {
		const made = board()
		made.docs.create({ id: "f", kind: "design", title: "Home screen" }, ada(10), "make")
		made.designs.paste("f", { page: FIRST_PAGE }, html, ada(20), "paste")
		made.designs.addPage("f", "Second", ada(25), "page")
		return made
	}
	const live = (made: ReturnType<typeof board>, id: string) =>
		[...made.designs.canvas(id).layers.values()].filter((each) => !each.deleted)

	it("copies its pages and layers, with the same words and looks", () => {
		const made = drawn()
		const copy = made.duplicates.duplicate("f", "f2", ada(30), "copy")
		assert.strictEqual(copy.title, "Home screen copy")
		assert.strictEqual(copy.kind, "design")
		const was = made.designs.canvas("f")
		const now = made.designs.canvas("f2")
		assert.deepStrictEqual(
			now.pages
				.values()
				.filter((page) => !page.deleted)
				.map((page) => page.name)
				.toArray(),
			was.pages
				.values()
				.filter((page) => !page.deleted)
				.map((page) => page.name)
				.toArray(),
		)
		const strip = (layers: ReturnType<typeof live>) =>
			layers
				.map((each) => ({
					id: each.id,
					kind: each.kind,
					parent: each.parent,
					content: each.content,
					styles: [...each.styles],
				}))
				.sort((a, b) => (a.id < b.id ? -1 : 1))
		assert.deepStrictEqual(strip(live(made, "f2")), strip(live(made, "f")))
		assert.ok(live(made, "f2").length >= 2)
	})

	it("leaves the first as it was, and a change to the copy does not reach it", () => {
		const made = drawn()
		const before = live(made, "f")
			.map((each) => each.id)
			.sort()
		made.duplicates.duplicate("f", "f2", ada(30), "copy")
		const top = live(made, "f2").find((each) => each.parent === null)
		assert.ok(top !== undefined)
		made.designs.change(
			"f2",
			[{ _tag: "SetLayer", id: "rename", layer: top.id, slot: "name", value: "Changed" }],
			ada(40),
			"rename",
		)
		assert.strictEqual(
			live(made, "f").find((each) => each.id === top.id)?.name === "Changed",
			false,
		)
		assert.deepStrictEqual(
			live(made, "f")
				.map((each) => each.id)
				.sort(),
			before,
		)
	})

	it("is made once for its key", () => {
		const made = drawn()
		made.duplicates.duplicate("f", "f2", ada(30), "copy")
		made.duplicates.duplicate("f", "f2", ada(31), "copy")
		assert.strictEqual(made.docs.list({ kind: "design" }).length, 2)
	})
	it("keeps an instance on its component and a link on its frame, and the text styles and tokens", () => {
		const made = board()
		made.docs.create({ id: "f", kind: "design", title: "Parts" }, ada(10), "make")
		const frame = (layer: string, place: string) => ({
			_tag: "AddLayer" as const,
			id: `add:${layer}`,
			layer,
			kind: "frame",
			home: { page: FIRST_PAGE },
			place,
			styles: { width: "100px", height: "50px" },
		})
		made.designs.change(
			"f",
			[
				frame("part", "i"),
				frame("use", "j"),
				{ _tag: "SetLayer", id: "c", layer: "part", slot: "component", value: "1" },
				{ _tag: "SetLayer", id: "m", layer: "use", slot: "master", value: "part" },
				{ _tag: "SetLayer", id: "l", layer: "use", slot: "link", value: "part" },
				{ _tag: "SetToken", id: "t", token: "ink", value: "#111111" },
				{ _tag: "SetLayer", id: "h", layer: "use", slot: "hidden", value: "1" },
			],
			ada(20),
			"parts",
		)
		made.duplicates.duplicate("f", "f2", ada(30), "copy")
		const use = made.designs.canvas("f2").layers.get("use")
		assert.strictEqual(use?.master, "part")
		assert.strictEqual(use?.link, "part")
		assert.strictEqual(use?.hidden, true)
		assert.strictEqual(made.designs.canvas("f2").layers.get("part")?.component, true)
		assert.strictEqual(made.designs.canvas("f2").tokens.get("ink")?.value, "#111111")
	})
})
