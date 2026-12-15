import { person } from "@kira/board/Values"
import { groupIdOf, WINDOW } from "@kira/board/Errors"
import type { Seen } from "@kira/board/Errors"
import { fingerprintOf } from "@kira/board/ErrorPrints"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ErrorPage } from "../src/ErrorPage.ts"
import { ErrorsPage } from "../src/ErrorsPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The errors screens on a real board in memory: the open groups with how often each was seen,
// one group's counts by release and its samples marked as outside text, resolved and taken here.

const TheList = Html.component({
	name: "TheList",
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
							view: () => ErrorsPage(h, { key: "page", props: {} }),
						}),
				}),
		}),
})

const TheError = Html.component({
	name: "TheError",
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
							view: () => ErrorPage(h, { key: "page", props: { id: ID } }),
						}),
				}),
		}),
})

const seen = (at: number, release: string): Seen => ({
	source: "api",
	release,
	name: "TypeError",
	message: "Cannot read 'id' of user ada@example.com",
	stack: "TypeError: x\n    at loadUser (src/users.ts:41:12)",
	text: "GET https://api.test/users?token=abc123",
	at,
})

const ID = groupIdOf("api", fingerprintOf(seen(0, "")))

const launch = () =>
	world((board) => {
		board.deploys.seen([{ worker: "api", version: "v1", tag: "", message: "", at: 5 }])
		board.errors.seen([seen(10, "v1"), seen(20, "v1"), seen(WINDOW, "v2")])
	})

describe("the errors screens", () => {
	it("list the open groups, each with how often it was seen", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(HtmlLocator.role("link", { name: /TypeError in loadUser/u })).toExist()
			yield* page.expect(Locator.text("v2")).toExist()
			// each column's whole name over it; a value cut short in its slot keeps its whole in a title
			yield* page.expect(Locator.text("Last seen")).toExist()
			yield* page.expect(Locator.text("Release")).toExist()
			yield* page.expect(Locator.attr("title", "v2")).toHaveText("v2")
			yield* page.click(HtmlLocator.role("radio", { name: "Resolved" }))
			yield* page.expect(Locator.text("No resolved errors")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("show one group's releases and its samples as outside text, and resolve it and take it", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheError, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "TypeError in loadUser" })).toExist()
			// a release Kira saw serve is named by its deploy
			yield* page.expect(HtmlLocator.role("cell", { name: "Deploy 1" })).toExist()
			yield* page.expect(HtmlLocator.role("cell", { name: "v2" })).toExist()
			// kept scrubbed, and marked as what the error said
			yield* page.expect(Locator.text("ada@example.com")).toBeAbsent()
			yield* page.expect(Locator.text("abc123")).toBeAbsent()
			yield* page.expect(Locator.text("from outside")).toExist()

			yield* page.click(HtmlLocator.role("button", { name: "Resolve" }))
			assert.strictEqual(board.errors.get(ID)?.state, "resolved")
			yield* page.expect(HtmlLocator.role("button", { name: "Open again" })).toExist()

			yield* page.click(HtmlLocator.role("button", { name: "Take it" }))
			assert.strictEqual(board.errors.get(ID)?.assignee, BEA)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("link the issue filed for an error, found by its words, and offer another once it is closed", async () => {
		const { board, layer } = launch()
		board.issues.file({ id: "i1", title: "Guard the user's id" }, person(BEA, 30), "i1")
		board.issues.file({ id: "i2", title: "Water the plants" }, person(BEA, 31), "i2")
		const press = HtmlLocator.role("button", { name: "Link an issue…" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheError, {})
			yield* page.click(press)
			yield* page.type(HtmlLocator.label("Find an issue…"), "guard")
			yield* page.expect(HtmlLocator.role("menuitem", { name: /Water the plants/u })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: /Guard the user's id/u }))
			assert.strictEqual(board.errors.get(ID)?.issue, "i1")
			yield* page.expect(HtmlLocator.role("link", { name: /Guard the user's id/u })).toExist()
			// it keeps one open issue
			yield* page.expect(press).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const again = world((made) => {
			made.errors.seen([seen(WINDOW, "v2")])
			made.issues.file({ id: "i1", title: "Guard the user's id" }, person(BEA, 30), "i1")
			made.errors.link(ID, "i1", person(BEA, 31))
			made.issues.edit(
				"i1",
				"status",
				made.issues.get("i1")?.status ?? "",
				"done",
				person(BEA, 32),
				"d",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheError, {})
			yield* page.expect(press).toExist()
		}).pipe(Effect.scoped, Effect.provide(again.layer), Effect.runPromise)
	})

	it("says so when there's no such error", async () => {
		const { layer } = world(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheError, {})
			yield* page.expect(Locator.text("There's no such error")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
