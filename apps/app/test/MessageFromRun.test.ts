import type { Definition } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { automationRunHref } from "../src/routes.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN (KIR-1388): a message an automation's run posted read only as its bot ("Max"), where an
// issue's activity names the automation and the run, so nobody could tell a run said it or find
// the run to stop it

const MAX = `agent_${"d".repeat(32)}`

const posting: Definition = {
	trigger: { kind: "manual" },
	start: "say",
	steps: { say: { kind: "agent", prompt: "Say hello.", next: null } },
	bot: MAX,
	budget: 100,
}

const Thread = (homeType: "channel" | "issue", home: string) =>
	Html.component({
		name: "Thread",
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
									ThreadPanel(h, { key: "thread", props: { homeType, home, archived: false } }),
							}),
					}),
			}),
	})

/** A run of "Rows to roads" posts in `home`, and Max posts there by itself after it. */
const posted = (homeType: "channel" | "issue", home: string) =>
	world((board) => {
		const bea = person(BEA, 2)
		board.bots.connect(MAX, "Max", bea)
		board.channels.create({ id: "c1", title: "roads" }, bea, "c1")
		board.issues.file({ id: "i1", title: "Ship it" }, bea, "i1")
		board.automations.create({ id: "a1", title: "Rows to roads" }, bea, "a1")
		const saved = board.automations.saveDraft("a1", 0, posting, person(BEA, 3), "d1")
		board.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 4), "on")
		const ran = board.automations.runNow("a1", person(BEA, 5), "r1")
		const run = ran.outcome === "admitted" ? ran.run : ""
		board.messages.post(
			{ id: "m1", homeType, home, body: "A new row" },
			{ ...board.bots.admit(BEA, MAX, "mcp", 6), run },
			"m1",
		)
		board.messages.post(
			{ id: "m2", homeType, home, body: "By myself" },
			board.bots.admit(BEA, MAX, "mcp", 7),
			"m2",
		)
	})

describe("a message an automation's run posted", () => {
	for (const [homeType, home] of [
		["channel", "c1"],
		["issue", "i1"],
	] as const) {
		it(`names the automation and links the run, in ${homeType === "channel" ? "a channel" : "an issue's thread"}`, async () => {
			const { layer } = posted(homeType, home)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Thread(homeType, home), {})
				yield* page.expect(Locator.text("By myself")).toExist()
				const link = HtmlLocator.role("link", { name: "Rows to roads, run 1" })
				yield* page.expect(link).toHaveCount(1)
				yield* page.expect(link).toHaveAttribute("href", automationRunHref("a1", 1))
				yield* page
					.expect(Locator.inside(Locator.tag("article"), Locator.text("via automation ")))
					.toHaveCount(1)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
})
