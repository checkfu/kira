import type { PlanStep } from "@kira/board/CodeFeed"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { planCount, PlanList, stepWords } from "../src/CodePlan.ts"
import { StageMessage, world } from "./world.ts"

// The agent's plan beside the conversation: its steps with marks, and how many are done.

const PLAN: ReadonlyArray<PlanStep> = [
	{ text: "Read the code", state: "done" },
	{ text: "Fix the bug", state: "doing" },
	{ text: "Run the tests", state: "todo" },
]

const Stage = Html.component({
	name: "PlanStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => PlanList(h, PLAN),
})

describe("the agent's plan", () => {
	it("says how many steps are done, in words", () => {
		assert.strictEqual(planCount(PLAN), "1 of 3 done")
		assert.strictEqual(stepWords({ text: "Fix it", state: "doing" }), "Fix it, doing")
		assert.strictEqual(stepWords({ text: "Test it", state: "todo" }), "Test it, to do")
	})

	it("lists each step with its state for a reader who cannot see its mark", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("1 of 3 done")).toExist()
			for (const name of ["Read the code, done", "Fix the bug, doing", "Run the tests, to do"]) {
				yield* page.expect(HtmlLocator.role("listitem", { name })).toExist()
			}
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(world().layer, Layer.empty)),
			Effect.runPromise,
		)
	})
})
