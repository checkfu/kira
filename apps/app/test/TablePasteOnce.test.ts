import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { appLayer, opened, seeded, standInBrowser } from "./boardApp.ts"

// Rows pasted from the dialog are one import however many times they are sent. The workspace
// took them, the answer was lost, the dialog said it could not reach the workspace and kept the
// rows: sending the same rows again is the same import, not a second one.

beforeEach(standInBrowser)
afterEach(() => {
	vi.unstubAllGlobals()
})

const bring = HtmlLocator.role("button", { name: "Bring them in" })

describe("rows pasted from the dialog, whose answer was lost", () => {
	it("are one import when they are sent again", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			yield* page.type(HtmlLocator.label("Rows"), "Draw\nShip")
			yield* page.click(bring)
			yield* TestHost.settle
			yield* page.expect(Locator.text("Couldn't reach the workspace", { exact: false })).toExist()
			assert.strictEqual(board.imports.list().length, 1)
			yield* page.click(bring)
			yield* TestHost.settle
			yield* page.expect(Locator.text("Bringing in 2 rows", { exact: false })).toExist()
			assert.strictEqual(board.imports.list().length, 1)
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/table/t1", { board, lostStarts: { left: 1 } })),
			Effect.runPromise,
		)
	}, 30_000)

	it("are a second import when the rows were changed before they were sent again", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			yield* page.type(HtmlLocator.label("Rows"), "Draw")
			yield* page.click(bring)
			yield* TestHost.settle
			yield* page.type(HtmlLocator.label("Rows"), "Draw\nShip")
			yield* page.click(bring)
			yield* TestHost.settle
			assert.strictEqual(board.imports.list().length, 2)
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/table/t1", { board, lostStarts: { left: 1 } })),
			Effect.runPromise,
		)
	}, 30_000)
})
