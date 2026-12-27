import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { LookingProvider } from "../src/Looking.ts"
import { NowProvider } from "../src/Now.ts"
import { startOf } from "../src/thread/ChannelRead.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-666. A reply in a channel's thread may be sent to the channel too: it is among the channel's
// own messages, marked as a reply to a thread, and in the thread it says it went to the channel.

const ADA = "ada@example.com"

const seeded = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		const say = (
			id: string,
			body: string,
			at: number,
			parent: string | null = null,
			alsoInChannel = false,
		) =>
			board.messages.post(
				{
					id,
					homeType: "channel",
					home: "c1",
					body,
					parent,
					...(alsoInChannel ? { alsoInChannel } : {}),
				},
				person(ADA, at),
				`said-${id}`,
			)
		say("m1", "Where is the plan?", 1001)
		say("r1", "Only in the thread", 1002, "m1")
		say("r2", "It is in the docs", 1003, "m1", true)
		say("m2", "Thanks all", 1004)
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
									LookingProvider(h, {
										key: "looking",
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
			}),
	})

const LIST = HtmlLocator.role("region", { name: "Messages in the channel" })
const replied = Locator.text("Replied to a thread", { exact: true })

describe("a reply sent also to the channel", () => {
	it("lets viewers read the thread without offering to reply or broadcast", async () => {
		const { layer, board } = seeded()
		board.people.setRole(ADA, "owner", person(BEA, 5))
		board.people.setRole(BEA, "viewer", person(ADA, 6))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("m1"), {})
			yield* page.expect(Locator.text("Only in the thread", { exact: true })).toExist()
			yield* page
				.expect(HtmlLocator.role("checkbox", { name: "Also send to the channel" }))
				.toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Reply" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is among the channel's messages under a line saying it replied to a thread", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page
				.expect(Locator.text("It is in the docs", { exact: true }).pipe(Locator.inside(LIST)))
				.toExist()
			yield* page.expect(replied).toExist()
			// the reply left in its thread is not among them
			yield* page.expect(Locator.text("Only in the thread", { exact: true })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is sent from a thread's box when its box is ticked, and says so in the thread", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("m1"), {})
			const box = Locator.inside(HtmlLocator.label("Write a reply"), Locator.tag("textarea"))
			const also = HtmlLocator.role("checkbox", { name: "Also send to the channel" })
			yield* page.expect(Locator.text("Also sent to the channel", { exact: true })).toExist()
			// the thread reads in the order its replies were said, whichever of them the channel holds too
			const thread = HtmlLocator.role("region", { name: "Messages in the thread" })
			yield* page.expect(thread).toHaveText(/Only in the thread[\s\S]*It is in the docs/u)
			yield* page.type(box, "quiet one")
			yield* page.keydown(box, "Enter")
			yield* page.type(box, "loud one")
			yield* page.click(also)
			yield* page.keydown(box, "Enter")
			const posted = board.messages.withReplies("m1").filter((message) => message.parent === "m1")
			assert.deepStrictEqual(
				posted.map((message) => [message.body, message.alsoInChannel === true]),
				[
					["Only in the thread", false],
					["It is in the docs", true],
					["quiet one", false],
					["loud one", true],
				],
			)
			// the box is cleared again for the next reply
			yield* page.expect(also).toHaveAttribute("aria-checked", "false")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
