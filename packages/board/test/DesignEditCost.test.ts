import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { Op } from "../src/Canvas.ts"
import { FIRST_PAGE } from "../src/Designs.ts"
import type { Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What one edit costs the board, counted in rows and not in time: a design of thousands of layers
// is read whole once for each edit, and only what the edit changed is written.

const ADA = "ada@example.com"
const LAYERS = 300

const counted = () => {
	const given = memory()
	const count = { read: 0, written: 0, versions: 0 }
	const sql: Sql = {
		...given,
		all: (query, ...binds) => {
			const found = given.all(query, ...binds)
			if (query.includes("FROM design_layers WHERE file = ? AND seq > ?")) {
				count.read += found.length
			}
			if (query.includes("SELECT canvas FROM design_versions")) {
				count.versions += found.length
			}
			return found
		},
		run: (query, ...binds) => {
			if (/^\s*(?:INSERT INTO|UPDATE) design_layers\b/u.test(query)) {
				count.written += 1
			}
			given.run(query, ...binds)
		},
	}
	return { sql, count }
}

describe("what an edit of a design costs", () => {
	it("reads the design once and writes only the layers changed", () => {
		const { sql, count } = counted()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.docs.create({ id: "f", kind: "design", title: "Large" }, person(ADA, 2), "create")
		const frames = Array.from({ length: LAYERS }, (_, at): Op => ({
			id: `a${at}`,
			_tag: "AddLayer",
			layer: `l${at}`,
			kind: "frame",
			home: { page: FIRST_PAGE },
			place: `i${String(at).padStart(3, "0")}`,
			name: `Frame ${at}`,
			styles: {},
		}))
		const { seq } = board.designs.edit("f", 0, frames, person(ADA, 3))
		Object.assign(count, { read: 0, written: 0, versions: 0 })

		const told = board.designs.edit(
			"f",
			seq,
			[
				{ id: "s1", _tag: "SetStyle", layer: "l7", prop: "opacity", value: "0.5" },
				{ id: "s2", _tag: "SetStyle", layer: "l8", prop: "opacity", value: "0.5" },
			],
			person(ADA, 4),
		)

		assert.deepStrictEqual(told.outcomes, ["applied", "applied"])
		assert.deepStrictEqual(told.layers.map(({ id }) => id).toSorted(), ["l7", "l8"])
		// the design whole, and the two layers told of
		assert.deepStrictEqual(count, { read: LAYERS + 2, written: 2, versions: 0 })
		assert.strictEqual(board.designs.canvas("f").layers.get("l7")?.styles.get("opacity"), "0.5")
	})
})
