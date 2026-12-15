import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { saidIn } from "../src/Mentions.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A mention in the inbox says what was said, in the words the thread shows: names, not
// addresses, and no formatting marks.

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

const BODY = `Can you check the **launch** list @${BEA} before \`Monday\`?`

describe("a mention in the inbox", () => {
	it("says what was said under who said it", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.people.invite("ada@example.com", bea)
			board.people.join("ada@example.com", "Ada", person("ada@example.com", 2))
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: BODY },
				person("ada@example.com", 3),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text("Ada mentioned you")).toExist()
			yield* page
				.expect(Locator.text(": Can you check the launch list @Bea before Monday?"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("reads a stored message as the thread shows it", () => {
		const people = [{ email: BEA, name: "Bea" }]
		assert.strictEqual(saidIn(BODY, people), "Can you check the launch list @Bea before Monday?")
		// cut off mid-way, as an excerpt is: what's left still reads
		assert.strictEqual(
			saidIn("See [the plan](https://example.com/p) and\n\n**more", people),
			"See the plan and **more",
		)
	})
})
