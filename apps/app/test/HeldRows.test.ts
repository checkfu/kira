import type { RowPage } from "@kira/board/Api"
import type { DataRow, RowsMoved } from "@kira/board/DataTables"
import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Option } from "effect"
import { assert, describe, it } from "vitest"
import { heldRows } from "../src/kira/HeldRows.ts"
import { BEA, world } from "./world.ts"

type Page = typeof RowPage.Type
const bea = (at: number) => person(BEA, at)

/** A table of 7 rows on a board in memory, read 3 at a time through what keeps its pages. */
const reading = (how: { readonly knows?: boolean; readonly marks?: boolean } = {}) => {
	const { board } = world((made) => {
		made.tables.create({ id: "t1", title: "Tasks" }, bea(2), "t1")
		made.tables.addField("t1", { id: "name", name: "Name", kind: "text" }, bea(3), "f1")
		for (let n = 1; n <= 7; n++) {
			made.tables.addRow(
				{ id: `r${n}`, table: "t1", cells: { name: `Row ${n}` } },
				bea(10 * n),
				`r${n}`,
			)
		}
	})
	const asked: Array<string> = []
	const fetch = heldRows<ReturnType<typeof refusal>>({
		page: (table, after) =>
			Effect.sync(() => {
				asked.push("page")
				const page = board.tables.rows(table, { take: 3, ...(after === null ? {} : { after }) })
				return how.marks === false ? { ...page, mark: null } : page
			}),
		moved: (table, since) =>
			Effect.suspend((): Effect.Effect<RowsMoved, ReturnType<typeof refusal>> => {
				asked.push("moved")
				return how.knows === false
					? Effect.fail(refusal("Unavailable"))
					: Effect.sync(() => board.tables.rowsMoved(table, since))
			}),
	})
	/** Reads so many pages from the first, as a list read again does. */
	const read = (count: number): ReadonlyArray<Page> => {
		asked.length = 0
		const pages: Array<Page> = []
		let cursor = Option.none<string>()
		while (pages.length < count) {
			const page = Effect.runSync(fetch({ table: "t1" }, cursor))
			pages.push(page)
			if (page.next === null) {
				break
			}
			cursor = Option.some(page.next)
		}
		return pages
	}
	return { board, asked, read }
}
const rowsOf = (pages: ReadonlyArray<Page>): ReadonlyArray<DataRow> =>
	pages.flatMap((page) => page.rows)
const ids = (pages: ReadonlyArray<Page>) => rowsOf(pages).map((row) => row.id)

describe("a table's rows read again", () => {
	it("asks once what moved, however many pages are held, and has the row as it is now", () => {
		const { board, asked, read } = reading()
		const held = read(3)
		assert.deepStrictEqual(asked, ["page", "page", "page"])
		board.tables.setCells("r5", { name: "Row 5" }, { name: "Edited" }, bea(100), "e")
		const again = read(3)
		assert.deepStrictEqual(asked, ["moved"])
		assert.strictEqual(rowsOf(again)[4]?.cells["name"], "Edited")
		// the pages nothing touched are the very ones held, so nothing there is drawn again
		assert.strictEqual(again[0], held[0])
		assert.strictEqual(again[2], held[2])
	})

	it("matches a cold read across page boundaries when new rows share a timestamp", () => {
		const { board, read } = reading()
		read(3)
		for (let n = 1; n <= 12; n++) {
			const id = `added${n}`
			board.tables.addRow({ id, table: "t1", cells: { name: id } }, bea(25), id)
		}
		const cold = () => board.tables.rows("t1", { take: 100 }).rows.map((row) => row.id)
		assert.deepStrictEqual(ids(read(3)), cold().slice(0, 9))
		assert.deepStrictEqual(ids(read(7)), cold())
		board.tables.editRow("added2", "archived", false, true, bea(100), "gone")
		assert.deepStrictEqual(ids(read(7)), cold())
		board.tables.editRow("added2", "archived", true, false, bea(110), "back")
		assert.deepStrictEqual(ids(read(7)), cold())
	})

	it("takes out rows archived, puts back rows restored and adds new ones, each in its place", () => {
		const { board, read } = reading()
		read(3)
		board.tables.editRow("r3", "archived", false, true, bea(100), "a3")
		board.tables.addRow({ id: "r8", table: "t1", cells: { name: "New" } }, bea(110), "r8")
		const without = read(3)
		assert.deepStrictEqual(ids(without), ["r1", "r2", "r4", "r5", "r6", "r7", "r8"])
		assert.strictEqual(without[0]?.total, 7)
		board.tables.editRow("r3", "archived", true, false, bea(120), "b3")
		const whole = read(3)
		assert.deepStrictEqual(ids(whole), ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"])
		assert.strictEqual(whole[0]?.total, 8)
	})

	it("leaves a row past what is held to its own page, read once it is asked for", () => {
		const { board, asked, read } = reading()
		read(1)
		board.tables.setCells("r6", { name: "Row 6" }, { name: "Edited" }, bea(100), "e")
		board.tables.addRow({ id: "r8", table: "t1", cells: { name: "New" } }, bea(110), "r8")
		const one = read(1)
		assert.deepStrictEqual(ids(one), ["r1", "r2", "r3"])
		assert.strictEqual(one[0]?.total, 8)
		const all = read(3)
		assert.deepStrictEqual(asked, ["moved", "page", "page"])
		assert.deepStrictEqual(ids(all), ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"])
		assert.strictEqual(rowsOf(all)[5]?.cells["name"], "Edited")
	})

	it("reads it all where the board can't say: columns changed, or it doesn't know the question", () => {
		const changed = reading()
		changed.read(3)
		changed.board.tables.addField("t1", { id: "size", name: "Size", kind: "text" }, bea(100), "f2")
		assert.strictEqual(ids(changed.read(3)).length, 7)
		assert.deepStrictEqual(changed.asked, ["moved", "page", "page", "page"])

		const unknowing = reading({ knows: false })
		unknowing.read(3)
		unknowing.board.tables.setCells("r1", { name: "Row 1" }, { name: "Edited" }, bea(100), "e")
		assert.strictEqual(rowsOf(unknowing.read(3))[0]?.cells["name"], "Edited")
		assert.deepStrictEqual(unknowing.asked, ["moved", "page", "page", "page"])

		// a board from before marks: nothing is kept, and it is asked as it always was
		const older = reading({ marks: false })
		older.read(3)
		older.read(3)
		assert.deepStrictEqual(older.asked, ["page", "page", "page"])
	})
})
