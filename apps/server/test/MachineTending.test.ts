import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import type { Actor } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Logger from "effect/Logger"
import type { HeldLine } from "../src/LineHolder.ts"
import { makeMachineTending } from "../src/MachineTending.ts"
import type { Leave } from "../src/OnItsLine.ts"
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
	/** The lines open on the machine, and what the gate says now of whoever has one to a session. */
	const lines: { open: ReadonlyArray<HeldLine> } = { open: [] }
	const leaves = new Map<string, Leave>()
	const mayHave = (session: string): Leave => leaves.get(session) ?? { ok: true, machine: MINI.id }
	const heard = (words: string, work: () => void = () => {}) =>
		Effect.suspend(() =>
			answers.drop
				? Effect.sync(() => {
						told.push(words)
						work()
					})
				: Effect.fail("the machine's object did not answer"),
		)
	/** The workspace's object starts: all it has is the board. */
	const starts = makeMachineTending(
		{
			getByName: (id) => ({
				drop: () => heard(`drop ${id}`, () => void (lines.open = [])),
				poke: () => Effect.sync(() => void told.push(`poke ${id}`)),
				holding: () => Effect.sync(() => lines.open),
				end: (over) =>
					heard(
						`end ${over.map(({ of, id: line }) => `${of} ${line}`).join(", ")}`,
						() => void (lines.open = lines.open.filter((line) => !over.includes(line))),
					),
			}),
		},
		{ shellReach: mayHave, looks: ({ session }) => mayHave(session) },
	).pipe(Effect.provideService(Board, board))
	return { board, told, answers, lines, leaves, starts, tend: Effect.runSync(starts).tend }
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

	const REFUSED: Leave = { ok: false, status: 403, error: "Not yours" }
	const heldBy = (of: HeldLine["of"], id: number, session: string): HeldLine => ({
		of,
		id,
		holder:
			of === "page"
				? { _tag: "Owner", session, person: ADA }
				: {
						_tag: "Looker",
						grant: {
							use: "stay",
							session,
							run: "r1",
							person: "ben@example.com",
							port: 39_400,
							picked: false,
							until: 1,
						},
					},
	})

	it.effect("keeps its clock due while a drop is owed, and is still owed it after a restart", () =>
		Effect.gen(function* () {
			const { board, told, answers, lines, leaves, starts } = standing()
			const before = yield* starts
			yield* before.clock.tend(0)
			assert.isNull(yield* before.clock.nextDue(1))
			lines.open = [heldBy("page", 1, "m1"), heldBy("channel", 1, "m2")]
			answers.drop = false
			board.code.edit("m1", "archived", false, true, person(ADA, 5), "k3")
			leaves.set("m1", REFUSED)
			yield* before.tend
			// due at once, and once it could do nothing the scheduler rings a minute later
			assert.strictEqual(yield* before.clock.nextDue(2), 2)
			assert.strictEqual((yield* Effect.flip(before.clock.tend(2)))._tag, "NothingDone")
			// the alarm that was set rings in an object that remembers none of it
			const after = yield* starts
			answers.drop = true
			assert.strictEqual(yield* after.clock.nextDue(3), 3)
			yield* after.clock.tend(3)
			assert.deepStrictEqual(told, ["end page 1"])
			assert.isNull(yield* after.clock.nextDue(4))
		}),
	)

	it.effect("ends only the lines that would not be opened now, once it has started", () =>
		Effect.gen(function* () {
			const { told, lines, leaves, starts } = standing()
			leaves.set("lost", REFUSED)
			leaves.set("broken", { ok: false, status: 500, error: "kira couldn't do that." })
			leaves.set("moved", { ok: true, machine: "another" })
			lines.open = [
				heldBy("page", 1, "m1"),
				heldBy("page", 2, "lost"),
				heldBy("channel", 2, "m1"),
				heldBy("channel", 3, "lost"),
				heldBy("channel", 4, "moved"),
				heldBy("channel", 5, "broken"),
				{ of: "channel", id: 6, holder: null },
			]
			const { clock } = yield* starts
			// the board broke on one of them: that is no answer, so it is asked again
			assert.strictEqual((yield* Effect.flip(clock.tend(0)))._tag, "NothingDone")
			assert.deepStrictEqual(told, ["end page 2, channel 3, channel 4, channel 6"])
			leaves.delete("broken")
			yield* clock.tend(1)
			assert.lengthOf(told, 1)
			assert.deepStrictEqual(
				lines.open.map(({ id }) => id),
				[1, 2, 5],
			)
			assert.isNull(yield* clock.nextDue(2))
		}),
	)

	it.effect("drops a machine revoked lately once more, whatever it was told before", () =>
		Effect.gen(function* () {
			const { board, told, starts } = standing()
			board.machines.revoke(MINI.id, person(ADA, 5))
			const { clock } = yield* starts
			yield* clock.tend(6)
			assert.deepStrictEqual(told, [`drop ${MINI.id}`])
			assert.isNull(yield* clock.nextDue(7))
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
