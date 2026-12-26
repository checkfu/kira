import { refusal } from "@kira/board/Refused"
import { Deferred, Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { AppRoute } from "../src/routes.ts"
import { appLayer, main, opened, seeded, standInBrowser } from "./boardApp.ts"
import type { Held } from "./boardApp.ts"
import { BEA } from "./world.ts"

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

	it("are sent on Back, with those that waited not in the box as well", async () => {
		const board = seeded()
		const history = Router.memoryHistory("/chat/c1")
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.focus(box)
			yield* page.type(box, "quokka")
			yield* page.keydown(box, "Enter")
			yield* page.type(box, "pangolin")
			yield* page.keydown(box, "Enter")
			yield* settled
			yield* (yield* Router.Router).push(AppRoute.Projects())
			yield* settled
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/chat/c1", { board, held: never, history })),
			Effect.runPromise,
		)
		history.go(-1)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* settled
			yield* settled
			yield* page.expect(box).toHaveValue("")
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/chat/c1", { board, history })),
			Effect.runPromise,
		)
		assert.deepStrictEqual(bodies(board), ["quokka", "pangolin"])
	})

	it("are not sent twice when the board took the first and its answer never came", async () => {
		const board = seeded()
		await writes(board, { lost: never })
		assert.deepStrictEqual(bodies(board), ["quokka"])
		await reloads(board)
		assert.deepStrictEqual(bodies(board), ["quokka", "pangolin"])
	})

	const encode = Schema.encodeSync(Schema.fromJsonString(Schema.Struct({ text: Schema.String })))
	const key = `composer-draft:${BEA}:channel:c1:sending`
	it("resumes a legacy pending array and ignores malformed entries and other threads", async () => {
		const board = seeded()
		const old = encode({ text: '[{"words":"wombat","files":[],"mode":null,"id":"old-message"}]' })
		kept.set(key, encode({ text: '{"_tag":"Pending"}' }))
		kept.set(`composer-draft:${BEA}:channel:c1:reply:r1:sending`, old)
		await reloads(board)
		assert.deepStrictEqual(bodies(board), [])
		kept.set(key, old)
		await reloads(board)
		assert.deepStrictEqual(bodies(board), ["wombat"])
	})
	it("keeps an offer while a new message is sent, until it is discarded", async () => {
		const board = seeded()
		kept.set(key, encode({ text: '{"_tag":"Offered","words":"declined","why":"Not taken"}' }))
		await Effect.gen(function* () {
			const page = yield* opened
			yield* settled
			yield* page.expect(HtmlLocator.role("button", { name: "Put it back" })).toExist()
			yield* page.focus(box)
			yield* page.type(box, "replacement")
			yield* page.keydown(box, "Enter")
			yield* settled
			assert.include(kept.get(key), "declined")
			yield* page.click(HtmlLocator.role("button", { name: "Discard" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Put it back" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(appLayer("/chat/c1", { board })), Effect.runPromise)
		assert.isFalse(kept.has(key))
		assert.deepStrictEqual(bodies(board), ["replacement"])
	})

	it("offers refused and queued words beside the new draft after reload, exactly once", async () => {
		const board = seeded()
		const held = Deferred.makeUnsafe<void, ReturnType<typeof refusal>>()
		const back = HtmlLocator.role("button", { name: "Put it back" })
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.focus(box)
			yield* page.type(box, "quokka")
			yield* page.keydown(box, "Enter")
			yield* page.type(box, "pangolin")
			yield* page.keydown(box, "Enter")
			yield* page.type(box, "otter")
			yield* Deferred.fail(held, refusal("Unavailable", "Not taken just now."))
			yield* settled
			yield* page.expect(back).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/chat/c1", { board, held: Deferred.await(held) })),
			Effect.runPromise,
		)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* settled
			yield* page.expect(box).toHaveValue("otter")
			yield* page.expect(back).toExist()
			assert.deepStrictEqual(bodies(board), [])
			const offer = [...kept.entries()].find(([key]) => key.endsWith(":sending"))
			assert.isDefined(offer)
			yield* page.click(back)

			yield* TestHost.settle
			yield* page.expect(box).toHaveValue("quokka\n\npangolin\notter")
			assert.isFalse(kept.has(offer[0]))
			// Simulate interruption between saving the merged words and deleting the offer.
			kept.set(offer[0], offer[1])
		}).pipe(Effect.scoped, Effect.provide(appLayer("/chat/c1", { board })), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* settled
			yield* page.expect(box).toHaveValue("quokka\n\npangolin\notter")
			yield* page.expect(back).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(appLayer("/chat/c1", { board })), Effect.runPromise)
		assert.deepStrictEqual(bodies(board), [])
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
