import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { slaLeft } from "../src/Dates.ts"
import { toItem } from "../src/fields.ts"
import { SlaRules } from "../src/SlaRules.ts"
import { BEA, world } from "./world.ts"

// How long an issue may take, written by a person, and how an issue says what is left of it.

const HOUR = 60 * 60_000

describe("SLAs", () => {
	it("distinguishes a partly typed due date from an explicit empty-date condition", async () => {
		const { board, layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SlaRules, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add an SLA" }))
			yield* page.change(HtmlLocator.label("Field for condition 1"), "due")
			const month = HtmlLocator.role("spinbutton", { name: "Month" })
			const save = HtmlLocator.role("button", { name: "Save SLA" })
			yield* page.focus(month)
			yield* page.keydown(month, "2")
			yield* page.click(save)
			assert.deepStrictEqual(board.slas.shown(), [])
			yield* page.click(HtmlLocator.role("button", { name: "Clear value for condition 1" }))
			yield* page.click(save)
			assert.deepStrictEqual(board.slas.shown()[0]?.conditions, [{ field: "due", is: null }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is written with its conditions, reads back as a sentence, and is taken away", async () => {
		const { board, layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SlaRules, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add an SLA" }))
			// SEEN: the form opened below what the page showed, with focus on nothing
			yield* page.expect(HtmlLocator.label("How long")).toBeFocused()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Add an SLA" })).toBeFocused()
			yield* page.click(HtmlLocator.role("button", { name: "Add an SLA" }))
			yield* page.change(HtmlLocator.label("Value for condition 1"), "high")
			yield* page.change(HtmlLocator.label("Which status"), "done")
			yield* page.type(HtmlLocator.label("How long"), "2")
			yield* page.change(HtmlLocator.label("Hours or days"), "days")
			yield* page.click(HtmlLocator.role("button", { name: "Save SLA" }))
			yield* page
				.expect(Locator.text("An issue reaches Done within 2 days, if its priority is High"))
				.toExist()
			assert.deepInclude(board.slas.shown()[0], {
				project: null,
				to: "done",
				hours: 48,
				conditions: [{ field: "priority", is: "high" }],
			})
			yield* page.click(
				HtmlLocator.role("button", {
					name: "Remove: An issue reaches Done within 2 days, if its priority is High",
				}),
			)
			// SEEN: it went at once, the next rule came under the pointer, and a second press took that too
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			assert.lengthOf(board.slas.shown(), 1)
			yield* page.click(
				HtmlLocator.role("button", {
					name: "Remove: An issue reaches Done within 2 days, if its priority is High",
				}),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Remove SLA" }))
			yield* TestHost.settle
			assert.deepStrictEqual(board.slas.shown(), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what is left, or how late it is, on an issue's row", () => {
		assert.strictEqual(slaLeft(3 * HOUR, 0), "3h left")
		assert.strictEqual(slaLeft(0, 90_000 * 10), "15m late")
		const { board } = world((made) => {
			made.slas.keep(
				{ id: "s", project: null, conditions: [], to: "done", hours: 4 },
				person(BEA, 1),
				"s",
			)
			made.issues.file({ id: "t1", title: "Down" }, person(BEA, HOUR), "t1")
		})
		const [issue] = board.issues.list({}, { take: 1 }).entries
		assert.isDefined(issue)
		if (issue === undefined) {
			return
		}
		assert.strictEqual(toItem("KIR", 0, 2 * HOUR)(issue).values["sla"], "3h left")
		assert.strictEqual(toItem("KIR", 0, 6 * HOUR)(issue).cells?.["sla"]?.tone, "danger")
	})
})
