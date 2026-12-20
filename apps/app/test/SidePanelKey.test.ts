import type { Definition } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-1147: ⌘. ("Show or hide the side panel", listed under Anywhere) did nothing on an issue, a
// project or an automation: their Properties were in the page, not the shell's panel. Each page
// answers it with its own side, put away and shown again.

const BOT = `agent_${"c".repeat(32)}`

const morning: Definition = {
	trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/London" },
	start: "summarize",
	steps: { summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null } },
	bot: BOT,
	budget: 200,
}

const PAGES = {
	issue: (h: Html.H<typeof StageMessage.Type>) =>
		IssuePage(h, { key: "page", props: { number: 1 } }),
	project: (h: Html.H<typeof StageMessage.Type>) =>
		ProjectPage(h, { key: "page", props: { id: "p1" } }),
	automation: (h: Html.H<typeof StageMessage.Type>) =>
		AutomationPage(h, { key: "page", props: { id: "a1" } }),
}

const TheRecord = Html.component({
	name: "TheRecord",
	model: Schema.Struct({}),
	message: StageMessage,
	props: Schema.Struct({ page: Schema.Literals(["issue", "project", "automation"]) }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () => Toaster(h, { children: [PAGES[h.props.page](h)] }),
				}),
		}),
})

/** An issue, a project and an automation, each with its Properties. */
const records = () =>
	world(
		(board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k-i")
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k-p")
			board.bots.connect(BOT, "Claude", person(BEA, 2))
			board.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			board.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		},
		["anthropic/model-1"],
	)

const properties = HtmlLocator.role("complementary", { name: "Properties" })

describe("⌘. on a record's page", () => {
	for (const shown of ["issue", "project", "automation"] as const) {
		it(`puts away a${shown === "issue" || shown === "automation" ? "n" : ""} ${shown}'s Properties, and shows them again`, async () => {
			const { layer } = records()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheRecord, { page: shown })
				yield* page.expect(properties).toExist()
				yield* page.press(".", { meta: true })
				yield* page.expect(properties).toBeAbsent()
				yield* page.press(".", { meta: true })
				yield* page.expect(properties).toExist()
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		})
	}

	// SEEN (KIR-1188): once ⌘. put Properties away, nothing on the page said so or brought them back
	for (const shown of ["issue", "project", "automation"] as const) {
		it(`shows the ${shown}'s Properties again from its header's button`, async () => {
			const { layer } = records()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheRecord, { page: shown })
				yield* page.expect(properties).toExist()
				yield* page.click(HtmlLocator.role("button", { name: "Hide properties" }))
				yield* page.expect(properties).toBeAbsent()
				yield* page.expect(HtmlLocator.role("button", { name: "Show properties" })).toExist()
				yield* page.click(HtmlLocator.role("button", { name: "Show properties" }))
				yield* page.expect(properties).toExist()
				yield* page.press(".", { meta: true })
				yield* page.expect(HtmlLocator.role("button", { name: "Show properties" })).toExist()
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		})
	}
})
