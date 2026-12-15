import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-250: every record renames from its More menu; a channel's Rename sat only behind its gear.
// Rename in More opens the channel's details with the caret in its name. An archived channel has
// none: its name is read, not changed, until Restore.

const Channel = Html.component({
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

const more = HtmlLocator.role("button", { name: "More" })
const rename = HtmlLocator.role("menuitem", { name: "Rename" })
const name = HtmlLocator.label("Name")

describe("a channel's More menu", () => {
	it("offers Rename, which opens the details with the caret in the name", async () => {
		const { layer } = world((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Channel, {})
			yield* TestHost.settle
			yield* page.click(more)
			yield* page.expect(rename).toExist()
			yield* page.click(rename)
			yield* TestHost.settle
			yield* page.expect(name).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("offers no Rename on an archived channel, as its name is not changed there", async () => {
		const { layer } = world((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			made.channels.edit("c1", "archived", false, true, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Channel, {})
			yield* TestHost.settle
			yield* page.click(more)
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Restore" })).toExist()
			yield* page.expect(rename).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
