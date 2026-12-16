import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { appLayer, opened, seeded, standInBrowser } from "./boardApp.ts"
import type { Board } from "./boardApp.ts"

// A paste into a table was cut at its edges with nothing said: lines past the last row went
// nowhere, and so did cells past the last column. Lines past the last row now make new rows, and
// cells that have nowhere to go are counted and named.

beforeEach(standInBrowser)
afterEach(() => {
	vi.unstubAllGlobals()
})

const grid = HtmlLocator.role("grid")

const byWords = (one: string, other: string) => one.localeCompare(other)

const names = (board: Board) =>
	board.tables.rows("t1", { take: 20 }).rows.map((row) => row.cells["f_name"])

describe("a paste into a table's cells", () => {
	it("makes new rows for the lines past the last row", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", { text: "First\nSecond\nThird", files: [] })
			yield* TestHost.settle
			yield* TestHost.settle
			// rows made in the same millisecond (a board in memory has no time between them) tie on when,
			// and then go by id: the two new ones are compared as a set
			assert.strictEqual(names(board)[0], "First")
			assert.deepStrictEqual(names(board).map(String).toSorted(byWords), [
				"First",
				"Second",
				"Third",
			])
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	})

	it("takes back the rows it made when Undo is pressed, and brings them back on Redo", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", { text: "First\nSecond\nThird", files: [] })
			yield* TestHost.settle
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), ["First", "Second", "Third"])
			// the way back after a paste: the rows it made go, then the words it put in the row that was there
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* TestHost.settle
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), ["First"])
			yield* page.click(HtmlLocator.role("gridcell", { name: /First/u }))
			yield* page.press("z", { ctrl: true })
			yield* TestHost.settle
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), ["Post"])
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.press("z", { ctrl: true, shift: true })
			yield* TestHost.settle
			yield* page.press("z", { ctrl: true, shift: true })
			yield* TestHost.settle
			yield* TestHost.settle
			// rows made in the same moment come back in either order
			assert.deepStrictEqual(names(board).map(String).toSorted(byWords), [
				"First",
				"Second",
				"Third",
			])
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	})

	it("counts the cells with no column to go in, and says so", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", { text: "First\tstray\nSecond\tstray", files: [] })
			yield* TestHost.settle
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), ["First", "Second"])
			yield* page.expect(Locator.text("2 cells left out", { exact: false })).toExist()
			yield* page.expect(Locator.text("no column", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	})

	it("names the first few of them, then how many more", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", {
				text: "A\talpha\nB\tbeta\nC\tgamma\nD\tdelta\nE\tepsilon",
				files: [],
			})
			yield* TestHost.settle
			yield* TestHost.settle
			yield* page
				.expect(
					Locator.text("5 with no column to go in: alpha, beta, gamma, and 2 more", {
						exact: false,
					}),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	})
})
