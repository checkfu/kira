import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { EditMessage } from "../src/kira.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-666. A message is edited where it stands: Enter saves, Shift+Enter starts a new line, Escape
// leaves it as it was, and the save is sent once however many times it is asked for.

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
const edit = HtmlLocator.role("button", { name: "Edit" })

describe("a message edited in place", () => {
	it("keeps its box on Shift+Enter, saves on Enter, and leaves the words as they were on Escape", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.click(edit)
			yield* page.type(box, "Changed")
			yield* page.keydown(box, "Enter", { shift: true })
			yield* page.expectIgnored()
			// nothing was sent: the box is there, and the board has the old words
			yield* page.expect(box).toExist()
			assert.strictEqual(board.messages.get("m1")?.body, "Old words")
			yield* page.keydown(box, "Escape")
			yield* page.expect(box).toHaveCount(0)
			yield* page.expect(Locator.text("Old words")).toExist()
			assert.strictEqual(board.messages.get("m1")?.body, "Old words")
			yield* page.click(edit)
			yield* page.type(box, "Changed")
			yield* page.keydown(box, "Enter")
			yield* page.expect(box).toHaveCount(0)
			yield* page.expect(Locator.text("Changed")).toExist()
			assert.strictEqual(board.messages.get("m1")?.body, "Changed")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is sent once while the first is on its way, and a lost answer is not sent again once the words stand", async () => {
		const { board, layer } = seeded()
		const asked: Array<string> = []
		const answer = Deferred.makeUnsafe<void, Refused>()
		// the board takes the rewrite, but the answer is lost on the way back
		type Edit = Parameters<typeof board.messages.edit>
		const handler = (call: {
			readonly id: Edit[0]
			readonly field: Edit[1]
			readonly was: Edit[2]
			readonly to: Edit[3]
		}) =>
			Effect.gen(function* () {
				asked.push(String(call.to))
				board.messages.edit(
					call.id,
					call.field,
					call.was,
					call.to,
					person(BEA, 9),
					`edit:${asked.length}`,
				)
				yield* Deferred.await(answer)
				return yield* new Refused({ tag: "Unavailable", message: "Lost." })
			})
		const services = Layer.merge(layer, EditMessage.toLayer(Effect.succeed(handler)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.click(edit)
			yield* page.type(box, "Changed")
			yield* page.keydown(box, "Enter")
			// pressed again while the first is on its way: not sent
			yield* page.keydown(box, "Enter")
			yield* Deferred.succeed(answer, undefined)
			yield* TestHost.settle
			// the answer was lost, so the box stays; the words stand, so Save has nothing to send
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(box).toHaveCount(0)
			yield* page.expect(Locator.text("Changed")).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
		assert.deepStrictEqual(asked, ["Changed"])
		assert.strictEqual(board.messages.get("m1")?.body, "Changed")
	})
})
