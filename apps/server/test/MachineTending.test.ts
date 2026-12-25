import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import type { Actor } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Logger from "effect/Logger"
import { makeMachineTending } from "../src/MachineTending.ts"
import { Board } from "../src/Services.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

const ADA = "ada@example.com"
const MINI = { id: `machine_${"a".repeat(32)}`, name: "Studio Mac mini" } as const

/** A board with one session placed on Ada's machine, and machines that note what they are told. */
const standing = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.machines.connect(MINI, person(ADA, 2))
	board.machines.saidAcp(MINI.id, true)
	board.code.start(
		{ id: "m1", title: "Fix login", machine: MINI.id, harness: "acp" },
		person(ADA, 3),
		"k1",
	)
	board.code.placed("m1", "t1", person(ADA, 4), "k2")
	const told: Array<string> = []
	const answers = { drop: true }
	const tend = Effect.runSync(
		makeMachineTending({
			getByName: (id) => ({
				drop: () =>
					answers.drop
						? Effect.sync(() => void told.push(`drop ${id}`))
						: Effect.fail("the machine's object did not answer"),
				poke: () => Effect.sync(() => void told.push(`poke ${id}`)),
			}),
		}).pipe(Effect.provideService(Board, board)),
	)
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

	for (const [became, change] of [
		["made a viewer", (board, by) => board.setRole(ADA, "viewer", by)],
		["removed", (board, by) => board.removePerson(ADA, by, "gone")],
	] satisfies ReadonlyArray<
		readonly [string, (board: ReturnType<typeof makeBoard>, by: Actor) => unknown]
	>) {
		it.effect(`drops the lines of someone ${became}, and those open to an app they shared`, () =>
			Effect.gen(function* () {
				const { board, told, tend } = standing()
				const BEN = "ben@example.com"
				board.people.invite(BEN, person(ADA, 1))
				board.people.join(BEN, "Ben", person(BEN, 1))
				board.people.setRole(BEN, "owner", person(ADA, 5))
				board.projects.create({ id: "p1", title: "Web", code: true }, person(ADA, 5), "p")
				board.projects.edit("p1", "run_script", null, "bun dev", person(ADA, 5), "p-run")
				board.code.edit("m1", "project", null, "p1", person(ADA, 6), "m-p")
				board.codeScriptRuns.start("m1", "r1", person(ADA, 7), 7, true)
				board.codeScriptRuns.told("m1", "r1", { _tag: "Going", port: 39_400 })
				board.codeScriptRuns.share("m1", "r1", true, person(ADA, 8))
				yield* tend
				assert.notInclude(told, `drop ${MINI.id}`)
				change(board, person(BEN, 9))
				yield* tend
				yield* tend
				assert.lengthOf(
					told.filter((each) => each === `drop ${MINI.id}`),
					1,
				)
			}),
		)
	}

	it.effect("tells a machine of a run an agent starts and stops, each once", () =>
		Effect.gen(function* () {
			const { board, told, tend } = standing()
			const agent = { by: "claude", kind: "agent", for: ADA, door: "mcp", at: 7 } as const
			board.projects.create({ id: "p1", title: "Web", code: true }, person(ADA, 5), "p")
			board.projects.edit("p1", "run_script", null, "bun dev", person(ADA, 5), "p-run")
			board.code.edit("m1", "project", null, "p1", person(ADA, 6), "m-p")
			yield* tend
			assert.deepStrictEqual(told, [])
			board.codeScriptRuns.asked("m1", { do: "start", id: "r1", can: true }, agent, "go")
			yield* tend
			yield* tend
			assert.deepStrictEqual(told, [`poke ${MINI.id}`])
			board.codeScriptRuns.told("m1", "r1", { _tag: "Going", port: 39_400 })
			yield* tend
			board.codeScriptRuns.asked("m1", { do: "stop" }, agent, "halt")
			yield* tend
			yield* tend
			assert.deepStrictEqual(told, [`poke ${MINI.id}`, `poke ${MINI.id}`])
		}),
	)

	it.effect("drops a machine's lines once the app a run started is no longer shared", () =>
		Effect.gen(function* () {
			const { board, told, tend } = standing()
			board.projects.create({ id: "p1", title: "Web", code: true }, person(ADA, 5), "p")
			board.projects.edit("p1", "run_script", null, "bun dev", person(ADA, 5), "p-run")
			board.code.edit("m1", "project", null, "p1", person(ADA, 6), "m-p")
			board.codeScriptRuns.start("m1", "r1", person(ADA, 7), 7, true)
			board.codeScriptRuns.told("m1", "r1", { _tag: "Going", port: 39_400 })
			yield* tend
			board.codeScriptRuns.share("m1", "r1", true, person(ADA, 8))
			yield* tend
			assert.notInclude(told, `drop ${MINI.id}`)
			board.codeScriptRuns.share("m1", "r1", false, person(ADA, 9))
			yield* tend
			yield* tend
			assert.lengthOf(
				told.filter((each) => each === `drop ${MINI.id}`),
				1,
			)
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

	it.effect(
		"archives a session at once while its machine is away, which ends it and puts it away once back",
		() =>
			Effect.gen(function* () {
				const { board, told, answers, tend } = standing()
				const place = {
					_tag: "Worktree",
					path: "/w/m1",
					branch: "kira/m1",
					base: "0123456789abcdef",
				} as const
				board.code.housed("m1", place, person(ADA, 5))
				const here = () => ({
					ending: board.code
						.onMachine(MINI.id)
						.map(({ id, endAskedAt }) => [id, endAskedAt !== null] as const),
					archived: board.code.archivedOn(MINI.id),
				})
				answers.drop = false
				board.code.edit("m1", "archived", false, true, person(ADA, 6), "k3")
				yield* tend
				assert.isTrue(board.code.get("m1")?.archived)
				assert.deepStrictEqual(told, [])
				// back, it reads what is still to be done: its terminal first, then its worktree
				assert.deepStrictEqual(here(), { ending: [["m1", true]], archived: [] })
				board.code.told("m1", "ended", person(ADA, 7), 7)
				assert.deepStrictEqual(here(), { ending: [], archived: ["m1"] })
				board.code.housed("m1", { _tag: "Cleared", branch: "kira/m1", saved: true }, person(ADA, 8))
				assert.deepStrictEqual(here(), { ending: [], archived: [] })
			}),
	)
})
