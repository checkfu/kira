import { refusal } from "@kira/board/Refused"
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

const names = (board: Board) =>
	board.tables.rows("t1", { take: 20 }).rows.map((row) => row.cells["f_name"])

describe("a paste into a table's cells", () => {
	it("retries the same rows after the workspace commits but its answer is lost", async () => {
		const board = seeded()
		let left = 1
		const lost = Effect.suspend(() =>
			left-- > 0 ? Effect.fail(refusal("Unavailable")) : Effect.void,
		)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", { text: "First\nSecond\nThird", files: [] })
			yield* TestHost.settle
			const retry = HtmlLocator.role("button", { name: "Retry paste" })
			yield* page.expect(retry).toExist()
			assert.deepStrictEqual(names(board), ["First", "Second", "Third"])
			const before = board.lastLine()
			yield* page.click(retry)
			yield* TestHost.settle
			yield* page.expect(retry).toBeAbsent()
			assert.strictEqual(board.lastLine(), before)
			assert.deepStrictEqual(names(board), ["First", "Second", "Third"])
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/table/t1", { board, lostPaste: lost })),
			Effect.runPromise,
		)
	})
	it("makes new rows for the lines past the last row", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", { text: "First\nSecond\nThird", files: [] })
			yield* TestHost.settle
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), ["First", "Second", "Third"])
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	})

	it("takes back the whole paste in one Undo, the words in the row that was there and the rows it made, and brings it back on one Redo", async () => {
		const board = seeded()
		// many lines, made in one moment: the more there are, the likelier a wrong order shows
		const pasted = Array.from({ length: 12 }, (_, at) => `Line ${String(at + 1).padStart(2, "0")}`)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", { text: pasted.join("\n"), files: [] })
			yield* TestHost.settle
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), pasted)
			// a paste is one action: one Undo takes back the words it put in the row that was there and the rows it made,
			// and one Redo brings them back in the order they were pasted: asked over again, as it once went wrong 1 in 3
			for (let again = 0; again < 6; again += 1) {
				yield* page.click(HtmlLocator.role("gridcell", { name: /Line 01/u }))
				yield* page.press("z", { ctrl: true })
				yield* TestHost.settle
				yield* TestHost.settle
				assert.deepStrictEqual(names(board), ["Post"])
				yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
				yield* page.press("z", { ctrl: true, shift: true })
				yield* TestHost.settle
				yield* TestHost.settle
				assert.deepStrictEqual(names(board), pasted)
			}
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
