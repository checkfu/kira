import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { pastedRows } from "../src/PastedRows.ts"
import { appLayer, opened, SAM, seeded, standInBrowser } from "./boardApp.ts"
import type { Board } from "./boardApp.ts"
import { BEA } from "./world.ts"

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

const withNeighbors = () => {
	const board = seeded()
	board.tables.addField(
		"t1",
		{ id: "notes", name: "Notes", kind: "text" },
		person(BEA, 20),
		"notes",
	)
	for (const name of ["Next", "Last"]) {
		board.tables.addRow(
			{ id: name, table: "t1", cells: { f_name: name, notes: "Keep" } },
			person(BEA, 21),
			name,
		)
	}
	return board
}

describe("a paste into a table's cells", () => {
	it("keeps checked cells when a range receives unrecognized text and accepts a correction", async () => {
		const board = seeded()
		const bea = person(BEA, 21)
		board.tables.addField("t1", { id: "done", name: "Done", kind: "checkbox" }, bea, "done")
		board.tables.setCells("r1", {}, { done: "Yes" }, bea, "check")
		board.tables.addRow(
			{ id: "next", table: "t1", cells: { f_name: "Next", done: "Yes" } },
			bea,
			"next",
		)
		const checked = () => board.tables.rows("t1", { take: 10 }).rows.map((row) => row.cells["done"])
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.keydown(grid, "ArrowRight")
			yield* page.keydown(grid, "ArrowDown", { shift: true })
			yield* page.fire(grid, "paste", { text: "maybe", files: [] })
			yield* TestHost.settle
			assert.deepStrictEqual(checked(), ["Yes", "Yes"])
			yield* page.expect(Locator.text("Done takes true or false", { exact: false })).toExist()

			yield* page.fire(grid, "paste", { text: "maybe\nNO", files: [] })
			yield* TestHost.settle
			assert.deepStrictEqual(checked(), ["Yes", undefined])
			yield* page.fire(grid, "paste", { text: "\nchecked", files: [] })
			yield* TestHost.settle
			assert.deepStrictEqual(checked(), [undefined, "Yes"])
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	})

	it("reports an invalid checkbox in an appended row and accepts a corrected paste", async () => {
		const board = seeded()
		board.tables.addField(
			"t1",
			{ id: "done", name: "Done", kind: "checkbox" },
			person(BEA, 21),
			"done",
		)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", { text: "Post\ttrue\nNew\tmaybe", files: [] })
			yield* TestHost.settle
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), ["Post"])
			yield* page.expect(Locator.text("Done is a checkbox", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", { text: "Post\ttrue\nNew\tfalse", files: [] })
			yield* TestHost.settle
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), ["Post", "New"])
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	})

	it("copies a tag with a comma separately from a pair of tags through both paste paths", async () => {
		const board = seeded()
		const choices = ["North, East", "North", "East", "West", '["West"]', "New York, NY"]
		board.tables.addField(
			"t1",
			{ id: "tags", name: "Tags", kind: "multi", choices: choices.map((name) => ({ name })) },
			person(BEA, 21),
			"tags",
		)
		const fields = board.tables.get("t1")?.fields ?? []
		const given = [
			["Single", "North, East"],
			["Pair", "North\nEast"],
			["Mixed", "West\nNorth, East"],
			["Literal", '["West"]'],
		] as const
		for (const [id, tags] of given) {
			board.tables.addRow({ id, table: "t1", cells: { f_name: id, tags } }, person(BEA, 22), id)
		}
		const copied = vi.spyOn(navigator.clipboard, "writeText")
		const fromDialog = (text: string) => pastedRows("Tags\n" + text, fields).rows[0]?.["tags"]
		await Effect.gen(function* () {
			const page = yield* opened
			for (const [id, tags] of given) {
				yield* page.click(HtmlLocator.role("gridcell", { name: new RegExp(id, "u") }))
				yield* page.keydown(grid, "ArrowRight")
				yield* page.keydown(grid, "c", { ctrl: true })
				yield* TestHost.settle
				const text = copied.mock.calls.at(-1)?.[0] ?? assert.fail("Nothing copied")
				yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
				yield* page.keydown(grid, "ArrowRight")
				yield* page.fire(grid, "paste", { text, files: [] })
				yield* TestHost.settle
				assert.strictEqual(board.tables.row("r1")?.cells["tags"], tags)
				assert.strictEqual(fromDialog(text), tags)
			}
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
		assert.strictEqual(fromDialog("North, East"), "North\nEast")
		assert.strictEqual(fromDialog("New York, NY"), "New York, NY")
	})

	it("keeps quoted spreadsheet cells whole without writing into the next row", async () => {
		const board = withNeighbors()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", { text: "", files: [] })
			assert.deepStrictEqual(names(board), ["Post", "Next", "Last"])
			yield* page.fire(grid, "paste", {
				text: 'First\t"One\r\n""Two"""\r\n"Second\tpart"\tPlain "words"\r\n',
				files: [],
			})
			yield* TestHost.settle
			assert.deepStrictEqual(
				board.tables.rows("t1", { take: 20 }).rows.map((row) => row.cells),
				[
					{ f_name: "First", notes: 'One\n"Two"' },
					{ f_name: "Second\tpart", notes: 'Plain "words"' },
					{ f_name: "Last", notes: "Keep" },
				],
			)
			yield* page.click(HtmlLocator.role("gridcell", { name: /First/u }))
			yield* page.fire(grid, "paste", {
				text: '"Quoted" plain text\n"opening quote only',
				files: [],
			})
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), ['"Quoted" plain text', '"opening quote only', "Last"])
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	})

	it("fills a selected range with one quoted cell and copies it back intact", async () => {
		const board = withNeighbors()
		const copied = vi.spyOn(navigator.clipboard, "writeText")
		const words = 'Left\tright\n"Next line"'
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.keydown(grid, "ArrowDown", { shift: true })
			yield* page.fire(grid, "paste", { text: '"Left\tright\n""Next line"""', files: [] })
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), [words, words, "Last"])
			yield* page.click(HtmlLocator.role("gridcell", { name: /Last/u }))
			yield* page.keydown(grid, "ArrowUp")
			yield* page.keydown(grid, "c", { ctrl: true })
			yield* TestHost.settle
			const text = copied.mock.calls.at(-1)?.[0] ?? assert.fail("Nothing copied")
			yield* page.click(HtmlLocator.role("gridcell", { name: /Last/u }))
			yield* page.fire(grid, "paste", { text, files: [] })
			yield* TestHost.settle
			assert.deepStrictEqual(names(board), [words, words, words])
			assert.strictEqual(board.tables.rows("t1", { take: 20 }).rows.at(-1)?.cells["notes"], "Keep")
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	})

	it("keeps the last blank cell when copying a column over existing values", async () => {
		const board = withNeighbors()
		board.tables.addRow(
			{ id: "blank", table: "t1", cells: { f_name: "Blank" } },
			person(BEA, 22),
			"blank",
		)
		const copied = vi.spyOn(navigator.clipboard, "writeText")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Last/u }))
			yield* page.keydown(grid, "ArrowRight")
			yield* page.keydown(grid, "ArrowDown", { shift: true })
			yield* page.keydown(grid, "c", { ctrl: true })
			yield* TestHost.settle
			const text = copied.mock.calls.at(-1)?.[0] ?? assert.fail("Nothing copied")
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.keydown(grid, "ArrowRight")
			yield* page.fire(grid, "paste", { text, files: [] })
			yield* TestHost.settle
			assert.deepStrictEqual(
				board.tables.rows("t1", { take: 20 }).rows.map((row) => row.cells["notes"] ?? null),
				["Keep", null, "Keep", null],
			)
			assert.deepStrictEqual(names(board), ["Post", "Next", "Last", "Blank"])
		}).pipe(Effect.scoped, Effect.provide(appLayer("/table/t1", { board })), Effect.runPromise)
	})

	for (const path of ["/table/t1", "/doc/pasted"]) {
		it(`keeps a second paste out of the first paste's undo while its reply is pending on ${path}`, async () => {
			const board = seeded()
			board.docs.create(
				{ id: "pasted", title: "Plan", text: "Before.\n\n[Launch](/table/t1)\n" },
				person(BEA, 23),
				"embed",
			)
			const gate = Deferred.makeUnsafe<void>()
			const next = { text: "Other\nThird\nFourth", files: [] }
			await Effect.gen(function* () {
				const page = yield* opened
				if (path === "/doc/pasted") {
					yield* page.mounted(AttachEditor, { _tag: "Live" })
				}
				yield* page.click(HtmlLocator.role("rowheader", { name: /Post/u }))
				yield* page.fire(grid, "paste", { text: "First\nSecond", files: [] })
				yield* TestHost.settle
				assert.deepStrictEqual(names(board), ["First", "Second"])
				yield* page.fire(grid, "paste", next)
				yield* TestHost.settle
				assert.deepStrictEqual(names(board), ["First", "Second"])
				yield* page.expect(Locator.text("paste again", { exact: false })).toExist()
				yield* Deferred.succeed(gate, undefined)
				yield* TestHost.settle
				yield* page.click(HtmlLocator.role("rowheader", { name: /First/u }))
				yield* page.press("z", { ctrl: true })
				yield* TestHost.settle
				assert.deepStrictEqual(names(board), ["Post"])
				yield* page.click(HtmlLocator.role("rowheader", { name: /Post/u }))
				yield* page.fire(grid, "paste", next)
				yield* TestHost.settle
				assert.deepStrictEqual(names(board), ["Other", "Third", "Fourth"])
				yield* page.expect(Locator.text("paste again", { exact: false })).toBeAbsent()
			}).pipe(
				Effect.scoped,
				Effect.provide(appLayer(path, { board, lostPaste: Deferred.await(gate) })),
				Effect.runPromise,
			)
		})
	}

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
			yield* page.fire(grid, "paste", { text: "Overwrite", files: [] })
			yield* page
				.expect(Locator.text("Retry or dismiss the previous paste", { exact: false }))
				.toExist()
			assert.deepStrictEqual(names(board), ["First", "Second", "Third"])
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

	it("keeps a teammate's edit to an appended row through undo and redo of a stale paste", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
			yield* page.fire(grid, "paste", { text: "First\nSecond\nThird", files: [] })
			yield* page.expect(HtmlLocator.role("gridcell", { name: /Third/u })).toExist()
			const second = board.tables.rows("t1", { take: 3 }).rows[1]?.id ?? ""
			board.tables.setCells(
				second,
				{ f_name: "Second" },
				{ f_name: "Revised" },
				person(SAM, 31),
				"revise",
			)
			yield* page.expect(HtmlLocator.role("gridcell", { name: /Second/u })).toExist()
			for (let i = 0; i < 2; i++) {
				yield* page.click(HtmlLocator.role("gridcell", { name: /First/u }))
				yield* page.press("z", { ctrl: true })
				yield* TestHost.settle
				yield* TestHost.settle
				assert.deepStrictEqual(names(board), ["Post", "Revised"])
				assert.deepStrictEqual(
					board.tables
						.rows("t1", { take: 3, archived: true })
						.rows.map((row) => row.cells["f_name"]),
					["Third"],
				)
				if (i === 0) {
					yield* page.expect(Locator.text("1 row changed", { exact: false })).toExist()
				}
				yield* page.click(HtmlLocator.role("gridcell", { name: /Post/u }))
				yield* page.press("z", { ctrl: true, shift: true })
				yield* TestHost.settle
				yield* TestHost.settle
				assert.deepStrictEqual(names(board), ["First", "Revised", "Third"])
			}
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
