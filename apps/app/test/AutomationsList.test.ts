import type { AutomationGlance } from "@kira/board/Automations"
import { assert, describe, it } from "vitest"
import { ownerWords } from "../src/AutomationsPage.ts"
import { stepPicked } from "../src/AutomationStepPick.ts"
import { listViewOf } from "../src/routes.ts"

// The list's Owner column and its views, and the picker's app action, with the shapes real data
// has: a bot-made automation runs as nobody yet ("") and is said by its maker alone.

const bot = (id: string) => (id === "" ? "nobody yet" : id === "helper" ? "Bea via Helper" : id)

describe("the Owner column", () => {
	it("says the bot that made it alone, though it runs as nobody yet", () => {
		const made: AutomationGlance = {
			id: "auto_1",
			bot: "",
			madeByBot: "helper",
			lastRun: null,
			nextRunAt: null,
			spentToday: 0,
			spentMonth: 0,
			trigger: null,
			lastTestAt: null,
			local: true,
		}
		assert.strictEqual(ownerWords(made, bot), "Bea via Helper")
	})

	// KIR-1081: one with no bot read "nobody yet", though its runs act for the person who turned it on
	it("says who it runs as when a person made it, and whom it acts for with no bot", () => {
		const own: AutomationGlance = {
			id: "auto_2",
			bot: "helper",
			madeByBot: null,
			lastRun: null,
			nextRunAt: null,
			spentToday: 0,
			spentMonth: 0,
			trigger: null,
			lastTestAt: null,
			local: true,
		}
		assert.strictEqual(ownerWords(own, bot), "Bea via Helper")
		assert.strictEqual(ownerWords(undefined, bot), "")
		assert.strictEqual(ownerWords({ ...own, bot: "" }, bot, "Driver"), "Driver")
	})
})

describe("the list a state asks for", () => {
	it("reads each of the address's states, and none as every automation", () => {
		assert.deepStrictEqual(listViewOf(undefined), { _tag: "Every" })
		assert.deepStrictEqual(listViewOf("on"), { _tag: "On" })
		assert.deepStrictEqual(listViewOf("bots"), { _tag: "FromBots" })
		assert.deepStrictEqual(listViewOf("archived"), { _tag: "Archived" })
		assert.deepStrictEqual(listViewOf("built_in"), { _tag: "Every" })
	})
})

describe("picking a step to add", () => {
	it("offers the app action under Outside", () => {
		assert.deepStrictEqual(stepPicked("tool"), { kind: "tool" })
		assert.deepStrictEqual(stepPicked("web"), { kind: "web" })
		assert.strictEqual(stepPicked("nonsense"), undefined)
	})
})
