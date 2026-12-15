import type { StaleSet } from "@kira/board/StaleRules"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { staleItems, StaleRuleRows } from "../src/StaleRuleRows.ts"
import { BEA, world } from "./world.ts"

// The rules for issues nobody touches: nothing is turned on before it is said yes to.

const CLOSES: StaleSet = {
	rule: "close_stale",
	project: null,
	does: { _tag: "After", months: 12, statuses: ["backlog"] },
	by: "ada",
	at: 1,
}

const THEN = Date.UTC(2024, 0, 10)

const Rows = (project: string | null) =>
	Html.component({ name: "Rows", model: Schema.Struct({}), message: Schema.Never }).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) => StaleRuleRows(h, { key: "rows", props: { project } }),
	})

describe("the rules for issues nobody touches", () => {
	it("says how many as it is written, and turns on once said yes to", async () => {
		const { board, layer } = world((made) => {
			for (const [id, status] of [
				["t1", "backlog"],
				["t2", "todo"],
			] as const) {
				made.issues.file({ id, title: id, status }, person(BEA, THEN), id)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Rows(null), {})
			yield* page.expect(Locator.text("2 issues to close now.")).toExist()
			yield* page.change(HtmlLocator.label("Close stale issues: untouched for"), "12")
			yield* page.click(HtmlLocator.role("button", { name: "Todo" }))
			yield* page.expect(Locator.text("1 issue to close now.")).toExist()
			yield* page.click(HtmlLocator.role("switch", { name: "Close stale issues" }))
			yield* page
				.expect(
					Locator.text("Closes issues in Backlog untouched for 12 months. It starts right away."),
				)
				.toExist()
			assert.deepStrictEqual(board.stale.shown(), [])
			yield* page.click(HtmlLocator.role("button", { name: "Turn on" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			board.stale.shown().map(({ rule, project, does }) => ({ rule, project, does })),
			[{ rule: "close_stale", project: null, does: CLOSES.does }],
		)
	})

	it("turns one off in one project, in the place of everywhere", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Web" }, person(BEA, 3), "p1")
			made.stale.set("close_stale", null, CLOSES.does, person(BEA, 4), "on")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Rows("p1"), {})
			yield* page
				.expect(Locator.text("Closes issues in Backlog untouched for 12 months, as everywhere"))
				.toExist()
			yield* page.click(HtmlLocator.role("switch", { name: "Close stale issues" }))
			yield* page.expect(Locator.text("Does nothing, in this project only")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.stale.shown().length, 2)
	})

	it("is in the automations list, on or off", () => {
		assert.deepStrictEqual(
			staleItems([CLOSES]).map((item) => [item.title, item.note, item.values["state"]]),
			[
				["Close stale issues", "Closes issues in Backlog untouched for 12 months", "On"],
				["Archive finished issues", "Does nothing", "Off"],
			],
		)
	})
})
