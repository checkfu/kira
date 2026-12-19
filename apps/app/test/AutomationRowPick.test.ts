import type { Definition, Trigger } from "@kira/board/Automations"
import { columnsInWords } from "@kira/board/RowEvents"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { eventPicked } from "../src/AutomationEventPick.ts"
import { definitionOf, edited, formOf, startedFields } from "../src/AutomationForm.ts"
import { AutomationPage } from "../src/AutomationPage.ts"
import { triggerWords } from "../src/AutomationPageWords.ts"
import { pickTable } from "../src/AutomationRowPick.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { inStep } from "./stepPanel.ts"
import { BEA, StageMessage, world } from "./world.ts"
import { startsOnEvent } from "./automationStarts.ts"

// "In table Leads, when Stage becomes Won", picked by name and read back by name.

const BOT = `agent_${"c".repeat(32)}`

const definition = (trigger: Trigger): Definition => ({
	trigger,
	start: "look",
	steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
	bot: BOT,
	budget: 25,
})

const WON: Trigger = {
	kind: "event",
	on: "row",
	when: { kind: "changed", field: "cells.f_stage" },
	conditions: [
		{ field: "table_id", is: "t1" },
		{ field: "cells.f_stage", is: "Won" },
	],
}
const STAGE = {
	id: "f_stage",
	name: "Stage",
	kind: "choice",
	choices: [{ name: "Open" }, { name: "Won" }],
	retired: false,
} as const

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

const nameBy = (of: string, id: string) => (of === "table" && id === "t1" ? "Leads" : undefined)

describe("a table and its column as what starts an automation", () => {
	it("is said by the table's name and the column's, never an id", () => {
		assert.strictEqual(
			triggerWords(WON, nameBy, () => columnsInWords([STAGE])),
			"When a row's Stage changes, if its table is Leads and its Stage is Won",
		)
		assert.notInclude(triggerWords(WON), "f_stage")
	})

	it("lets go of the last table's columns when another table is picked", () => {
		const read = formOf(definition(WON))
		const { trigger } = "form" in read ? read.form : assert.fail(read.why)
		assert.strictEqual(eventPicked(trigger)?.id, "row.cells")
		const other = pickTable(trigger, "t2")
		assert.strictEqual(other.whenField, "cells")
		assert.strictEqual(other.table, "t2")
		assert.deepStrictEqual(other.conditions, [])
		assert.strictEqual(pickTable(trigger, "t1"), trigger)
	})

	it("is kept in its picker alone, so no condition's line can change it", () => {
		const read = formOf(definition(WON))
		const form = "form" in read ? read.form : assert.fail(read.why)
		assert.strictEqual(form.trigger.table, "t1")
		assert.deepStrictEqual(form.trigger.conditions, [
			{ field: "cells.f_stage", op: "is", value: "Won" },
		])
		// another field on the first line, and that line taken out: the table stays
		const other = edited(form, {
			_tag: "SetCondition",
			index: 0,
			field: "field",
			value: "assignee",
		})
		assert.strictEqual(other.trigger.table, "t1")
		const without = definitionOf(edited(other, { _tag: "RemoveCondition", index: 0 }))
		assert.deepStrictEqual("definition" in without ? without.definition.trigger : without, {
			kind: "event",
			on: "row",
			when: { kind: "changed", field: "cells.f_stage" },
			conditions: [{ field: "table_id", is: "t1" }],
		})
		// and one read and written again is the one it was
		const again = definitionOf(form)
		assert.deepStrictEqual("definition" in again ? again.definition.trigger : again, WON)
	})

	it("offers a step each column once, and not all the cells beside them", () => {
		const read = formOf(definition(WON))
		const form = "form" in read ? read.form : assert.fail(read.why)
		const offered = startedFields(form.trigger, columnsInWords([STAGE])).map(({ words }) => words)
		assert.include(offered, "Its Stage")
		assert.notInclude(offered, "Its cells")
		assert.isFalse(
			startedFields(form.trigger).some(({ text }) => text === "{{trigger.body.cells}}"),
		)
	})

	it("is kept by a start at a row's date, in its picker there too", () => {
		const dated: Trigger = {
			kind: "date",
			on: "row",
			field: "updated_at",
			offset: 60,
			conditions: [{ field: "table_id", is: "t1" }],
		}
		const read = formOf(definition(dated))
		const form = "form" in read ? read.form : assert.fail(read.why)
		assert.deepStrictEqual([form.trigger.table, form.trigger.conditions], ["t1", []])
		const again = definitionOf(form)
		assert.deepStrictEqual("definition" in again ? again.definition.trigger : again, dated)
	})

	it("is picked in the builder and saved as its trigger", async () => {
		const { board, layer } = world((made) => {
			const bea = person(BEA, 2)
			made.bots.connect(BOT, "Claude", bea)
			made.tables.create({ id: "t1", title: "Leads" }, bea, "t1")
			const { retired: _, ...stage } = STAGE
			made.tables.addField("t1", stage, bea, "f1")
			made.automations.create({ id: "a1", title: "Won" }, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* startsOnEvent(page)
			yield* page.change(HtmlLocator.label("Which app"), "tables")
			yield* page.change(HtmlLocator.label("Which event"), "row.cells")
			yield* page.change(HtmlLocator.label("Which table"), "t1")
			yield* page.change(HtmlLocator.label("Which column"), "cells.f_stage")
			yield* page.click(HtmlLocator.role("button", { name: "Only if…" }))
			yield* page.change(HtmlLocator.label("Field for condition 1"), "cells.f_stage")
			yield* page.change(HtmlLocator.label("Value for condition 1"), "Won")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Say it is won."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			const saved = board.automations.versions("a1")[0]
			assert.deepStrictEqual(saved?.problems, [])
			assert.deepStrictEqual(saved?.definition.trigger, WON)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
