import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { linkRuns } from "../src/KeyLinks.ts"
import type { HomeType } from "@kira/board/Messages"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A message's links are links: a web address, a link written as [words](address), and an issue's
// key. An address that is neither a page here nor on the web stays words.

/** A thread as the shell draws it, beside what listens for the pulse. */
const stage = (homeType: HomeType, home: string) =>
	Html.component({
		name: "Stage",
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
									h.div.children(
										LiveIssues(h, { key: "live" }),
										ThreadPanel(h, { key: "thread", props: { homeType, home, archived: false } }),
									),
							}),
					}),
			}),
	})

describe("a message's links", () => {
	it("splits words from the links in them", () => {
		assert.deepStrictEqual(
			linkRuns("See [the error](/error/e1). Or https://example.com/a?b=1, then."),
			[
				{ _tag: "Words", text: "See " },
				{ _tag: "Link", text: "the error", href: "/error/e1", outside: false },
				{ _tag: "Words", text: ". Or " },
				{
					_tag: "Link",
					text: "https://example.com/a?b=1",
					href: "https://example.com/a?b=1",
					outside: true,
				},
				{ _tag: "Words", text: ", then." },
			],
		)
		// not a page here and not on the web: words, as written
		assert.deepStrictEqual(linkRuns("[x](javascript:alert(1)) and [y](//elsewhere.example)"), [
			{ _tag: "Words", text: "[x](javascript:alert(1)) and [y](//elsewhere.example)" },
		])
	})

	it("draws them as links in the thread", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.issues.file({ id: "i1", title: "First" }, bea, "i1")
			board.messages.post(
				{
					id: "m1",
					homeType: "channel",
					home: "c1",
					body: "It spiked. See [the error](/error/e1), https://example.com/run and KIR-1.",
				},
				bea,
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			yield* page.expect(HtmlLocator.role("link", { name: "the error" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "https://example.com/run" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "KIR-1" })).toExist()
			yield* page.expect(Locator.text("[the error](/error/e1)")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
