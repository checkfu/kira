import { makeBoard } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { DatabaseSync } from "node:sqlite"
import { CheckfuError } from "../src/Checkfu.ts"
import { attemptOf, BRIEF_END, briefOf, startRun } from "../src/CodeRuns.ts"

const ADA = "ada@example.com"
const ada = person(ADA, 1)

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

/** A Checkfu that answers each start with the next of `answers`, and keeps what it was asked. */
const checkfuAnswering = (answers: ReadonlyArray<string | number>) => {
	const asked: Array<{
		readonly attempt: string
		readonly text: string
		readonly repo?: string | undefined
	}> = []
	const start = (options: {
		readonly attempt: string
		readonly text: string
		readonly repo?: string | undefined
	}) => {
		const answer = answers[asked.length]
		asked.push({ attempt: options.attempt, text: options.text, repo: options.repo })
		return typeof answer === "string"
			? Effect.succeed(answer)
			: Effect.fail(new CheckfuError({ status: answer ?? 500, message: "no" }))
	}
	return { asked, checkfu: { start, models: () => Effect.succeed(["first"]) } }
}

const started = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada)
	board.projects.create({ id: "p", title: "Launch", description: "Ship it." }, ada, "k1")
	board.issues.file({ id: "t", title: "Write the page", project: "p" }, ada, "k2")
	const session = board.code.host(
		{ id: "s1", title: "Go", prompt: "Build it", project: "p", model: "m" },
		ada,
		"k3",
	)
	return { board, session }
}

describe("starting a run", () => {
	it.effect(
		"runs a session that names no model on the host's first, and fails in words when it lists none",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", ada)
				const models: Array<string> = []
				const host = (listed: ReadonlyArray<string>) => ({
					models: () => Effect.succeed([...listed]),
					start: (options: { readonly model: string }) => {
						models.push(options.model)
						return Effect.succeed("cf_1")
					},
				})
				const bare = board.code.host({ id: "s1", title: "Go", prompt: "Build it" }, ada, "k1")
				yield* startRun(board, host([]), bare, ada)
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "refused" })
				yield* startRun(board, host(["first", "second"]), board.code.retry("s1", ada, "r1"), ada)
				assert.deepStrictEqual(models, ["first"])
				assert.deepStrictEqual(board.code.get("s1")?.life, {
					_tag: "Hosted",
					run: "cf_1",
					ended: false,
				})
			}),
	)

	it.effect("tells the agent about its project, and attaches the run Checkfu made", () =>
		Effect.gen(function* () {
			const { board, session } = started()
			const { asked, checkfu } = checkfuAnswering(["cf_1"])
			yield* startRun(board, checkfu, session, ada)
			assert.deepStrictEqual(board.code.get("s1")?.life, {
				_tag: "Hosted",
				run: "cf_1",
				ended: false,
			})
			assert.strictEqual(asked[0]?.attempt, "s1")
			assert.include(asked[0]?.text ?? "", "Ship it.")
			assert.include(asked[0]?.text ?? "", "KIR-1 Write the page (backlog)")
			assert.isTrue(asked[0]?.text.endsWith(`${BRIEF_END}Build it`))
		}),
	)

	it.effect(
		"mounts its project's repository, and tells the agent where it is and which branch is its own",
		() =>
			Effect.gen(function* () {
				const { board, session } = started()
				const first = checkfuAnswering(["cf_1"])
				// a project with no repository: an empty workspace, and no word of one
				assert.notInclude(briefOf(board, "p", "s1"), "repository")
				board.projects.edit("p", "repo", null, "https://github.com/acme/api", ada, "k4")
				yield* startRun(board, first.checkfu, session, ada)
				assert.strictEqual(first.asked[0]?.repo, "https://github.com/acme/api")
				const text = first.asked[0]?.text ?? ""
				assert.include(text, "acme/api, is cloned at /workspace/api.")
				assert.include(text, "a branch named kira/s1")
				assert.include(text, "Never push to the repository's default branch")
				// a session with no project has none
				const bare = board.code.host({ id: "s2", title: "Go", prompt: "Hi" }, ada, "k5")
				const second = checkfuAnswering(["cf_2"])
				yield* startRun(board, second.checkfu, bare, ada)
				assert.strictEqual(second.asked[0]?.repo, undefined)
			}),
	)

	it.effect(
		"tries the same run again after Checkfu was unreachable, a new one after it said no",
		() =>
			Effect.gen(function* () {
				const { board, session } = started()
				const { asked, checkfu } = checkfuAnswering([503, 400, 400, "cf_9"])
				yield* startRun(board, checkfu, session, ada)
				assert.deepStrictEqual(board.code.get("s1")?.life, {
					_tag: "NotStarted",
					why: "unreachable",
				})
				yield* startRun(board, checkfu, session, ada)
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "refused" })
				yield* startRun(board, checkfu, session, ada)
				yield* startRun(board, checkfu, session, ada)
				assert.deepStrictEqual(
					asked.map((each) => each.attempt),
					["s1", "s1", "s1:1", "s1:2"],
				)
				assert.deepStrictEqual(board.code.get("s1")?.life, {
					_tag: "Hosted",
					run: "cf_9",
					ended: false,
				})
				assert.strictEqual(attemptOf(board, "s1"), "s1:2")
			}),
	)
})
