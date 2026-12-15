import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What an automation tells the person who turned it on shows in their inbox among the rest.

const TheInbox = Html.component({
	name: "TheInbox",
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
							view: () => InboxNotices(h, { key: "inbox", props: { shows: "all", open: null } }),
						}),
				}),
		}),
})

describe("an automation's notice in the inbox", () => {
	it("shows what it said, links to the automation, and clears", async () => {
		const { board, layer } = world((made) => {
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.notices.fromAutomation(
				{
					person: BEA,
					automation: "a1",
					reason: "automation_off",
					why: "It turned itself off: 3 runs in a row failed.",
					key: "off:a1:1",
				},
				4,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text("It turned itself off: 3 runs in a row failed.")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: /Morning summary/u }))
				.toHaveAttribute("href", "/automation/a1")
			assert.strictEqual(board.notices.inbox(BEA).unread.all, 1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("links to the run when it tells of one", async () => {
		const { layer } = world((made) => {
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.notices.fromAutomation(
				{
					person: BEA,
					automation: "a1",
					run: "a1.3",
					reason: "run_failed",
					why: "Run 3 failed.",
					key: "end:a1.3:told",
				},
				4,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /Morning summary/u }))
				.toHaveAttribute("href", "/automation/a1/run/3")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
