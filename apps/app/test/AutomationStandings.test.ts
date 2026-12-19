import type { Definition } from "@kira/board/Automations"
import type { Board } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-1091: the page read where an automation stands from its flags, each place combining them by
// hand. It reads its standing now: each one says which version is on, or that none is.

const BOT = `agent_${"c".repeat(32)}`

const morning: Definition = {
	trigger: { kind: "manual" },
	start: "summarize",
	steps: { summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null } },
	bot: BOT,
	budget: 200,
}

const TheAutomation = Html.component({
	name: "TheAutomation",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a1" } }),
				}),
		}),
})

/** Version 1 saved, then brought to a standing. */
const standing = (to: (made: Board, sql: Sql, on: () => void) => void) =>
	world(
		(made, sql) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			to(made, sql, () => {
				made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			})
		},
		["anthropic/model-1"],
	)

const heading = (name: string) => HtmlLocator.role("heading", { name })

const seen = (
	made: ReturnType<typeof standing>,
	check: ReadonlyArray<Locator.Locator>,
	absent: ReadonlyArray<Locator.Locator> = [],
) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheAutomation, {})
		for (const each of check) {
			yield* page.expect(each).toExist()
		}
		for (const each of absent) {
			yield* page.expect(each).toBeAbsent()
		}
	}).pipe(Effect.scoped, Effect.provide(made.layer), Effect.runPromise)

describe("an automation's page, by where it stands", () => {
	it("Off: no version is on", async () => {
		await seen(
			standing(() => {}),
			[heading("Version 1"), HtmlLocator.role("button", { name: "Turn on version 1" })],
			[heading("Version 1 · on")],
		)
	})

	it("On: its version is on", async () => {
		await seen(
			standing((_, __, on) => on()),
			[heading("Version 1 · on")],
		)
	})

	it("Failing: its version is on, and failing", async () => {
		await seen(
			standing((_, sql, on) => {
				on()
				sql.run("UPDATE automations SET errors_in_row = 2 WHERE id = 'a1'")
			}),
			[heading("Version 1 · on"), Locator.text("Failing · 2 in a row")],
		)
	})

	it("TriggerRemoved: its version is on, and starts nothing", async () => {
		await seen(
			standing((_, sql, on) => {
				on()
				sql.run(
					`UPDATE automation_versions SET definition = json_set(definition, '$.trigger', json('{"kind":"event","on":"deploy"}')) WHERE automation = 'a1'`,
				)
			}),
			[heading("Version 1 · on"), Locator.text("Off · this trigger was removed")],
		)
	})

	it("Archived: put away, and no version is on", async () => {
		await seen(
			standing((made, sql, on) => {
				on()
				made.automations.edit("a1", "archived", false, true, person(BEA, 6), "away")
				sql.run("UPDATE automations SET turned_on = 1 WHERE id = 'a1'")
			}),
			[heading("Version 1"), Locator.text("Archived")],
			[heading("Version 1 · on")],
		)
	})
})
