import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A Code session is the whole workspace's to read: a message in a direct conversation or a private
// channel does not offer to start one, where only its people read it. An ordinary channel's does.

const SAM = "sam@example.com"
const OPEN = "c1"
const PRIVATE = `channel_${"a".repeat(32)}`
const DIRECT = `channel_${"b".repeat(32)}`

const seeded = () =>
	world((board) => {
		board.people.invite(SAM, person(BEA, 1))
		board.people.join(SAM, "Sam", person(SAM, 1))
		board.channels.create({ id: OPEN, title: "general" }, person(BEA, 2), "c1")
		board.channels.create({ id: PRIVATE, title: "hiring" }, person(BEA, 2), "p1", "private")
		board.channels.start({ id: DIRECT, with: [BEA] }, person(SAM, 2), "d1")
		for (const [id, home] of [
			["m1", OPEN],
			["m2", PRIVATE],
			["m3", DIRECT],
		] as const) {
			board.messages.post({ id, homeType: "channel", home, body: "The refund" }, person(BEA, 3), id)
		}
	})

/** One channel's page in the providers the shell gives it. */
const pageOf = (id: string) =>
	Html.component({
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
								view: () => ChatPage(h, { key: "page", props: { id } }),
							}),
					}),
			}),
	})

const toolbar = Locator.inside(
	HtmlLocator.role("article", { name: "Bea's message" }),
	HtmlLocator.role("toolbar", { name: "Message actions" }),
)
const start = HtmlLocator.role("link", { name: "Start a session" })

describe("starting a Code session from a message", () => {
	it("is offered in an ordinary channel", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(pageOf(OPEN), {})
			yield* page.expect(Locator.text("The refund")).toExist()
			yield* page.expect(Locator.inside(toolbar, start)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is not offered in a private channel", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(pageOf(PRIVATE), {})
			yield* page.expect(Locator.text("The refund")).toExist()
			yield* page
				.expect(Locator.inside(toolbar, HtmlLocator.role("button", { name: "Reply" })))
				.toExist()
			yield* page.expect(start).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is not offered in a direct conversation", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(pageOf(DIRECT), {})
			yield* page.expect(Locator.text("The refund")).toExist()
			yield* page
				.expect(Locator.inside(toolbar, HtmlLocator.role("button", { name: "Reply" })))
				.toExist()
			yield* page.expect(start).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
