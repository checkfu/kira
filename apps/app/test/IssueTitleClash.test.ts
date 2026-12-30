import { refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage, TITLE_NOT_SAVED, titleWas, typedOver } from "../src/IssuePage.ts"
import { EditIssue } from "../src/Kira.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN with two people on one issue: the first began typing in the title and went on typing; the
// second changed the title and left the field, and theirs was saved. The first then left the
// field: their title replaced the second's on both pages, and neither page said a thing. The
// write said the title "was" what the page held as it saved, and the page had re-read the
// second's title while the first was typing, so the board's check passed over it.
//
// The page here hears the pulse and re-reads before the save, as it does on a real board.

const SAM = "sam@example.com"

const TheIssue = Html.component({
	name: "TheIssue",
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
						Toaster(h, {
							children: [
								h.div.children(
									// what listens to the workspace's pulse, as in the app
									LiveIssues(h, { key: "live" }),
									IssuePage(h, { key: "page", props: { number: 1 } }),
								),
							],
						}),
				}),
		}),
})

const filed = () =>
	world((board) => {
		board.people.invite(SAM, person(BEA, 1))
		board.people.join(SAM, "Sam", person(SAM, 1))
		board.issues.file(
			{ id: "issue_a", title: "Fix the login", status: "todo" },
			person(BEA, 2),
			"k1",
		)
	})

const title = HtmlLocator.role("textbox", { name: "Title" })

const opened = Effect.gen(function* () {
	const router = yield* Router.Router
	yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "fix-the-login" } }))
	const page = yield* HtmlPlay.make(TheIssue, {})
	yield* page.expect(title).toHaveValue("Fix the login")
	return page
})

/** The page hears that the board moved, and reads again. */
const heard = (pulse: Effect.Effect<unknown>) =>
	Effect.gen(function* () {
		yield* pulse
		yield* TestHost.settle
		yield* TestClock.adjust("2 seconds")
		yield* TestHost.settle
	})

const titlesOf = (board: ReturnType<typeof filed>["board"]) =>
	board
		.history("issue", "issue_a")
		.filter((line) => line.field === "title")
		.map((line) => [line.now, line.by])

describe("an issue's title two people write", () => {
	it.each(["Unavailable", "Archived"] as const)(
		"keeps later typing when an earlier save comes back %s",
		async (tag) => {
			const { board, layer } = filed()
			const pending = Deferred.makeUnsafe<never, Refused>()
			const delayed = EditIssue.toLayer(
				Effect.succeed(({ id, field, was, to }) =>
					to === "First draft"
						? Deferred.await(pending)
						: Effect.sync(() => board.issues.edit(id, field, was, to, person(BEA, 30), "next")),
				),
			)
			await Effect.gen(function* () {
				const page = yield* opened
				yield* page.type(title, "First draft")
				yield* page.change(title, "First draft")
				yield* page.type(title, "Later typing")
				yield* Deferred.fail(pending, refusal(tag))
				yield* TestHost.settle
				yield* page.expect(Locator.text("You wrote: “First draft”")).toExist()
				if (tag === "Archived") {
					yield* page.expect(Locator.text("You wrote: “Later typing”")).toExist()
					yield* page.expect(HtmlLocator.role("button", { name: "Copy" })).toHaveCount(2)
					yield* page.expect(title).toHaveValue("Fix the login")
				} else {
					yield* page.expect(title).toHaveValue("Later typing")
					yield* page.change(title, "Later typing")
					assert.strictEqual(board.issues.byNumber(1)?.title, "Later typing")
				}
			}).pipe(
				Effect.scoped,
				Effect.provide([layer, sampleFilePicker(), TestClock.layer(), delayed]),
				Effect.runPromise,
			)
		},
	)

	it("keeps their title when a refused autosave is followed by blur without edits", async () => {
		const { board, layer, pulse } = filed()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* heard(pulse)
			yield* page.type(title, "Fix the sign-in")
			board.issues.edit(
				"issue_a",
				"title",
				"Fix the login",
				"Login fails on phones",
				person(SAM, 30),
				"k-other",
			)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* heard(pulse)
			yield* page.expect(Locator.text(TITLE_NOT_SAVED)).toExist()
			yield* page.change(title, "Fix the sign-in")
			assert.deepStrictEqual(titlesOf(board), [["Login fails on phones", SAM]])
			yield* page.expect(title).toHaveValue("Fix the sign-in")
			yield* page.expect(Locator.text(TITLE_NOT_SAVED)).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("keeps the first one's when the second leaves the field after the page re-read it", async () => {
		const { board, layer, pulse } = filed()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.type(title, "Fix the sign-in")
			// someone else names it while this one is still typing, and the page hears of it
			board.issues.edit(
				"issue_a",
				"title",
				"Fix the login",
				"Login fails on phones",
				person(SAM, 30),
				"k-other",
			)
			yield* heard(pulse)
			yield* page.type(title, "Fix the sign-in page")
			yield* page.change(title, "Fix the sign-in page")
			yield* heard(pulse)
			// theirs is kept, and was never replaced
			assert.strictEqual(board.issues.byNumber(1)?.title, "Login fails on phones")
			assert.deepStrictEqual(titlesOf(board), [["Login fails on phones", SAM]])
			// this person is told, in the page's own place for what was refused
			yield* page.expect(HtmlLocator.role("alert")).toHaveCount(1)
			yield* page.expect(Locator.text(TITLE_NOT_SAVED)).toExist()
			// and their words are still in the field, to read or to write again
			yield* page.expect(title).toHaveValue("Fix the sign-in page")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("takes the words that were not saved once they are changed and the field is left again", async () => {
		const { board, layer, pulse } = filed()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.type(title, "Fix the sign-in")
			board.issues.edit(
				"issue_a",
				"title",
				"Fix the login",
				"Login fails on phones",
				person(SAM, 30),
				"k-other",
			)
			yield* heard(pulse)
			yield* page.change(title, "Fix the sign-in")
			yield* heard(pulse)
			yield* page.expect(Locator.text(TITLE_NOT_SAVED)).toExist()
			// told, they write it again: now it is put in place of the other's, knowingly
			yield* page.type(title, "Fix the sign-in on phones")
			// still said while they type: nothing of theirs is saved yet
			yield* page.expect(Locator.text(TITLE_NOT_SAVED)).toExist()
			yield* page.change(title, "Fix the sign-in on phones")
			yield* heard(pulse)
			assert.strictEqual(board.issues.byNumber(1)?.title, "Fix the sign-in on phones")
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
			yield* page.expect(title).toHaveValue("Fix the sign-in on phones")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("shows the other's title again when the words not saved are cleared", async () => {
		const { board, layer, pulse } = filed()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.type(title, "Fix the sign-in")
			board.issues.edit(
				"issue_a",
				"title",
				"Fix the login",
				"Login fails on phones",
				person(SAM, 30),
				"k-other",
			)
			yield* heard(pulse)
			yield* page.change(title, "Fix the sign-in")
			yield* heard(pulse)
			yield* page.expect(Locator.text(TITLE_NOT_SAVED)).toExist()
			yield* page.type(title, "")
			yield* page.change(title, "")
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
			yield* page.expect(title).toHaveValue("Login fails on phones")
			assert.strictEqual(board.issues.byNumber(1)?.title, "Login fails on phones")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("still takes a title nobody else changed, though the page re-read meanwhile", async () => {
		const { board, layer, pulse } = filed()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.type(title, "Fix the sign-in")
			// someone else changes another part of the issue meanwhile
			board.issues.edit("issue_a", "status", "todo", "in_progress", person(SAM, 30), "k-other")
			yield* heard(pulse)
			yield* page.change(title, "Fix the sign-in")
			yield* heard(pulse)
			assert.strictEqual(board.issues.byNumber(1)?.title, "Fix the sign-in")
			assert.strictEqual(board.issues.byNumber(1)?.status, "in_progress")
			// as it was sent before: against the stored title
			const [line] = board.history("issue", "issue_a").filter((each) => each.field === "title")
			assert.deepStrictEqual(
				[line?.was, line?.now, line?.by],
				["Fix the login", "Fix the sign-in", BEA],
			)
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
			yield* page.expect(title).toHaveValue("Fix the sign-in")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})
})

describe("what a save of the title says it was", () => {
	it("is the title held as the typing began, however many times the page read since", () => {
		const began = typedOver(undefined, "Fix the s", "Fix the login")
		assert.deepStrictEqual(began, { _tag: "Typing", words: "Fix the s", saw: "Fix the login" })
		// the page holds someone else's by now: what was seen is still what the typing began over
		const on = typedOver(began, "Fix the sign-in", "Login fails on phones")
		assert.deepStrictEqual(on, { _tag: "Typing", words: "Fix the sign-in", saw: "Fix the login" })
		assert.strictEqual(titleWas(on, "Login fails on phones"), "Fix the login")
	})

	it("is the title held now when nothing was typed, or the person has been told", () => {
		assert.strictEqual(titleWas(undefined, "Fix the login"), "Fix the login")
		const atWarning = "Fix the sign-in"
		const told = typedOver({ _tag: "NotSaved", words: atWarning, atWarning }, "Fix it", "Theirs")
		assert.deepStrictEqual(told, { _tag: "NotSaved", words: "Fix it", atWarning })
		assert.strictEqual(titleWas(told, "Theirs"), "Theirs")
	})

	// SEEN: a title typed offline on an issue archived meanwhile was gone, and only "This is
	// archived" was said
	it("says the words, to copy, when the issue was archived before they were kept", async () => {
		const { board, layer } = filed()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.type(title, "Fix the sign-in")
			board.issues.edit("issue_a", "archived", false, true, person(SAM, 30), "k-away")
			yield* page.change(title, "Fix the sign-in")
			yield* TestHost.settle
			assert.strictEqual(board.issues.byNumber(1)?.title, "Fix the login")
			yield* page.expect(Locator.text("You wrote: “Fix the sign-in”")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Copy" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})
})
