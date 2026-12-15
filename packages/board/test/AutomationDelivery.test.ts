import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A webhook's address starts a run only of an automation whose trigger is a webhook. An address
// made while it was one stays valid in the table; once the trigger is something else (a schedule,
// a person's hand, an email), a delivery to it is answered as no address is, and nothing is kept.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

const flow = (trigger: Definition["trigger"]): Definition => ({
	trigger,
	start: "pause",
	steps: { pause: { kind: "wait", seconds: 5, next: null } },
	bot: BOT,
	budget: 0,
})

const setUp = (trigger: Definition["trigger"]) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
	board.automations.create({ id: "a1", title: "Hooked" }, person(ADA, 3), "a1")
	board.automations.makeHook("a1", "digest-1", person(ADA, 4), "hook")
	const saved = board.automations.saveDraft("a1", 0, flow(trigger), person(ADA, 5), "d1")
	board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 6), "on")
	return board
}

describe("a delivery to a webhook's address", () => {
	it("starts a run when the automation's trigger is a webhook", () => {
		const board = setUp({ kind: "webhook" })
		const admitted = board.automations.delivered("a1", { _tag: "Carried", digest: "x" }, "{}", 10)
		assert.strictEqual(admitted.outcome, "admitted")
	})

	it("starts nothing, and keeps nothing, when the trigger is another kind", () => {
		for (const trigger of [
			{ kind: "manual" },
			{ kind: "email" },
			{ kind: "schedule", cron: "0 9 * * *", timezone: "UTC" },
		] as const) {
			const board = setUp(trigger)
			const admitted = board.automations.delivered("a1", { _tag: "Carried", digest: "x" }, "{}", 10)
			assert.strictEqual(admitted.outcome, "off", trigger.kind)
			assert.deepStrictEqual(board.automations.runs("a1"), [], trigger.kind)
			assert.deepStrictEqual(board.automations.triggers("a1"), [], trigger.kind)
		}
	})
})
