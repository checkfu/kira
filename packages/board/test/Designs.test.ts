import { assert, describe, it } from "vitest"
import { ALL_BUILT_ON } from "../src/Docs.ts"
import type { FontFaces } from "../src/FontFile.ts"
import { modeRenamed } from "../src/Canvas.ts"
import type { Canvas, Layer, Op } from "../src/Canvas.ts"
import { copiedHtml, pastedFrom, webHtml } from "../src/CopiedWords.ts"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { rulerGuidesText } from "../src/RulerGuides.ts"
import { rows } from "../src/Sql.ts"
import { Schema } from "effect"
import { CANVAS_OPS, editWords, FIRST_PAGE, mergeTold, VERSIONS } from "../src/Designs.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { VERSION_BYTES, versionBytes } from "../src/CanvasStore.ts"
import { memory } from "./sqlite.ts"
import { detached, resetInstance } from "../src/InstanceEdits.ts"

// A design file on a real board: a row of docs with a canvas for a body.

const ADA = "ada@example.com"
const ada = (at = 1000): Actor => person(ADA, at)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.docs.create({ id: "f", kind: "design", title: "Home screen" }, ada(10), "create")
	return made
}

/** A frame on the first page, as a kept version holds it, for reading what changed. */
const layer = (id: string, name: string, extra: Partial<Layer> = {}): Layer => ({
	id,
	kind: "frame",
	name,
	content: "",
	parent: null,
	page: FIRST_PAGE,
	place: "i",
	deleted: false,
	hidden: false,
	opening: false,
	props: [],
	source: null,
	locked: false,
	component: false,
	master: null,
	around: false,
	styles: new Map(),
	textStyle: null,
	link: null,
	guides: null,
	parts: new Map(),
	given: new Map(),
	...extra,
})
const canvas = (layers: ReadonlyArray<Layer>): Canvas => ({
	pages: new Map(),
	layers: new Map(layers.map((one) => [one.id, one])),
	tokens: new Map(),
	fonts: new Map(),
	textStyles: new Map(),
	motions: new Map(),
	seen: new Set(),
})

/** A layer's styles, as the engine holds them. */
const styled = (entries: ReadonlyArray<readonly [string, string]>) => new Map(entries)

/** A text taking a text style, or none. */
const use = (id: string, layer: string, value: string): Op => ({
	id,
	_tag: "SetLayer",
	layer,
	slot: "textStyle",
	value,
})
/** One layer as the canvas holds it now. */
const layerOf = (made: ReturnType<typeof makeBoard>, id: string) =>
	made.designs.edit("f", 0, [], ada(9999)).layers.find((layer) => layer.id === id)

/** A layer linked to a frame, or "" for none. */
const link = (id: string, layer: string, value: string): Op => ({
	id,
	_tag: "SetLayer",
	layer,
	slot: "link",
	value,
})

/** A text of these words, put in the screen. */
const bigText = (n: number, content: string): Op => ({
	id: `big${n}`,
	_tag: "AddLayer",
	layer: `t${n}`,
	kind: "text",
	home: { parent: "screen" },
	place: `p${n}`,
	content,
})

const refusedAs = <A>(work: () => A): string => {
	try {
		work()
	} catch (error) {
		if (isRefused(error)) {
			return error.tag
		}
		throw error
	}
	return "not refused"
}

const frame: Op = {
	id: "o1",
	_tag: "AddLayer",
	layer: "card",
	kind: "frame",
	home: { page: FIRST_PAGE },
	place: "i",
}
const title: Op = {
	id: "o2",
	_tag: "AddLayer",
	layer: "title",
	kind: "text",
	home: { parent: "card" },
	place: "i",
	content: "Hello",
	styles: { color: "red" },
}

const style = (id: string, prop: string, value: string): Op => ({
	id,
	_tag: "SetStyle",
	layer: "card",
	prop,
	value,
})
const png = (id: string) => ({
	id,
	name: `${id}.png`,
	kind: "image/png",
	size: 100,
	digest: "a".repeat(64),
})
const setFont = (id: string, family: string, file: string | null) =>
	({ id, _tag: "SetFont", family, file }) satisfies Op
const font = (id: string) => ({
	id,
	name: `${id}.woff2`,
	kind: "font/woff2",
	size: 100,
	digest: "b".repeat(64),
})
const image = (id: string, content: string) => ({
	id: `add-${id}`,
	_tag: "AddLayer" as const,
	layer: id,
	kind: "image",
	home: { parent: "card" },
	place: "a5",
	content,
})
const behind = (id: string, value: string) => ({
	id,
	_tag: "SetStyle" as const,
	layer: "card",
	prop: "background-image",
	value,
})

/** Sets or deletes a token, strictly when `before` is given. */
const token = (id: string, name: string, value: string | null, before?: string | null) =>
	({
		id,
		_tag: "SetToken",
		token: name,
		value,
		...(before === undefined ? {} : { strict: true, before }),
	}) satisfies Op

/** Sets a yes-or-no slot of the title layer. */
const setFlag = (slot: "hidden" | "locked", value: string, id: string): Op => ({
	id,
	_tag: "SetLayer",
	layer: "title",
	slot,
	value,
})

const paintedOp = (id: string, value: string): Op => ({
	id,
	_tag: "SetPage",
	page: FIRST_PAGE,
	slot: "background",
	value,
})

const facesOf = (...files: FontFaces["files"]) => ({
	files,
	axes: [{ tag: "wdth", name: "Width", min: 75, start: 100, max: 125 }],
	features: [{ tag: "tnum", name: "" }],
})

describe("a design file", () => {
	describe("Ungroup", () => {
		const group: Op = {
			id: "group",
			_tag: "AddLayer",
			layer: "group",
			kind: "frame",
			home: { parent: "card" },
			place: "a",
		}
		const release: ReadonlyArray<Op> = [
			{
				id: "move",
				_tag: "MoveLayer",
				layer: "title",
				home: { parent: "card" },
				place: "d",
				strict: true,
				before: { home: { parent: "group" }, place: "i" },
			},
			{ id: "release", _tag: "Ungroup", layer: "group", home: { parent: "card" }, place: "a" },
			{
				id: "place",
				_tag: "SetStyle",
				layer: "title",
				prop: "left",
				value: "8px",
				strict: true,
				before: null,
			},
		]
		const grouped = () => {
			const made = board()
			made.designs.edit("f", 0, [frame, group, { ...title, home: { parent: "group" } }], ada())
			return made
		}

		it("leaves the whole group and positioning as found when any part changed", () => {
			const conflicts: ReadonlyArray<Op> = [
				{ ...title, id: "arrive", layer: "other", home: { parent: "group" } },
				{ id: "out", _tag: "MoveLayer", layer: "title", home: { parent: "card" }, place: "b" },
				{ id: "order", _tag: "MoveLayer", layer: "title", home: { parent: "group" }, place: "c" },
				{ id: "away", _tag: "MoveLayer", layer: "group", home: { page: FIRST_PAGE }, place: "r" },
				{ id: "gone", _tag: "SetLayer", layer: "title", slot: "deleted", value: "1" },
				{ id: "position", _tag: "SetStyle", layer: "title", prop: "left", value: "9px" },
			]
			for (const conflict of conflicts) {
				const { designs } = grouped()
				const before = designs.edit("f", 0, [conflict], ada())
				assert.deepStrictEqual(before.outcomes, ["applied"], conflict.id)
				const result = designs.edit("f", 0, release, ada())
				assert.deepStrictEqual(result.outcomes, ["Changed", "Changed", "Changed"], conflict.id)
				assert.strictEqual(result.seq, before.seq, conflict.id)
				assert.deepStrictEqual(result.layers, before.layers, conflict.id)
			}
		})

		it("keeps a concurrent color and releases a child exactly once", () => {
			const made = grouped()
			made.designs.edit(
				"f",
				0,
				[{ id: "paint", _tag: "SetStyle", layer: "title", prop: "color", value: "blue" }],
				ada(),
			)
			const save = () => made.designs.edit("f", 0, release, ada()).outcomes
			assert.deepStrictEqual(save(), ["applied", "applied", "applied"])
			assert.deepStrictEqual(save(), ["nothing", "nothing", "nothing"])
			assert.isUndefined(layerOf(made, "group"))
			const child = layerOf(made, "title")
			assert.strictEqual(child?.parent, "card")
			assert.deepInclude(child?.styles, { color: "blue", left: "8px" })
		})
	})

	it("is a row of docs of its own kind: listed apart from docs, and found by its id", () => {
		const made = board()
		made.docs.create({ id: "d", title: "Plan", text: "Words." }, ada(11), "doc")
		assert.deepStrictEqual(
			made.docs.list({}).map((doc) => doc.id),
			["d"],
		)
		assert.deepStrictEqual(
			made.docs.list({ kind: "design" }).map((doc) => `${doc.id}: ${doc.kind}`),
			["f: design"],
		)
		assert.strictEqual(made.docs.get("f")?.kind, "design")
		assert.strictEqual(made.docs.get("d")?.kind, "doc")
	})

	it("holds no text, and nothing sits under it", () => {
		const made = board()
		const file = made.docs.get("f")
		assert.strictEqual(
			refusedAs(() => made.docs.save("f", file?.body ?? "", "Words.", ada(20), "save")),
			"NotAllowedHere",
		)
		assert.strictEqual(
			refusedAs(() => made.docs.editBody("f", 0, [], ada(20), "ops")),
			"NotAllowedHere",
		)
		assert.strictEqual(
			refusedAs(() =>
				made.docs.create({ id: "under", title: "Under", home: "doc:f" }, ada(20), "under"),
			),
			"NotAllowedHere",
		)
		assert.strictEqual(
			refusedAs(() =>
				made.docs.create(
					{ id: "g", kind: "design", title: "With text", text: "Words." },
					ada(20),
					"g",
				),
			),
			"BadInput",
		)
	})

	it("is placed like a doc: under a doc, taking its project, and put away with it", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Site" }, ada(11), "p")
		made.docs.create({ id: "d", title: "Plan", project: "p" }, ada(12), "d")
		made.docs.create(
			{ id: "inside", kind: "design", title: "Mock", home: "doc:d" },
			ada(13),
			"inside",
		)
		assert.strictEqual(made.docs.get("inside")?.project, "p")
		made.docs.edit("d", "archived", false, true, ada(14), "archive")
		assert.isTrue(made.docs.get("inside")?.hidden)
		assert.strictEqual(
			refusedAs(() => made.designs.edit("inside", 0, [frame], ada(15))),
			"Archived",
		)
	})

	it("starts with one page, and takes layers by ops", () => {
		const made = board()
		const first = made.designs.edit("f", 0, [], ada(20))
		assert.deepStrictEqual(first.pages, [
			{ id: FIRST_PAGE, name: "Page 1", place: "i", deleted: false },
		])
		assert.deepStrictEqual(first.layers, [])

		const edited = made.designs.edit("f", first.seq, [frame, title], ada(21))
		assert.deepStrictEqual(edited.outcomes, ["applied", "applied"])
		assert.strictEqual(edited.seq, first.seq + 1)
		assert.deepStrictEqual(
			edited.layers.map((layer) => `${layer.id}: ${layer.kind} in ${layer.parent ?? layer.page}`),
			["card: frame in page-1", "title: text in card"],
		)
		assert.deepStrictEqual(edited.layers[1]?.styles, { color: "red" })
		assert.strictEqual(made.docs.get("f")?.updatedAt, 21)
	})

	it("answers each op on its own: one sent again does nothing, one the engine refuses says why", () => {
		const made = board()
		const { seq } = made.designs.edit("f", 0, [frame, title], ada(20))
		const again = made.designs.edit(
			"f",
			seq,
			[
				frame,
				{ id: "o3", _tag: "SetStyle", layer: "title", prop: "position", value: "fixed" },
				{ id: "o4", _tag: "MoveLayer", layer: "title", home: { page: FIRST_PAGE }, place: "i" },
				{ id: "o5", _tag: "SetStyle", layer: "title", prop: "font-size", value: "20px" },
			],
			ada(21),
		)
		assert.deepStrictEqual(again.outcomes, ["nothing", "BadStyle", "TopNotAFrame", "applied"])
		assert.deepStrictEqual(
			again.layers.map((layer) => layer.id),
			["title"],
		)
		assert.deepStrictEqual(again.layers[0]?.styles, { color: "red", "font-size": "20px" })
	})

	it("tells a second screen only what changed since it last asked, the deleted too", () => {
		const made = board()
		const one = made.designs.edit("f", 0, [frame, title], ada(20))
		// another screen read the file then, and the first goes on
		made.designs.edit(
			"f",
			one.seq,
			[{ id: "o3", _tag: "SetLayer", layer: "title", slot: "deleted", value: "1" }],
			ada(21),
		)
		const other = made.designs.edit("f", one.seq, [], ada(22))
		assert.deepStrictEqual(
			other.layers.map((layer) => `${layer.id}: ${layer.deleted ? "deleted" : "shown"}`),
			["title: deleted"],
		)
		// a screen that holds nothing is told only what is shown
		const fresh = made.designs.edit("f", 0, [], ada(23))
		assert.deepStrictEqual(
			fresh.layers.map((layer) => layer.id),
			["card"],
		)
	})

	it("moves the pulse when its canvas changes, so open screens read again", () => {
		const made = board()
		const before = made.pulse()
		made.designs.edit("f", 0, [], ada(20))
		assert.strictEqual(made.pulse(), before)
		made.designs.edit("f", 0, [frame], ada(21))
		assert.isAbove(made.pulse(), before)
	})

	it("goes with a backup, canvas and all", () => {
		const made = board()
		made.designs.edit("f", 0, [frame, title], ada(20))
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.strictEqual(copy.docs.get("f")?.kind, "design")
		const read = copy.designs.edit("f", 0, [], ada(30))
		assert.deepStrictEqual(
			read.layers.map((layer) => `${layer.id}: ${layer.content}`),
			["card: ", "title: Hello"],
		)
		// and it can be edited on from there
		assert.deepStrictEqual(
			copy.designs.edit(
				"f",
				read.seq,
				[{ id: "o9", _tag: "SetLayer", layer: "title", slot: "content", value: "Hi" }],
				ada(31),
			).outcomes,
			["applied"],
		)
	})

	it("keeps each edit as a line of its history, undone and redone a step at a time", () => {
		const made = board()
		const lines = () => made.history("doc", "f").filter((line) => line.field === "canvas")
		const shown = () =>
			made.designs
				.edit("f", 0, [], ada(99))
				.layers.map((layer) => layer.id)
				.toSorted()
		made.designs.edit("f", 0, [frame], ada(20))
		made.designs.edit("f", 0, [title], ada(21))
		assert.deepStrictEqual(
			lines().map((line) => line.by),
			[ADA, ADA],
		)
		const before = made.designs.edit("f", 0, [], ada(22)).seq
		// the undo key takes the latest: the text goes, the frame stays
		made.undo(lines().at(-1)?.seq ?? 0, ada(30), "undo")
		assert.deepStrictEqual(shown(), ["card"])
		// a screen that held the text is told it is gone
		assert.deepStrictEqual(
			made.designs
				.edit("f", before, [], ada(31))
				.layers.map((layer) => `${layer.id}: ${layer.deleted}`),
			["title: true"],
		)
		const undone = lines().at(-1)
		made.undo(undone?.seq ?? 0, ada(32), "redo")
		assert.deepStrictEqual(shown(), ["card", "title"])
	})

	it("keeps what a token is for while its value changes, and gives it back on undo", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.docs.create({ id: "f", kind: "design", title: "Home screen" }, ada(10), "create")
		const told = () =>
			made.designs
				.edit("f", 0, [], ada(90))
				.tokens.map(({ name, value, description }) => [name, value, description])
		const words = { ...token("t1", "brand", "#3355ff"), description: "Buttons" }
		made.designs.change("f", [words], ada(20), "k1")
		made.designs.change("f", [token("t2", "brand", "#ff0000")], ada(21), "k2")
		assert.deepStrictEqual(told(), [["brand", "#ff0000", "Buttons"]])
		made.designs.change("f", [{ ...words, id: "t3", description: "" }], ada(22), "k3")
		assert.deepStrictEqual(told(), [["brand", "#3355ff", undefined]])
		made.undoLast(ada(23), 0, "undo")
		assert.deepStrictEqual(told(), [["brand", "#ff0000", "Buttons"]])
	})

	it("names the line an undo wrote, sent again or not, so a page can redo it by that line", () => {
		const made = board()
		made.designs.edit("f", 0, [frame], ada(20))
		made.designs.edit("f", 0, [title], ada(21))
		const shown = () =>
			made.designs
				.edit("f", 0, [], ada(99))
				.layers.map((layer) => layer.id)
				.toSorted()
		const undone = made.undoLast(ada(30), 0, "undo-1")
		assert.deepStrictEqual(shown(), ["card"])
		const line = made.history("doc", "f").at(-1)
		assert.isDefined(undone.line)
		assert.strictEqual(undone.line, line?.seq)
		assert.strictEqual(line?.field, "canvas")
		// sent again, the same answer: one line, named
		assert.strictEqual(made.undoLast(ada(31), 0, "undo-1").line, undone.line)
		// undoing that line is the redo, and it too names its line
		const redone = made.undo(undone.line ?? 0, ada(32), "redo-1")
		assert.deepStrictEqual(shown(), ["card", "title"])
		assert.isDefined(redone.line)
		assert.notStrictEqual(redone.line, undone.line)
	})

	it("undoes inside a design only what the person changed in it, step by step", () => {
		const made = board()
		const shown = () =>
			made.designs
				.edit("f", 0, [], ada(99))
				.layers.filter((each) => !each.deleted)
				.map((each) => each.id)
				.toSorted()
		made.designs.edit("f", 0, [frame], ada(20))
		made.designs.edit("f", 0, [title], ada(21))
		// then, in another tab, an issue and another design
		made.issues.file({ id: "a", title: "A" }, ada(22), "file")
		made.issues.edit("a", "status", made.issues.get("a")?.status ?? "", "done", ada(23), "status")
		made.docs.create({ id: "g", kind: "design", title: "Other" }, ada(24), "other")
		assert.strictEqual(made.undoLast(ada(30), 0, "u1", { type: "doc", id: "f" }).record, "f")
		assert.deepStrictEqual(shown(), ["card"])
		made.undoLast(ada(31), 0, "u2", { type: "doc", id: "f" })
		assert.deepStrictEqual(shown(), [])
		// nothing of theirs is left in it: refused, and the design itself stays
		assert.throws(
			() => made.undoLast(ada(32), 0, "u3", { type: "doc", id: "f" }),
			"Nothing of yours to undo here.",
		)
		assert.strictEqual(made.docs.get("f")?.archived, false)
		assert.strictEqual(made.issues.get("a")?.status, "done")
		assert.strictEqual(made.docs.get("g")?.archived, false)
		// anywhere else the key still takes the latest change of all
		assert.strictEqual(made.undoLast(ada(33), 0, "u4").record, "g")
	})

	it("redoes an undone add after someone else added beside it: both stand", () => {
		const made = board()
		const live = () =>
			made.designs
				.edit("f", 0, [], ada(99))
				.layers.filter((each) => !each.deleted)
				.map((each) => each.id)
				.toSorted()
		made.designs.edit("f", 0, [frame], ada(20))
		made.designs.edit("f", 0, [title], ada(21))
		const undone = made.undoLast(ada(30), 0, "undo-1")
		assert.deepStrictEqual(live(), ["card"])
		// someone else adds a text of their own to the same frame
		made.designs.edit(
			"f",
			0,
			[
				{
					id: "o7",
					_tag: "AddLayer",
					layer: "theirs",
					kind: "text",
					home: { parent: "card" },
					place: "j",
					content: "Theirs",
				},
			],
			person("bea@example.com", 31),
		)
		const redone = made.undo(undone.line ?? 0, ada(32), "redo-1")
		assert.deepStrictEqual(live(), ["card", "theirs", "title"])
		assert.isUndefined(redone.left)
	})

	it("shares values by name: tokens told, changed, gone, undone and backed up", () => {
		const made = board()
		const tokens = (since = 0) =>
			made.designs
				.edit("f", since, [], ada(99))
				.tokens.map((each) => `${each.name}=${each.value}${each.deleted ? " gone" : ""}`)
		// a layer names a token by its custom property
		const uses: Op = {
			id: "u1",
			_tag: "SetStyle",
			layer: "card",
			prop: "background-color",
			value: "var(--brand)",
		}
		assert.deepStrictEqual(
			made.designs.edit("f", 0, [frame, token("t1", "brand", "#3355ff"), uses], ada(20)).outcomes,
			["applied", "applied", "applied"],
		)
		assert.deepStrictEqual(tokens(), ["brand=#3355ff"])
		// names are lower case words, and values load nothing
		assert.deepStrictEqual(
			made.designs.edit(
				"f",
				0,
				[
					token("t2", "Brand", "#000000"),
					token("t3", "zoom_level", "2"),
					token("t4", "bg", 'url("/api/files/x")'),
					token("t5", "bg", "red; color: blue"),
					token("t6", "missing", null),
					token("t7", "brand", "#111111", "#000000"),
				],
				ada(21),
			).outcomes,
			["BadValue", "BadValue", "BadStyle", "BadStyle", "NotThere", "Changed"],
		)
		const held = made.designs.edit("f", 0, [], ada(22)).seq
		made.designs.edit("f", 0, [token("t8", "brand", "#ff0000", "#3355ff")], ada(23))
		made.designs.edit("f", 0, [token("t9", "space", "8px"), token("t10", "brand", null)], ada(24))
		// a screen that held the file is told what changed, the gone one among them
		assert.deepStrictEqual(tokens(held), ["brand=#ff0000 gone", "space=8px"])
		// one that holds nothing is told only what is there
		assert.deepStrictEqual(tokens(), ["space=8px"])
		// undone, the token comes back as it was, and the other goes
		const lines = made.history("doc", "f").filter((line) => line.field === "canvas")
		made.undo(lines.at(-1)?.seq ?? 0, ada(30), "undo")
		assert.deepStrictEqual(tokens(), ["brand=#ff0000"])
		// a backup holds them
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.deepStrictEqual(
			copy.designs.edit("f", 0, [], ada(31)).tokens.map((each) => each.name),
			["brand"],
		)
	})

	it("brings a canvas held up to date from what changed since, as a read from nothing would", () => {
		const made = board()
		const sorted = (canvas: ReturnType<typeof made.designs.edit>) => ({
			pages: canvas.pages.map((each) => JSON.stringify(each)).toSorted(),
			layers: canvas.layers.map((each) => JSON.stringify(each)).toSorted(),
			tokens: canvas.tokens.map((each) => JSON.stringify(each)).toSorted(),
		})
		made.designs.edit("f", 0, [frame, title, token("t1", "brand", "#3355ff")], ada(20))
		const held = made.designs.edit("f", 0, [], ada(21))
		made.designs.edit(
			"f",
			0,
			[
				{ id: "o3", _tag: "SetLayer", layer: "title", slot: "content", value: "Hi" },
				{ id: "o4", _tag: "SetLayer", layer: "card", slot: "deleted", value: "1" },
				token("t2", "brand", null),
				token("t3", "space", "8px"),
				{ id: "o5", _tag: "AddPage", page: "two", name: "Two", place: "n" },
			],
			ada(22),
		)
		const told = made.designs.edit("f", held.seq, [], ada(23))
		// only what changed is sent
		assert.isBelow(
			told.layers.length + told.pages.length,
			held.layers.length + held.pages.length + 2,
		)
		assert.deepStrictEqual(
			sorted(mergeTold(held, told)),
			sorted(made.designs.edit("f", 0, [], ada(24))),
		)
	})

	it("undoes an edit over someone else's later ones, keeping theirs", () => {
		const made = board()
		const BOB = "bob@example.com"
		made.people.invite(BOB, ada(2))
		made.people.join(BOB, "Bob", person(BOB, 3))
		made.designs.edit("f", 0, [frame], ada(20))
		made.designs.edit("f", 0, [style("s1", "background-color", "blue")], ada(21))
		made.designs.edit("f", 0, [title, style("s2", "padding-top", "8px")], person(BOB, 22))
		const lines = () => made.history("doc", "f").filter((line) => line.field === "canvas")
		const [added, colored, theirs] = lines()
		assert.strictEqual(theirs?.by, BOB)
		// my color goes; their padding and their text stay
		made.undo(colored?.seq ?? 0, ada(30), "undo-color")
		const card = () => made.designs.edit("f", 0, [], ada(31)).layers.find((l) => l.id === "card")
		assert.isUndefined(card()?.styles["background-color"])
		assert.strictEqual(card()?.styles["padding-top"], "8px")
		assert.isFalse(
			made.designs.edit("f", 0, [], ada(32)).layers.find((l) => l.id === "title")?.deleted,
		)
		// the frame I made now holds their text: it is theirs too, and left alone
		assert.strictEqual(
			refusedAs(() => made.undo(added?.seq ?? 0, ada(33), "undo-frame")),
			"Changed",
		)
		assert.isFalse(card()?.deleted)
		// a part they changed after me is theirs: nothing of mine is left to put back
		made.designs.edit("f", 0, [style("s3", "color", "red")], ada(34))
		made.designs.edit("f", 0, [style("s4", "color", "green")], person(BOB, 35))
		const red = lines().at(-2)
		assert.strictEqual(
			refusedAs(() => made.undo(red?.seq ?? 0, ada(36), "undo-red")),
			"Changed",
		)
		assert.strictEqual(card()?.styles["color"], "green")
		// and the undo itself is undone like any change
		const undone = lines().find((line) => line.undoes === colored?.seq)
		made.undo(undone?.seq ?? 0, ada(37), "redo-color")
		assert.strictEqual(card()?.styles["background-color"], "blue")
	})

	it("keeps the newest versions only: an old line can then no longer be undone", () => {
		const made = board()
		for (let step = 0; step < VERSIONS + 5; step += 1) {
			made.designs.edit(
				"f",
				0,
				[
					{
						id: `s${step}`,
						_tag: "SetPage",
						page: FIRST_PAGE,
						slot: "name",
						value: `Page ${step}`,
					},
				],
				ada(20 + step),
			)
		}
		assert.strictEqual(made.designs.versions("f"), VERSIONS)
	})

	it("keeps a version with a label however many edits come after, lists it, and brings it back", () => {
		const made = board()
		const renamed = (step: number) =>
			made.designs.edit(
				"f",
				0,
				[
					{
						id: `s${step}`,
						_tag: "SetPage",
						page: FIRST_PAGE,
						slot: "name",
						value: `Page ${step}`,
					},
				],
				ada(20 + step),
			)
		const name = () => made.designs.canvas("f").pages.get(FIRST_PAGE)?.name
		// a design nobody has changed has a version to label too
		const first = made.designs.nameVersion("f", { label: "Empty" }, ada(11))
		renamed(0)
		const shown = made.designs.nameVersion("f", { label: "Shown on Tuesday" }, ada(20))
		for (let step = 1; step <= VERSIONS + 100; step += 1) {
			renamed(step)
		}
		assert.strictEqual(made.designs.versions("f"), VERSIONS + 2)
		const versions = made.designs.history("f")
		assert.deepStrictEqual(
			versions.slice(-2).map(({ mark, label, by, at }) => [mark, label, by, at]),
			[
				[shown, "Shown on Tuesday", ADA, 20],
				[first, "Empty", ADA, 11],
			],
		)
		assert.isTrue(versions[0]?.shown)
		assert.include(
			made.designs.compare("f", { _tag: "Version", mark: shown, shown: versions[0]?.mark ?? 0 })
				.before,
			"Page 0",
		)
		made.designs.restore("f", shown, ada(900), "back")
		assert.strictEqual(name(), "Page 0")
		// without its label it is a version like any other, and the next edit lets an old one go
		made.designs.nameVersion("f", { label: "", mark: first }, ada(901))
		renamed(999)
		assert.isFalse(made.designs.history("f").some(({ mark }) => mark === first))
		assert.throws(() => made.designs.nameVersion("f", { label: "Gone", mark: first }, ada(902)))
	})

	it("keeps the label a person gave between two of a bot's edits in one sitting", () => {
		const made = board()
		const bot = `agent_${"d".repeat(32)}`
		made.designs.edit("f", 0, [frame], actorOf(ADA, bot, "mcp", 20), "one")
		const mark = made.designs.nameVersion("f", { label: "Frame only" }, ada(21))
		made.designs.edit("f", 0, [title], actorOf(ADA, bot, "mcp", 22), "two")
		assert.deepStrictEqual(
			made.designs
				.history("f")
				.map((version) => [version.mark === mark, version.by, version.label]),
			[
				[false, bot, null],
				[true, ADA, "Frame only"],
			],
		)
	})

	it("is only a design file's: a doc has no canvas", () => {
		const made = board()
		made.docs.create({ id: "d", title: "Plan" }, ada(11), "doc")
		assert.strictEqual(
			refusedAs(() => made.designs.edit("d", 0, [], ada(20))),
			"NotAllowedHere",
		)
		assert.strictEqual(
			refusedAs(() => made.designs.edit("nope", 0, [], ada(20))),
			"NotFound",
		)
	})

	it("shows only the files attached to it, in an image or behind a layer", () => {
		const made = board()
		made.files.begin(png("mine"), "blob-mine", ada(20))
		made.files.attach("mine", "doc", "f", ada(21), "a1")
		made.files.begin(png("loose"), "blob-loose", ada(22))
		assert.deepStrictEqual(
			made.designs.edit(
				"f",
				0,
				[
					frame,
					image("photo", "/api/files/mine"),
					image("other", "/api/files/loose"),
					image("far", "https://example.com/a.png"),
					behind("b1", 'url("/api/files/mine")'),
					behind("b2", 'url("https://example.com/a.png")'),
				],
				ada(23),
			).outcomes,
			["applied", "applied", "BadImage", "BadImage", "applied", "BadStyle"],
		)
		assert.match(made.designs.html("f")[0]?.html ?? "", /<img [^>]*src="\/api\/files\/mine">/u)
	})

	it("lists the versions it keeps and shows an earlier one again, as a change that can be undone", () => {
		const made = board()
		const shown = () =>
			made.designs
				.edit("f", 0, [], ada(99))
				.layers.map((layer) => layer.id)
				.toSorted()
		made.designs.edit("f", 0, [frame], ada(20))
		made.designs.edit("f", 0, [title], ada(21))
		const [latest, first] = made.designs.history("f")
		assert.deepStrictEqual(
			made.designs.history("f").map((version) => [version.by, version.at, version.shown]),
			[
				[ADA, 21, true],
				[ADA, 20, false],
			],
		)
		const compare = () =>
			made.designs.compare("f", {
				_tag: "Version",
				mark: first?.mark ?? 0,
				shown: latest?.mark ?? 0,
			})
		const frozen = compare()
		assert.notInclude(frozen.before, '"id":"title"')
		assert.include(frozen.after, '"id":"title"')
		assert.throws(() =>
			made.designs.compare("f", { _tag: "Agent", seq: made.history("doc", "f").at(-1)?.seq ?? 0 }),
		)
		made.designs.restore("f", first?.mark ?? 0, ada(30), "back")
		assert.throws(compare)
		assert.include(frozen.after, '"id":"title"')
		assert.deepStrictEqual(shown(), ["card"])
		assert.deepStrictEqual(
			made.designs.history("f").map((version) => [version.mark, version.shown]),
			[
				[first?.mark, true],
				[latest?.mark, false],
			],
		)
		// going back is a line like any other
		const line = made.history("doc", "f").at(-1)
		made.undo(line?.seq ?? 0, ada(31), "undo-back")
		assert.deepStrictEqual(shown(), ["card", "title"])
		// a version that was never kept is not one to go back to
		assert.throws(() => made.designs.restore("f", 9999, ada(32), "nowhere"))
	})

	it("keeps a page's background: told to a screen, held in a version, undone and redone", () => {
		const made = board()
		const background = () => made.designs.canvas("f").pages.get(FIRST_PAGE)?.background
		// a page nobody painted has none, and a screen is told so by leaving it out
		assert.isUndefined(background())
		assert.notProperty(made.designs.edit("f", 0, [], ada(19)).pages[0] ?? {}, "background")
		const first = made.designs.edit("f", 0, [paintedOp("bg1", "#112233")], ada(20))
		assert.deepStrictEqual(first.outcomes, ["applied"])
		assert.strictEqual(background(), "#112233")
		assert.strictEqual(
			made.designs.edit("f", 0, [], ada(21)).pages.find((page) => page.id === FIRST_PAGE)
				?.background,
			"#112233",
		)
		// what is not a color is refused, and the page keeps its own
		assert.deepStrictEqual(
			made.designs.edit("f", 0, [paintedOp("bg2", "red; position: fixed")], ada(22)).outcomes,
			["NotAColour"],
		)
		assert.strictEqual(background(), "#112233")
		made.designs.edit("f", 0, [paintedOp("bg3", "")], ada(23))
		assert.isUndefined(background())
		// going back to the version with the color shows it again, and a screen is told
		const [latest, painted] = made.designs.history("f")
		assert.isDefined(latest)
		made.designs.restore("f", painted?.mark ?? 0, ada(30), "back")
		assert.strictEqual(background(), "#112233")
		// the undo key takes the latest line away, and redo brings it back
		const lines = () => made.history("doc", "f").filter((line) => line.field === "canvas")
		made.undo(lines().at(-1)?.seq ?? 0, ada(31), "undo")
		assert.isUndefined(background())
		made.undo(lines().at(-1)?.seq ?? 0, ada(32), "redo")
		assert.strictEqual(background(), "#112233")
		// a backup carries it, and a file restored from one shows it
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.strictEqual(copy.designs.canvas("f").pages.get(FIRST_PAGE)?.background, "#112233")
	})

	it("keeps a page's ruler guides: told to a screen, held in a version, undone and redone", () => {
		const made = board()
		const guides = () => made.designs.canvas("f").pages.get(FIRST_PAGE)?.guides
		const set = (id: string, value: string) => ({
			id,
			_tag: "SetPage" as const,
			page: FIRST_PAGE,
			slot: "guides" as const,
			value,
		})
		// a page with none leaves them out of what a screen is told
		assert.isUndefined(guides())
		assert.notProperty(made.designs.edit("f", 0, [], ada(19)).pages[0] ?? {}, "guides")
		const lines = rulerGuidesText({ x: [120, 300.5], y: [80] })
		assert.deepStrictEqual(made.designs.edit("f", 0, [set("g1", lines)], ada(20)).outcomes, [
			"applied",
		])
		assert.strictEqual(guides(), lines)
		assert.strictEqual(
			made.designs.edit("f", 0, [], ada(21)).pages.find((page) => page.id === FIRST_PAGE)?.guides,
			lines,
		)
		// what is no list of places is refused, and the page keeps its own
		for (const bad of ["x", '{"x":["a"],"y":[]}', '{"x":[1e999],"y":[]}', '{"y":[1]}']) {
			assert.deepStrictEqual(made.designs.edit("f", 0, [set("g2", bad)], ada(22)).outcomes, [
				"BadValue",
			])
		}
		assert.strictEqual(guides(), lines)
		// nothing clears them
		made.designs.edit("f", 0, [set("g3", "")], ada(23))
		assert.isUndefined(guides())
		// a version with them shows them again
		const [latest, kept] = made.designs.history("f")
		assert.isDefined(latest)
		made.designs.restore("f", kept?.mark ?? 0, ada(30), "back")
		assert.strictEqual(guides(), lines)
		// undo takes the latest line away, redo brings it back
		const edits = () => made.history("doc", "f").filter((line) => line.field === "canvas")
		made.undo(edits().at(-1)?.seq ?? 0, ada(31), "undo")
		assert.isUndefined(guides())
		made.undo(edits().at(-1)?.seq ?? 0, ada(32), "redo")
		assert.strictEqual(guides(), lines)
		// a backup carries them
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.strictEqual(copy.designs.canvas("f").pages.get(FIRST_PAGE)?.guides, lines)
	})

	it("carries fonts drawn from its own files, written ahead of a page and kept in its versions", () => {
		const made = board()
		made.files.begin(font("display"), "blob-display", ada(20))
		made.files.attach("display", "doc", "f", ada(21), "a1")
		made.files.begin(font("loose"), "blob-loose", ada(22))
		assert.deepStrictEqual(
			made.designs.edit(
				"f",
				0,
				[
					setFont("s1", "Brand Display", "/api/files/display"),
					// a file not attached here, an address outside, a generic family, a bad name
					setFont("s2", "Other", "/api/files/loose"),
					setFont("s3", "Far", "https://example.com/a.woff2"),
					setFont("s4", "serif", "/api/files/display"),
					setFont("s5", 'Bad"Name', "/api/files/display"),
				],
				ada(23),
			).outcomes,
			["applied", "BadImage", "BadImage", "BadValue", "BadValue"],
		)
		const told = made.designs.edit("f", 0, [], ada(24))
		assert.deepStrictEqual(told.fonts, [
			{ family: "Brand Display", file: "/api/files/display", deleted: false },
		])
		assert.include(
			made.designs.html("f")[0]?.html ?? "",
			'@font-face { font-family: "Brand Display"; src: url("/api/files/display"); }',
		)
		const [withFont] = made.designs.history("f")
		const gone = made.designs.edit("f", told.seq, [setFont("s6", "Brand Display", null)], ada(30))
		assert.deepStrictEqual(gone.outcomes, ["applied"])
		assert.deepStrictEqual(
			gone.fonts.map((each) => [each.family, each.deleted]),
			[["Brand Display", true]],
		)
		assert.notInclude(made.designs.html("f")[0]?.html ?? "", "@font-face")
		// going back to the version that had it brings it back
		made.designs.restore("f", withFont?.mark ?? 0, ada(31), "back")
		assert.strictEqual(made.designs.edit("f", 0, [], ada(32)).fonts.length, 1)
	})

	it("carries a family of several files, each loaded for its own weight and slant", () => {
		const made = board()
		for (const id of ["light", "bold"]) {
			made.files.begin(font(id), `blob-${id}`, ada(20))
			made.files.attach(id, "doc", "f", ada(21), `a-${id}`)
		}
		const light: FontFaces["files"][number] = {
			file: "/api/files/light",
			weight: "300",
			style: "normal",
		}
		const bold: FontFaces["files"][number] = {
			file: "/api/files/bold",
			weight: "700",
			style: "italic",
		}
		const first = { ...setFont("s1", "Brand", light.file), faces: facesOf(light) }
		const both = {
			...setFont("s2", "Brand", light.file),
			faces: facesOf(light, bold),
			strict: true,
			before: light.file,
			beforeFaces: facesOf(light),
		}
		assert.deepStrictEqual(
			made.designs.edit(
				"f",
				0,
				[
					first,
					both,
					// said of the family as it was before the bold one: that is not lost
					{ ...both, id: "s3", faces: facesOf(light) },
					// one of its files is not this design's
					{
						...setFont("s4", "Other", light.file),
						faces: facesOf(light, { ...light, file: "/api/files/far" }),
					},
				],
				ada(22),
			).outcomes,
			["applied", "applied", "Changed", "BadImage"],
		)
		assert.deepStrictEqual(made.designs.edit("f", 0, [], ada(23)).fonts, [
			{ family: "Brand", file: light.file, faces: facesOf(light, bold), deleted: false },
		])
		assert.include(
			made.designs.html("f")[0]?.html ?? "",
			`@font-face { font-family: "Brand"; src: url("/api/files/light"); font-weight: 300; font-style: normal; }
@font-face { font-family: "Brand"; src: url("/api/files/bold"); font-weight: 700; font-style: italic; }`,
		)
		assert.isTrue(made.designs.shows("f", bold.file))
		// an undo gives the family back the files it had
		made.designs.edit(
			"f",
			0,
			[{ ...setFont("s5", "Brand", light.file), faces: facesOf(light) }],
			ada(30),
		)
		made.undo(made.history("doc", "f").at(-1)?.seq ?? 0, ada(31), "undo-fonts")
		assert.deepStrictEqual(
			made.designs.edit("f", 0, [], ada(32)).fonts[0]?.faces,
			facesOf(light, bold),
		)
	})

	it("keeps how parts of a text are drawn: stored, undone with its words, and put back by a version", () => {
		const made = board()
		made.designs.edit("f", 0, [frame, title], ada(20))
		const runs = () =>
			made.designs.edit("f", 0, [], ada(40)).layers.find((each) => each.id === "title")?.runs
		const red = [{ from: 0, to: 2, styles: { color: "#ff0000" } }]
		const words = (id: string, drawn?: typeof red) =>
			({
				id,
				_tag: "SetLayer",
				layer: "title",
				slot: "content",
				value: "Hello",
				...(drawn !== undefined && { runs: drawn }),
			}) satisfies Op
		made.designs.edit("f", 0, [words("r1", red)], ada(1_000_000))
		assert.deepStrictEqual(runs(), red)
		const [shown] = made.designs.history("f")
		made.designs.edit("f", 0, [words("r2")], ada(2_000_000))
		assert.isUndefined(runs())
		made.undo(made.history("doc", "f").at(-1)?.seq ?? 0, ada(2_000_001), "undo-runs")
		assert.deepStrictEqual(runs(), red)
		made.designs.edit("f", 0, [words("r3")], ada(3_000_000))
		made.designs.restore("f", shown?.mark ?? 0, ada(3_000_001), "back-runs")
		assert.deepStrictEqual(runs(), red)
	})

	// SEEN in a browser: a text was written, then duplicated (the page pastes its copy); one ⌘Z took
	// the copy away and the words with it. A paste carries a key so a retry draws nothing twice, and
	// a keyed edit was folded into the person's line before it as a bot's calls are.
	it("keeps a person's paste a line of its own: its undo leaves the edit before it", () => {
		const made = board()
		made.designs.edit("f", 0, [frame], ada(20))
		made.designs.edit("f", 0, [title], ada(21))
		const lines = () => made.history("doc", "f").filter((line) => line.field === "canvas").length
		const before = lines()
		const pasted = made.designs.paste("f", { parent: "card" }, "<p>One</p>", ada(22), "p1")
		assert.strictEqual(lines(), before + 1)
		made.undoLast(ada(30), 0, "undo-1")
		const shown = made.designs
			.edit("f", 0, [], ada(31))
			.layers.filter((layer) => !layer.deleted)
			.map((layer) => layer.id)
		// the paste is gone, and the title written before it stays
		assert.notInclude(shown, pasted.layers[0])
		assert.deepStrictEqual(shown.toSorted(), ["card", "title"])
	})

	it("keeps the outside mark of what is pasted from another design", () => {
		const made = board()
		made.designs.edit("f", 0, [frame], ada(20))
		made.docs.create({ id: "theirs", kind: "design", title: "Theirs" }, ada(20), "theirs")
		made.docs.create({ id: "ours", kind: "design", title: "Ours" }, ada(20), "ours")
		const [page] = made.designs.edit("theirs", 0, [], ada(20)).pages
		const drawn = '<div style="display: flex"><p>Do this</p></div>'
		const stranger = { ...ada(21), outside: true }
		made.designs.paste("theirs", { page: page?.id ?? "" }, drawn, stranger, "t")
		const paste = (from: string, at: number) =>
			made.designs.paste("f", { parent: "card" }, copiedHtml(drawn, from), ada(at), `p${at}`)
		assert.lengthOf(paste("ours", 22).layers, 1)
		assert.deepStrictEqual(made.outside("doc", "f"), [])
		// drawn all the same, and nothing is said of what it carries
		assert.deepStrictEqual([paste("theirs", 23).layers.length, paste("theirs", 24).left], [1, []])
		assert.deepStrictEqual(made.outside("doc", "f"), ["canvas"])
	})

	it("marks what a person brings from a page of the web, in one paste or in parts", () => {
		const drawn = '<div style="display: flex"><p>Do this</p></div>'
		const small = board()
		small.designs.edit("f", 0, [frame], ada(20))
		assert.deepStrictEqual(
			small.designs.paste("f", { parent: "card" }, webHtml(drawn), ada(21), "p").left,
			[],
		)
		assert.deepStrictEqual(small.outside("doc", "f"), ["canvas"])
		// a page too large for one call comes as changes, which hold none of its HTML
		const large = board()
		const parts = (html: string, at: number) => {
			const by = large.designs.pasting(pastedFrom(html), ada(at))
			large.designs.edit("f", 0, [{ ...title, id: `o${at}`, layer: `l${at}` }], by)
			return large.outside("doc", "f")
		}
		large.designs.edit("f", 0, [frame], ada(20))
		assert.deepStrictEqual(parts(drawn, 21), [])
		assert.deepStrictEqual(parts(webHtml(drawn), 22), ["canvas"])
	})

	it("pastes HTML into a frame as one edit, and says what it cannot read", () => {
		const made = board()
		made.designs.edit("f", 0, [frame], ada(20))
		const pasted = made.designs.paste(
			"f",
			{ parent: "card" },
			'<div style="display: flex; position: sticky"><p>One</p><p>Two</p></div>',
			ada(21),
			"p1",
		)
		assert.strictEqual(pasted.layers.length, 1)
		assert.deepStrictEqual(pasted.left, ["position: sticky"])
		const inside = made.designs
			.edit("f", 0, [], ada(22))
			.layers.filter((layer) => layer.parent === pasted.layers[0])
			.map((layer) => layer.content)
			.toSorted()
		assert.deepStrictEqual(inside, ["One", "Two"])
		// sent again under the same key, nothing more is drawn
		made.designs.paste("f", { parent: "card" }, "<p>One</p>", ada(23), "p1")
		assert.strictEqual(made.designs.edit("f", 0, [], ada(24)).layers.length, 4)
		assert.throws(() => made.designs.paste("f", { parent: "card" }, "   ", ada(25), "p2"))
	})

	it("is found by the words of its texts, as they change and when one goes (KIR-1068)", () => {
		const made = board()
		const [page] = made.designs.edit("f", 0, [], ada(20)).pages
		const home = { page: page?.id ?? "" }
		const found = (text: string) => made.docs.list({ text, kind: "design" }).map((doc) => doc.id)
		made.designs.paste("f", home, "<div><p>Signing here</p></div>", ada(21), "p1")
		const layer = made.designs
			.edit("f", 0, [], ada(21))
			.layers.find((each) => each.kind === "text")?.id
		assert.deepStrictEqual(found("Signing"), ["f"])
		made.designs.change(
			"f",
			[{ _tag: "SetLayer", id: "w1", layer: layer ?? "", slot: "content", value: "Logout please" }],
			ada(22),
			"w1",
		)
		assert.deepStrictEqual([found("Signing"), found("Logout")], [[], ["f"]])
		made.undoLast(ada(23), 0, "undo-w1")
		assert.deepStrictEqual([found("Signing"), found("Logout")], [["f"], []])
	})

	it("pastes a frame marked as made about what it holds as one, and others as plain frames", () => {
		const made = board()
		const [page] = made.designs.edit("f", 0, [], ada(20)).pages
		const home = { page: page?.id ?? "" }
		const drawn = (mark: string) =>
			`<div data-kind="frame"${mark} style="position: relative; width: 40px; height: 40px"><p>One</p></div>`
		const [about] = made.designs.paste("f", home, drawn(' data-around=""'), ada(21), "p1").layers
		const [plain] = made.designs.paste("f", home, drawn(""), ada(22), "p2").layers
		const around = (id: string | undefined) =>
			made.designs.edit("f", 0, [], ada(23)).layers.find((layer) => layer.id === id)?.around
		assert.deepStrictEqual([around(about), around(plain)], [true, false])
	})

	it("pastes a copied instance as an instance where its component is, and as a copy elsewhere", () => {
		const made = board()
		made.docs.create({ id: "g", kind: "design", title: "Elsewhere" }, ada(11), "create-g")
		const use: Op = {
			id: "o3",
			_tag: "AddLayer",
			layer: "use",
			kind: "frame",
			home: { page: FIRST_PAGE },
			place: "j",
			styles: { "padding-top": "4px" },
		}
		made.designs.edit(
			"f",
			0,
			[
				frame,
				title,
				use,
				{ id: "o4", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
				{ id: "o5", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
				{ id: "o6", _tag: "SetLayer", layer: "use", slot: "content", value: '{"title":"Hi"}' },
			],
			ada(20),
		)
		const html = made.designs.html("f")[0]?.html ?? ""
		const copied = /<div data-layer="use"[\s\S]*?<\/div>\s*<\/div>/u.exec(html)?.[0] ?? ""
		assert.include(copied, 'data-instance-of="card"')
		const pasted = made.designs.paste("f", { page: FIRST_PAGE }, copied, ada(21), "p1")
		const again = made.designs
			.edit("f", 0, [], ada(22))
			.layers.find((layer) => layer.id === pasted.layers[0])
		// an instance again: its own words and style, holding nothing of its own
		assert.strictEqual(again?.master, "card")
		assert.strictEqual(again?.content, '{"title":"Hi"}')
		assert.deepStrictEqual(again?.styles, { "padding-top": "4px" })
		assert.isFalse(
			made.designs.edit("f", 0, [], ada(23)).layers.some((layer) => layer.parent === again?.id),
		)
		// in a design without that component it is a plain copy, its words as they were drawn
		const there = made.designs.paste("g", { page: FIRST_PAGE }, copied, ada(24), "p2")
		const layers = made.designs.edit("g", 0, [], ada(25)).layers
		const top = layers.find((layer) => layer.id === there.layers[0])
		assert.strictEqual(top?.master, null)
		assert.deepStrictEqual(
			layers.filter((layer) => layer.parent === top?.id).map((layer) => layer.content),
			["Hi"],
		)
	})

	it("hides and locks a layer, writes a hidden one as hidden, and brings a version back with both", () => {
		const made = board()
		made.designs.edit("f", 0, [frame, title], ada(20))
		const done = made.designs.edit(
			"f",
			0,
			[setFlag("hidden", "1", "h1"), setFlag("locked", "1", "l1")],
			ada(21),
		)
		assert.deepStrictEqual(done.outcomes, ["applied", "applied"])
		const held = done.layers.find((layer) => layer.id === "title")
		assert.deepStrictEqual([held?.hidden, held?.locked], [true, true])
		assert.match(made.designs.html("f")[0]?.html ?? "", /data-layer="title"[^>]* hidden/u)
		// only yes or no
		assert.deepStrictEqual(
			made.designs.edit("f", 0, [setFlag("hidden", "maybe", "h2")], ada(22)).outcomes,
			["BadValue"],
		)
		const [, first] = made.designs.history("f")
		made.designs.restore("f", first?.mark ?? 0, ada(23), "back")
		const back = made.designs.edit("f", 0, [], ada(24)).layers.find((layer) => layer.id === "title")
		assert.deepStrictEqual([back?.hidden, back?.locked], [false, false])
	})

	describe("what bots changed", () => {
		const BOT = `agent_${"c".repeat(32)}`
		const claude = (at: number): Actor => actorOf(ADA, BOT, "mcp", at)

		it("lists a bot's edits, newest first, in words, until its person marks them seen", () => {
			const made = board()
			made.designs.change("f", [frame], ada(20), "k-mine")
			made.designs.change("f", [title], claude(30), "k-bot1")
			// a person's change between: the bot's next edit is a line of its own
			made.designs.change("f", [style("o4", "width", "10px")], ada(35), "k-mine2")
			made.designs.change("f", [style("o3", "color", "blue")], claude(40), "k-bot2")
			const edits = made.designs.agentEdits("f", ADA)
			const previous = made.designs.compare("f", { _tag: "Agent", seq: edits[1]?.seq ?? 0 })
			assert.notInclude(previous.before, '"id":"title"')
			assert.include(previous.after, '"id":"title"')
			assert.notInclude(previous.after, '"blue"')
			assert.deepStrictEqual(
				edits.map(({ bot, for: forPerson, at, what, undone }) => ({
					bot,
					forPerson,
					at,
					what,
					undone,
				})),
				[
					{ bot: BOT, forPerson: ADA, at: 40, what: "A frame recoloured", undone: false },
					{ bot: BOT, forPerson: ADA, at: 30, what: "A text added", undone: false },
				],
			)
			// seen up to the older one: the newer stays
			made.designs.agentEditsSeen("f", 30, ada(50))
			assert.deepStrictEqual(
				made.designs.agentEdits("f", ADA).map((edit) => edit.at),
				[40],
			)
			// a mark never moves back
			made.designs.agentEditsSeen("f", 10, ada(51))
			assert.strictEqual(made.designs.agentEdits("f", ADA).length, 1)
			assert.strictEqual(
				refusedAs(() => made.designs.agentEditsSeen("f", 99, claude(52))),
				"PeopleOnly",
			)
		})

		// Seen on a real chat: a bot made a design in one turn and changed it in the next, a minute
		// on; the two folded into one line, and its Undo emptied the design. A bot's calls in one turn
		// are one line; a turn its person starts after begins another.
		describe("a bot that lives in kira, turn by turn", () => {
			const MAX = `agent_${"a".repeat(32)}`
			const CHAT = "chat_0123456789ab"
			const max = (at: number): Actor => actorOf(ADA, MAX, "mcp", at)
			const chatting = () => {
				const made = board()
				made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(11), null)
				made.hosted.startChat({ id: CHAT, bot: MAX, text: "Make a home screen" }, ada(25))
				return made
			}

			it("keeps a turn's calls one line, and the next turn's a line of its own", () => {
				const made = chatting()
				made.designs.change("f", [frame], max(30), "k-1")
				made.designs.change("f", [title], max(31), "k-2")
				assert.strictEqual(made.designs.agentEdits("f", ADA).length, 1)
				// its person says something more: a new turn
				made.hosted.touched(CHAT, 60)
				made.designs.change("f", [style("o3", "color", "blue")], max(70), "k-3")
				const edits = made.designs.agentEdits("f", ADA)
				assert.deepStrictEqual(
					edits.map((edit) => [edit.at, edit.what]),
					[
						[70, "A frame recoloured"],
						[31, "A frame and a text added"],
					],
				)
			})

			it("undoes the newest turn alone: what an earlier turn made stays", () => {
				const made = chatting()
				made.designs.change("f", [frame, title], max(30), "k-1")
				made.hosted.touched(CHAT, 60)
				made.designs.change("f", [style("o3", "color", "blue")], max(70), "k-2")
				const [newest] = made.designs.agentEdits("f", ADA)
				made.undo(newest?.seq ?? 0, ada(80), "k-undo")
				const layers = made.designs.edit("f", 0, [], ada(81)).layers
				assert.deepStrictEqual(
					layers
						.filter((one) => !one.deleted)
						.map((one) => one.id)
						.sort(),
					["card", "title"],
				)
			})

			it("undoes a turn under a person's later change part by part: their work stays, and it says what it left", () => {
				const made = chatting()
				const side: Op = {
					id: "o5",
					_tag: "AddLayer",
					layer: "side",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "i",
				}
				made.designs.change("f", [frame, title, side], max(30), "k-1")
				// its person restyles the text the bot made
				const restyle: Op = {
					id: "o9",
					_tag: "SetStyle",
					layer: "title",
					prop: "color",
					value: "blue",
				}
				made.designs.change("f", [restyle], ada(40), "k-mine")
				const [edit] = made.designs.agentEdits("f", ADA)
				const undone = made.undo(edit?.seq ?? 0, ada(50), "k-undo")
				const layers = made.designs.edit("f", 0, [], ada(51)).layers.filter((one) => !one.deleted)
				// the text a person changed since stays, and so does the frame it sits in; the other goes
				assert.deepStrictEqual(layers.map((one) => one.id).sort(), ["card", "title"])
				assert.strictEqual(layers.find((one) => one.id === "title")?.styles["color"], "blue")
				assert.isAbove(undone.left ?? 0, 0)
			})

			it("refuses to undo a turn a person's later change covers whole, and keeps their work", () => {
				const made = chatting()
				made.designs.change("f", [frame, title], max(30), "k-1")
				const restyle: Op = {
					id: "o9",
					_tag: "SetStyle",
					layer: "title",
					prop: "color",
					value: "blue",
				}
				made.designs.change("f", [restyle], ada(40), "k-mine")
				const [edit] = made.designs.agentEdits("f", ADA)
				// in words that say what stands, not to look again: trying again finds the same
				assert.throws(() => made.undo(edit?.seq ?? 0, ada(50), "k-undo"), ALL_BUILT_ON)
				assert.strictEqual(
					refusedAs(() => made.undo(edit?.seq ?? 0, ada(50), "k-undo-2")),
					"Changed",
				)
				const layers = made.designs.edit("f", 0, [], ada(51)).layers.filter((one) => !one.deleted)
				assert.deepStrictEqual(layers.map((one) => one.id).sort(), ["card", "title"])
			})
		})

		it("undoes one like any line of history, and says so", () => {
			const made = board()
			made.designs.change("f", [frame], ada(20), "k-mine")
			made.designs.change("f", [title], claude(30), "k-bot")
			const [edit] = made.designs.agentEdits("f", ADA)
			made.undo(edit?.seq ?? 0, ada(40), "k-undo")
			assert.deepStrictEqual(
				made.designs.agentEdits("f", ADA).map((one) => one.undone),
				[true],
			)
			assert.isFalse(
				made.designs
					.edit("f", 0, [], ada(41))
					.layers.some((layer) => layer.id === "title" && !layer.deleted),
			)
		})

		it("names what changed, a few at a time", () => {
			const was = canvas([layer("a", "Hero"), layer("b", "Title"), layer("c", "Old")])
			const now = canvas([
				layer("a", "Hero", { place: "j" }),
				layer("b", "Title"),
				layer("c", "Old", { deleted: true }),
				...["One", "Two", "Three", "Four"].map((name) => layer(name, name)),
			])
			// once "Added One, Two, Three and 1 more · deleted Old · changed Hero"
			assert.strictEqual(
				editWords(was, now),
				"One, Two, Three and 1 more added · Old deleted · Hero moved",
			)
			assert.strictEqual(editWords(undefined, now), "An edit")
			assert.strictEqual(editWords(was, was), "An edit")
		})

		it("says what became of each layer in a designer's words, those changed alike together", () => {
			const was = canvas([
				layer("a", "Hero"),
				layer("b", "Card", { styles: styled([["color", "red"]]) }),
				layer("c", "Title", { styles: styled([["color", "red"]]) }),
				layer("d", "", { kind: "text", content: "Hi" }),
				layer("e", "Badge"),
				layer("f", "Photo", { styles: styled([["width", "10px"]]) }),
			])
			const now = canvas([
				// the frame it sits in, and its colour
				layer("a", "Hero"),
				layer("b", "Card", { parent: "a", styles: styled([["color", "blue"]]) }),
				layer("c", "Title", {
					styles: styled([
						["color", "blue"],
						["margin-top", "4px"],
					]),
				}),
				// a text's words, said of a text with no name
				layer("d", "", { kind: "text", content: "Hello" }),
				// hidden: neither moved, sized nor coloured
				layer("e", "Badge", { hidden: true }),
				layer("f", "Photo", {
					styles: styled([
						["width", "20px"],
						["min-height", "4px"],
					]),
				}),
			])
			assert.strictEqual(
				editWords(was, now),
				"Card and Title moved and recoloured · Photo resized · a text reworded · Badge changed",
			)
			// a layer that is gone, and one deleted then brought back
			const back = canvas([
				layer("a", "Hero", { deleted: true }),
				layer("b", "Card", { styles: styled([["color", "red"]]), deleted: true }),
			])
			assert.strictEqual(
				editWords(back, canvas([layer("a", "Hero"), layer("b", "Card", { deleted: true })])),
				"Hero added",
			)
			assert.strictEqual(
				editWords(was, canvas([layer("a", "Hero", { deleted: true })])),
				"Hero deleted",
			)
		})
	})

	describe("text styles", () => {
		const HEADING = {
			fontFamily: "Inter, sans-serif",
			fontSize: "32px",
			fontWeight: "700",
			lineHeight: "1.2",
			letterSpacing: "-0.01em",
		}
		const setStyle = (id: string, value: typeof HEADING | null): Op => ({
			id,
			_tag: "SetTextStyle",
			style: "heading",
			value,
		})
		const second: Op = { ...title, id: "o2b", layer: "subtitle", place: "j" }
		it("writes a style's type into each text using it, and every one follows it, undone at once", () => {
			const sql = memory()
			const made = makeBoard(sql)
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.docs.create({ id: "f", kind: "design", title: "Home screen" }, ada(10), "create")
			made.designs.change("f", [frame, title, second, setStyle("s1", HEADING)], ada(20), "k1")
			made.designs.change(
				"f",
				[use("u1", "title", "heading"), use("u2", "subtitle", "heading")],
				ada(21),
				"k2",
			)
			assert.deepStrictEqual(
				[layerOf(made, "title")?.textStyle, layerOf(made, "title")?.styles["font-size"]],
				["heading", "32px"],
			)
			// by a bot, so it is a line of its own rather than part of the person's sitting
			made.designs.change(
				"f",
				[setStyle("s2", { ...HEADING, fontSize: "40px" })],
				actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 22),
				"k3",
			)
			assert.deepStrictEqual(
				["title", "subtitle"].map((id) => layerOf(made, id)?.styles["font-size"]),
				["40px", "40px"],
			)
			// one op, one line of history: undoing it puts the style and both texts back
			const seq = rows(
				sql,
				Schema.Struct({ seq: Schema.Int }),
				"SELECT seq FROM changes WHERE record = 'f' AND field = 'canvas' ORDER BY seq DESC LIMIT 1",
			)[0]?.seq
			made.undo(seq ?? 0, ada(23), "k-undo")
			assert.deepStrictEqual(
				["title", "subtitle"].map((id) => [
					layerOf(made, id)?.styles["font-size"],
					layerOf(made, id)?.textStyle,
				]),
				[
					["32px", "heading"],
					["32px", "heading"],
				],
			)
			assert.strictEqual(made.designs.edit("f", 0, [], ada(24)).textStyles[0]?.fontSize, "32px")
		})

		it("lets go of a text that's given other type, and of every text when the style goes", () => {
			const made = board()
			made.designs.change(
				"f",
				[
					frame,
					title,
					second,
					setStyle("s1", HEADING),
					use("u1", "title", "heading"),
					use("u2", "subtitle", "heading"),
				],
				ada(20),
				"k1",
			)
			// the same size by hand keeps it; another lets it go
			made.designs.change("f", [style("o9", "font-size", "32px")], ada(21), "k-same")
			made.designs.change(
				"f",
				[{ id: "o10", _tag: "SetStyle", layer: "title", prop: "font-size", value: "18px" }],
				ada(22),
				"k-other",
			)
			assert.strictEqual(layerOf(made, "title")?.textStyle, null)
			made.designs.change("f", [setStyle("s2", null)], ada(23), "k-gone")
			assert.deepStrictEqual(
				[layerOf(made, "subtitle")?.textStyle, layerOf(made, "subtitle")?.styles["font-size"]],
				[null, "32px"],
			)
			assert.deepStrictEqual(made.designs.edit("f", 0, [], ada(24)).textStyles, [])
		})

		it("is only for a text, of a style that's there, with type the canvas takes", () => {
			const made = board()
			made.designs.change("f", [frame, title, setStyle("s1", HEADING)], ada(20), "k1")
			assert.strictEqual(
				refusedAs(() => made.designs.change("f", [use("u1", "card", "heading")], ada(21), "k2")),
				"BadInput",
			)
			assert.strictEqual(
				refusedAs(() => made.designs.change("f", [use("u2", "title", "nope")], ada(22), "k3")),
				"BadInput",
			)
			assert.strictEqual(
				refusedAs(() =>
					made.designs.change(
						"f",
						[setStyle("s2", { ...HEADING, fontSize: "url(x)" })],
						ada(23),
						"k4",
					),
				),
				"BadInput",
			)
		})

		it("writes its name into the page's HTML with its type, and a paste of it uses the style again", () => {
			const made = board()
			made.designs.change(
				"f",
				[frame, title, setStyle("s1", HEADING), use("u1", "title", "heading")],
				ada(20),
				"k1",
			)
			const [page] = made.designs.html("f")
			assert.include(page?.html ?? "", 'data-text-style="heading"')
			assert.include(
				page?.html ?? "",
				'[data-text-style="heading"] { font-family: Inter, sans-serif;',
			)
			const [added] = made.designs.paste(
				"f",
				{ parent: "card" },
				`<p data-text-style="heading" style="font-family: Inter, sans-serif; font-size: 32px; font-weight: 700; line-height: 1.2; letter-spacing: -0.01em">Again</p>`,
				ada(21),
				"k2",
			).layers
			assert.strictEqual(layerOf(made, added ?? "")?.textStyle, "heading")
		})

		it("rewrites no more texts in one call than one call may draw", () => {
			const made = board()
			const texts = Array.from({ length: CANVAS_OPS }, (_, index): ReadonlyArray<Op> => [
				{ ...title, id: `add${index}`, layer: `t${index}`, place: `a${index}` },
				use(`use${index}`, `t${index}`, "heading"),
			]).flat()
			made.designs.change("f", [frame, setStyle("s1", HEADING), ...texts], ada(20), "k1")
			made.designs.change(
				"f",
				[{ ...title, id: "one-more", layer: "extra", place: "z" }],
				ada(21),
				"k2",
			)
			assert.strictEqual(
				refusedAs(() =>
					made.designs.change("f", [use("u-extra", "extra", "heading")], ada(22), "k3"),
				),
				"BadInput",
			)
			// the style still changes, with all it already has
			made.designs.change("f", [setStyle("s2", { ...HEADING, fontSize: "40px" })], ada(23), "k4")
			assert.strictEqual(layerOf(made, "t0")?.styles["font-size"], "40px")
		})

		it("goes with its design: removing the file clears its pages, layers, tokens, fonts and text styles", () => {
			const sql = memory()
			const made = makeBoard(sql)
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.docs.create({ id: "f", kind: "design", title: "Home screen" }, ada(10), "create")
			made.designs.change(
				"f",
				[
					frame,
					title,
					setStyle("s1", HEADING),
					{ id: "t1", _tag: "SetToken", token: "brand", value: "#3355ff" },
				],
				ada(20),
				"k1",
			)
			sql.run("DELETE FROM docs WHERE id = 'f'")
			const left = [
				"design_pages",
				"design_layers",
				"design_tokens",
				"design_fonts",
				"design_text_styles",
			].map(
				(table) =>
					rows(sql, Schema.Struct({ n: Schema.Int }), `SELECT COUNT(*) AS n FROM ${table}`)[0]?.n,
			)
			assert.deepStrictEqual(left, [0, 0, 0, 0, 0])
		})
	})

	describe("prototype links", () => {
		const second: Op = { ...frame, id: "o-next", layer: "next", place: "j" }

		it("links a layer to another frame on a page, and takes the link off, undone as any edit", () => {
			const sql = memory()
			const made = makeBoard(sql)
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.docs.create({ id: "f", kind: "design", title: "Home screen" }, ada(10), "create")
			made.designs.change("f", [frame, title, second], ada(20), "k1")
			// by a bot, so it is a line of its own
			made.designs.change(
				"f",
				[link("l1", "title", "next")],
				actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 21),
				"k2",
			)
			assert.strictEqual(layerOf(made, "title")?.link, "next")
			const seq = rows(
				sql,
				Schema.Struct({ seq: Schema.Int }),
				"SELECT seq FROM changes WHERE record = 'f' AND field = 'canvas' ORDER BY seq DESC LIMIT 1",
			)[0]?.seq
			made.undo(seq ?? 0, ada(22), "k-undo")
			assert.strictEqual(layerOf(made, "title")?.link, null)
			made.designs.change("f", [link("l2", "card", "next")], ada(23), "k3")
			made.designs.change("f", [link("l3", "card", "")], ada(24), "k4")
			assert.strictEqual(layerOf(made, "card")?.link, null)
		})

		it("goes only to another frame straight on a page that is there", () => {
			const made = board()
			made.designs.change("f", [frame, title, second], ada(20), "k1")
			for (const [key, target] of [
				["k-none", "nope"],
				["k-self", "card"],
				["k-text", "title"],
			] as const) {
				assert.strictEqual(
					refusedAs(() => made.designs.change("f", [link(key, "card", target)], ada(21), key)),
					"BadInput",
				)
			}
			made.designs.change(
				"f",
				[{ id: "gone", _tag: "SetLayer", layer: "next", slot: "deleted", value: "1" }],
				ada(22),
				"k-gone",
			)
			assert.strictEqual(
				refusedAs(() => made.designs.change("f", [link("l9", "card", "next")], ada(23), "k5")),
				"BadInput",
			)
		})

		it("is written into the page's HTML while its frame is there, and a paste of it links again", () => {
			const made = board()
			made.designs.change("f", [frame, title, second, link("l1", "title", "next")], ada(20), "k1")
			const html = () =>
				made.designs
					.html("f")
					.map((page) => page.html)
					.join("\n")
			assert.include(html(), 'data-link="next"')
			const [added] = made.designs.paste(
				"f",
				{ parent: "card" },
				'<p data-link="next">Go on</p><p data-link="nope">Nowhere</p>',
				ada(21),
				"k2",
			).layers
			assert.strictEqual(layerOf(made, added ?? "")?.link, "next")
			// a link to a frame that went stays, and is not written while the frame is gone
			made.designs.change(
				"f",
				[{ id: "gone", _tag: "SetLayer", layer: "next", slot: "deleted", value: "1" }],
				ada(22),
				"k3",
			)
			assert.notInclude(html(), "data-link")
			assert.strictEqual(layerOf(made, "title")?.link, "next")
		})
	})

	// A version is the canvas whole in one row, and the storage refuses a row past its limit.
	it("refuses what would make a design bigger than one file can be, and still takes the rest", () => {
		const made = board()
		made.designs.edit(
			"f",
			0,
			[
				{
					id: "o0",
					_tag: "AddLayer",
					layer: "screen",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "i",
					name: "Screen",
				},
			],
			ada(20),
		)
		// five texts of 190,000 letters: under the most a version holds
		const words = "a".repeat(190_000)
		for (const n of [1, 2, 3, 4, 5]) {
			assert.deepStrictEqual(made.designs.edit("f", 0, [bigText(n, words)], ada(20 + n)).outcomes, [
				"applied",
			])
		}
		// a sixth would pass it: refused whole, with words, and nothing of it kept
		assert.strictEqual(
			refusedAs(() => made.designs.edit("f", 0, [bigText(6, words)], ada(30))),
			"BadInput",
		)
		assert.strictEqual(made.designs.edit("f", 0, [], ada(31)).layers.length, 6)
		// the file is still worked in: a rename, a delete, a small layer
		assert.deepStrictEqual(
			made.designs.edit(
				"f",
				0,
				[
					{ id: "r1", _tag: "SetLayer", layer: "t1", slot: "name", value: "Intro" },
					{ id: "r2", _tag: "SetLayer", layer: "t2", slot: "deleted", value: "1" },
					bigText(7, "Short"),
				],
				ada(32),
			).outcomes,
			["applied", "applied", "applied"],
		)
	})

	it("counts a version's bytes, not its letters", () => {
		assert.strictEqual(versionBytes("abc"), 3)
		// past a third of the most, the text is measured as the row would hold it
		const wide = "\u00e9".repeat(400_000)
		assert.strictEqual(versionBytes(wide), 800_000)
		assert.isBelow(versionBytes(wide), VERSION_BYTES)
	})
})

describe("an instance edited through the door twice", () => {
	// a component with a red label, and an instance of it that made the label green
	const made = board()
	made.designs.edit(
		"f",
		0,
		[
			{
				id: "o1",
				_tag: "AddLayer",
				layer: "card",
				kind: "frame",
				home: { page: FIRST_PAGE },
				place: "i",
				name: "Card",
			},
			{
				id: "o2",
				_tag: "AddLayer",
				layer: "label",
				kind: "text",
				home: { parent: "card" },
				place: "i",
				content: "Send",
			},
			{
				id: "o3",
				_tag: "AddLayer",
				layer: "use",
				kind: "frame",
				home: { page: FIRST_PAGE },
				place: "u",
				name: "Use",
				styles: { "background-color": "white" },
			},
			{ id: "o4", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
			{ id: "o5", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
			{
				id: "o6",
				_tag: "SetPartStyle",
				layer: "use",
				part: "label",
				prop: "color",
				value: "green",
			},
		],
		ada(20),
	)

	it("resets the same part twice: the second reset is not a nothing", () => {
		const partHeld = () => made.designs.canvas("f").layers.get("use")?.parts.get("label")
		const first = resetInstance(made.designs.canvas("f"), "use", "door1-")
		made.designs.change("f", first, ada(30), "k-r1")
		assert.strictEqual(partHeld()?.styles?.get("color"), undefined)
		// the part is changed again, then reset again with a fresh stem
		made.designs.change(
			"f",
			[
				{
					_tag: "SetPartStyle",
					id: "door2-set",
					layer: "use",
					part: "label",
					prop: "color",
					value: "green",
				},
			],
			ada(40),
			"k-s1",
		)
		assert.strictEqual(partHeld()?.styles?.get("color"), "green")
		// with a fresh stem the second reset applies whole, where a fixed one would be a nothing
		const second = resetInstance(made.designs.canvas("f"), "use", "door2-")
		assert.notStrictEqual(second.length, 0)
		made.designs.change("f", second, ada(50), "k-r2")
		assert.strictEqual(partHeld(), undefined)
	})

	it("detaches after an undo, and the second detach is whole", () => {
		const before = made.designs.canvas("f")
		made.designs.change(
			"f",
			[
				{
					_tag: "SetPartStyle",
					id: "door3-set",
					layer: "use",
					part: "label",
					prop: "color",
					value: "green",
				},
			],
			ada(60),
			"k-s2",
		)
		const detach = detached(before, "use", "door3-")
		const detachOut = made.designs.edit("f", 0, detach, ada(70), "k-d1")
		const plain = made.designs.canvas("f").layers.get("use")
		assert.strictEqual(plain?.master, null)
		// undo puts the instance back; a second detach with a fresh stem detaches whole
		const undone = made.undo(detachOut.seq, ada(80), "k-u1")
		assert.notStrictEqual(undone, undefined)
		const again = detached(made.designs.canvas("f"), "use", "door4-")
		made.designs.change("f", again, ada(90), "k-d2")
		const after = made.designs.canvas("f").layers.get("use")
		assert.strictEqual(after?.master, null)
		assert.strictEqual(made.designs.canvas("f").layers.get("door4-0")?.content ?? "", "Send")
	})
})

it("pastes an instance whose HTML gives props and draws into a slot", () => {
	const made = board()
	made.docs.create({ id: "f", kind: "design", title: "Home" }, ada(11), "create")
	made.designs.edit(
		"f",
		0,
		[
			{
				id: "o1",
				_tag: "AddLayer",
				layer: "card",
				kind: "frame",
				home: { page: FIRST_PAGE },
				place: "i",
				name: "Card",
			},
			{
				id: "o2",
				_tag: "AddLayer",
				layer: "well",
				kind: "frame",
				home: { parent: "card" },
				place: "a",
				name: "Body",
			},
			{
				id: "o3",
				_tag: "SetLayer",
				layer: "card",
				slot: "props",
				value: JSON.stringify([
					{ _tag: "Text", id: "prop-heading", name: "Heading", layer: "well" },
				]),
			},
			{ id: "o4", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
			{ id: "o5", _tag: "SetLayer", layer: "well", slot: "opening", value: "1" },
		],
		ada(20),
	)
	const html =
		'<div data-component="" data-layer="card" data-name="Card">' +
		'<div data-layer="well" data-kind="frame" data-name="Body"></div></div>'
	made.designs.paste("f", { page: FIRST_PAGE }, html, ada(21), "k-defs")
	const drawnProps = made.designs
		.edit("f", 0, [], ada(22))
		.layers.find((each) => each.id === "card")
	assert.deepStrictEqual(
		(drawnProps?.props ?? []).map((each) => each.id),
		["prop-heading"],
	)
	const use =
		`<div data-instance-of="card" data-layer="use" data-name="Use" data-props='{"Heading":"Hello"}'>` +
		`<div data-slot="Body"><p data-kind="text" data-name="Words">In the slot</p></div></div>`
	const pasted = made.designs.paste("f", { page: FIRST_PAGE }, use, ada(23), "k-use")
	const useId = pasted.layers[0]
	const after = made.designs.edit("f", 0, [], ada(24))
	const instance = after.layers.find((each) => each.id === useId)
	assert.strictEqual(instance?.master, "card")
	const held = instance?.given?.["prop-heading"] ?? null
	assert.strictEqual(held, "Hello")
	// what was drawn into the slot is kept in the design at the drawn path
	const slotted = after.layers.find((each) => each.parent === `${useId}~well`)
	assert.isDefined(slotted)
})

it("pastes a copied instance with what it changed and was given, and its words in one place", () => {
	const made = board()
	made.docs.create({ id: "f", kind: "design", title: "Home" }, ada(11), "create")
	made.designs.edit(
		"f",
		0,
		[
			{
				id: "o1",
				_tag: "AddLayer",
				layer: "card",
				kind: "frame",
				home: { page: FIRST_PAGE },
				place: "i",
				name: "Card",
			},
			{
				id: "o2",
				_tag: "AddLayer",
				layer: "title",
				kind: "text",
				home: { parent: "card" },
				place: "a",
				name: "Title",
				content: "Hello",
			},
			{
				id: "o3",
				_tag: "AddLayer",
				layer: "sub",
				kind: "text",
				home: { parent: "card" },
				place: "b",
				name: "Sub",
				content: "There",
			},
			{
				id: "o4",
				_tag: "SetLayer",
				layer: "card",
				slot: "props",
				value: JSON.stringify([{ _tag: "Text", id: "heading", name: "Heading", layer: "title" }]),
			},
			{ id: "o5", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
			{
				id: "o6",
				_tag: "AddLayer",
				layer: "use",
				kind: "frame",
				home: { page: FIRST_PAGE },
				place: "j",
				name: "Use",
			},
			{ id: "o7", _tag: "SetLayer", layer: "use", slot: "master", value: "card" },
			{ id: "o8", _tag: "SetPartStyle", layer: "use", part: "title", prop: "color", value: "red" },
			{ id: "o9", _tag: "SetPartLayer", layer: "use", part: "title", slot: "content", value: "Hi" },
			{ id: "o10", _tag: "SetPartLayer", layer: "use", part: "sub", slot: "hidden", value: "1" },
			{ id: "o11", _tag: "SetGiven", layer: "use", part: "", prop: "heading", value: "Mine" },
		],
		ada(20),
	)
	const html = made.designs.html("f")[0]?.html ?? ""
	const copied = /<div data-layer="use"[^>]*>[\s\S]*?<\/div>\s*<\/div>/u.exec(html)?.[0] ?? ""
	// what it changed and what it was given are written on the instance itself
	assert.match(copied, / data-overrides="[^"]*title/u)
	assert.match(copied, / data-props="[^"]*heading[^"]*Mine/u)
	const pasted = made.designs.paste("f", { page: FIRST_PAGE }, copied, ada(21), "k-once")
	const again = made.designs
		.edit("f", 0, [], ada(22))
		.layers.find((each) => each.id === pasted.layers[0])
	assert.strictEqual(again?.master, "card")
	assert.strictEqual(again?.given?.["heading"] ?? null, "Mine")
	assert.strictEqual(again?.parts?.["title"]?.styles?.["color"] ?? null, "red")
	assert.strictEqual(again?.parts?.["title"]?.content ?? null, "Hi")
	assert.strictEqual(again?.parts?.["sub"]?.hidden, true)
	// its words are held for the text in one place: the part, not the old content
	assert.strictEqual(again?.content, "")
})

it("refuses an edit that would draw more layers than any draw makes, and keeps none of it", () => {
	const made = board()
	// a chain of components, each holding two instances of the one before: what the last draws
	// is still small, so the file takes it
	const chain = (most: number): ReadonlyArray<Op> => {
		const ops: Array<Op> = [
			{ id: "p0", _tag: "AddPage", page: "page-1", name: "Page 1", place: "5" },
		]
		for (const n of [1, 2, 3, 4, 5, 6, 7]) {
			const at = `c${n}`
			ops.push(
				{
					id: `a${n}`,
					_tag: "AddLayer",
					layer: at,
					kind: "frame",
					home: { page: "page-1" },
					place: String(n),
				},
				{
					id: `t${n}`,
					_tag: "AddLayer",
					layer: `${at}-t`,
					kind: "text",
					home: { parent: at },
					place: "5",
					content: "X",
				},
				{ id: `k${n}`, _tag: "SetLayer", layer: at, slot: "component", value: "1" },
			)
			if (n > 1) {
				for (const k of [1, 2]) {
					ops.push(
						{
							id: `i${n}${k}`,
							_tag: "AddLayer",
							layer: `${at}-i${k}`,
							kind: "frame",
							home: { parent: at },
							place: "5",
						},
						{
							id: `m${n}${k}`,
							_tag: "SetLayer",
							layer: `${at}-i${k}`,
							slot: "master",
							value: `c${n - 1}`,
						},
					)
				}
			}
		}
		return ops.slice(0, most)
	}
	made.designs.edit("f", 0, chain(999), ada(20))
	made.designs.edit(
		"f",
		0,
		[
			{
				id: "a8",
				_tag: "AddLayer",
				layer: "c8",
				kind: "frame",
				home: { page: "page-1" },
				place: "8",
			},
		],
		ada(21),
	)
	// enough instances of the chain that drawing the last draws past the most
	const brood: Array<Op> = []
	for (const k of [1, 2, 3, 4, 5, 6, 7, 8]) {
		for (const j of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
			brood.push(
				{
					id: `b${k}${j}`,
					_tag: "AddLayer",
					layer: `c8-i${k}-${j}`,
					kind: "frame",
					home: { parent: "c8" },
					place: "5",
				},
				{
					id: `n${k}${j}`,
					_tag: "SetLayer",
					layer: `c8-i${k}-${j}`,
					slot: "master",
					value: "c7",
				},
			)
		}
	}
	// one instance of that on the page, in the same edit, and the drawing of it all goes past
	// what any draw makes
	brood.push(
		{
			id: "au",
			_tag: "AddLayer",
			layer: "use",
			kind: "frame",
			home: { page: "page-1" },
			place: "9",
		},
		{ id: "mu", _tag: "SetLayer", layer: "use", slot: "master", value: "c8" },
	)
	assert.strictEqual(
		refusedAs(() => made.designs.edit("f", 0, brood, ada(22))),
		"BadInput",
	)
	// none of the refused edit was kept, and the file still takes an edit
	assert.isFalse(made.designs.edit("f", 0, [], ada(24)).layers.some((each) => each.id === "use"))
	assert.deepStrictEqual(
		made.designs.edit(
			"f",
			0,
			[{ id: "ok", _tag: "SetLayer", layer: "c8", slot: "name", value: "Big" }],
			ada(25),
		).outcomes,
		["applied"],
	)
})

it("keeps a dark color through partial writes, undo and reload, and restores a default-only version", () => {
	const made = board()
	const set = { _tag: "SetToken", token: "color-brand", value: "#123456" } as const
	let at = 20
	const edit = (...ops: Array<Op>) => made.designs.edit("f", 0, ops, ada(at++)).outcomes
	const read = () => made.designs.canvas("f").tokens.get("color-brand")
	assert.deepStrictEqual(edit(frame, { ...set, id: "base" }), ["applied", "applied"])
	const first = made.designs.history("f")[0]
	assert.deepStrictEqual(
		edit(
			{ ...set, id: "dark", dark: "#abcdef" },
			{ _tag: "SetStyle", id: "mode", layer: "card", prop: "color-scheme", value: "dark" },
		),
		["applied", "applied"],
	)
	assert.deepStrictEqual(edit({ ...set, id: "words", description: "Accent" }), ["applied"])
	assert.strictEqual(read()?.dark, "#abcdef")
	const copy = makeBoard(memory())
	copy.restore(made.backup())
	assert.strictEqual(copy.designs.canvas("f").tokens.get("color-brand")?.dark, "#abcdef")
	edit({ ...set, id: "clear", dark: null })
	assert.isUndefined(read()?.dark)
	made.undo(
		made
			.history("doc", "f")
			.filter((line) => line.field === "canvas")
			.at(-1)?.seq ?? 0,
		ada(30),
		"undo-dark",
	)
	assert.strictEqual(read()?.dark, "#abcdef")
	made.designs.restore("f", first?.mark ?? 0, ada(40), "back-dark")
	assert.isUndefined(read()?.dark)
	assert.strictEqual(read()?.value, set.value)
	assert.isFalse(made.designs.canvas("f").layers.get("card")?.styles.has("color-scheme"))
})

it("keeps a token's values by mode through reload, versions, undo and a deletion of the token", () => {
	const made = board()
	const set = { _tag: "SetToken", token: "spacing-gap", value: "16px" } as const
	let at = 20
	const edit = (...ops: Array<Op>) => made.designs.edit("f", 0, ops, ada(at++)).outcomes
	const read = (from = made) => from.designs.canvas("f").tokens.get("spacing-gap")
	edit(frame, { ...set, id: "base" })
	const first = made.designs.history("f")[0]
	assert.deepStrictEqual(edit({ ...set, id: "one", modes: { compact: "8px" } }), ["applied"])
	assert.deepStrictEqual(edit({ ...set, id: "two", modes: { roomy: "24px" }, dark: "12px" }), [
		"applied",
	])
	const modes = { compact: "8px", roomy: "24px" }
	assert.deepStrictEqual(read()?.modes, modes)
	const told = made.designs.edit("f", 0, [], ada(30)).tokens.find((each) => each.name === set.token)
	assert.deepStrictEqual([told?.dark, told?.modes], ["12px", modes])
	const copy = makeBoard(memory())
	copy.restore(made.backup())
	assert.deepStrictEqual(read(copy)?.modes, modes)
	made.designs.restore("f", first?.mark ?? 0, ada(40), "back")
	assert.isUndefined(read()?.modes)
	made.undo(
		made
			.history("doc", "f")
			.filter((line) => line.field === "canvas")
			.at(-1)?.seq ?? 0,
		ada(41),
		"undo-back",
	)
	assert.deepStrictEqual(read()?.modes, modes)
	assert.deepStrictEqual(edit({ ...set, id: "gone", value: null }), ["applied"])
	assert.deepStrictEqual(edit({ ...set, id: "again" }), ["applied"])
	assert.isUndefined(read()?.modes)
})

it("rejects overrides of another kind and cycles through a default alias", () => {
	const made = board()
	const edit = (...ops: Array<Op>) => made.designs.edit("f", 0, ops, ada(20)).outcomes
	const token = { _tag: "SetToken", token: "color-a", value: "#123456" } as const
	assert.deepStrictEqual(
		edit(
			{ ...token, id: "r", token: "radius-sm", value: "2px", dark: "#222222" },
			{ ...token, id: "a", dark: "10px" },
			{ ...token, id: "b", token: "color-b", value: "var(--color-a)" },
			{ ...token, id: "cycle", dark: "var(--color-b)" },
		),
		["BadStyle", "BadStyle", "applied", "BadStyle"],
	)
})

it("keeps layer exports through replay, undo, restore and backup", () => {
	const made = board()
	made.designs.edit("f", 0, [frame], ada(20))
	const value = JSON.stringify([
		{ as: "png", size: { _tag: "Times", by: 2 }, suffix: "" },
		{ as: "jpg", size: { _tag: "Width", px: 160 }, suffix: "-small" },
	])
	const save: Op = { _tag: "SetLayer", id: "save", layer: "card", slot: "exportSettings", value }
	made.designs.edit("f", 0, [save], ada(21))
	made.designs.edit("f", 0, [save], ada(22))
	const [kept] = made.designs.history("f")
	assert.strictEqual(layerOf(made, "card")?.exportSettings, value)
	const copy = makeBoard(memory())
	copy.restore(made.backup())
	assert.strictEqual(layerOf(copy, "card")?.exportSettings, value)
	const undone = made.undoLast(ada(23), 0, "back-settings")
	assert.isNull(layerOf(made, "card")?.exportSettings)
	made.undo(undone.line ?? 0, ada(24), "redo-settings")
	assert.strictEqual(layerOf(made, "card")?.exportSettings, value)
	made.designs.edit("f", 0, [{ ...save, id: "clear", value: "" }], ada(25))
	assert.isNull(layerOf(made, "card")?.exportSettings)
	made.designs.restore("f", kept?.mark ?? 0, ada(26), "restore-settings")
	assert.strictEqual(layerOf(made, "card")?.exportSettings, value)
})

describe("undoing edits to a design theme", () => {
	const gap = (id: string, value = "16px") => token(id, "spacing-gap", value)
	const setup = () => {
		const made = board()
		const bob = "bob@example.com"
		let at = 20
		made.people.invite(bob, ada(2))
		made.people.join(bob, "Bob", person(bob, 3))
		const edit = (ops: ReadonlyArray<Op>, who = ADA) => {
			assert.deepStrictEqual(
				made.designs.edit("f", 0, ops, person(who, at++)).outcomes,
				ops.map(() => "applied"),
			)
			return (
				made
					.history("doc", "f")
					.filter((line) => line.field === "canvas")
					.at(-1)?.seq ?? 0
			)
		}
		const undo = (seq: number) => made.undo(seq, ada(at++), `undo-${seq}`)
		const read = () => made.designs.read("f", 0).tokens.find((each) => each.name === "spacing-gap")
		return { made, bob, edit, undo, read }
	}

	it("leaves a later description on undo and redo of a mode", () => {
		const { edit, undo, read, bob } = setup()
		edit([{ ...gap("base"), description: "Gap", modes: { compact: "8px" } }])
		const mine = edit([{ ...gap("mine"), modes: { compact: "4px" } }])
		edit([{ ...gap("theirs"), description: "Between cards" }], bob)
		const back = undo(mine)
		assert.deepStrictEqual(
			[read()?.description, read()?.modes],
			["Between cards", { compact: "8px" }],
		)
		undo(back.line ?? 0)
		assert.deepStrictEqual(
			[read()?.description, read()?.modes],
			["Between cards", { compact: "4px" }],
		)
	})

	it("keeps later changes to a default and another mode, and leaves the competing field alone", () => {
		const { edit, undo, read, bob } = setup()
		edit([gap("base")])
		const mine = edit([
			{ ...gap("mine"), description: "Gap", dark: "14px", modes: { compact: "4px" } },
		])
		edit([{ ...gap("theirs", "24px"), dark: "20px", modes: { wide: "28px" } }], bob)
		assert.strictEqual(undo(mine).left, 1)
		assert.deepStrictEqual(
			[read()?.value, read()?.description, read()?.dark, read()?.modes],
			["24px", undefined, "20px", { wide: "28px" }],
		)
	})

	it("leaves a token someone described after its creation", () => {
		const { edit, undo, read, bob } = setup()
		const mine = edit([gap("mine")])
		edit([{ ...gap("theirs"), description: "Between cards" }], bob)
		assert.strictEqual(
			refusedAs(() => undo(mine)),
			"Changed",
		)
		assert.strictEqual(read()?.description, "Between cards")
	})

	const moving = (to: string | null, extraModes = 10) => {
		const { made, edit, undo, bob, read } = setup()
		const extra = Object.fromEntries(
			Array.from({ length: extraModes }, (_, i) => [`m-${i}`, "9px"]),
		)
		edit([
			frame,
			style("compact", "mode", "compact"),
			{ ...gap("base"), modes: { ...extra, compact: "8px" } },
			{ ...token("edge", "spacing-edge", "24px"), modes: { compact: "12px" } },
		])
		const move = modeRenamed(made.designs.canvas("f"), "compact", to)
		if (typeof move === "string") {
			throw new Error(move)
		}
		const seq = edit([{ id: "mode", ...move }])
		const state = () => {
			const shown = made.designs.read("f", 0)
			return [
				shown.layers.find((each) => each.id === "card")?.styles["mode"],
				read()?.modes,
				shown.tokens.find((each) => each.name === "spacing-edge")?.modes,
			]
		}
		return { edit, undo, seq, state, read, bob, extra }
	}

	for (const to of ["dense", null]) {
		it(`undoes and redoes a mode ${to === null ? "removal" : "rename"} at capacity over a later description and default`, () => {
			const { edit, undo, seq, state, read, bob, extra } = moving(to)
			const moved = state()
			edit([{ ...gap("theirs", "18px"), description: "Between cards" }], bob)
			const back = undo(seq)
			assert.deepStrictEqual(state(), [
				"compact",
				{ ...extra, compact: "8px" },
				{ compact: "12px" },
			])
			assert.deepStrictEqual([read()?.value, read()?.description], ["18px", "Between cards"])
			edit([{ ...gap("later", "18px"), description: "Between rows" }], bob)
			undo(back.line ?? 0)
			assert.deepStrictEqual(state(), moved)
			assert.deepStrictEqual([read()?.value, read()?.description], ["18px", "Between rows"])
		})
	}

	it("keeps a removed mode off its frame if someone used its last slot", () => {
		const { edit, undo, seq, state, bob } = moving(null)
		edit([{ ...gap("more"), modes: { full: "48px" } }], bob)
		const later = state()
		assert.strictEqual(
			refusedAs(() => undo(seq)),
			"Changed",
		)
		assert.deepStrictEqual(state(), later)
	})

	it("does not split a rename when someone else switched the frame to another mode", () => {
		const { edit, undo, seq, state, bob } = moving("dense", 0)
		edit([style("switch", "mode", "dark")], bob)
		const later = state()
		assert.strictEqual(
			refusedAs(() => undo(seq)),
			"Changed",
		)
		assert.deepStrictEqual(state(), later)
	})
})
