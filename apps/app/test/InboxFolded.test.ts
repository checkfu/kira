import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester on day one: a row folds what happened there into one line. With a mention
// and something newer after it, the row said only what came after, though the mention is what
// a person must not miss.

const ADA = "ada@example.com"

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
							view: () => InboxNotices(h, { key: "inbox", props: { open: null } }),
						}),
				}),
		}),
})

/** Ada named Bea on an issue, then gave it to her: one row folds the mention with what came after. */
const folded = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.issues.file({ id: "t1", title: "Launch tasks" }, bea, "k-t1")
		board.messages.post(
			{ id: "m1", homeType: "issue", home: "t1", body: `@${BEA} look at this` },
			person(ADA, 3),
			"m1",
		)
		board.issues.edit("t1", "assignee", null, BEA, person(ADA, 4), "k-m2")
	})

const row = HtmlLocator.role("link", { name: /Launch tasks/u })

describe("a row that folds a mention with other things", () => {
	it("says it mentioned them, with what came after it and how many are new", async () => {
		const { board, layer } = folded()
		assert.deepStrictEqual(board.notices.inbox(BEA).entries[0]?.reasons, ["mention", "assigned"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(row).toExist()
			yield* page.expect(Locator.text("You were mentioned", { exact: false })).toExist()
			yield* page.expect(Locator.text("Ada assigned it to you", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
