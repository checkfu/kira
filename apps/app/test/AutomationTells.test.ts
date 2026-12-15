import { assert, describe, it } from "vitest"
import type { Definition } from "@kira/board/Automations"
import type { Notify } from "@kira/board/AutomationTells"
import { definitionOf, formOf } from "../src/AutomationForm.ts"

// The builder keeps who hears how a run ends: what a definition says comes back as it was.

const definition = (notify?: Notify): Definition => ({
	trigger: { kind: "manual" },
	start: "draft",
	steps: { draft: { kind: "agent", prompt: "Draft it.", next: null } },
	bot: "agent_a",
	budget: 200,
	...(notify === undefined ? {} : { notify }),
})

describe("who hears how a run ends, in the builder", () => {
	it("gives back what the definition said", () => {
		for (const notify of [
			undefined,
			{ on: [], to: { kind: "inbox" } },
			{ on: ["done"], to: { kind: "inbox" } },
			{ on: ["failed"], to: { kind: "channel", channel: "ops" } },
			{ on: ["failed", "over_budget"], to: { kind: "channel", channel: "ops" } },
		] satisfies ReadonlyArray<Notify | undefined>) {
			const read = formOf(definition(notify))
			assert.ok("form" in read)
			const back = definitionOf(read.form)
			assert.ok("definition" in back)
			assert.deepStrictEqual(back.definition.notify, notify)
		}
	})
})
