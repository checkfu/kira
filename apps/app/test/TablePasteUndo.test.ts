import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { BEA } from "./world.ts"
import { appLayer, opened, seeded, standInBrowser } from "./boardApp.ts"

// A paste from the dialog had no way back. Its notice now holds Undo: it takes back what that paste
// brought in, as one step, and leaves a row someone has changed since as it is, saying how many.

beforeEach(() => {
	standInBrowser()
})
afterEach(() => {
	vi.unstubAllGlobals()
})

describe("a paste brought in from the dialog", () => {
	for (const during of ["active", "lost", "done"]) {
		it(`requires terminal confirmation before undo when Stop fails (${during})`, async () => {
			const board = seeded()
			const undo = vi.spyOn(board.undoGroups, "run")
			await Effect.gen(function* () {
				const page = yield* opened
				yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
				yield* page.type(HtmlLocator.label("Rows"), "Draw\nShip")
				yield* page.click(HtmlLocator.role("button", { name: "Bring them in" }))
				yield* page.expect(Locator.text("Bringing in 2 rows", { exact: false })).toExist()
				const id = board.imports.list()[0]?.id ?? ""
				board.imports.confirm(id, {}, [], person(BEA, 18))
				board.tables.addBatch(
					id,
					"t1",
					0,
					[{ f_name: "Draw" }, { f_name: "Ship" }],
					person(BEA, 20),
				)
				board.imports.progress(id, 2, 2)
				if (during === "done") {
					board.imports.finish(id, { counts: { rows: 2 } }, 21)
				} else {
					const stop = board.imports.stop
					vi.spyOn(board.imports, "stop").mockImplementationOnce((key, actor) => {
						if (during === "lost") {
							stop(key, actor)
						}
						throw refusal("Unavailable", "Stop failed. Try again.")
					})
				}
				const button = HtmlLocator.role("button", { name: "Undo paste" })
				yield* page.click(button)
				if (during === "active") {
					yield* page.expect(Locator.text("Stop failed. Try again.", { exact: false })).toExist()
					assert.strictEqual(undo.mock.calls.length, 0)
					assert.strictEqual(board.tables.get("t1")?.rows, 3)
					yield* page.click(button)
				}
				yield* page.expect(Locator.text("Took back 2 rows.", { exact: false })).toExist()
				assert.strictEqual(undo.mock.calls.length, 1)
				assert.strictEqual(board.tables.get("t1")?.rows, 1)
			}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
		}, 30_000)
	}
	it("is taken back by Undo on its notice, as one step", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			yield* page.type(HtmlLocator.label("Rows"), "Draw\nShip")
			yield* page.click(HtmlLocator.role("button", { name: "Bring them in" }))
			yield* page.expect(Locator.text("Bringing in 2 rows", { exact: false })).toExist()
			// the import job's part: its rows go in, under the ids it gives them
			const started = board.imports.list()[0]
			assert.isDefined(started)
			board.tables.addBatch(
				started?.id ?? "",
				"t1",
				0,
				[{ f_name: "Draw" }, { f_name: "Ship" }],
				person(BEA, 20),
			)
			assert.strictEqual(board.tables.rows("t1", { take: 10 }).rows.length, 3)
			yield* page.click(HtmlLocator.role("button", { name: "Undo paste" }))
			assert.deepStrictEqual(
				board.tables.rows("t1", { take: 10 }).rows.map((row) => row.id),
				["r1"],
			)
			yield* page.expect(Locator.text("Took back 2 rows.", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	}, 30_000)

	it("leaves a row changed since as it is, and says how many", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			yield* page.type(HtmlLocator.label("Rows"), "Draw\nShip")
			yield* page.click(HtmlLocator.role("button", { name: "Bring them in" }))
			// the job is made once the page says it is bringing the rows in: read before, on a loaded runner,
			// there is none yet, and the Undo that follows is looked for on a notice that was never drawn
			yield* page.expect(Locator.text("Bringing in 2 rows", { exact: false })).toExist()
			const started = board.imports.list()[0]?.id ?? ""
			assert.notStrictEqual(started, "")
			board.tables.addBatch(
				started,
				"t1",
				0,
				[{ f_name: "Draw" }, { f_name: "Ship" }],
				person(BEA, 20),
			)
			// someone renames the first before the paste is taken back
			board.tables.setCells(
				`${started}-r1`,
				{ f_name: "Draw" },
				{ f_name: "Draw it" },
				person(BEA, 21),
				"k-edit",
			)
			yield* page.click(HtmlLocator.role("button", { name: "Undo paste" }))
			assert.deepStrictEqual(
				board.tables.rows("t1", { take: 10 }).rows.map((row) => row.id),
				["r1", `${started}-r1`],
			)
			yield* page
				.expect(
					Locator.text("Took back 1 row. 1 changed since was left as it is.", { exact: false }),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	}, 30_000)
})
