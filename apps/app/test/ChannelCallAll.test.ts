import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { startOf } from "../src/thread/ChannelRead.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-666. A channel's message may call everyone: "@channel" tells every member, "@here" those who
// are talking there. They are offered after "@" in a channel, and drawn as mentions.

const ADA = "ada@example.com"

const seeded = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: "Standup moved, @channel please read" },
			person(ADA, 1001),
			"said-m1",
		)
	})

const stage = (thread: string | null) =>
	Html.component({
		name: "Stage",
		model: Schema.Struct({ thread: Schema.NullOr(Schema.String) }),
		message: StageMessage,
	}).make({
		init: () => ({ thread }),
		update: ($) => $.model,
		view: (h, model) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					NowProvider(h, {
						key: "now",
						view: () =>
							ToastProvider(h, {
								props: {},
								view: () =>
									ThreadPanel(h, {
										key: "thread",
										props: {
											homeType: "channel",
											home: "c1",
											archived: false,
											since: null,
											start: startOf({ thread, seenAt: null, unread: 0 }),
											thread: model.thread,
										},
									}),
							}),
					}),
			}),
	})

const box = Locator.inside(HtmlLocator.label("Message the channel"), Locator.tag("textarea"))

describe("calling the whole channel", () => {
	it("draws @channel in a channel's message as a mention", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.expect(Locator.text("@channel", { exact: true })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers @channel and @here after an @ in the box, under Everyone", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.type(box, "@")
			yield* page.expect(Locator.text("Everyone", { exact: true })).toExist()
			yield* page.expect(Locator.text("Tells every member", { exact: true })).toExist()
			yield* page.expect(Locator.text("Tells those talking here today", { exact: true })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
