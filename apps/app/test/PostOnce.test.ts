import { refusal } from "@kira/board/Refused"
import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { appLayer, main, opened, seeded, standInBrowser } from "./boardApp.ts"
import type { Held } from "./boardApp.ts"

// A message is posted once however many times it is sent. The board took it, the answer was lost on
// the way back, the page said it was not sent and gave the words back: sending them again is the
// same message, not a second one.

const box = Locator.inside(main, HtmlLocator.role("combobox", { name: "Message the channel" }))
const WORDS = "quokka"

/** Fails the first answer, as a connection that dropped; the next ones come through. */
const dropsOnce = (): Held => {
	let asked = 0
	return Effect.suspend(() => {
		asked += 1
		return asked === 1
			? Effect.fail(refusal("Unavailable", "The connection dropped."))
			: Effect.void
	})
}

/** Waits out an answer that comes back through promises. */
const settled = Effect.promise(
	() =>
		new Promise<void>((done) => {
			setTimeout(done, 20)
		}),
)

beforeEach(standInBrowser)
afterEach(() => {
	vi.unstubAllGlobals()
})

describe("a message whose answer was lost", () => {
	it("is one message when it is sent again", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.focus(box)
			yield* page.type(box, WORDS)
			yield* page.keydown(box, "Enter")
			yield* settled
			// the board has it, the page does not know: the words are back in the box
			assert.deepStrictEqual(
				board.messages.thread("channel", "c1").map((m) => m.body),
				[WORDS],
			)
			yield* page.expect(box).toHaveValue(WORDS)
			yield* page.keydown(box, "Enter")
			yield* settled
			assert.deepStrictEqual(
				board.messages.thread("channel", "c1").map((m) => m.body),
				[WORDS],
			)
			yield* page.expect(box).toHaveValue("")
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/chat/c1", { board, lost: dropsOnce() })),
			Effect.runPromise,
		)
	})

	it("is a new message when the words were changed before they were sent again", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.focus(box)
			yield* page.type(box, WORDS)
			yield* page.keydown(box, "Enter")
			yield* settled
			yield* page.type(box, `${WORDS} and more`)
			yield* page.keydown(box, "Enter")
			yield* settled
			assert.deepStrictEqual(
				board.messages.thread("channel", "c1").map((m) => m.body),
				[WORDS, `${WORDS} and more`],
			)
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/chat/c1", { board, lost: dropsOnce() })),
			Effect.runPromise,
		)
	})
})
