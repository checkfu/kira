import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import type { Op } from "../src/Canvas.ts"
import { makeBoard } from "../src/Board.ts"
import { FIRST_PAGE, LayerTold } from "../src/Designs.ts"
import { guidesIn, guidesKept, guidesText } from "../src/LayerGuides.ts"
import type { Guide } from "../src/LayerGuides.ts"
import { isRefused } from "../src/Refused.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Layout guides on a frame: kept in the design, one step each, and never in what it draws.

const ADA = "ada@example.com"
const ada = (at = 1000): Actor => person(ADA, at)

const columns: Guide = { id: "g1", pattern: "columns", count: 12, gutter: 24, margin: 40, size: 8 }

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
}

const guide = (id: string, layer: string, value: string): Op => ({
	id,
	_tag: "SetLayer",
	layer,
	slot: "guides",
	value,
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

describe("a frame's layout guides", () => {
	const board = () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.docs.create({ id: "f", kind: "design", title: "Home screen" }, ada(10), "create")
		made.designs.change("f", [frame, title], ada(20), "k1")
		return { made, sql }
	}
	const layerOf = (made: ReturnType<typeof board>["made"], id: string) =>
		made.designs.edit("f", 0, [], ada(9999)).layers.find((layer) => layer.id === id)

	it("are kept on the frame, and one undo takes them off", () => {
		const { made, sql } = board()
		made.designs.change("f", [guide("g", "card", JSON.stringify([columns]))], ada(21), "k2")
		assert.deepStrictEqual(guidesIn(layerOf(made, "card")?.guides ?? null), [columns])
		const seq = rows(
			sql,
			Schema.Struct({ seq: Schema.Int }),
			"SELECT seq FROM changes WHERE record = 'f' AND field = 'canvas' ORDER BY seq DESC LIMIT 1",
		)[0]?.seq
		made.undo(seq ?? 0, ada(22), "k-undo")
		assert.strictEqual(layerOf(made, "card")?.guides ?? null, null)
	})

	it("go when an empty list is set, and a version shown again has the guides it had", () => {
		const { made } = board()
		made.designs.change("f", [guide("g", "card", JSON.stringify([columns]))], ada(21), "k2")
		made.designs.change("f", [guide("h", "card", "")], ada(22), "k3")
		assert.strictEqual(layerOf(made, "card")?.guides ?? null, null)
		const [, withGuides] = made.designs.history("f")
		made.designs.restore("f", withGuides?.mark ?? 0, ada(30), "back")
		assert.deepStrictEqual(guidesIn(layerOf(made, "card")?.guides ?? null), [columns])
	})

	it("are refused on what is not a frame, and when they are not guides", () => {
		const { made } = board()
		const set = (key: string, layer: string, value: string) =>
			refusedAs(() => made.designs.change("f", [guide(key, layer, value)], ada(21), key))
		assert.strictEqual(set("a", "title", JSON.stringify([columns])), "BadInput")
		assert.strictEqual(set("b", "card", "not json"), "BadInput")
		assert.strictEqual(set("c", "card", JSON.stringify([{ ...columns, count: 0 }])), "BadInput")
		assert.strictEqual(set("d", "card", JSON.stringify([columns, columns])), "BadInput")
		assert.strictEqual(layerOf(made, "card")?.guides ?? null, null)
	})

	it("are never written into the page's HTML", () => {
		const { made } = board()
		made.designs.change("f", [guide("g", "card", JSON.stringify([columns]))], ada(21), "k2")
		const html = made.designs
			.html("f")
			.map((page) => page.html)
			.join("\n")
		assert.include(html, "Hello")
		assert.notInclude(html, "guides")
		assert.notInclude(html, "columns")
	})

	it("are read from an answer that came before them", () => {
		const { guides } = LayerTold.fields
		const read = Schema.decodeUnknownSync(Schema.Struct({ guides }))
		assert.deepStrictEqual(read({}), {})
		assert.deepStrictEqual(read({ guides: null }), { guides: null })
	})
})

describe("the text guides are kept in", () => {
	it("is none for none, and a list for a list", () => {
		assert.strictEqual(guidesText([]), null)
		assert.deepStrictEqual(guidesIn(guidesText([columns])), [columns])
		assert.deepStrictEqual(guidesIn(null), [])
		assert.deepStrictEqual(guidesIn("[{"), [])
	})

	it("holds at most so many guides, each once", () => {
		const many = Array.from({ length: 7 }, (_, at) => ({ ...columns, id: `g${at}` }))
		assert.isFalse(guidesKept(JSON.stringify(many)))
		assert.isTrue(guidesKept(JSON.stringify(many.slice(0, 6))))
		assert.isFalse(guidesKept(JSON.stringify([columns, columns])))
		assert.isTrue(guidesKept("[]"))
	})
})
