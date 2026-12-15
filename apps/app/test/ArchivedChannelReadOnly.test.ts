import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An archived channel is read, not changed: its messages offer nothing the board would refuse.
// SEEN in a browser: each message there still offered React, Edit and Retract, and an edit, saved,
// was refused with "What this thread is on is archived". Restore brings them back.

const Archived = Html.component({
	name: "ArchivedChannel",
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
							view: () => ChatPage(h, { key: "page", props: { id: "c1" } }),
						}),
				}),
		}),
})

const message = HtmlLocator.role("article", { name: "Bea's message" })
const bar = Locator.inside(message, HtmlLocator.role("toolbar", { name: "Message actions" }))
const chip = Locator.inside(
	HtmlLocator.role("group", { name: "Reactions" }),
	HtmlLocator.role("button", { name: /👍/u }),
)

describe("an archived channel's messages", () => {
	it("offer no actions and read-only reactions until the channel is restored", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "old-plans" }, bea, "c1")
			made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
			made.emoji.set("m1", "👍", true, bea)
			made.channels.edit("c1", "archived", false, true, person(BEA, 3), "c1-away")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Archived, {})
			yield* page.expect(Locator.text("Lunch?")).toExist()
			yield* page.expect(bar).toBeAbsent()
			yield* page.expect(chip).toBeDisabled()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* TestHost.settle
			yield* page.expect(bar).toExist()
			yield* page.expect(chip).toBeDisabled(false)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
