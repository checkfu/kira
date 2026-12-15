import { makeBoard } from "@kira/board/Board"
import { APART, SETTLE } from "@kira/board/PullComments"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import type { SentWith } from "@kira/board/SentWith"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { DatabaseSync } from "node:sqlite"
import { CheckfuError } from "../src/Checkfu.ts"
import { makePullClock } from "../src/PullClock.ts"
import { Board, Host } from "../src/Services.ts"

// What was written on a session's pull request, sent to its agent by the clock: queued behind the
// turn it is in, once by name, and kept when the host did not take it.

const ADA = "ada@example.com"
const NOON = 1_000_000_000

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

/** A session with an open pull request and a comment on it, and a host that fails as a test says. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.projects.create({ id: "p1", title: "Web" }, person(ADA, 2), "p1")
	board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 2), "p1r")
	board.projects.edit("p1", "review_tells", null, "agent", person(ADA, 2), "p1t")
	board.code.host(
		{ id: "code_1", title: "Go", prompt: "Build it", project: "p1" },
		person(ADA, 3),
		"c1",
	)
	board.code.attach("code_1", "run_1", person(ADA, 4), "a1")
	board.pullRequests.seen(
		{
			repo: "acme/web",
			number: 7,
			title: "Go",
			url: "https://github.com/acme/web/pull/7",
			state: "open",
			body: "",
			branch: "kira/code_1",
			head: "a".repeat(40),
		},
		NOON - 1,
	)
	board.pullComments.heard(
		{
			repo: "acme/web",
			number: 7,
			id: "comment:1",
			author: "grace",
			writer: "member",
			verdict: null,
			body: "Please rename this.",
			path: null,
			line: null,
			url: null,
			did: "written",
		},
		NOON,
	)
	const asked: Array<{
		run: string
		text: string
		name: string | undefined
		mode: string | undefined
		note: SentWith["kira"] | undefined
	}> = []
	const fails: Array<CheckfuError> = []
	const [clock] = Effect.runSync(
		makePullClock(Effect.void).pipe(
			Effect.provide([
				Layer.succeed(Board, board),
				Layer.mock(Host)({
					message: (run, text, _pictures, name, mode, sent) =>
						Effect.suspend(() => {
							asked.push({ run, text, name, mode, note: sent?.kira })
							const failed = fails.shift()
							return failed === undefined ? Effect.succeed("asked" as const) : Effect.fail(failed)
						}),
				}),
			]),
		),
	)
	if (clock === undefined) {
		throw new Error("no clock")
	}
	const state = () => board.pullComments.of("code_1", NOON).comments[0]?.state._tag
	return { board, clock, asked, fails, state }
}

const failed = (status: number) => new CheckfuError({ status, message: "no" })

describe("the clock that sends a session what was written on its pull request", () => {
	it.effect("queues it for the agent once, and then wants nothing", () =>
		Effect.gen(function* () {
			const { clock, asked, state } = setUp()
			assert.strictEqual(yield* clock.nextDue(NOON), NOON + SETTLE)
			yield* clock.tend(NOON + SETTLE)
			assert.strictEqual(asked.length, 1)
			assert.deepStrictEqual([asked[0]?.run, asked[0]?.mode], ["run_1", "queue"])
			assert.include(asked[0]?.text ?? "", "> Please rename this.")
			assert.strictEqual(asked[0]?.note?.kind, "pull")
			assert.match(asked[0]?.note?.line ?? "", /^Comments on pull request #\d+$/u)
			assert.strictEqual(state(), "Sent")
			assert.isNull(yield* clock.nextDue(NOON + SETTLE))
		}),
	)

	it.effect("sends the same again under the same name when the host did not say", () =>
		Effect.gen(function* () {
			const { clock, asked, fails, state } = setUp()
			fails.push(failed(503))
			yield* clock.tend(NOON + SETTLE)
			assert.strictEqual(state(), "Sending")
			assert.strictEqual(yield* clock.nextDue(NOON + SETTLE), NOON + SETTLE + APART)
			yield* clock.tend(NOON + SETTLE + APART)
			assert.strictEqual(asked.length, 2)
			assert.deepStrictEqual(asked[1], asked[0])
			assert.strictEqual(state(), "Sent")
		}),
	)

	it.effect("leaves it waiting when the host turned it away", () =>
		Effect.gen(function* () {
			const { clock, fails, state } = setUp()
			fails.push(failed(422))
			yield* clock.tend(NOON + SETTLE)
			assert.strictEqual(state(), "Waiting")
			assert.strictEqual(yield* clock.nextDue(NOON + SETTLE), NOON + SETTLE + APART)
		}),
	)

	it.effect("keeps a session the host no longer has as ended, and asks no more", () =>
		Effect.gen(function* () {
			const { board, clock, asked, fails, state } = setUp()
			fails.push(failed(404))
			yield* clock.tend(NOON + SETTLE)
			assert.strictEqual(board.code.get("code_1")?.life._tag, "Ended")
			assert.strictEqual(state(), "Waiting")
			yield* clock.tend(NOON + SETTLE + APART)
			assert.strictEqual(asked.length, 1)
			assert.isNull(yield* clock.nextDue(NOON + SETTLE + APART))
		}),
	)
})
