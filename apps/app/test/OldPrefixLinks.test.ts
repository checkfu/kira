import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { ToastProvider } from "effect/ui/kit"
import { describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-19 (KIR-1212): once the prefix was renamed, every key written before it ("Look at
// KIR-1") was plain text in chat, though its address still opened the issue.

const Chat = Html.component({
	name: "Chat",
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

describe("an issue key written before the prefix was renamed", () => {
	it("is still a link to its issue in chat, beside a key with the new prefix", async () => {
		const { layer } = world((board) => {
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			board.issues.file({ id: "i1", title: "Fix the login" }, person(BEA, 3), "i1")
			board.issues.file({ id: "i2", title: "Ship it" }, person(BEA, 4), "i2")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Look at KIR-1 please" },
				person(BEA, 5),
				"m1",
			)
			board.prefixes.set("KRA", "KIR", person(BEA, 6), "p1")
			board.messages.post(
				{ id: "m2", homeType: "channel", home: "c1", body: "And KRA-2 too" },
				person(BEA, 7),
				"m2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Chat, {})
			yield* page.expect(Locator.text("please", { exact: false })).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "KRA-2" }))
				.toHaveAttribute("href", "/issue/KRA-2")
			yield* page
				.expect(HtmlLocator.role("link", { name: "KIR-1" }))
				.toHaveAttribute("href", "/issue/KIR-1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
