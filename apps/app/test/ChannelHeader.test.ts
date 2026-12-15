import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// One rule for a record's header, a channel's too: its icons, then one More that names the rest,
// Archive in it. A channel's icon is Details, which opens a panel; Mute and Archive are in More.
// SEEN: a channel's header was loose buttons, not the toolbar every other record's header is.
// ASKED: why a gear and a More, where a project's page has one More. Details is the one way to a
// channel's name, topic, project and bot, and to a direct conversation's people: pressed in every
// flow that changes a channel, so it stays a button of its own, the panel anchored to it, and More
// does not name it twice.

/** Channel c1's page as the shell draws it. */
const TheChannel = Html.component({
	name: "TheChannel",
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

const header = HtmlLocator.role("toolbar", { name: "Channel" })
const inHeader = (name: string) => Locator.inside(header, HtmlLocator.role("button", { name }))

describe("a channel's header", () => {
	it("is Details and More, and More renames, mutes and archives it", async () => {
		const { board, layer } = world((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* TestHost.settle
			yield* page.expect(inHeader("Details")).toExist()
			// the search, the files, Details and More: what was said and sent here is found from the header
			yield* page.expect(inHeader("Search this conversation")).toExist()
			yield* page.expect(inHeader("Files in this conversation")).toExist()
			yield* page.expect(inHeader("Pinned messages")).toExist()
			yield* page.expect(Locator.inside(header, HtmlLocator.role("button"))).toHaveCount(5)
			yield* page.click(inHeader("More"))
			yield* page.expect(HtmlLocator.role("menuitem")).toHaveCount(5)
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Rename" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Automate…" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Details" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: "Mute" }))
			yield* TestHost.settle
			yield* page.click(inHeader("More"))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Unmute" })).toExist()
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive" }))
			yield* TestHost.settle
			assert.isTrue(board.channels.get("c1")?.archived)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
