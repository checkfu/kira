import { person } from "@kira/board/Values"
import { Effect, Exit, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An archived issue's page is read-only, its description too: a click on the words opens no
// field, so nobody types only to be refused by the board, and no file can be added beside it.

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
						ToastProvider(h, {
							props: {},
							view: () => IssuePage(h, { key: "page", props: { number: 1 } }),
						}),
				}),
		}),
})

const issueWith = (archived: boolean) =>
	world((board) => {
		board.issues.file(
			{ id: "issue_a", title: "Ship it", description: "The words as they were" },
			person(BEA, 2),
			"k1",
		)
		if (archived) {
			board.issues.edit("issue_a", "archived", false, true, person(BEA, 3), "k2")
		}
	})

const words = Locator.text("The words as they were")
const field = HtmlLocator.label("Description").pipe(Locator.and(Locator.tag("textarea")))
const addFiles = HtmlLocator.label("Add files")

const opened = Effect.gen(function* () {
	const router = yield* Router.Router
	yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "ship-it" } }))
	const page = yield* HtmlPlay.make(TheIssue, {})
	yield* page.expect(words).toExist()
	return page
})

describe("an archived issue's description", () => {
	it("is drawn, does not open on a click, and takes no file", async () => {
		const { board, layer } = issueWith(true)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(Locator.attr("title", "Edit description")).toBeAbsent()
			// a click on its words: nothing answers it (the step says nothing handles it), and no field opens
			const clicked = yield* Effect.exit(page.click(words))
			assert.isTrue(Exit.isFailure(clicked), "a click on an archived description is answered")
			yield* TestHost.settle
			yield* page.expect(field).toBeAbsent()
			yield* page.expect(words).toExist()
			yield* page.expect(addFiles).toBeAbsent()
			assert.strictEqual(board.issues.get("issue_a")?.description, "The words as they were")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})

	it("opens on a click while the issue is not archived, as before", async () => {
		const { layer } = issueWith(false)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(Locator.attr("title", "Edit description"))
			yield* TestHost.settle
			yield* page.expect(field).toBeFocused()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})
})
