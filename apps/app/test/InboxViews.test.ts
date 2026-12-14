import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { InboxPage } from "../src/InboxPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a look across the apps: the Inbox's Everything and Unread were filled chips, while
// Issues, Projects and Errors pick their views from the small segmented row. The Inbox's views
// are that row now: one group, one picked, Unread with its count.

const ADA = "ada@example.com"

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
							view: () => InboxPage(h, { key: "inbox", props: { shows: "all", open: null } }),
						}),
				}),
		}),
})

/** Ada names Bea in two channels: two unread rows. */
const seeded = () =>
	world((board) => {
		board.people.invite(ADA, person(BEA, 2))
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		board.channels.create({ id: "c2", title: "launch" }, person(BEA, 2), "c2")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c2", body: `@${BEA} two` },
			person(ADA, 4),
			"m2",
		)
	})

const views = HtmlLocator.role("radiogroup", { name: "Inbox views" })
const everything = Locator.inside(views, HtmlLocator.role("radio", { name: "Everything" }))
const unread = Locator.inside(views, HtmlLocator.role("radio", { name: /^Unread\s*2$/u }))

describe("the inbox's views", () => {
	it("are the small segmented row: Everything picked, Unread with its count, one picked at a time", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.inside(views, HtmlLocator.role("radio"))).toHaveCount(2)
			yield* page.expect(everything).toHaveAttribute("aria-checked", "true")
			yield* page.expect(unread).toHaveAttribute("aria-checked", "false")
			yield* page.click(unread)
			yield* page.expect(unread).toHaveAttribute("aria-checked", "true")
			yield* page.expect(everything).toHaveAttribute("aria-checked", "false")
			// no chip of the old row is left
			yield* page.expect(HtmlLocator.role("button", { name: "Everything" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
