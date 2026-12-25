import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { pagesOf } from "../src/Canvas.ts"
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

describe("duplicating what has pictures", () => {
	const world = () => {
		const made = board()
		made.docs.create({ id: "f", kind: "design", title: "Home screen" }, ada(10), "make")
		made.docs.create({ id: "w", kind: "whiteboard", title: "Sketches" }, ada(10), "make-w")
		for (const [id, home, kind] of [
			["photo", "f", "image/png"],
			["paper", "f", "image/png"],
			["letters", "f", "font/woff2"],
			["away", "f", "image/png"],
			["front", "f", "image/png"],
			["pinned", "w", "image/png"],
		] as const) {
			made.files.begin(
				{ id, name: id, kind, size: 9, digest: "a".repeat(64) },
				`blob-${id}`,
				ada(11),
			)
			made.files.attach(id, "doc", home, ada(12), `attach-${id}`)
		}
		const image = (layer: string, file: string, place: string) => ({
			_tag: "AddLayer" as const,
			id: `add:${layer}`,
			layer,
			kind: "image",
			home: { parent: "behind" },
			place,
			content: `/api/files/${file}`,
			styles: { width: "100px", height: "50px" },
		})
		made.designs.change(
			"f",
			[
				{
					_tag: "SetFont",
					id: "font",
					family: "Brand Display",
					file: "/api/files/letters",
				},
				{
					_tag: "AddLayer",
					id: "add:behind",
					layer: "behind",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "k",
					styles: {
						width: "100px",
						height: "50px",
						"background-image": 'url("/api/files/paper")',
					},
				},
				image("shown", "photo", "i"),
				image("gone", "away", "j"),
			],
			ada(20),
			"draw",
		)
		made.files.edit("away", false, true, ada(21), "put-away")
		made.docs.edit("f", "cover", null, "front", ada(22), "cover")
		made.whiteboards.change(
			"w",
			[
				{
					_tag: "Create",
					shapes: [{ id: "pic", kind: "image", parent: null, src: "/api/files/pinned" }],
				},
			],
			ada(20),
			"draw-w",
		)
		return made
	}
	const blobOf = (made: ReturnType<typeof board>, address: unknown) => {
		const id = /\/api\/files\/([\w-]+)/u.exec(String(address))?.[1] ?? ""
		return [made.files.get(id)?.home, made.files.bytesOf(id, ada(50)).blob]
	}

	it("gives a design's copy its own pictures and fonts, and leaves out one that was put away", () => {
		const made = world()
		made.duplicates.duplicate("f", "f2", ada(30), "copy")
		// erased, the first takes nothing the copy draws
		made.docs.edit("f", "archived", false, true, ada(40), "x")
		made.docs.purge("f", ada(41), "p")
		const cover = made.docs.get("f2")?.cover ?? ""
		assert.deepStrictEqual(blobOf(made, `/api/files/${cover}`), ["f2", "blob-front"])
		const { layers, fonts } = made.designs.canvas("f2")
		assert.deepStrictEqual(blobOf(made, layers.get("shown")?.content), ["f2", "blob-photo"])
		assert.deepStrictEqual(blobOf(made, layers.get("behind")?.styles.get("background-image")), [
			"f2",
			"blob-paper",
		])
		assert.deepStrictEqual(blobOf(made, fonts.get("Brand Display")?.file), ["f2", "blob-letters"])
		assert.strictEqual(layers.get("gone")?.content, "")
		assert.deepStrictEqual(made.files.sweep(42), ["blob-away"])
	})

	it("leaves the first its pictures when the copy is erased, and gives a whiteboard's copy its own", () => {
		const made = world()
		for (const id of ["f", "w"]) {
			made.duplicates.duplicate(id, `${id}2`, ada(30), `copy-${id}`)
		}
		const [shape] = made.whiteboards.read("w2").shapes
		assert.deepStrictEqual(blobOf(made, shape?.["src"]), ["w2", "blob-pinned"])
		for (const id of ["f2", "w2"]) {
			made.docs.edit(id, "archived", false, true, ada(40), `x-${id}`)
			made.docs.purge(id, ada(41), `p-${id}`)
		}
		assert.deepStrictEqual(made.files.sweep(42), [])
		for (const id of ["photo", "paper", "letters", "pinned", "front"]) {
			assert.strictEqual(made.files.bytesOf(id, ada(50)).blob, `blob-${id}`)
		}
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
		const names = (canvas: typeof was) => pagesOf(canvas).map((page) => page.name)
		assert.deepStrictEqual(names(now), names(was))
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
