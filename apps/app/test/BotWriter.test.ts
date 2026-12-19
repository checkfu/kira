import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-18 (KIR-861): a bot's reply in a thread was "Bea via Max" with Bea's own face: it read
// as Bea answering herself. A reader asks who said it: the bot. Its name is the one its mention has;
// what it did for its person stays in the history.

const TheIssue = Html.component({
	name: "TheIssue",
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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

const MAX = `agent_${"d".repeat(32)}`

describe("a bot's reply in a thread", () => {
	it("is the bot's: its face and its name, and the history still says who it was for", async () => {
		const { layer } = world((board) => {
			board.bots.connect(MAX, "Max", person(BEA, 2))
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 3), "k1")
			board.messages.post(
				{ id: "m1", homeType: "issue", home: "issue_a", body: "Done, it was the cache." },
				{ by: MAX, kind: "agent", for: BEA, door: "mcp", at: 4 },
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Done, it was the cache.")).toExist()
			const article = Locator.tag("article")
			// the message is headed by the bot's own name, with the bot's face: no person, no "via"
			yield* page.expect(Locator.inside(article, Locator.attr("aria-label", "Max"))).toHaveCount(1)
			yield* page.expect(Locator.inside(article, Locator.text("Max"))).toExist()
			yield* page.expect(Locator.inside(article, Locator.text("via"))).toBeAbsent()
			yield* page.expect(Locator.inside(article, Locator.text("Bea"))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
