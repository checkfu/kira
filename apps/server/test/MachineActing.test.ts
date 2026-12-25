import { makeBoard } from "@kira/board/Board"
import { actorOf } from "@kira/board/Bots"
import type { FolderActTold } from "@kira/board/FolderWords"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { makeMachineActing } from "../src/MachineActing.ts"
import type { LandAnswer } from "../src/Relay.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// What a computer is asked for a bot, and what the bot hears of each answer it can give.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const MINI = `machine_${"1".repeat(32)}`

const setUp = (answer: LandAnswer<FolderActTold>) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.projects.create({ id: "p_app", title: "App" }, person(ADA, 1), "p")
	board.machines.connect({ id: MINI, name: "Mini" }, person(ADA, 2))
	board.hosted.make({ id: MAX, name: "Max", emoji: "M", instructions: "" }, person(ADA, 3), null)
	board.hosted.edit(
		MAX,
		{ machineFolder: { machine: MINI, project: "p_app", writes: "each" } },
		person(ADA, 4),
	)
	const asked: Array<string> = []
	const acting = makeMachineActing(
		board,
		{
			folderAct: (machine, { act }) =>
				Effect.sync(() => {
					asked.push(`${machine} ${act._tag}`)
					return answer
				}),
		},
		(work) => work,
		Effect.void,
	)
	// the test's clock stands at 0, so it is asked for then
	const id = board.machineActs.ask(
		"k",
		{ folder: "App", act: { _tag: "Run", command: "ls" } },
		actorOf(ADA, MAX, "mcp", 0),
	)
	return { acting, asked, id }
}

describe("asking a person's computer for what a bot does there", () => {
	it.effect("asks once, and says what came of it", () =>
		Effect.gen(function* () {
			const { acting, asked, id } = setUp({
				_tag: "Answered",
				outcome: { _tag: "Done", said: "a.md" },
			})
			assert.strictEqual(yield* acting.said(id), "a.md")
			assert.strictEqual(yield* acting.said(id), "a.md")
			assert.deepStrictEqual(asked, [`${MINI} Run`])
		}),
	)

	it.effect("says nothing was done where the computer is away, too old, or refused it", () =>
		Effect.gen(function* () {
			const answers = [
				[{ _tag: "Offline" }, "not connected"],
				[{ _tag: "Outdated" }, "too old"],
				[
					{ _tag: "Answered", outcome: { _tag: "Refused", why: "That is not in the folder." } },
					"That is not in the folder.",
				],
			] as const satisfies ReadonlyArray<readonly [LandAnswer<FolderActTold>, string]>
			for (const [answer, words] of answers) {
				const { acting, id } = setUp(answer)
				const said = (yield* acting.said(id)) ?? ""
				assert.include(said, "Not done.")
				assert.include(said, words)
			}
		}),
	)

	it.effect("never asks again where the answer is lost: it may have been done", () =>
		Effect.gen(function* () {
			const { acting, asked, id } = setUp({ _tag: "Unanswered" })
			assert.include((yield* acting.said(id)) ?? "", "may have been done")
			yield* acting.tend
			assert.lengthOf(asked, 1)
		}),
	)
})
