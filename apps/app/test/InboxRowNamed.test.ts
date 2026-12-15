import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on the stage: a mention on the row "tbl-Cy" of the table "tbl-Crew" was listed as
// "tbl-Crew": two mentions on two rows of one table read the same. A row's notice is named by its
// row, its table beside it as an issue's key is.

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
							view: () => InboxNotices(h, { key: "inbox", props: { shows: "all", open: null } }),
						}),
				}),
		}),
})

describe("a notice about a table's row", () => {
	it("is named by its row, with its table beside it", async () => {
		const { layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.tables.create({ id: "t1", title: "Launch tasks" }, person(ADA, 2), "k-t1")
			board.tables.addField(
				"t1",
				{ id: "f_name", name: "Name", kind: "text" },
				person(ADA, 3),
				"k-f1",
			)
			board.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Write the post" } },
				person(ADA, 4),
				"k-r1",
			)
			board.messages.post(
				{ id: "m1", homeType: "row", home: "r1", body: `@${BEA} can you take this?` },
				person(ADA, 5),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /^Launch tasks\s*Write the post/u }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
