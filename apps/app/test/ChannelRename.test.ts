import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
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
			yield* page.click(more)
			yield* page.expect(rename).toExist()
			yield* page.click(rename)
			yield* page.expect(name).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN (KIR-1391): an archived channel whose name a live one had taken couldn't come back: Restore
	// said the name was taken, and its page offered no rename
	it("renames an archived channel whose name is taken, which then comes back", async () => {
		const { board, layer } = world((made) => {
			made.channels.create({ id: "c1", title: "roads" }, person(BEA, 2), "c1")
			made.channels.edit("c1", "archived", false, true, person(BEA, 3), "a1")
			made.channels.create({ id: "c2", title: "roads" }, person(BEA, 4), "c2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Channel, {})
			yield* page.click(more)
			yield* page.click(rename)
			yield* page.expect(name).toBeFocused()
			yield* page.change(name, "old roads")
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.deepInclude(board.channels.get("c1"), { title: "old roads", archived: false })
	})
})
