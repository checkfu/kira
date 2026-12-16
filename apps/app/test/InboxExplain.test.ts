import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A question has no Done: it leaves when it is answered, on its own card. e on one says so.

const MAX = `agent_${"d".repeat(32)}`

const TheInbox = Html.component({
	name: "TheInbox",
	props: Schema.Struct({}),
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
						Toaster(h, {
							children: [InboxNotices(h, { key: "inbox", props: { open: null } })],
						}),
				}),
		}),
})

const EXPLAINED = Locator.text("Answer it to clear it.")
const HELD = HtmlLocator.role("link", { name: /Archive an issue: KIR-1/u })
const LIST = HtmlLocator.role("list", { name: "Inbox" })

const seeded = () =>
	world((board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 2), null)
		board.approvals.ask(
			{
				id: "appr_1",
				bot: MAX,
				for: BEA,
				day: new Date().toISOString().slice(0, 10),
				why: "It archives an issue.",
				held: { command: "IssueArchive", input: JSON.stringify({ issue: "KIR-1" }), key: "k1" },
				shown: "IssueArchive\nissue: KIR-1",
			},
			Date.now(),
		)
	})

describe("e on a question", () => {
	it("says the row is answered where it is asked, and does not take it away", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(HELD).toExist()
			yield* page.keydown(LIST, "e")
			yield* Effect.sleep("1 second")
			yield* page.expect(EXPLAINED).toExist()
			// the question is still there: no Done took it out of the list
			yield* page.expect(HELD).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
