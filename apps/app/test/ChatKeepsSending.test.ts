import { refusal } from "@kira/board/Refused"
import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { appLayer, main, opened, seeded, standInBrowser } from "./boardApp.ts"
import type { Held } from "./boardApp.ts"

// Words sent and not yet confirmed by the board are kept in the tab, with each message's name,
// until it confirms them: a reload or a channel switch brings them back, and they are sent again,
// once each (the board takes a message of one name once), in the order they were written.

const box = Locator.inside(main, HtmlLocator.role("combobox", { name: "Message the channel" }))

/** This tab's session storage, as a browser keeps it: what a reload leaves in place. */
const kept = new Map<string, string>()
beforeEach(() => {
	kept.clear()
	standInBrowser()
	vi.stubGlobal("sessionStorage", {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => {
			kept.set(key, value)
		},
		removeItem: (key: string) => {
			kept.delete(key)
		},
	})
})
afterEach(() => {
	vi.unstubAllGlobals()
})

/** Waits out answers that come back through promises, and the kept draft's pause. */
const settled = Effect.promise(
	() =>
		new Promise<void>((done) => {
			setTimeout(done, 400)
		}),
)

const never: Held = Effect.never

const bodies = (board: ReturnType<typeof seeded>) =>
	board.messages.thread("channel", "c1").map((message) => message.body)

/** A page that writes two messages, the second behind the first, and is gone before the answer. */
const writes = (board: ReturnType<typeof seeded>, layer: { held?: Held; lost?: Held }) =>
	Effect.gen(function* () {
		const page = yield* opened
		yield* page.focus(box)
		yield* page.type(box, "quokka")
		yield* page.keydown(box, "Enter")
		yield* page.type(box, "pangolin")
		yield* page.keydown(box, "Enter")
		yield* settled
		yield* page.expect(box).toHaveValue("")
	}).pipe(
		Effect.scoped,
		Effect.provide(
			appLayer("/chat/c1", { board, held: layer.held ?? null, lost: layer.lost ?? null }),
		),
		Effect.runPromise,
	)

/** The page drawn again from nothing, as a reload draws it; the board answers. */
const reloads = (board: ReturnType<typeof seeded>) =>
	Effect.gen(function* () {
		const page = yield* opened
		yield* settled
		yield* settled
		yield* page.expect(box).toHaveValue("")
	}).pipe(Effect.scoped, Effect.provide(appLayer("/chat/c1", { board })), Effect.runPromise)

describe("words sent while the browser is offline", () => {
	it("wait as sending, and go by themselves once it is back, each once", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* TestHost.setOnline(false)
			yield* TestHost.settle
			yield* page.focus(box)
			yield* page.type(box, "quokka")
			yield* page.keydown(box, "Enter")
			yield* page.type(box, "pangolin")
			yield* page.keydown(box, "Enter")
			yield* TestHost.settle
			// nothing went; the words are shown as waiting, and kept
			assert.deepStrictEqual(bodies(board), [])
			yield* page.expect(Locator.text("Waiting to send…")).toExist()
			// both are listed, each with its words, the first as well as those behind it
			yield* page.expect(Locator.text("quokka")).toExist()
			yield* page.expect(Locator.text("pangolin")).toExist()
			yield* page.expect(Locator.text("Waiting to send")).toExist()
			assert.strictEqual([...kept.keys()].filter((key) => key.endsWith(":sending")).length, 1)
			// back online: no second Enter, and each goes once, in order
			yield* TestHost.setOnline(true)
			for (const _ of [1, 2, 3]) {
				yield* settled
				yield* TestHost.settle
			}
			assert.deepStrictEqual(bodies(board), ["quokka", "pangolin"])
			yield* page.expect(Locator.text("Waiting to send…")).toBeAbsent()
			assert.deepStrictEqual(
				[...kept.keys()].filter((key) => key.endsWith(":sending")),
				[],
			)
		}).pipe(Effect.scoped, Effect.provide(appLayer("/chat/c1", { board })), Effect.runPromise)
	})
})

describe("words sent and not yet confirmed", () => {
	it("are sent after a reload when the board never got them, each once, in order", async () => {
		const board = seeded()
		await writes(board, { held: never })
		assert.deepStrictEqual(bodies(board), [])
		await reloads(board)
		assert.deepStrictEqual(bodies(board), ["quokka", "pangolin"])
	})

	it("are kept the moment Enter is pressed, with no pause for the page to close in", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.focus(box)
			yield* page.type(box, "quokka")
			yield* page.keydown(box, "Enter")
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/chat/c1", { board, held: never })),
			Effect.runPromise,
		)
		assert.strictEqual(
			[...kept.keys()].filter((key) => key.endsWith(":sending")).length,
			1,
			"kept at once",
		)
		await reloads(board)
		assert.deepStrictEqual(bodies(board), ["quokka"])
	})

	it("are not sent twice when the board took the first and its answer never came", async () => {
		const board = seeded()
		await writes(board, { lost: never })
		assert.deepStrictEqual(bodies(board), ["quokka"])
		await reloads(board)
		assert.deepStrictEqual(bodies(board), ["quokka", "pangolin"])
	})

	it("are not sent again after the board refused them: they are back in the box instead", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.focus(box)
			yield* page.type(box, "quokka")
			yield* page.keydown(box, "Enter")
			yield* settled
			yield* page.expect(box).toHaveValue("quokka")
		}).pipe(
			Effect.scoped,
			Effect.provide(
				appLayer("/chat/c1", {
					board,
					held: Effect.fail(refusal("Unavailable", "Not taken just now.")),
				}),
			),
			Effect.runPromise,
		)
		assert.deepStrictEqual(
			[...kept.keys()].filter((key) => key.endsWith(":sending")),
			[],
		)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* settled
			yield* page.expect(box).toHaveValue("quokka")
		}).pipe(Effect.scoped, Effect.provide(appLayer("/chat/c1", { board })), Effect.runPromise)
		assert.deepStrictEqual(bodies(board), [])
	})

	it("let go of what the board confirmed: a reload sends nothing again", async () => {
		const board = seeded()
		await writes(board, {})
		assert.deepStrictEqual(bodies(board), ["quokka", "pangolin"])
		await reloads(board)
		assert.deepStrictEqual(bodies(board), ["quokka", "pangolin"])
		assert.deepStrictEqual(
			[...kept.keys()].filter((key) => key.endsWith(":sending")),
			[],
		)
	})
})
