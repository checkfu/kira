import type { Definition } from "@kira/board/Automations"
import { assert, describe, it } from "vitest"
import { definitionOf, edited, formOf } from "../src/AutomationForm.ts"
import type { FormEdit } from "../src/AutomationForm.ts"
import { turnedAway } from "../src/AutomationTurnedAway.ts"

// An automation's pace in the builder's form, and the triggers that started no run on its page.

const definition: Definition = {
	trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/London" },
	start: "summarize",
	steps: { summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null } },
	bot: `agent_${"c".repeat(32)}`,
	budget: 200,
}

const written = (from: Definition, edits: ReadonlyArray<FormEdit> = []) => {
	const read = formOf(from)
	if (!("form" in read)) {
		return assert.fail(read.why)
	}
	return definitionOf(edits.reduce(edited, read.form))
}

describe("the pace of an automation in the form", () => {
	it("keeps what a definition says, and writes nothing for the usual", () => {
		assert.deepStrictEqual(written(definition), { definition })
		const paced: Definition = { ...definition, concurrency: 3, queueMost: 100, whenBusy: "drop" }
		assert.deepStrictEqual(written(paced), { definition: paced })
		assert.deepStrictEqual(
			written(paced, [
				{ _tag: "Set", field: "atOnce", value: "1" },
				{ _tag: "Set", field: "queueMost", value: "" },
				{ _tag: "Set", field: "whenBusy", value: "" },
			]),
			{ definition },
		)
	})

	it("says how many may wait when that is out of range", () => {
		for (const value of ["19", "501", "20.5", "many"]) {
			const out = written(definition, [{ _tag: "Set", field: "queueMost", value }])
			assert.include("why" in out ? out.why : "", "20 to 500", value)
		}
	})
})

describe("the triggers that started no run", () => {
	it("are one line for those in a row with one reason, and leave out those that did", () => {
		const kept = (outcome: "admitted" | "dropped" | "skipped", at: number, why: string | null) => ({
			key: `k${at}`,
			outcome,
			why,
			run: null,
			at,
		})
		assert.deepStrictEqual(
			turnedAway([
				kept("dropped", 9, "20 triggers wait already."),
				kept("admitted", 8, null),
				kept("dropped", 7, "20 triggers wait already."),
				kept("skipped", 6, null),
			]),
			[
				{ outcome: "dropped", why: "20 triggers wait already.", count: 2, at: 9 },
				{ outcome: "skipped", why: "It came while it was busy.", count: 1, at: 6 },
			],
		)
	})
})
