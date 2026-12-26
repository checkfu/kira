import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import type { Board } from "@kira/board/Board"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { withClosingPage } from "./ClosingPage.ts"
import { Router } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	CHOOSE_FIRST,
	DOC_CLASH,
	DOC_LET_GO,
	DocBodyMessage,
	NOT_KEPT,
	SAVED,
} from "../src/doc/Body.ts"
import { SAVE_AT_MOST } from "../src/SaveAfterPause.ts"
import {
	MET,
	holdsReader,
	moved,
	onItsWay,
	savedWords,
	syncAtRest,
	unsent,
	writing,
} from "../src/doc/Sync.ts"
import type { Sync, SyncMove } from "../src/doc/Sync.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { withOutside } from "./outside.ts"
import { EditDocBody, SaveDoc } from "../src/Kira.ts"
import type { Line } from "./cutLine.ts"
import { overLine } from "./cutLine.ts"
import { lost } from "../src/doc/Items.ts"
import { heldOf, retyped, typing } from "./docCase.ts"
import { BEA, world } from "./world.ts"

// Where a doc's text stands against the board, one state at a time: first as a table of every
// state against every move, then on a real board in memory for what a person relies on (their
// words are kept, a move away waits for them, and a save that fails says so and lets the move go).

const CLEAN = { _tag: "Clean" } as const
const DIRTY = { _tag: "Dirty" } as const
const saving = (again: boolean) => ({ _tag: "Saving", again }) as const
const reading = (dirty: boolean) => ({ _tag: "Reading", dirty }) as const
const restoring = (dirty: boolean) => ({ _tag: "Restoring", dirty }) as const

/** Every state, with each of its shapes. */
const STATES = {
	Clean: CLEAN,
	Dirty: DIRTY,
	"Saving, nothing typed since": saving(false),
	"Saving, typed since": saving(true),
	"Reading, nothing unsent": reading(false),
	"Reading, words unsent": reading(true),
	"Restoring, nothing unsent": restoring(false),
	"Restoring, words unsent": restoring(true),
	Met: MET,
} as const satisfies Record<string, Sync>
type StateName = keyof typeof STATES

const MOVES = {
	Typed: { _tag: "Typed" },
	"SaveSent, all of it": { _tag: "SaveSent", more: false },
	"SaveSent, part of it": { _tag: "SaveSent", more: true },
	NothingToSend: { _tag: "NothingToSend" },
	ReadSent: { _tag: "ReadSent" },
	RestoreSent: { _tag: "RestoreSent" },
	"Answered, as sent": { _tag: "Answered", met: false, clash: false },
	"Answered, met newer words": { _tag: "Answered", met: true, clash: false },
	"Answered, in a block someone else changed": { _tag: "Answered", met: true, clash: true },
	Failed: { _tag: "Failed", clash: false },
	"Failed, with a choice waited on": { _tag: "Failed", clash: true },
	Chose: { _tag: "Chose" },
	Restored: { _tag: "Restored" },
	RestoreFailed: { _tag: "RestoreFailed" },
} as const satisfies Record<string, SyncMove>
type MoveName = keyof typeof MOVES

/** The tables' names, in order. */
const STATE_NAMES = [
	"Clean",
	"Dirty",
	"Saving, nothing typed since",
	"Saving, typed since",
	"Reading, nothing unsent",
	"Reading, words unsent",
	"Restoring, nothing unsent",
	"Restoring, words unsent",
	"Met",
] as const satisfies ReadonlyArray<StateName>
const MOVE_NAMES = [
	"Typed",
	"SaveSent, all of it",
	"SaveSent, part of it",
	"NothingToSend",
	"ReadSent",
	"RestoreSent",
	"Answered, as sent",
	"Answered, met newer words",
	"Answered, in a block someone else changed",
	"Failed",
	"Failed, with a choice waited on",
	"Chose",
	"Restored",
	"RestoreFailed",
] as const satisfies ReadonlyArray<MoveName>
/** A name in a table and not in its list does not compile. */
const allStates: Exclude<StateName, (typeof STATE_NAMES)[number]> extends never ? true : never =
	true
const allMoves: Exclude<MoveName, (typeof MOVE_NAMES)[number]> extends never ? true : never = true

/** A state or a move added to the union does not compile here until it is in the tables above. */
type Named<Names extends string, Tag extends string> = Tag extends
	| Names
	| (Names extends `${infer Head},${string}` ? Head : never)
	? true
	: never
const everyState: Named<StateName, Sync["_tag"]> = true
const everyMove: Named<MoveName, SyncMove["_tag"]> = true

/** Where each move lands from each state. The same state means the move does not apply there. */
const LANDS: Record<StateName, Record<MoveName, Sync>> = {
	Clean: {
		Typed: DIRTY,
		"SaveSent, all of it": CLEAN,
		"SaveSent, part of it": CLEAN,
		NothingToSend: CLEAN,
		ReadSent: reading(false),
		RestoreSent: restoring(false),
		"Answered, as sent": CLEAN,
		"Answered, met newer words": DIRTY,
		"Answered, in a block someone else changed": MET,
		Failed: CLEAN,
		"Failed, with a choice waited on": CLEAN,
		Chose: CLEAN,
		Restored: reading(false),
		RestoreFailed: CLEAN,
	},
	Dirty: {
		Typed: DIRTY,
		"SaveSent, all of it": saving(false),
		"SaveSent, part of it": saving(true),
		NothingToSend: CLEAN,
		ReadSent: reading(true),
		// a version comes back only over text that is saved
		RestoreSent: DIRTY,
		"Answered, as sent": DIRTY,
		"Answered, met newer words": DIRTY,
		"Answered, in a block someone else changed": MET,
		Failed: DIRTY,
		"Failed, with a choice waited on": MET,
		Chose: DIRTY,
		Restored: reading(true),
		RestoreFailed: DIRTY,
	},
	"Saving, nothing typed since": {
		// typed while a save is on its way: kept, to go once that save is answered
		Typed: saving(true),
		"SaveSent, all of it": saving(false),
		"SaveSent, part of it": saving(false),
		NothingToSend: saving(false),
		ReadSent: saving(false),
		RestoreSent: saving(false),
		"Answered, as sent": CLEAN,
		"Answered, met newer words": DIRTY,
		"Answered, in a block someone else changed": MET,
		// not written: what it carried is unsent again
		Failed: DIRTY,
		"Failed, with a choice waited on": MET,
		Chose: saving(false),
		Restored: reading(false),
		RestoreFailed: CLEAN,
	},
	"Saving, typed since": {
		Typed: saving(true),
		"SaveSent, all of it": saving(true),
		"SaveSent, part of it": saving(true),
		NothingToSend: saving(true),
		ReadSent: saving(true),
		RestoreSent: saving(true),
		"Answered, as sent": DIRTY,
		"Answered, met newer words": DIRTY,
		"Answered, in a block someone else changed": MET,
		Failed: DIRTY,
		"Failed, with a choice waited on": MET,
		Chose: saving(true),
		Restored: reading(true),
		RestoreFailed: DIRTY,
	},
	"Reading, nothing unsent": {
		Typed: reading(true),
		"SaveSent, all of it": reading(false),
		"SaveSent, part of it": reading(false),
		NothingToSend: reading(false),
		ReadSent: reading(false),
		RestoreSent: reading(false),
		"Answered, as sent": CLEAN,
		"Answered, met newer words": DIRTY,
		"Answered, in a block someone else changed": MET,
		Failed: CLEAN,
		"Failed, with a choice waited on": CLEAN,
		Chose: reading(false),
		Restored: reading(false),
		RestoreFailed: reading(false),
	},
	"Reading, words unsent": {
		Typed: reading(true),
		"SaveSent, all of it": reading(true),
		"SaveSent, part of it": reading(true),
		NothingToSend: reading(true),
		ReadSent: reading(true),
		RestoreSent: reading(true),
		"Answered, as sent": DIRTY,
		"Answered, met newer words": DIRTY,
		"Answered, in a block someone else changed": MET,
		Failed: DIRTY,
		"Failed, with a choice waited on": MET,
		Chose: reading(true),
		Restored: reading(true),
		RestoreFailed: reading(true),
	},
	"Restoring, nothing unsent": {
		Typed: restoring(true),
		"SaveSent, all of it": restoring(false),
		"SaveSent, part of it": restoring(false),
		NothingToSend: restoring(false),
		ReadSent: restoring(false),
		RestoreSent: restoring(false),
		"Answered, as sent": CLEAN,
		"Answered, met newer words": DIRTY,
		"Answered, in a block someone else changed": MET,
		Failed: DIRTY,
		"Failed, with a choice waited on": MET,
		Chose: restoring(false),
		// the version is on the board: the page reads it next
		Restored: reading(false),
		RestoreFailed: CLEAN,
	},
	"Restoring, words unsent": {
		Typed: restoring(true),
		"SaveSent, all of it": restoring(true),
		"SaveSent, part of it": restoring(true),
		NothingToSend: restoring(true),
		ReadSent: restoring(true),
		RestoreSent: restoring(true),
		"Answered, as sent": DIRTY,
		"Answered, met newer words": DIRTY,
		"Answered, in a block someone else changed": MET,
		Failed: DIRTY,
		"Failed, with a choice waited on": MET,
		Chose: restoring(true),
		Restored: reading(true),
		RestoreFailed: DIRTY,
	},
	// words that wait on the reader's choice: nothing sends them but the choice
	Met: {
		Typed: MET,
		"SaveSent, all of it": MET,
		"SaveSent, part of it": MET,
		NothingToSend: MET,
		ReadSent: reading(true),
		RestoreSent: MET,
		"Answered, as sent": DIRTY,
		"Answered, met newer words": DIRTY,
		"Answered, in a block someone else changed": MET,
		Failed: DIRTY,
		"Failed, with a choice waited on": MET,
		Chose: DIRTY,
		Restored: reading(true),
		RestoreFailed: MET,
	},
}

/** What the page says under the text in a state. */
const says = (state: StateName) => savedWords(STATES[state])

describe("where a doc's text stands against the board", () => {
	it("moves as the table says, from every state by every move", () => {
		assert.isTrue(everyState && everyMove && allStates && allMoves)
		for (const state of STATE_NAMES) {
			for (const move of MOVE_NAMES) {
				assert.deepStrictEqual(
					moved(STATES[state], MOVES[move]),
					LANDS[state][move],
					`${state} + ${move}`,
				)
			}
		}
	})

	it("never lets go of what was typed: no move takes unsent words to Clean but a save's answer", () => {
		for (const state of STATE_NAMES) {
			if (!unsent(STATES[state])) {
				continue
			}
			for (const move of MOVE_NAMES) {
				const landed = moved(STATES[state], MOVES[move])
				// Dirty with nothing to send is the text saying what the board already has
				const sent = state === "Dirty" && (move.startsWith("SaveSent") || move === "NothingToSend")
				assert.isTrue(sent || unsent(landed), `${state} + ${move}`)
			}
		}
	})

	it("asks the board one thing at a time: nothing is sent while something is on its way", () => {
		for (const state of STATE_NAMES) {
			if (!onItsWay(STATES[state])) {
				continue
			}
			for (const move of ["SaveSent, all of it", "ReadSent", "RestoreSent"] as const) {
				assert.deepStrictEqual(
					moved(STATES[state], MOVES[move]),
					STATES[state],
					`${state} + ${move}`,
				)
			}
		}
	})

	it("typed during a save, the words go once it is answered", () => {
		const sent = moved(moved(DIRTY, MOVES.Typed), MOVES["SaveSent, all of it"])
		const typed = moved(sent, MOVES.Typed)
		assert.deepStrictEqual(typed, saving(true))
		assert.strictEqual(savedWords(typed), "Saving…")
		const answered = moved(typed, MOVES["Answered, as sent"])
		assert.deepStrictEqual(answered, DIRTY)
		assert.strictEqual(savedWords(answered), "Not saved yet")
		assert.deepStrictEqual(moved(answered, MOVES["SaveSent, all of it"]), saving(false))
	})

	it("holds the reader, by a waiting move and the browser's leave prompt, exactly while leaving would lose words", () => {
		const HOLDS: Record<StateName, boolean> = {
			Clean: false,
			Dirty: true,
			"Saving, nothing typed since": true,
			"Saving, typed since": true,
			"Reading, nothing unsent": false,
			"Reading, words unsent": true,
			"Restoring, nothing unsent": true,
			"Restoring, words unsent": true,
			Met: true,
		}
		for (const state of STATE_NAMES) {
			assert.strictEqual(holdsReader(STATES[state]), HOLDS[state], state)
		}
	})

	it("says under the text what a person needs to know, and holds a move away while it matters", () => {
		assert.strictEqual(says("Clean"), "")
		assert.strictEqual(says("Dirty"), "Not saved yet")
		assert.strictEqual(says("Saving, nothing typed since"), "Saving…")
		assert.strictEqual(says("Reading, nothing unsent"), "")
		assert.strictEqual(says("Reading, words unsent"), "Not saved yet")
		assert.strictEqual(says("Restoring, nothing unsent"), "Saving…")
		// a read with nothing unsent writes nothing: it holds no one on the page
		assert.isFalse(writing(reading(false)) || unsent(reading(false)))
	})
})

const button = (name: string) => HtmlLocator.role("button", { name })

/** Someone else saves the doc's whole text behind the page. */
const otherWrote = (board: Board, text: string) => {
	board.docs.save("d", board.docs.get("d")?.body ?? "", text, person(BEA, 50), `other:${text}`)
}

const seeded = () =>
	world((board) => {
		board.docs.create({ id: "d", title: "Plan", text: "One.\n\nTwo.\n" }, person(BEA, 2), "k1")
	})

describe("a doc's title", () => {
	it("is saved when typing in it stops, with the reader still in the field", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One."))
			const title = HtmlLocator.label("Title")
			yield* page.type(title, "Plan, renamed")
			// not yet: the reader may still be typing
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.title, "Plan")
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.title, "Plan, renamed")
			yield* page.expect(title).toHaveValue("Plan, renamed")
			// and typing on is saved against the title just sent, not refused as changed
			yield* page.type(title, "Plan, renamed twice")
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.title, "Plan, renamed twice")
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

// SEEN in review: a phone that hides the tab may discard it before a timer sends what is typed.
// The page hidden is the last moment a page is sure of: what is typed goes then, not later.
describe("a doc whose page is hidden", () => {
	it("sends its text at once, before the pause that would send it", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		await Effect.gen(function* () {
			yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One.\n\nTwo.\n")
			yield* TestHost.setVisible(false)
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("sends its title at once, before the pause that would send it", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One."))
			yield* page.type(HtmlLocator.label("Title"), "Plan, renamed")
			assert.strictEqual(board.docs.get("d")?.title, "Plan")
			yield* TestHost.setVisible(false)
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.title, "Plan, renamed")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

// A tab that closes or navigates away can be gone before the page is ever marked hidden: the
// page's own leaving events are heard too, so the text is sent on them as well.
describe("a doc whose page is leaving", () => {
	for (const kind of ["pagehide", "beforeunload"]) {
		it(`sends its text at once on ${kind}, before the pause that would send it`, async () => {
			const { board, layer } = seeded()
			const held = heldOf(board)
			await withClosingPage((_closing, fire) =>
				Effect.gen(function* () {
					yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
					yield* TestHost.settle
					assert.strictEqual(board.docs.get("d")?.text, "One.\n\nTwo.\n")
					fire(kind)
					yield* TestHost.settle
					assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
				}),
			).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
				Effect.runPromise,
			)
		})
	}

	it("sends its title at once on pagehide, before the pause that would send it", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		await withClosingPage((_closing, fire) =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One."))
				yield* page.type(HtmlLocator.label("Title"), "Plan, renamed")
				assert.strictEqual(board.docs.get("d")?.title, "Plan")
				fire("pagehide")
				yield* TestHost.settle
				assert.strictEqual(board.docs.get("d")?.title, "Plan, renamed")
			}),
		).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

describe("a doc's save, said under the text", () => {
	// SEEN on live: "Not saved yet" showed while typing, then went with no word that it was saved
	it("says Saved, dim, for a moment after the save lands, then nothing", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			const saved = Locator.text(SAVED, { exact: true })
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			yield* page.expect(saved).toBeAbsent()
			// typing stopped: the save goes, and lands
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
			yield* page.expect(saved).toExist()
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			// a moment later it has been said
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(saved).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

describe("leaving a doc with words not yet saved", () => {
	it("asks the browser to stop a closing page while words are not kept, and not after", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		await withClosingPage((closing) =>
			Effect.gen(function* () {
				yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
				yield* TestHost.settle
				assert.isTrue(closing())
				yield* TestClock.adjust("1500 millis")
				yield* TestHost.settle
				assert.isFalse(closing())
			}),
		).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("waits for the save, then goes where the reader was going", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const went = await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			const router = yield* Router.Router
			// before the wait for typing to stop is over: the move is what sends the save
			yield* router.navigate("/docs")
			yield* TestHost.settle
			return router.location().url
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
		assert.strictEqual(went, "/docs")
	})

	it("stays, and says why, when the save does not get through", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		// archived behind the page: the board takes no more text for it
		board.docs.edit("d", "archived", false, true, person(BEA, 20), "gone")
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			const router = yield* Router.Router
			const before = router.location().url
			yield* router.navigate("/docs")
			yield* TestHost.settle
			// the words are still here, still unsent, and the page says what went wrong
			yield* page.expect(Locator.text("One, typed.")).toExist()
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			yield* page.expect(Locator.text("This is archived. Restore it to change it.")).toExist()
			assert.strictEqual(router.location().url, before)
			// the move was let go, not kept for later: nothing takes the reader away afterwards
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			return router.location().url
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(at, "/")
		assert.strictEqual(board.docs.get("d")?.text, "One.\n\nTwo.\n")
	})
})

describe("typing while someone else saves the whole text", () => {
	it("reads the doc again, says so, and is unsent until the next save is answered", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		// someone else saves the whole text behind the page: its sitting is over
		const doc = board.docs.get("d")
		board.docs.save(
			"d",
			doc?.body ?? "",
			"One, by a bot.\n\nTwo.\n\nThree.\n",
			person(BEA, 50),
			"door",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 1, "Two, typed."))
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			// the board answered that these words met newer ones: the page read the doc again,
			// says so, and has not written over what the other saved
			yield* page.expect(Locator.text("One, by a bot.")).toExist()
			yield* page.expect(Locator.text("Three.")).toExist()
			// and what the reader typed, in a block the other did not change, is still here
			yield* page.expect(Locator.text("Two, typed.")).toExist()
			yield* page
				.expect(
					Locator.text(
						"This doc changed while you were typing. It was read again, and your words were kept.",
					),
				)
				.toExist()
			// met words go again: the page is unsent, and the wait for typing to stop starts over
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			yield* page.expect(Locator.text("Saving…")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		// both people's words are on the board: the other's in their blocks, the reader's in theirs
		assert.strictEqual(board.docs.get("d")?.text, "One, by a bot.\n\nTwo, typed.\n\nThree.\n")
	})

	it("words in a block someone else changed too are not sent over theirs, nor taken off the page: the reader is asked", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		// someone else saves behind the page, with other words for the same block
		otherWrote(board, "One, by another.\n\nTwo.\n\nThree.\n")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			// both are on the page: the reader's where they typed them, the other's in the notice
			yield* page.expect(Locator.text(DOC_CLASH)).toExist()
			yield* page.expect(Locator.text("One, typed.")).toExist()
			yield* page.expect(Locator.text("One, by another.")).toExist()
			yield* page.expect(Locator.text("Three.")).toExist()
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			// and nothing is sent by itself, however long the page waits
			yield* TestClock.adjust("5 minutes")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One, by another.\n\nTwo.\n\nThree.\n")
			yield* page.expect(Locator.text("One, typed.")).toExist()
			// keeping theirs sends them against the text as it is now
			yield* page.click(button("Keep mine"))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text(DOC_CLASH)).toBeAbsent()
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n\nThree.\n")
	})

	// KIR-146: two people typing in one paragraph, in places apart, both keep their words
	it("words in a block someone else changed elsewhere in it are kept with theirs, and sent", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		otherWrote(board, "One, by another.\n\nTwo.\n\nThree.\n")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "So, One."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text(DOC_CLASH)).toBeAbsent()
			yield* page.expect(Locator.text("So, One, by another.")).toExist()
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "So, One, by another.\n\nTwo.\n\nThree.\n")
	})

	// SEEN: two people typing in one line, the notice showed theirs as "\[A end\]": the words as
	// they are written down, marks and escapes and all, not as the page reads them
	it("shows the other's words as the page reads them, with no marks written out", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		otherWrote(board, "One, \\[by\\] **another**.\n\nTwo.\n")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text(DOC_CLASH)).toExist()
			yield* page.expect(Locator.text("One, [by] another.")).toExist()
			yield* page.expect(Locator.text(String.raw`One, \[by\] **another**.`)).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("a move away while the choice waits stays, says why, and goes once the reader has chosen", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		otherWrote(board, "One, by another.\n\nTwo.\n")
		const went = await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text(DOC_CLASH)).toExist()
			const router = yield* Router.Router
			const from = router.location().url
			yield* router.navigate("/docs")
			yield* TestHost.settle
			// still here, with the words, and told what the page waits on
			assert.strictEqual(router.location().url, from)
			yield* page.expect(Locator.text(CHOOSE_FIRST)).toExist()
			yield* page.expect(Locator.text("One, typed.")).toExist()
			assert.strictEqual(board.docs.get("d")?.text, "One, by another.\n\nTwo.\n")
			yield* page.click(button("Keep mine"))
			yield* page.expect(Locator.text(CHOOSE_FIRST)).toBeAbsent()
			yield* router.navigate("/docs")
			yield* TestHost.settle
			return router.location().url
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(went, "/docs")
		assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
	})

	it("taking theirs draws their words, and the reader's stay in sight to copy until dismissed", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		otherWrote(board, "One, by another.\n\nTwo.\n")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.click(button("Take theirs"))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text(DOC_CLASH)).toBeAbsent()
			yield* page.expect(Locator.text(DOC_LET_GO)).toExist()
			yield* page.expect(Locator.text("One, typed.")).toExist()
			yield* page.expect(Locator.text("One, by another.")).toExist()
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			yield* page.click(button("Dismiss"))
			yield* page.expect(Locator.text("One, typed.")).toBeAbsent()
			yield* page.expect(Locator.text("One, by another.")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, by another.\n\nTwo.\n")
	})

	it("the other's words arriving by a read, before the reader's were sent, ask the same", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		otherWrote(board, "One, by another.\n\nTwo.\n")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			// the board's nudge is read before the save's wait is over
			page.root.send(DocBodyMessage.ReadDue())
			yield* TestHost.settle
			yield* page.expect(Locator.text(DOC_CLASH)).toExist()
			yield* page.expect(Locator.text("One, typed.")).toExist()
			yield* page.expect(Locator.text("One, by another.")).toExist()
			yield* TestClock.adjust("5 minutes")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One, by another.\n\nTwo.\n")
			// the other writes there again while the choice waits: one notice still, with their
			// newest words, and the reader's block as they left it
			otherWrote(board, "One, by another, twice.\n\nTwo.\n")
			page.root.send(DocBodyMessage.ReadDue())
			yield* TestHost.settle
			yield* page.expect(Locator.text(DOC_CLASH)).toExist()
			yield* page.expect(Locator.text("One, typed.")).toExist()
			yield* page.expect(Locator.text("One, by another, twice.")).toExist()
			yield* page.expect(Locator.text("One, by another.")).toBeAbsent()
			yield* TestClock.adjust("5 minutes")
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, by another, twice.\n\nTwo.\n")
	})

	it("a paragraph the other made a heading while the reader typed in it: both stay, and the reader is told", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		otherWrote(board, "# One.\n\nTwo.\n")
		assert.isTrue(
			heldOf(board).items.some((item) => item.kind === "heading" && item.deleted === ""),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("One, typed.")).toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "One." })).toExist()
			yield* page
				.expect(
					Locator.text(
						"This doc changed while you were typing. It was read again, and your words were kept.",
					),
				)
				.toExist()
			yield* TestClock.adjust("10 seconds")
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.include(board.docs.get("d")?.text, "# One.")
		assert.include(board.docs.get("d")?.text, "One, typed.")
	})

	it("keeps a block the reader added when the board answers that the save met newer words", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const doc = board.docs.get("d")
		board.docs.save("d", doc?.body ?? "", "One, by a bot.\n\nTwo.\n", person(BEA, 50), "door")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(
				typing(board, held, 0, "One.", {
					added: [{ id: "mine", type: "paragraph", content: [{ text: "Added by the reader." }] }],
				}),
			)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Added by the reader.")).toExist()
			yield* page.expect(Locator.text("One, by a bot.")).toExist()
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(
			board.docs.get("d")?.text,
			"One, by a bot.\n\nTwo.\n\nAdded by the reader.\n",
		)
	})
})

describe("what the reader did to a block in a save that met newer words", () => {
	it("a block the reader took out stays out, and goes from the board with the next save", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		// someone else saves the whole text behind the page, with other words for another block
		const doc = board.docs.get("d")
		board.docs.save(
			"d",
			doc?.body ?? "",
			"One, by a bot.\n\nTwo.\n\nThree.\n",
			person(BEA, 50),
			"door",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(
				typing(board, held, 0, "One.", { shaped: (blocks) => blocks.filter((_, at) => at !== 1) }),
			)
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			// the other's words are read, and the block the reader took out has not come back
			yield* page.expect(Locator.text("One, by a bot.")).toExist()
			yield* page.expect(Locator.text("Three.")).toExist()
			yield* page.expect(Locator.text("Two.")).toBeAbsent()
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, by a bot.\n\nThree.\n")
	})

	it("a block the reader took out comes back when the other changed its words: theirs are not lost unseen", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const doc = board.docs.get("d")
		board.docs.save("d", doc?.body ?? "", "One.\n\nTwo, by a bot.\n", person(BEA, 50), "door")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(
				typing(board, held, 0, "One.", { shaped: (blocks) => blocks.filter((_, at) => at !== 1) }),
			)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Two, by a bot.")).toExist()
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One.\n\nTwo, by a bot.\n")
	})

	it("a paragraph made a heading shows once, as the heading, and reaches the board so", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const doc = board.docs.get("d")
		board.docs.save("d", doc?.body ?? "", "One, by a bot.\n\nTwo.\n", person(BEA, 50), "door")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(
				typing(board, held, 0, "One.", {
					shaped: (blocks) =>
						blocks.map((block, at) => (at === 1 ? { ...block, type: "heading1" as const } : block)),
				}),
			)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("One, by a bot.")).toExist()
			// the words are on the page once: the heading, with no paragraph of the same words beside it
			yield* page.expect(Locator.text("Two.")).toHaveCount(1)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, by a bot.\n\n# Two.\n")
	})
})

/** The board refusing every save until `mended`, as a line that is down would. `asked` counts the saves tried. */
const down = (board: Board) => {
	const line = { mended: false, asked: 0 }
	const layer = EditDocBody.toLayer(
		Effect.succeed(({ id, since, ops }) =>
			Effect.suspend(() => {
				line.asked += ops.length === 0 ? 0 : 1
				return line.mended
					? Effect.sync(() =>
							board.docs.editBody(id, since, ops, person(BEA, 60), `down:${line.asked}`),
						)
					: Effect.fail(refusal("Unavailable", "The board could not be reached."))
			}),
		),
	)
	return { line, layer }
}

/** The board taking the first save and its answer being lost on the way back; later ones answered. */
const lostOnce = (board: Board) => {
	const line = { asked: 0, outcomes: [] as Array<ReadonlyArray<string>> }
	const layer = EditDocBody.toLayer(
		Effect.succeed(({ id, since, ops }) =>
			Effect.suspend(() => {
				if (ops.length === 0) {
					return Effect.sync(() => board.docs.editBody(id, since, ops, person(BEA, 60), "read"))
				}
				line.asked += 1
				const answer = board.docs.editBody(id, since, ops, person(BEA, 60), `lost:${line.asked}`)
				line.outcomes.push(answer.outcomes)
				return line.asked === 1
					? Effect.fail(refusal("Unavailable", "The board could not be reached."))
					: Effect.succeed(answer)
			}),
		),
	)
	return { line, layer }
}

describe("something the board refused of a save", () => {
	const item = (id: string, content: string) => ({
		id,
		kind: "text",
		content,
		gap: "1",
		place: id,
		deleted: "",
		seq: 1,
	})
	const now = { seq: 2, items: [item("old", "Old."), item("new", "New.")] }
	const held = { seq: 1, items: [item("old", "Old.")] }
	const said = (id: string, words: string) =>
		lost(held, now, { ops: [id], words: { [id]: words }, order: null }, ["Refused"])
	it("is no loss when it is a new line that is there with the same words, and is one otherwise", () => {
		assert.isFalse(said("new", "New."))
		assert.isTrue(said("new", "New, typed on."))
		assert.isTrue(said("old", "Old."))
		assert.isTrue(said("gone", "Gone."))
		assert.isTrue(lost(held, now, null, ["Refused"]))
		assert.isFalse(lost(held, now, null, ["applied", "nothing", "Changed"]))
	})
})

describe("a save whose answer was lost on the way back", () => {
	it("is sent again as the same ops, which the board knows it has, not as a change someone else made", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const { line, layer: lostAnswer } = lostOnce(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(line.asked, 1)
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			// the page sends it again by itself
			yield* TestClock.adjust("1 minute")
			yield* TestHost.settle
			assert.strictEqual(line.asked, 2)
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), lostAnswer]),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
		// the board had it the first time: the second says so, and nothing in it is a clash
		assert.deepStrictEqual(
			line.outcomes.at(1)?.filter((outcome) => outcome !== "nothing"),
			[],
		)
	})

	const lineOf = (id: string): Block => ({
		id,
		type: "paragraph",
		content: [{ text: `Line ${id}.` }],
	})
	it("takes new lines that landed, and lines added under them before it is sent again", async () => {
		const { board, layer } = seeded()
		const { line, layer: lostAnswer } = lostOnce(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(
				typing(board, heldOf(board), 0, "One.", { added: ["a", "b", "c"].map(lineOf) }),
			)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(line.asked, 1)
			const blocks = page.root.model()?.blocks ?? []
			page.root.send(
				DocBodyMessage.ChangedBlocks({ blocks: [...blocks, lineOf("d"), lineOf("e")] }),
			)
			yield* TestHost.settle
			yield* TestClock.adjust("1 minute")
			yield* TestHost.settle
			// asked for at other places, the lines that landed were refused, and the page said they
			// were not saved
			assert.strictEqual(line.asked, 2)
			assert.notInclude(line.outcomes.at(1) ?? [], "Refused")
			assert.isNull(page.root.model()?.error)
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), lostAnswer]),
			Effect.runPromise,
		)
		assert.strictEqual(
			board.docs.get("d")?.text,
			"One.\n\nTwo.\n\nLine a.\n\nLine b.\n\nLine c.\n\nLine d.\n\nLine e.\n",
		)
	})

	it("does not say lines are lost that landed, when more were put between them before it is sent again", async () => {
		const { board, layer } = seeded()
		const { line, layer: lostAnswer } = lostOnce(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(
				typing(board, heldOf(board), 0, "One.", { added: ["a", "b", "c"].map(lineOf) }),
			)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(line.asked, 1)
			const blocks = (page.root.model()?.blocks ?? []).slice(0, 2)
			page.root.send(
				DocBodyMessage.ChangedBlocks({
					blocks: [...blocks, ...["a", "d", "b", "e", "c"].map(lineOf)],
				}),
			)
			yield* TestHost.settle
			yield* TestClock.adjust("1 minute")
			yield* TestHost.settle
			assert.include(line.outcomes.at(1) ?? [], "Refused")
			assert.isNull(page.root.model()?.error)
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			// every line is kept, once; the board's own order of them stands
			const lines = (board.docs.get("d")?.text ?? "").trim().split("\n\n")
			assert.sameMembers(lines, [
				...["One.", "Two."],
				...["a", "b", "c", "d", "e"].map((id) => `Line ${id}.`),
			])
			assert.strictEqual(page.root.model()?.blocks.length, lines.length)
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), lostAnswer]),
			Effect.runPromise,
		)
	})
})

/** A doc's edits and reads as the app sends them, one of the two over a line the test cuts. */
const bodyOver = (line: Line, tag: "DocBodyEdit" | "DocBodyGet") =>
	Layer.fresh(EditDocBody.layer).pipe(Layer.provide(overLine(line, tag)))

describe("a line that goes while a doc is typed in", () => {
	// a save the board took, whose answer was lost, then more words in the same block: sent as
	// another change they met this page's own, and the page said someone else had written them
	it("keeps every word typed on after a save whose answer was lost, and asks about none", async () => {
		const { board, layer } = seeded()
		const line: Line = { is: "losing answers" }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), 0, "One, typed."))
			const type = (words: ReadonlyArray<string>) =>
				Effect.gen(function* () {
					const blocks = page.root.model()?.blocks ?? []
					page.root.send(
						DocBodyMessage.ChangedBlocks({
							blocks: blocks.map((block, at) => retyped(block, words[at] ?? "")),
						}),
					)
					yield* TestHost.settle
				})
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
			yield* type(["One, typed. And more.", "Two."])
			yield* TestClock.adjust("3 seconds")
			line.is = "cut"
			yield* type(["One, typed. And more.", "Two, too."])
			yield* TestClock.adjust("1 minute")
			yield* TestHost.settle
			yield* page.expect(Locator.text(DOC_CLASH)).toBeAbsent()
			line.is = "up"
			// the first save is answered, and then what was typed on goes
			yield* TestClock.adjust("11 seconds")
			yield* TestHost.settle
			yield* TestClock.adjust("3 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text(DOC_CLASH)).toBeAbsent()
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			assert.isFalse(holdsReader(page.root.model()?.sync ?? DIRTY))
		}).pipe(
			Effect.scoped,
			Effect.provide(
				Layer.provideMerge(bodyOver(line, "DocBodyEdit"), withOutside(layer)).pipe(
					Layer.provideMerge(TestClock.layer()),
				),
			),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, typed. And more.\n\nTwo, too.\n")
	})

	it("holds a move away until the words are saved, and lets go of it when the reader types on", async () => {
		for (const typesOn of [false, true]) {
			const { board, layer } = seeded()
			const line: Line = { is: "cut" }
			const at = await Effect.gen(function* () {
				const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), 0, "One, typed."))
				const router = yield* Router.Router
				yield* router.navigate("/docs")
				yield* TestHost.settle
				yield* TestClock.adjust("20 seconds")
				yield* TestHost.settle
				assert.strictEqual(router.location().url, "/")
				if (typesOn) {
					const blocks = page.root.model()?.blocks ?? []
					page.root.send(
						DocBodyMessage.ChangedBlocks({
							blocks: blocks.map((block, index) =>
								index === 0 ? retyped(block, "One, typed. And more.") : block,
							),
						}),
					)
					yield* TestHost.settle
				}
				line.is = "up"
				yield* TestClock.adjust("11 seconds")
				yield* TestHost.settle
				yield* TestClock.adjust("3 seconds")
				yield* TestHost.settle
				return router.location().url
			}).pipe(
				Effect.scoped,
				Effect.provide(
					Layer.provideMerge(bodyOver(line, "DocBodyEdit"), withOutside(layer)).pipe(
						Layer.provideMerge(TestClock.layer()),
					),
				),
				Effect.runPromise,
			)
			assert.strictEqual(at, typesOn ? "/" : "/docs")
			assert.strictEqual(
				board.docs.get("d")?.text,
				typesOn ? "One, typed. And more.\n\nTwo.\n" : "One, typed.\n\nTwo.\n",
			)
		}
	})

	it("reads what someone else wrote once it is back, and says nothing meanwhile", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const line: Line = { is: "cut" }
		board.docs.editBody(
			"d",
			held.seq,
			[
				{
					id: "bot:1",
					item: held.items[1]?.id ?? "",
					action: "set",
					slot: "content",
					before: "Two.",
					after: "Two, by a bot.",
				},
			],
			person(BEA, 50),
			"bot",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(
				typing(board, held, -1, "", { edits: heldOf(board).seq }),
			)
			yield* TestClock.adjust("20 seconds")
			yield* TestHost.settle
			assert.isNull(page.root.model()?.error ?? null)
			line.is = "up"
			yield* TestClock.adjust("1 minute")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Two, by a bot.")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(
				Layer.provideMerge(bodyOver(line, "DocBodyGet"), withOutside(layer)).pipe(
					Layer.provideMerge(TestClock.layer()),
				),
			),
			Effect.runPromise,
		)
	})
})

describe("a first read that does not get through", () => {
	it("is asked again after a wait that grows, not at once and without end", async () => {
		const { board, layer } = seeded()
		const line = { mended: false, asked: 0 }
		const failing = EditDocBody.toLayer(
			Effect.succeed(({ id, since, ops }) =>
				Effect.suspend(() => {
					line.asked += 1
					return line.mended
						? Effect.sync(() => board.docs.editBody(id, since, ops, person(BEA, 60), "read"))
						: Effect.fail(refusal("NotYours", "You can look, not change."))
				}),
			),
		)
		await Effect.gen(function* () {
			// the first words typed in it wait for that read too
			yield* HtmlPlay.fromCase(typing(board, heldOf(board), 0, "One, typed.", { unread: true }))
			yield* TestHost.settle
			assert.strictEqual(line.asked, 1)
			yield* TestClock.adjust("1 minute")
			yield* TestHost.settle
			assert.isAbove(line.asked, 1)
			assert.isBelow(line.asked, 10)
			line.mended = true
			yield* TestClock.adjust("2 minutes")
			yield* TestHost.settle
			const asked = line.asked
			yield* TestClock.adjust("5 minutes")
			yield* TestHost.settle
			assert.strictEqual(line.asked, asked)
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), failing]),
			Effect.runPromise,
		)
	})
})

describe("a save that did not get through", () => {
	it("goes again by itself, with nothing typed, and lands once the line is back", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const { line, layer: lineDown } = down(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(line.asked, 1)
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			line.mended = true
			// nothing is typed, pressed or hidden
			yield* TestClock.adjust("1 minute")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), lineDown]),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
	})

	it("typed while it was on its way, the words still go by themselves after it fails", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const line = { mended: false }
		const failing = EditDocBody.toLayer(
			Effect.succeed(({ id, since, ops }) =>
				Effect.sleep("3 seconds").pipe(
					Effect.andThen(
						Effect.suspend(() =>
							line.mended
								? Effect.sync(() => board.docs.editBody(id, since, ops, person(BEA, 60), "late"))
								: Effect.fail(refusal("Unavailable", "The board could not be reached.")),
						),
					),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Saving…")).toExist()
			const blocks = page.root.model()?.blocks ?? []
			page.root.send(
				DocBodyMessage.ChangedBlocks({
					blocks: blocks.map((block, at) => (at === 1 ? retyped(block, "Two, typed.") : block)),
				}),
			)
			yield* TestHost.settle
			// the wait for typing to stop runs out while the save is on its way; then the save fails
			yield* TestClock.adjust("3 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			line.mended = true
			yield* TestClock.adjust("1 minute")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), failing]),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo, typed.\n")
	})
})

describe("a new doc typed in before its first read is back", () => {
	// SEEN: on a slow line (1.2 s a round trip) the title took the keys, Enter went to a body that
	// could not be typed in until the doc's items were read, and what came next was lost; once it
	// could be, the first read drew the board's empty doc over it
	it("keeps what was typed, and saves it once the read is back", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: "" }, person(BEA, 2), "k1")
		})
		const typed: Block = {
			id: "n1",
			type: "paragraph",
			content: [{ text: "Typed before the read." }],
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(
				typing(board, { seq: 0, items: [] }, -1, "", { added: [typed], unread: true }),
			)
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Typed before the read.")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "Typed before the read.\n")
	})
})

describe("a title left before the doc is read again", () => {
	// SEEN: on a slow line the title typed and left went back to "Untitled" in the field, and
	// stayed so until the doc's next read came back: the board had the new one all along
	it("shows the title sent, not the one the page was opened with", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One."))
			page.root.send(DocBodyMessage.TypedTitle({ title: "Roadmap" }))
			page.root.send(DocBodyMessage.ChangedTitle({ title: "Roadmap" }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("Title")).toHaveValue("Roadmap")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.title, "Roadmap")
	})
})

describe("typing that never pauses", () => {
	// SEEN: a sentence typed without a 1.5 second pause sent nothing until it stopped: a crash or a
	// closed lid in the middle of a long run of typing lost all of it
	it("is saved at the longest wait, still typing, and again after the next", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "O"))
			const typeOn = (words: string) =>
				Effect.gen(function* () {
					const blocks = page.root.model()?.blocks ?? []
					page.root.send(
						DocBodyMessage.ChangedBlocks({
							blocks: blocks.map((block, at) => (at === 0 ? retyped(block, words) : block)),
						}),
					)
					yield* TestHost.settle
					// a key a second: never the pause a save waits for
					yield* TestClock.adjust("1 second")
					yield* TestHost.settle
				})
			const words = "One, typed on and on"
			for (let end = 2; end <= words.length; end += 1) {
				yield* typeOn(words.slice(0, end))
				const sent = board.docs.get("d")?.text ?? ""
				// by the longest wait some of it is kept, while the typing goes on
				if (end === SAVE_AT_MOST / 1000 + 1) {
					assert.notStrictEqual(sent, "One.\n\nTwo.\n")
				}
			}
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		// and it stays sent: more of the run is kept than its start
		assert.match(board.docs.get("d")?.text ?? "", /^One, typed on/u)
	})
})

describe("a long run of typing", () => {
	// SEEN by a tester: after fifteen seconds of typing, the doc said "Not saved yet" for several
	// seconds, and a closed tab lost the last lines. A run of typing is kept about every second
	it("is kept about every second as it goes, however fast the keys come", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "O"))
			const typeOn = (words: string) =>
				Effect.gen(function* () {
					const blocks = page.root.model()?.blocks ?? []
					page.root.send(
						DocBodyMessage.ChangedBlocks({
							blocks: blocks.map((block, at) => (at === 0 ? retyped(block, words) : block)),
						}),
					)
					yield* TestHost.settle
					// a key every half second: never the pause a save waits for
					yield* TestClock.adjust("500 millis")
					yield* TestHost.settle
				})
			const words = "One, typed on and on and on"
			let kept = 0
			let last = board.docs.get("d")?.text ?? ""
			// fifteen seconds of typing: the board is written to more than ten times, not three
			for (let end = 2; end <= 31; end += 1) {
				yield* typeOn(words.slice(0, Math.min(end, words.length)))
				const sent = board.docs.get("d")?.text ?? ""
				if (sent !== last) {
					kept += 1
					last = sent
				}
			}
			assert.isAtLeast(kept, 7)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

describe("a save the board will not take", () => {
	it("is asked once and not again, however long the page stays open, and says so", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const asked = { saves: 0 }
		const never = EditDocBody.toLayer(
			Effect.succeed(({ ops }) =>
				Effect.suspend(() => {
					asked.saves += ops.length === 0 ? 0 : 1
					return Effect.fail(refusal("Archived", "This doc is archived."))
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(asked.saves, 1)
			yield* page.expect(Locator.text(`This doc is archived. ${NOT_KEPT}`)).toExist()
			// an hour with the page open: the board is not asked again
			yield* TestClock.adjust("1 hour")
			yield* TestHost.settle
			assert.strictEqual(asked.saves, 1)
			// the reader types again: that is sent, once
			const blocks = page.root.model()?.blocks ?? []
			page.root.send(
				DocBodyMessage.ChangedBlocks({
					blocks: blocks.map((block, at) => (at === 1 ? retyped(block, "Two, typed.") : block)),
				}),
			)
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(asked.saves, 2)
			yield* TestClock.adjust("1 hour")
			yield* TestHost.settle
			assert.strictEqual(asked.saves, 2)
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), never]),
			Effect.runPromise,
		)
	})

	it("a line that stays down is tried less and less often, not every second and a half", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const { line, layer: lineDown } = down(board)
		await Effect.gen(function* () {
			yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(line.asked, 1)
			// ten minutes down: at a try every second and a half that would be four hundred
			for (let minute = 0; minute < 10; minute += 1) {
				yield* TestClock.adjust("1 minute")
				yield* TestHost.settle
			}
			assert.isAbove(line.asked, 5)
			assert.isBelow(line.asked, 20)
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), lineDown]),
			Effect.runPromise,
		)
	})
})

/**
 * The board as a slow line would have it: a save's answer comes three seconds after it is
 * sent, on the test's clock. `asked` counts the saves that carried ops.
 */
const slowly = (board: Board) => {
	const asked = { saves: 0 }
	const layer = EditDocBody.toLayer(
		Effect.succeed(({ id, since, ops }) =>
			Effect.sleep("3 seconds").pipe(
				Effect.andThen(
					Effect.sync(() => {
						asked.saves += ops.length === 0 ? 0 : 1
						return board.docs.editBody(id, since, ops, person(BEA, 60), `slow:${asked.saves}`)
					}),
				),
			),
		),
	)
	return { asked, layer }
}

describe("words still unsent when a save is answered", () => {
	it("typed while a slow save was on its way, they go by themselves", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const slow = slowly(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed."))
			// typing stopped: the save goes, and its answer is three seconds away
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Saving…")).toExist()
			// more is typed while it is on its way, as the editor would say it
			const blocks = page.root.model()?.blocks ?? []
			page.root.send(
				DocBodyMessage.ChangedBlocks({
					blocks: blocks.map((block, at) => (at === 1 ? retyped(block, "Two, typed.") : block)),
				}),
			)
			yield* TestHost.settle
			// the wait for typing to stop runs out while the first save is still on its way
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Saving…")).toExist()
			// the first save is answered: what it carried is on the board, the rest is still here
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			// nothing more is typed, pressed or hidden: the rest goes once the wait is over again
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Saving…")).toExist()
			yield* TestClock.adjust("4 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			yield* page.expect(Locator.text("Saving…")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), slow.layer]),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo, typed.\n")
		assert.strictEqual(slow.asked.saves, 2)
	})

	it("more than one call carries, the rest goes by itself, with no pause between", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		// 120 new blocks are 240 ops: one call carries 200
		const added = Array.from({ length: 120 }, (_, at): Block => ({
			id: `n${at}`,
			type: "paragraph",
			content: [{ text: `Line ${at}.` }],
		}))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One.", { added }))
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			// a pause of a second and a half after each call held a long paste, and the way out of
			// the page, for most of a minute
			assert.include(board.docs.get("d")?.text ?? "", "Line 119.")
			assert.deepStrictEqual(
				(page.root.model()?.blocks ?? []).slice(2).map((block) => block.id),
				added.map((block) => block.id),
			)
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
		const text = board.docs.get("d")?.text ?? ""
		assert.strictEqual(
			text,
			`One.\n\nTwo.\n\n${added.map((_, at) => `Line ${at}.`).join("\n\n")}\n`,
		)
	})
})

describe("leaving while an earlier version is being brought back", () => {
	it("is let go when the version does not come back, and never happens later", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		// the board refuses the version, three seconds after it is asked
		const refusing = SaveDoc.toLayer(
			Effect.succeed(() =>
				Effect.sleep("3 seconds").pipe(
					Effect.andThen(Effect.fail(refusal("Changed", "This doc changed. Read it again."))),
				),
			),
		)
		const at = await Effect.gen(function* () {
			// the text here says what the board has: once the wait is over there is nothing to send
			const page = yield* HtmlPlay.fromCase(typing(board, held, 0, "One."))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			const router = yield* Router.Router
			const before = router.location().url
			page.root.send(DocBodyMessage.PickedVersion({ text: "An earlier one.\n" }))
			yield* TestHost.settle
			// the reader moves away while it is on its way: the move waits
			yield* router.navigate("/docs")
			yield* TestHost.settle
			assert.strictEqual(router.location().url, before)
			// it does not come back: the page says why, and the reader is still here
			yield* TestClock.adjust("4 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("This doc changed. Read it again.")).toExist()
			assert.strictEqual(router.location().url, before)
			// they type on, and that save goes through: it takes them nowhere
			const blocks = page.root.model()?.blocks ?? []
			page.root.send(
				DocBodyMessage.ChangedBlocks({
					blocks: blocks.map((block, index) =>
						index === 0 ? retyped(block, "One, typed.") : block,
					),
				}),
			)
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Not saved yet")).toBeAbsent()
			return { before, after: router.location().url }
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer(), refusing]),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
		assert.strictEqual(at.after, at.before)
	})
})

// Back, forward and a reload bring the page's state back and none of its calls: a state saved as
// "on its way" would wait for ever, and the text would never be saved or read again.
describe("where a doc's text stands when history brings its page back", () => {
	it("has nothing on its way, and what a lost ask carried is unsent", () => {
		const cases: ReadonlyArray<readonly [Sync, Sync]> = [
			[{ _tag: "Clean" }, { _tag: "Clean" }],
			[{ _tag: "Dirty" }, { _tag: "Dirty" }],
			[{ _tag: "Met" }, { _tag: "Met" }],
			// a save may not have arrived: its words go again
			[{ _tag: "Saving", again: false }, { _tag: "Dirty" }],
			[{ _tag: "Saving", again: true }, { _tag: "Dirty" }],
			[{ _tag: "Reading", dirty: false }, { _tag: "Clean" }],
			[{ _tag: "Reading", dirty: true }, { _tag: "Dirty" }],
			[{ _tag: "Restoring", dirty: false }, { _tag: "Clean" }],
			[{ _tag: "Restoring", dirty: true }, { _tag: "Dirty" }],
		]
		for (const [was, now] of cases) {
			assert.deepStrictEqual(syncAtRest(was), now)
			assert.strictEqual(onItsWay(syncAtRest(was)), false)
		}
	})
})
