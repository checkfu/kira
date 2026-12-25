import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An archived issue on a real board in memory: it says so, and can be deleted for good after
// being asked about.

// The page as the shell draws it: under the words, the clock and the toasts.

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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

const archived = () =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		board.issues.edit("issue_a", "archived", false, true, person(BEA, 3), "k2")
	})
const forGood = HtmlLocator.role("button", { name: "Delete for good" })

describe("an archived issue", () => {
	it("says it is archived; a live one does not", async () => {
		const { layer } = archived()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("This issue is archived")).toExist()
			yield* page.expect(forGood).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const live = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* page.expect(forGood).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(live.layer)), Effect.runPromise)
	})

	it("is kept when the question is cancelled", async () => {
		const { board, layer } = archived()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(forGood)
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			assert.isDefined(board.issues.get("issue_a"))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("says before it is erased what goes with it: how many docs, those inside them and put away too", async () => {
		const { board, layer } = archived()
		const doc = (id: string, kind: "doc" | "whiteboard", home: string) =>
			board.docs.create({ id, kind, title: id, home }, person(BEA, 4), id)
		board.issues.edit("issue_a", "archived", true, false, person(BEA, 4), "back")
		doc("plan", "doc", "issue:issue_a")
		doc("inside", "doc", "doc:plan")
		doc("sketch", "whiteboard", "issue:issue_a")
		board.docs.edit("sketch", "archived", false, true, person(BEA, 5), "away")
		board.issues.edit("issue_a", "archived", false, true, person(BEA, 6), "again")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(forGood)
			yield* page
				.expect(Locator.text("so are the 3 docs, whiteboards and designs on it", { exact: false }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is erased on the board when confirmed, and says so", async () => {
		const { board, layer } = archived()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(forGood)
			// the question's own button, as the banner's says the same
			yield* page.click(
				HtmlLocator.role("button", { name: "Delete for good" }).pipe(
					Locator.inside(HtmlLocator.role("dialog")),
				),
			)
			assert.isUndefined(board.issues.get("issue_a"))
			yield* page.expect(Locator.text("Deleted for good")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
