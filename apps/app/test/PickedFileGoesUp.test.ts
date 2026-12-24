import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { appLayer, opened, seeded, standInBrowser } from "./boardApp.ts"

// A file picked in the page goes up as the browser gave it, read by the command that sends it: no
// address is made for its bytes, so none is left behind for the browser to hold.

beforeEach(standInBrowser)
afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllGlobals()
})

describe("a file picked in the page", () => {
	it("is read and kept with the doc it is picked for, with no address made for it", async () => {
		const addresses = vi.spyOn(URL, "createObjectURL")
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.change(HtmlLocator.label("Add cover"), {
				files: [new File(["four"], "sea.png", { type: "image/png" })],
			})
			// the browser reads the file in its own time, which settling once does not wait for
			yield* Effect.andThen(
				Effect.promise(
					() =>
						new Promise<void>((done) => {
							setTimeout(done, 5)
						}),
				),
				TestHost.settle,
			).pipe(Effect.repeat({ until: () => (board.docs.get("d1")?.cover ?? null) !== null }))
			const cover = board.docs.get("d1")?.cover ?? ""
			assert.deepInclude(board.files.get(cover), { name: "sea.png", kind: "image/png", size: 4 })
			assert.isTrue(board.files.attachedTo("doc", "d1", cover))
		}).pipe(Effect.scoped, Effect.provide(appLayer("/doc/d1", { board })), Effect.runPromise)
		assert.strictEqual(addresses.mock.calls.length, 0)
	})

	it("is not stored when a cover is no picture, and says so", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.change(HtmlLocator.label("Add cover"), {
				files: [new File(["four"], "notes.json", { type: "application/json" })],
			})
			yield* page.expect(Locator.text("notes.json isn't a picture a cover can show.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(appLayer("/doc/d1", { board })), Effect.runPromise)
		assert.isNull(board.docs.get("d1")?.cover)
		assert.deepEqual(board.files.of("doc", "d1"), [])
	})

	it("says it couldn't be read when the browser no longer has it", async () => {
		const gone = new File(["four"], "sea.png", { type: "image/png" })
		const deleted = new DOMException("The file was deleted", "NotFoundError")
		vi.spyOn(gone, "stream").mockImplementation(
			() => new ReadableStream({ start: (sent) => sent.error(deleted) }),
		)
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.change(HtmlLocator.label("Add cover"), { files: [gone] })
			yield* page.expect(Locator.text("sea.png couldn't be read. Pick it again.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(appLayer("/doc/d1", { board })), Effect.runPromise)
		assert.isNull(board.docs.get("d1")?.cover)
	})
})
