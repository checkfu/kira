import { STEPS_RUN } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { definitionOf, formOf } from "../src/AutomationForm.ts"
import { AutomationsPage } from "../src/AutomationsPage.ts"
import { blanksLeft, recipeDefinition, recipeOf, RECIPES } from "../src/AutomationRecipes.ts"
import type { Filled } from "../src/AutomationRecipes.ts"
import { AutomationNewPage } from "../src/AutomationNewPage.ts"
import { NowProvider } from "../src/Now.ts"
import { automationFromHref } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { stepCard } from "./stepPanel.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The rules a new automation can start from: each can be turned on once its blanks are filled.

const BOT = `agent_${"c".repeat(32)}`

/** An answer for every blank a recipe has. */
const FILLED: Filled = {
	channel: "launch",
	label: "lbl_bug",
	person: BEA,
	priority: "high",
	table: "t1",
	column: "f1",
}

/** A workspace with what the blanks name in it. */
const ready = () =>
	world((made) => {
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.channels.create({ id: "chn_1", title: "launch" }, person(BEA, 2), "c1")
		made.tables.create({ id: "t1", title: "Log" }, person(BEA, 2), "t1")
		made.tables.addField("t1", { id: "f1", name: "What", kind: "text" }, person(BEA, 2), "f1")
		made.tables.addField("t1", { id: "f2", name: "Amount", kind: "number" }, person(BEA, 2), "f2")
		made.tables.create({ id: "t2", title: "Other" }, person(BEA, 2), "t2")
		made.tables.addField("t2", { id: "f3", name: "Note", kind: "text" }, person(BEA, 2), "f3")
		made.labels.create({ id: "lbl_bug", name: "Bug" }, person(BEA, 2), "l1")
	})

const TheList = Html.component({
	name: "TheList",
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
					view: () => AutomationsPage(h, { key: "page", props: { view: { _tag: "Every" } } }),
				}),
		}),
})

/** The new automation's page opened from a recipe in the empty list. */
const TheNewFrom = Html.component({
	name: "TheNewFrom",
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
					view: () => AutomationNewPage(h, { key: "page", props: { from: "done-in-channel" } }),
				}),
		}),
})

/** The new page opened for the label-assigns recipe, as the empty list's gallery opens it. */
const TheLabelled = Html.component({
	name: "TheLabelled",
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
					view: () => AutomationNewPage(h, { key: "page", props: { from: "label-assigns" } }),
				}),
		}),
})

/** The new page opened for the daily summary, which posts in a channel. */
const TheDaily = Html.component({
	name: "TheDaily",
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
					view: () => AutomationNewPage(h, { key: "page", props: { from: "daily-summary" } }),
				}),
		}),
})

/** The new page opened for the webhook's row. */
const TheRow = Html.component({
	name: "TheRow",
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
					view: () => AutomationNewPage(h, { key: "page", props: { from: "webhook-row" } }),
				}),
		}),
})

describe("the recipes a new automation can start from", () => {
	// SEEN on a fresh stage: no channel to pick, Use this disabled, and nothing said why
	it("says where to make a channel when the workspace has none, and not where it has one", async () => {
		const bare = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDaily, {})
			yield* page.expect(Locator.text("There are no channels yet.", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Make one in Chat" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Use this" })).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(bare.layer), Effect.runPromise)
		const { layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDaily, {})
			yield* page.expect(HtmlLocator.label("Channel to post in")).toExist()
			yield* page.expect(Locator.text("There are no channels yet.", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("each is shown in the builder and saves as it is, on the person's bot and clock", () => {
		for (const recipe of RECIPES) {
			const definition = recipeDefinition(recipe, BOT, "Europe/London", FILLED)
			const shown = formOf(definition)
			assert.isTrue("form" in shown, recipe.name)
			const written = "form" in shown ? definitionOf(shown.form) : shown
			assert.deepStrictEqual(written, { definition }, recipe.name)
		}
	})

	it("each has no problem once its blanks are filled, and only steps that run", () => {
		const { board } = ready()
		for (const recipe of RECIPES) {
			assert.deepStrictEqual(blanksLeft(recipe, FILLED), [], recipe.name)
			const definition = recipeDefinition(recipe, BOT, "UTC", FILLED)
			const id = `auto_${recipe.id}`
			board.automations.create({ id, title: recipe.name }, person(BEA, 3), `c:${id}`)
			const saved = board.automations.saveDraft(id, 0, definition, person(BEA, 4), `d:${id}`)
			assert.deepStrictEqual(saved.problems, [], recipe.name)
			assert.isTrue(
				Object.values(definition.steps).every((step) => STEPS_RUN.has(step.kind)),
				recipe.name,
			)
		}
	})

	it("each is there once, and a schedule runs on the clock of the person who picks it", () => {
		assert.strictEqual(new Set(RECIPES.map(({ id }) => id)).size, RECIPES.length)
		assert.strictEqual(new Set(RECIPES.map(({ name }) => name)).size, RECIPES.length)
		const daily = recipeOf("daily-summary")
		assert.isDefined(daily)
		const trigger = daily === undefined ? null : recipeDefinition(daily, BOT, "Asia/Tokyo").trigger
		assert.deepStrictEqual(trigger, { kind: "schedule", cron: "0 9 * * *", timezone: "Asia/Tokyo" })
	})

	it("asks for a recipe's blanks, then saves it with what was picked", async () => {
		const { board, layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheLabelled, {})
			const use = HtmlLocator.role("button", { name: "Use this" })
			yield* page.change(HtmlLocator.label("Label it is filed with"), "lbl_bug")
			yield* page.change(HtmlLocator.label("Who gets it"), BEA)
			// one blank is still empty
			yield* page.expect(use).toBeDisabled()
			// and the draft is not drawn beside the blanks: a blank start and an empty step to save
			yield* page.expect(Locator.text("What it does")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			yield* page.change(HtmlLocator.label("Priority it gets"), "high")
			yield* page.click(use)
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Assign an issue by its label")
			yield* page.expect(use).toBeAbsent()
			yield* page.expect(Locator.text("What it does")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const saved = board.automations.version(made?.id ?? "", 1)
		assert.deepStrictEqual(saved?.problems, [])
		assert.deepStrictEqual(saved?.definition.steps, {
			assign_it: {
				kind: "act",
				command: "IssueAssign",
				input: { issue: "{{trigger.body.key}}", assignee: BEA },
				next: "set_priority",
			},
			set_priority: {
				kind: "act",
				command: "IssueSetPriority",
				input: { issue: "{{trigger.body.key}}", priority: "high" },
				next: null,
			},
		})
	})

	it("adds a row: a table, a column of it, then a field for each column in the step", async () => {
		const { board, layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			const use = HtmlLocator.role("button", { name: "Use this" })
			yield* page.change(HtmlLocator.label("Table to add to"), "t1")
			yield* page.change(HtmlLocator.label("Column for what was sent"), "f1")
			// another table takes back the column of the one before
			yield* page.change(HtmlLocator.label("Table to add to"), "t2")
			yield* page.expect(use).toBeDisabled()
			yield* page.change(HtmlLocator.label("Table to add to"), "t1")
			yield* page.change(HtmlLocator.label("Column for what was sent"), "f1")
			yield* page.click(use)
			yield* page.click(stepCard("Add row"))
			const amount = HtmlLocator.label("Amount")
			yield* page.expect(amount).toExist()
			yield* page.type(amount, "9007199254740993")
			yield* page.expect(amount).toHaveValue("9007199254740993")
			yield* page.type(amount, "1.25")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const saved = board.automations.version(board.automations.list()[0]?.id ?? "", 1)
		assert.deepStrictEqual(saved?.problems, [])
		assert.deepStrictEqual(saved?.definition.steps, {
			add_row: {
				kind: "act",
				command: "RowAdd",
				input: { table: "t1", rows: [{ f1: "{{trigger.body}}", f2: 1.25 }] },
				next: null,
			},
		})
	})

	it("is offered where there are no automations yet, and opens ready to fill in", async () => {
		const { layer } = ready()
		await Effect.gen(function* () {
			const list = yield* HtmlPlay.make(TheList, {})
			yield* list
				.expect(HtmlLocator.role("link", { name: "Tell a channel when an issue is done" }))
				.toHaveAttribute("href", automationFromHref("done-in-channel"))
			const page = yield* HtmlPlay.make(TheNewFrom, {})
			yield* page.change(HtmlLocator.label("Channel to post in"), "launch")
			yield* page.click(HtmlLocator.role("button", { name: "Use this" }))
			yield* page
				.expect(HtmlLocator.label("Name"))
				.toHaveValue("Tell a channel when an issue is done")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
