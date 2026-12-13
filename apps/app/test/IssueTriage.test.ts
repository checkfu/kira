import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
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

// An issue in Triage says so above its title and offers what it can become: accepted into the
// backlog, declined, or marked a duplicate, each by its button or its key.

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

const triaged = () =>
	world((board) => {
		board.issues.file(
			{ id: "issue_a", title: "From a form", status: "triage" },
			person(BEA, 2),
			"k1",
		)
	})

const opened = Effect.gen(function* () {
	const router = yield* Router.Router
	yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "from-a-form" } }))
	const page = yield* HtmlPlay.make(TheIssue, {})
	yield* page.expect(HtmlLocator.role("group", { name: "Triage" })).toExist()
	return page
})

describe("an issue in Triage", () => {
	it("is accepted into the backlog by its button, and the bar leaves", async () => {
		const { layer, board } = triaged()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: /^Accept/ }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("group", { name: "Triage" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.strictEqual(board.issues.byNumber(1)?.status, "backlog")
	})

	it("is declined by its key", async () => {
		const { layer, board } = triaged()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.press("2")
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.strictEqual(board.issues.byNumber(1)?.status, "canceled")
	})

	it("asks which issue it duplicates", async () => {
		const { layer } = triaged()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.press("3")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("Find an issue…")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})
})

describe("an issue not in Triage", () => {
	it("has no triage bar, and the keys do nothing", async () => {
		const { layer, board } = world((made) => {
			made.issues.file({ id: "issue_a", title: "Planned", status: "todo" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "planned" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Planned")).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "Triage" })).toBeAbsent()
			yield* page.press("2")
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.strictEqual(board.issues.byNumber(1)?.status, "todo")
	})
})
