import { makeBoard } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Logger from "effect/Logger"
import { DatabaseSync } from "node:sqlite"
import { makeMachineTending } from "../src/MachineTending.ts"

const ADA = "ada@example.com"
const MINI = { id: `machine_${"a".repeat(32)}`, name: "Studio Mac mini" } as const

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

/** A board with one session placed on Ada's machine, and machines that note what they are told. */
const standing = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.machines.connect(MINI, person(ADA, 2))
	board.code.start(
		{ id: "m1", title: "Fix login", machine: MINI.id, harness: "claude-code" },
		person(ADA, 3),
		"k1",
	)
	board.code.placed("m1", "t1", person(ADA, 4), "k2")
	const told: Array<string> = []
	const answers = { drop: true }
	const tend = makeMachineTending(board, {
		getByName: (id) => ({
			drop: () =>
				answers.drop
					? Effect.sync(() => void told.push(`drop ${id}`))
					: Effect.fail("the machine's object did not answer"),
			poke: () => Effect.sync(() => void told.push(`poke ${id}`)),
		}),
	})
	return { board, told, answers, tend }
}

describe("keeping the machines in step with the board", () => {
	it.effect("drops a machine's lines when its session is archived, once", () =>
		Effect.gen(function* () {
			const { board, told, tend } = standing()
			yield* tend
			assert.deepStrictEqual(told, [])
			board.code.edit("m1", "archived", false, true, person(ADA, 5), "k3")
			yield* tend
			yield* tend
			assert.deepStrictEqual(told, [`drop ${MINI.id}`])
		}),
	)

	it.effect("asks again after the next change when a drop was not heard, and says it failed", () =>
		Effect.gen(function* () {
			const { board, told, answers, tend } = standing()
			const logged: Array<string> = []
			const logs = Effect.provide(
				Logger.layer([Logger.make(({ message }) => void logged.push(JSON.stringify(message)))]),
			)
			board.code.edit("m1", "archived", false, true, person(ADA, 5), "k3")
			answers.drop = false
			yield* tend.pipe(logs)
			assert.deepStrictEqual(told, [])
			assert.isTrue(logged.some((line) => line.includes("could not be told to drop")))
			// a line that may no longer be allowed is still open: the next look asks again
			answers.drop = true
			yield* tend.pipe(logs)
			assert.deepStrictEqual(told, [`drop ${MINI.id}`])
			yield* tend.pipe(logs)
			assert.deepStrictEqual(told, [`drop ${MINI.id}`])
		}),
	)
})
