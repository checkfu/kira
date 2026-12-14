import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { ChatSidebar } from "../src/ChatSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on the live app: a muted channel looked the same as one that was not. Muted, it shows a
// bell struck through, said as "Muted", after its name in the sidebar and in its page's header.

const ChannelOf = (id: string) =>
	Html.component({
		name: "ChannelOf",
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
								view: () => ChatPage(h, { key: "page", props: { id } }),
							}),
					}),
			}),
	})

const seeded = () =>
	world((board) => {
		board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		board.channels.create({ id: "c2", title: "random" }, person(BEA, 2), "c2")
		board.channels.mute("c2", true, person(BEA, 3))
	})

const muted = HtmlLocator.role("img", { name: "Muted" })

describe("a muted channel", () => {
	it("shows the muted mark on its sidebar row, and an unmuted one does not", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			const channels = HtmlLocator.role("navigation", { name: "Channels" })
			yield* page
				.expect(Locator.inside(channels, HtmlLocator.role("link", { name: /^random/u })))
				.toExist()
			yield* page
				.expect(
					Locator.inside(
						Locator.inside(channels, HtmlLocator.role("link", { name: /^random/u })),
						muted,
					),
				)
				.toExist()
			yield* page
				.expect(
					Locator.inside(
						Locator.inside(channels, HtmlLocator.role("link", { name: /^general/u })),
						muted,
					),
				)
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows the muted mark beside its name in its page's header, and an unmuted one does not", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChannelOf("c2"), {})
			yield* page.expect(HtmlLocator.role("heading", { name: /random/u })).toExist()
			yield* page
				.expect(Locator.inside(HtmlLocator.role("heading", { name: /random/u }), muted))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const other = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChannelOf("c1"), {})
			yield* page.expect(HtmlLocator.role("heading", { name: /general/u })).toExist()
			yield* page.expect(muted).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(other.layer), Effect.runPromise)
	})
})
