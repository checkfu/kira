import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { EditMessage } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A message rewritten whose save fails: the box is still open holding the rewritten words, with
// why, on a real board in memory whose one write is made to fail. Before, the box shut as the
// write left, and a failure left the old words and nothing of the new.

const WHY = "Not now."
const down = () => Effect.fail(new Refused({ tag: "Unavailable", message: WHY }))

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
							view: () =>
								ThreadPanel(h, {
									key: "channel:c1",
									props: { homeType: "channel", home: "c1", archived: false },
								}),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "k1")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: "Old words" },
			person(BEA, 3),
			"k2",
		)
	})

const box = Locator.tag("textarea").pipe(Locator.and(Locator.attr("aria-label", "Message")))
const save = HtmlLocator.role("button", { name: "Save" })

describe("a message rewritten", () => {
	it("whose save fails: the box is still open with the new words, and why", async () => {
		const { board, layer } = seeded()
		const services = Layer.merge(layer, EditMessage.toLayer(Effect.succeed(down)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Edit" }))
			yield* page.type(box, "New words")
			yield* page.click(save)
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("alert")).toHaveText(WHY)
			yield* page.expect(box).toHaveValue("New words")
			assert.strictEqual(board.messages.get("m1")?.body, "Old words")
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("whose save is kept: the box shuts on the new words", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Edit" }))
			yield* page.type(box, "New words")
			yield* page.click(save)
			yield* TestHost.settle
			yield* page.expect(box).toHaveCount(0)
			yield* page.expect(Locator.text("New words")).toExist()
			assert.strictEqual(board.messages.get("m1")?.body, "New words")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
