import { assert, describe, it } from "vitest"
import { definitionOf, formOf } from "../src/AutomationForm.ts"
import { STARTING_DRAFTS, startingDefinition } from "../src/AutomationStartingDrafts.ts"

const BOT = "bot_1"

describe("the drafts a new automation can start from", () => {
	it("each is shown in the builder and saves as it is, on the person's bot and clock", () => {
		for (const draft of STARTING_DRAFTS) {
			const definition = startingDefinition(draft, BOT, "Europe/London")
			const shown = formOf(definition)
			assert.isTrue("form" in shown, draft.name)
			const written = "form" in shown ? definitionOf(shown.form) : shown
			assert.deepStrictEqual(written, { definition }, draft.name)
		}
	})

	it("each starts in a way that delivers today, and has only bot steps", () => {
		for (const draft of STARTING_DRAFTS) {
			assert.notStrictEqual(draft.definition.trigger.kind, "email", draft.name)
			assert.isTrue(
				Object.values(draft.definition.steps).every((step) => step.kind === "agent"),
				draft.name,
			)
		}
	})

	it("a schedule runs on the clock of the person who picks it", () => {
		const daily = STARTING_DRAFTS.find((draft) => draft.name === "Daily summary")
		assert.isDefined(daily)
		const trigger =
			daily === undefined ? null : startingDefinition(daily, BOT, "Asia/Tokyo").trigger
		assert.deepStrictEqual(trigger, { kind: "schedule", cron: "0 9 * * *", timezone: "Asia/Tokyo" })
	})
})
