import type { RulesShown } from "@kira/board/BuiltInRules"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { assert, describe, it } from "vitest"
import { builtInItems, BuiltInRulesPage } from "../src/BuiltInRulesPage.ts"
import { SetBuiltInRule } from "../src/Kira.ts"

// The rules kira comes with: what each does, for everywhere and for one project.

const asked = Command.match({ onSuccess: () => null, onFailure: () => null })
const NONE: RulesShown = { set: [], heard: true }
/** Opened turned on, as the board answers and then reads it. */
const OPENED: RulesShown = {
	heard: true,
	set: [
		{ rule: "pr_opened", project: null, does: { _tag: "Move", to: "in_progress" }, by: "a", at: 1 },
	],
}

const scene = (
	work: (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof BuiltInRulesPage>>>) => void,
) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(HtmlScene.make(BuiltInRulesPage, {}), (s) => work(s.loaded("me", ME))),
		),
	)

const ME = { email: "ada@example.com", name: "Ada", prefix: "ACME" }

describe("the built-in rules", () => {
	it("says which issues a pull request moves, by a key as this workspace writes them", () => {
		scene((s) => {
			s.loaded("projects", [])
				.loaded("rules", NONE)
				.expect(Locator.text("“Fixes ACME-12”", { exact: false }))
				.toExist()
				.expect(Locator.text("in a project set to the pull request's repository", { exact: false }))
				.toExist()
		})
	})

	it("says each does nothing until it is set, turns one on to the status most wanted, and off again", () => {
		scene((s) => {
			s.loaded("projects", [])
				.loaded("rules", NONE)
				.expect(Locator.text("Does nothing"))
				.toExist()
				.expect(Locator.text("Moves the issues it fixes to In Progress"))
				.toBeAbsent()
				.click(HtmlLocator.role("switch", { name: "A pull request opens" }))
				.expectExact(
					SetBuiltInRule.make({
						rule: "pr_opened",
						project: null,
						does: { _tag: "Move", to: "in_progress" },
					}).pipe(asked),
				)
				.resolve(SetBuiltInRule, OPENED)
				.loaded("rules", OPENED)
				.expect(Locator.text("Moves the issues it fixes to In Progress"))
				.toExist()
				.click(HtmlLocator.role("switch", { name: "A pull request opens" }))
				.expectExact(
					SetBuiltInRule.make({ rule: "pr_opened", project: null, does: { _tag: "Off" } }).pipe(
						asked,
					),
				)
				.resolve(SetBuiltInRule, NONE)
		})
	})

	it("says nothing starts them while no pull request was ever heard of", () => {
		scene((s) => {
			s.loaded("projects", [])
				.loaded("rules", { set: [], heard: false })
				.expect(HtmlLocator.role("status"))
				.toExist()
		})
	})

	it("is in the automations list, with where it differs", () => {
		const items = builtInItems({
			heard: true,
			set: [
				{
					rule: "pr_opened",
					project: null,
					does: { _tag: "Move", to: "in_progress" },
					by: "a",
					at: 1,
				},
				{
					rule: "pr_opened",
					project: "p1",
					does: { _tag: "Move", to: "in_review" },
					by: "a",
					at: 1,
				},
			],
		})
		assert.deepStrictEqual(
			items.map((item) => [item.title, item.values["state"], item.values["draft"]]),
			[
				["A pull request opens", "On", "Built in"],
				["A pull request is ready for review", "Off", "Built in"],
				["A pull request merges", "Off", "Built in"],
				["A pull request closes without merging", "Off", "Built in"],
			],
		)
		assert.strictEqual(
			items[0]?.note,
			"Moves the issues it fixes to In Progress, and differs in 1 project",
		)
	})
})
