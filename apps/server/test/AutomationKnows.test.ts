import { makeBoard } from "@kira/board/Board"
import type { Definition } from "@kira/board/Automations"
import { digestOf } from "@kira/board/HookSecret"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { DatabaseSync } from "node:sqlite"
import { makeAutomationKnows } from "../src/AutomationMail.ts"

// The mail worker asks whether an address is an automation's before it reads a message: a public
// door does no work for a stranger's megabytes, and says no the same way for every address it won't take.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const SECRET = "a".repeat(32)

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

const started = (trigger: Definition["trigger"]): Definition => ({
	trigger,
	start: "triage",
	steps: { triage: { kind: "agent", prompt: "Triage {{trigger.body.subject}}", next: null } },
	bot: BOT,
	budget: 100,
})

const setUp = (trigger: Definition["trigger"], on = true) =>
	Effect.gen(function* () {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(BOT, "Claude", person(ADA, 2))
		board.automations.create({ id: "a1", title: "Triage" }, person(ADA, 3), "a1")
		const saved = board.automations.saveDraft("a1", 0, started(trigger), person(ADA, 4), "d1")
		if (on) {
			board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
		}
		board.automations.makeHook("a1", yield* digestOf(SECRET), person(ADA, 6), "h1")
		return makeAutomationKnows(board)
	})

describe("whether an address is an automation's", () => {
	it.effect("is yes only for its own address, on, of an automation started by email", () =>
		Effect.gen(function* () {
			const knows = yield* setUp({ kind: "email" })
			assert.isTrue(yield* knows(`kira+${SECRET}@example.com`))
			assert.isTrue(yield* knows(`Kira+${SECRET.toUpperCase()}@Example.com`))
			assert.isFalse(yield* knows(`kira+${"b".repeat(32)}@example.com`))
			assert.isFalse(yield* knows("kira@example.com"))
			assert.isFalse(yield* knows(`kira+${SECRET}`))
		}),
	)

	it.effect("is no for an automation that is off, or started some other way", () =>
		Effect.gen(function* () {
			const off = yield* setUp({ kind: "email" }, false)
			assert.isFalse(yield* off(`kira+${SECRET}@example.com`))
			const manual = yield* setUp({ kind: "manual" })
			assert.isFalse(yield* manual(`kira+${SECRET}@example.com`))
		}),
	)
})
