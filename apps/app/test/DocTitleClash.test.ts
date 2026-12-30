import { refusal } from "@kira/board/Refused"
import { person, TITLE_MOST } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DOC_TITLE_NOT_SAVED, titleWas, typedOver } from "../src/doc/Body.ts"
import { DocPage } from "../src/DocPage.ts"
import { EditDoc } from "../src/Kira.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN with two people on one doc: the first began typing in the title and went on typing; the
// second changed the title and left the field, and theirs was saved. The first then left the
// field: their title replaced the second's on both pages, and neither page said a thing. The
// save said the title "was" what the page held as it saved, and the page had re-read the
// second's title while the first was typing, so the board's check passed over it.
//
// The page here hears the pulse and re-reads before the save, as it does on a real board.

const SITE = "https://kira.test"
const SAM = "sam@example.com"

const TheDoc = Html.component({
	name: "TheDoc",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () =>
								h.div.children(
									// what listens to the workspace's pulse, as in the app
									LiveIssues(h, { key: "live" }),
									DocPage(h, { key: "page", props: { id: "d", site: SITE } }),
								),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.people.invite(SAM, person(BEA, 1))
		board.people.join(SAM, "Sam", person(SAM, 1))
		board.docs.create({ id: "d", title: "Plan", text: "One.\n\nTwo.\n" }, person(BEA, 2), "k1")
	})
type Seeded = ReturnType<typeof seeded>

const title = HtmlLocator.label("Title")

/**
 * The page hears that the board moved, and reads again: a second on, which is sooner than a
 * title is saved after the last key (a second and a half), so the person here is still typing.
 */
const heard = (pulse: Effect.Effect<unknown>) =>
	Effect.gen(function* () {
		yield* pulse
		yield* TestHost.settle
		yield* TestClock.adjust("1200 millis")
		yield* TestHost.settle
	})

/** Long enough with no key pressed for the title to be saved as it stands. */
const paused = Effect.gen(function* () {
	yield* TestClock.adjust("2 seconds")
	yield* TestHost.settle
})

const titlesOf = (board: Seeded["board"]) =>
	board
		.history("doc", "d")
		.filter((line) => line.field === "title")
		.map((line) => [line.was, line.now, line.by])

/** Someone else names the doc, as their own page would: against the title they saw. */
const otherNamed = (board: Seeded["board"], was = "Plan") => {
	board.docs.edit("d", "title", was, "Roadmap", person(SAM, 30), `k-other:${was}`)
}

describe("a doc's title the board refused", () => {
	const long = "a".repeat(TITLE_MOST + 1)
	const retry = HtmlLocator.role("button", { name: "Retry title" })

	it("keeps a pasted title that is too long until the person corrects it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.type(title, long)
			yield* page.change(title, long)
			assert.strictEqual(board.docs.get("d")?.title, "Plan")
			yield* page
				.expect(Locator.text(`Shorten the title to ${TITLE_MOST} characters or fewer.`))
				.toExist()
			yield* page.expect(retry).toBeAbsent()
			yield* page.expect(title).toHaveValue(long)
			yield* page.type(title, "Launch")
			yield* page.change(title, "Launch")
			assert.strictEqual(board.docs.get("d")?.title, "Launch")
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("can retry unchanged words once the person may edit again", async () => {
		const { board, layer } = seeded()
		board.people.setRole(SAM, "owner", person(BEA, 3))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.type(title, "Launch")
			board.people.setRole(BEA, "viewer", person(SAM, 4))
			yield* page.change(title, "Launch")
			assert.strictEqual(board.docs.get("d")?.title, "Plan")
			yield* page.expect(title).toHaveValue("Launch")
			board.people.setRole(BEA, "member", person(SAM, 5))
			yield* page.click(retry)
			assert.strictEqual(board.docs.get("d")?.title, "Launch")
			yield* page.expect(retry).toBeAbsent()
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps newer typing and saves it over the original title after a delayed failure", async () => {
		const { board, layer } = seeded()
		const held = Deferred.makeUnsafe<void>()
		let first = true
		const delayed = EditDoc.toLayer(({ id, field, was, to }) =>
			Effect.gen(function* () {
				if (first) {
					first = false
					yield* Deferred.await(held)
					return yield* refusal("Unavailable")
				}
				return board.docs.edit(id, field, was, to, person(BEA, 4), "renamed")
			}),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.type(title, "Launch")
			yield* page.change(title, "Launch")
			yield* page.type(title, "Launch day")
			yield* Deferred.succeed(held, undefined)
			yield* TestHost.settle
			yield* page.expect(title).toHaveValue("Launch day")
			yield* page.change(title, "Launch day")
			assert.deepStrictEqual(titlesOf(board), [["Plan", "Launch day", BEA]])
			assert.strictEqual(board.docs.get("d")?.title, "Launch day")
		}).pipe(Effect.scoped, Effect.provide([withOutside(layer), delayed]), Effect.runPromise)
	})

	it("still checks the title seen before a rejection when someone else renames it", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.type(title, long)
			yield* page.change(title, long)
			otherNamed(board)
			yield* heard(pulse)
			yield* page.type(title, "Launch")
			yield* page.change(title, "Launch")
			assert.strictEqual(board.docs.get("d")?.title, "Roadmap")
			yield* page.expect(title).toHaveValue("Launch")
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

describe("a doc's title two people write", () => {
	it("keeps the first one's when the second leaves the field after the page re-read it", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(title).toHaveValue("Plan")
			yield* page.type(title, "Plan for the l")
			// someone else names it while this one is still typing, and the page hears of it
			otherNamed(board)
			yield* heard(pulse)
			yield* page.type(title, "Plan for the launch")
			yield* page.change(title, "Plan for the launch")
			yield* heard(pulse)
			// theirs is kept, and was never replaced
			assert.strictEqual(board.docs.get("d")?.title, "Roadmap")
			assert.deepStrictEqual(titlesOf(board), [["Plan", "Roadmap", SAM]])
			// this person is told, where the page says what was refused
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toExist()
			// their words are still in the field, to read or to write again
			yield* page.expect(title).toHaveValue("Plan for the launch")
			// and nothing sends them later on its own
			yield* paused
			assert.strictEqual(board.docs.get("d")?.title, "Roadmap")
			yield* page.expect(title).toHaveValue("Plan for the launch")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("keeps the first one's when the second pauses and leaves the field unchanged", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(title).toHaveValue("Plan")
			yield* page.type(title, "Plan for the l")
			otherNamed(board)
			yield* heard(pulse)
			yield* page.type(title, "Plan for the launch")
			// no more keys: the title is sent as it stands
			yield* paused
			yield* heard(pulse)
			assert.strictEqual(board.docs.get("d")?.title, "Roadmap")
			assert.deepStrictEqual(titlesOf(board), [["Plan", "Roadmap", SAM]])
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toExist()
			yield* page.expect(title).toHaveValue("Plan for the launch")
			// The field's first change event can come after the pause already sent these words.
			yield* page.change(title, "Plan for the launch")
			yield* heard(pulse)
			assert.deepStrictEqual(titlesOf(board), [["Plan", "Roadmap", SAM]])
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toExist()
			yield* page.expect(title).toHaveValue("Plan for the launch")
			// typing on does not send them either: the person is asked to leave the field with them
			yield* page.type(title, "Plan for the launch day")
			yield* paused
			assert.strictEqual(board.docs.get("d")?.title, "Roadmap")
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("takes the words that were not saved once they are changed and the field is left again", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(title).toHaveValue("Plan")
			yield* page.type(title, "Plan for the launch")
			otherNamed(board)
			yield* heard(pulse)
			yield* page.change(title, "Plan for the launch")
			yield* heard(pulse)
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toExist()
			// told, they write it again: now it is put in place of the other's, knowingly
			yield* page.type(title, "Plan for the launch day")
			yield* page.change(title, "Plan for the launch day")
			yield* heard(pulse)
			assert.strictEqual(board.docs.get("d")?.title, "Plan for the launch day")
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toBeAbsent()
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
			yield* page.expect(title).toHaveValue("Plan for the launch day")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("shows the other's title again when the words not saved are cleared", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(title).toHaveValue("Plan")
			yield* page.type(title, "Plan for the launch")
			otherNamed(board)
			yield* heard(pulse)
			yield* page.change(title, "Plan for the launch")
			yield* heard(pulse)
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toExist()
			yield* page.type(title, "")
			yield* page.change(title, "")
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toBeAbsent()
			yield* page.expect(title).toHaveValue("Roadmap")
			assert.strictEqual(board.docs.get("d")?.title, "Roadmap")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

describe("a doc's title nobody else changed", () => {
	it("is taken as before, though the page re-read meanwhile", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(title).toHaveValue("Plan")
			yield* page.type(title, "Plan for the l")
			// someone else changes another part of the doc meanwhile
			board.docs.save(
				"d",
				board.docs.get("d")?.body ?? "",
				"One.\n\nTwo.\n\nThree.\n",
				person(SAM, 30),
				"k-other",
			)
			yield* heard(pulse)
			yield* page.type(title, "Plan for the launch")
			yield* page.change(title, "Plan for the launch")
			yield* heard(pulse)
			// as it was sent before: against the stored title
			assert.deepStrictEqual(titlesOf(board), [["Plan", "Plan for the launch", BEA]])
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toBeAbsent()
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
			yield* page.expect(title).toHaveValue("Plan for the launch")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("is taken at each stop in the typing, each against the one this page sent before", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(title).toHaveValue("Plan")
			yield* page.type(title, "Plan B")
			yield* paused
			// the page reads its own title back between the two
			yield* heard(pulse)
			yield* page.type(title, "Plan B, twice")
			yield* paused
			yield* heard(pulse)
			yield* page.type(title, "Plan B, three times")
			yield* page.change(title, "Plan B, three times")
			assert.deepStrictEqual(titlesOf(board), [
				["Plan", "Plan B", BEA],
				["Plan B", "Plan B, twice", BEA],
				["Plan B, twice", "Plan B, three times", BEA],
			])
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("is taken over a title someone else gave it before this one began typing", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(title).toHaveValue("Plan")
			// this person names it and leaves the field
			yield* page.type(title, "Plan B")
			yield* page.change(title, "Plan B")
			yield* heard(pulse)
			// then someone else does, and this page shows theirs
			otherNamed(board, "Plan B")
			yield* heard(pulse)
			yield* page.expect(title).toHaveValue("Roadmap")
			// typed over theirs, having seen it: nothing to refuse
			yield* page.type(title, "Roadmap, first half")
			yield* page.change(title, "Roadmap, first half")
			yield* heard(pulse)
			assert.strictEqual(board.docs.get("d")?.title, "Roadmap, first half")
			yield* page.expect(Locator.text(DOC_TITLE_NOT_SAVED)).toBeAbsent()
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

describe("what a save of a doc's title says it was", () => {
	it("is the title held as the typing began, however many times the page read since", () => {
		const began = typedOver(null, "Plan f", "Plan")
		assert.deepStrictEqual(began, { _tag: "Typing", words: "Plan f", saw: "Plan" })
		// the page holds someone else's by now: what was seen is still what the typing began over
		const on = typedOver(began, "Plan for the launch", "Roadmap")
		assert.deepStrictEqual(on, { _tag: "Typing", words: "Plan for the launch", saw: "Plan" })
		assert.strictEqual(titleWas(on, null, "Roadmap"), "Plan")
	})

	it("is the title this page sent, while the board has not answered for it", () => {
		const on = typedOver(null, "Plan B, twice", "Plan")
		assert.strictEqual(titleWas(on, "Plan B", "Plan"), "Plan B")
		assert.strictEqual(titleWas(null, "Plan B", "Plan"), "Plan B")
	})

	it("is the title held now when nothing was typed, or the person has been told", () => {
		assert.strictEqual(titleWas(null, null, "Plan"), "Plan")
		const atWarning = "Plan for the launch"
		const told = typedOver({ _tag: "NotSaved", words: atWarning, atWarning }, "Plan 2", "Roadmap")
		assert.deepStrictEqual(told, { _tag: "NotSaved", words: "Plan 2", atWarning })
		assert.strictEqual(titleWas(told, null, "Roadmap"), "Roadmap")
	})
})
