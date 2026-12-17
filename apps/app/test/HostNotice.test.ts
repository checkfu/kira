import { AsyncResult } from "effect/reactivity"
import { assert, describe, it } from "vitest"
import { needsHostAt } from "@kira/board/AutomationLocal"
import type { Definition } from "@kira/board/Automations"
import { hostNotice, listHostNotice } from "../src/AutomationsPage.ts"

// The word about the agent service is for flows that need it, said on the automation's own page with
// the step that needs it; the list says it only of automations that are on. What needs it is what
// kira's own runner cannot run (`needsHostAt`, the same check that sends a run to kira's runner).

describe("the notice about the agent service", () => {
	const none = AsyncResult.success<ReadonlyArray<string>>([])
	const down = AsyncResult.fail("down")
	const up = AsyncResult.success<ReadonlyArray<string>>(["a model"])
	const third = { number: 3, kind: "agent" } as const

	it("names the step that needs it, where there is no service", () => {
		assert.strictEqual(
			hostNotice(none, third),
			"Step 3, Bot, needs the agent service, and this workspace has none.",
		)
		assert.include(hostNotice(none, { number: 1, kind: "web" }) ?? "", "Step 1, Web request,")
	})

	it("names it too where the service did not answer, and says nothing where it does", () => {
		assert.match(hostNotice(down, third) ?? "", /^Step 3, Bot, needs the agent service, which /u)
		assert.isNull(hostNotice(up, third))
	})

	it("says nothing for what runs in kira itself", () => {
		assert.isNull(hostNotice(none, null))
		assert.isNull(hostNotice(down, null))
	})

	it("says on the list only that automations that are on need it, and how many", () => {
		assert.isNull(listHostNotice(none, 0))
		assert.isNull(listHostNotice(up, 2))
		assert.match(
			listHostNotice(none, 1) ?? "",
			/^An automation that is on needs the agent service/u,
		)
		assert.match(
			listHostNotice(none, 3) ?? "",
			/^3 automations that are on need the agent service/u,
		)
		assert.include(listHostNotice(down, 1) ?? "", "didn't answer")
	})
})

const flow = (steps: Definition["steps"]): Definition => ({
	trigger: { kind: "manual" },
	start: Object.keys(steps)[0] ?? "",
	steps,
	bot: "bot",
	budget: 0,
})

describe("which step needs the agent service", () => {
	it("is the first one kira's own runner can't run, by its place", () => {
		assert.isUndefined(
			needsHostAt(
				flow({
					a: { kind: "act", command: "IssueFile", input: {}, next: "b" },
					b: { kind: "end" },
				}),
			),
		)
		assert.deepStrictEqual(
			needsHostAt(
				flow({
					a: { kind: "wait", seconds: 5, next: "b" },
					b: { kind: "end" },
					c: { kind: "agent", prompt: "Hi", next: null },
				}),
			),
			{ step: "c", kind: "agent", number: 3 },
		)
	})

	// a saved definition's steps come back in any order: the number is the one its page shows
	it("is numbered as its page numbers it, not by the order it is kept in", () => {
		assert.deepStrictEqual(
			needsHostAt({
				...flow({
					file: { kind: "act", command: "IssueFile", input: {}, next: null },
					each: {
						kind: "loop",
						items: "{{trigger.body.items}}",
						max: 10,
						each: "file",
						next: null,
					},
				}),
				start: "each",
			}),
			{ step: "each", kind: "loop", number: 1 },
		)
	})
})
