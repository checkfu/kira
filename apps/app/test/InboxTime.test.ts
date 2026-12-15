import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: an inbox row said "41 minutes ago" at a wide window and "41m ago" at a phone's, by two
// spans in its time, one hidden at each width; chat and an issue's activity say the short form
// at every width. A row says its time once, shortly, and the whole date on hover.

const TheInbox = Html.component({
	name: "TheInbox",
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
							view: () => InboxNotices(h, { key: "inbox", props: { shows: "all", open: null } }),
						}),
				}),
		}),
})

/** Each row's time: the elements that say a moment for a machine to read. */
const times = Locator.make("the rows' times", (root) =>
	Locator.elements(root).filter((node) => node.attrs?.["datetime"] !== undefined),
)

describe("an inbox row's time", () => {
	it("is said once, with the whole date on hover", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.people.invite("ada@example.com", bea)
			board.people.join("ada@example.com", "Ada", person("ada@example.com", 2))
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: `Look at this @${BEA}` },
				person("ada@example.com", Date.UTC(2020, 5, 15, 12)),
				"m1",
			)
		})
		let found: ReadonlyArray<Locator.Node> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text("Ada mentioned you")).toExist()
			yield* page
				.expect(
					Locator.make("the row's time", (root) => {
						const all = Locator.all(root, times)
						found = all
						return all
					}),
				)
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const [time] = found
		// one saying of it: no second form held back for another width
		assert.deepStrictEqual(
			found.map((time) => Locator.elements(time).filter((node) => node !== time).length),
			[0],
		)
		assert.match(String(time?.attrs?.["title"] ?? ""), /2020/u)
	})
})
