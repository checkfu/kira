import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { MESSAGE_MORE } from "../src/thread/MessageView.ts"
import { appLayer, main, opened, seeded, SAM, standInBrowser } from "./boardApp.ts"
import type { Held } from "./boardApp.ts"
import { BEA } from "./world.ts"

// The reader's marks on a channel, over the whole app. A channel seen is asked again on the next
// look while it still reads as new: one the board did not take is not lost. A channel moved back
// to a message that the board refused says so, and does not read as marked.

beforeEach(standInBrowser)
afterEach(() => {
	vi.unstubAllGlobals()
})

/** Refuses every mark while `refusing.on` is set, and takes them once it is not. */
const refusing = { on: true }
const whileRefusing: Held = Effect.suspend(() =>
	refusing.on ? Effect.fail(refusal("Unavailable", "The connection dropped.")) : Effect.void,
)

/** Fails the first mark, as a connection that dropped; the next ones come through. */
const dropsOnce = (): Held => {
	let asked = 0
	return Effect.suspend(() => {
		asked += 1
		return asked === 1
			? Effect.fail(refusal("Unavailable", "The connection dropped."))
			: Effect.void
	})
}

const unreadOf = (board: ReturnType<typeof seeded>) =>
	board.channels.list(BEA).find((channel) => channel.id === "c1")?.unread

describe("a thread's replies seen", () => {
	it("are marked again on the next look when the board did not take the first", async () => {
		const board = seeded()
		const bea = person(BEA, 30)
		board.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c1", body: "Noon.", parent: "m1" },
			person(SAM, 40),
			"m2",
		)
		const unreplied = () => board.channels.threads(board.readerOf(bea)).find((t) => t.top === "m1")
		assert.strictEqual(unreplied()?.unread, 1)
		await Effect.gen(function* () {
			yield* opened
			refusing.on = true
			yield* TestClock.adjust("10 seconds")
			yield* TestHost.settle
			// every mark was refused: it still reads as new
			assert.strictEqual(unreplied()?.unread, 1)
			// the board takes marks again: the next look marks it, with nothing done by the reader
			refusing.on = false
			yield* TestClock.adjust("4 seconds")
			yield* TestHost.settle
			assert.strictEqual(unreplied()?.unread, 0)
		}).pipe(
			Effect.scoped,
			Effect.provide(
				Layer.merge(appLayer("/chat/c1", { board, marks: whileRefusing }), TestClock.layer()),
			),
			Effect.runPromise,
		)
	})
})

describe("a channel marked unread from a message", () => {
	it("says so when the board did not take it", async () => {
		const board = seeded()
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" },
			person(SAM, 40),
			"m1",
		)
		board.notices.seen("channel", "c1", person(BEA, 100))
		await Effect.gen(function* () {
			const page = yield* opened
			const toolbar = Locator.inside(
				Locator.inside(main, HtmlLocator.role("article", { name: "Sam's message" })),
				HtmlLocator.role("toolbar", { name: "Message actions" }),
			)
			yield* page.click(Locator.inside(toolbar, HtmlLocator.role("button", { name: MESSAGE_MORE })))
			yield* page.click(
				Locator.inside(toolbar, HtmlLocator.role("menuitem", { name: /Mark unread from here/u })),
			)
			yield* TestHost.settle
			yield* page.expect(Locator.text("The connection dropped.", { exact: false })).toExist()
			assert.strictEqual(unreadOf(board), 0)
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/chat/c1", { board, marks: dropsOnce() })),
			Effect.runPromise,
		)
	})
})
