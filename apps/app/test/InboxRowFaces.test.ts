import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on the stage: each inbox row had an empty slot before it, where the list draws who did it:
// the rows read as text only. Each row shows the face of who did it, as a thread and an activity
// line do.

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
							view: () => InboxNotices(h, { key: "inbox", props: { shows: "all", open: null } }),
						}),
				}),
		}),
})

describe("an inbox row", () => {
	it("shows the face of who did it", async () => {
		const { layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada Lovelace", person(ADA, 1))
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} one` },
				person(ADA, 3),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(HtmlLocator.role("link", { name: /general/u })).toExist()
			// the face is drawn beside the row's link, which already says who in its words
			yield* page.expect(Locator.attr("aria-label", "Ada Lovelace")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
