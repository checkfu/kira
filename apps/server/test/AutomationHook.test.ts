import { makeBoard } from "@kira/board/Board"
import type { Definition } from "@kira/board/Automations"
import { HOOK_OVERLAP } from "@kira/board/Automations"
import { digestOf } from "@kira/board/HookSecret"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import { TestClock } from "effect/testing"
import { DatabaseSync } from "node:sqlite"
import {
	AUTOMATION_HOOK_MOST,
	AUTOMATION_HOOK_PATH,
	makeAutomationHook,
} from "../src/AutomationHook.ts"

// An automation's webhook: the address is the secret. Wrong, retired or off, it is not found,
// and nothing is left behind; a good delivery starts one run, marked outside, with its body.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const MAX = `agent_${"d".repeat(32)}`
const OLD = "a".repeat(64)
const NEW = "b".repeat(64)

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

const hooked: Definition = {
	trigger: { kind: "webhook" },
	start: "triage",
	steps: { triage: { kind: "agent", prompt: "Triage {{trigger.body.title}}", next: null } },
	bot: BOT,
	budget: 100,
}

const setUp = () =>
	Effect.gen(function* () {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(BOT, "Claude", person(ADA, 2))
		board.automations.create({ id: "a1", title: "Triage" }, person(ADA, 3), "a1")
		const saved = board.automations.saveDraft("a1", 0, hooked, person(ADA, 4), "d1")
		board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
		board.automations.makeHook("a1", yield* digestOf(OLD), person(ADA, 6), "h1")
		const hook = makeAutomationHook(board)
		const send = (path: string, body: string, headers: Record<string, string> = {}) =>
			hook(path).pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request(`https://kira.internal${path}`, { method: "POST", headers, body }),
					),
				),
			)
		return { board, send, sql }
	})

describe("an automation's webhook", () => {
	it.effect("starts one run for a delivery, marked outside, with what was delivered", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const body = JSON.stringify({ title: "Card declined" })
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
			// the same body again is the same delivery
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
			const runs = board.automations.runs("a1")
			assert.deepStrictEqual(
				runs.map((run) => [run.cause.kind, run.outside]),
				[["webhook", true]],
			)
			assert.strictEqual(board.automations.work().start.length, 0)
			// a sender's own key makes two bodies one delivery, or one body two
			yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, { "idempotency-key": "x1" })
			yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, "{}", { "idempotency-key": "x1" })
			assert.strictEqual(board.automations.runs("a1").length, 2)
		}),
	)

	// With no key of its own, a delivery is known by what it carried. That holds for a sender's
	// retry, minutes at most; the same words much later are a new thing that happened.
	it.effect(
		"takes the same body again as news after ten minutes, and keeps the first in the list",
		() =>
			Effect.gen(function* () {
				const { board, send } = yield* setUp()
				const body = JSON.stringify({ title: "Build failed" })
				assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
				// a retry nine minutes on is the same delivery still
				yield* TestClock.adjust("9 minutes")
				assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
				assert.strictEqual(board.automations.runs("a1").length, 1)
				// eleven minutes after the first, it is news: a second run
				yield* TestClock.adjust("2 minutes")
				assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body)).status, 202)
				assert.strictEqual(board.automations.runs("a1").length, 2)
				// and the first delivery is still listed, beside the second
				assert.deepStrictEqual(
					board.automations.triggers("a1").map((kept) => [kept.outcome, kept.run]),
					[
						["admitted", "a1.2"],
						["admitted", "a1.1"],
					],
				)
				// a sender's own key is the same delivery however long after, whatever it carries
				yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, body, { "idempotency-key": "x1" })
				yield* TestClock.adjust("1 hour")
				yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, "{}", { "idempotency-key": "x1" })
				assert.strictEqual(board.automations.runs("a1").length, 3)
			}),
	)

	it.effect("answers the same for a wrong secret, an unknown automation, and one turned off", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const wrong = yield* send(`${AUTOMATION_HOOK_PATH}a1/${NEW}`, "{}")
			const unknown = yield* send(`${AUTOMATION_HOOK_PATH}a9/${OLD}`, "{}")
			const malformed = yield* send(`${AUTOMATION_HOOK_PATH}a1/not-a-secret`, "{}")
			board.automations.turnOff("a1", person(ADA, 7), "off")
			const off = yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, "{}")
			assert.deepStrictEqual(
				[wrong.status, unknown.status, malformed.status, off.status],
				[404, 404, 404, 404],
			)
			// nothing was kept of any of them
			assert.deepStrictEqual(board.automations.triggers("a1"), [])
		}),
	)

	it.effect("keeps the address before working ten minutes after a new one is made", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			yield* TestClock.setTime(1_000_000)
			board.automations.makeHook("a1", yield* digestOf(NEW), person(ADA, 1_000_000), "h2")
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, "1")).status, 202)
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${NEW}`, "2")).status, 202)
			yield* TestClock.setTime(1_000_000 + HOOK_OVERLAP + 1)
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, "3")).status, 404)
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${NEW}`, "4")).status, 202)
		}),
	)

	// the door turns a heavy delivery away by the length it says; the workspace weighs the bytes
	it.effect("refuses a delivery past the most that says it is small", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const big = "x".repeat(AUTOMATION_HOOK_MOST + 1)
			const answer = yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, big, {
				"content-length": "10",
			})
			assert.strictEqual(answer.status, 413)
			assert.deepStrictEqual(board.automations.runs("a1"), [])
		}),
	)

	it.effect("refuses a delivery past the most before reading it all", () =>
		Effect.gen(function* () {
			const { board, send } = yield* setUp()
			const big = "x".repeat(AUTOMATION_HOOK_MOST + 1)
			assert.strictEqual((yield* send(`${AUTOMATION_HOOK_PATH}a1/${OLD}`, big)).status, 413)
			assert.deepStrictEqual(board.automations.runs("a1"), [])
		}),
	)

	// a bot's watch has an address of the same shape: only the digest of its secret is kept, and what is
	// delivered is kept as words from outside, however often it is sent
	it.effect(
		"starts a bot's watch with a delivery, and answers a wrong address as it answers none",
		() =>
			Effect.gen(function* () {
				const { board, send, sql } = yield* setUp()
				const WATCH = `watch_${"1".repeat(12)}`
				board.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(ADA, 3),
					null,
				)
				board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 4)
				board.watches.add(
					{ id: WATCH, bot: MAX, prompt: "See what came.", kind: "hook" },
					person(ADA, 7),
				)
				// no address made yet: nothing to find
				assert.strictEqual(
					(yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, "{}")).status,
					404,
				)
				board.watches.makeAddress(WATCH, yield* digestOf(OLD), person(ADA, 8))
				const body = JSON.stringify({ alert: "disk full" })
				assert.strictEqual(
					(yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${NEW}`, body)).status,
					404,
				)
				assert.strictEqual(
					(yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, body)).status,
					202,
				)
				// the same body again is the same delivery; a sender's own key names it too
				assert.strictEqual(
					(yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, body)).status,
					202,
				)
				yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, "{}", { "idempotency-key": "x1" })
				yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, "{}", { "idempotency-key": "x1" })
				// two deliveries: the repeated body is one, and the repeated key is one
				assert.strictEqual(sql.all("SELECT id FROM bot_watch_hits").length, 2)
				// a new address ends the old at once
				board.watches.makeAddress(WATCH, yield* digestOf(NEW), person(ADA, 9))
				assert.strictEqual(
					(yield* send(`${AUTOMATION_HOOK_PATH}${WATCH}/${OLD}`, body)).status,
					404,
				)
			}),
	)
})
