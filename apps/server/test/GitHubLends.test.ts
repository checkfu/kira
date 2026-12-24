import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeGitHubLends, withLentTokens } from "../src/GitHubLends.ts"

// A project's hosted sessions read their repository with a token that ends within the hour: it is
// replaced before a start, and while a session is going, and never for a project that has none lent.

const ADA = "ada@example.com"
const REPO = "https://github.com/acme/web"
const HOUR = 3_600_000
const MINUTE = 60_000

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const id of ["p1", "p2"]) {
		board.projects.create({ id, title: id }, person(ADA, 2), id)
		board.projects.edit(id, "repo", null, REPO, person(ADA, 2), `${id}r`)
	}
	board.github.lend({ project: "p1", repo: REPO, vault: "v1", credential: "c1", until: HOUR })
	const done: Array<string> = []
	const there = { app: true, credential: true }
	let made = 0
	const lends = makeGitHubLends(
		board,
		{
			tokenFor: (repo, rights) =>
				Effect.map(
					Effect.clockWith((clock) => clock.currentTimeMillis),
					(now) => {
						done.push(`ask ${repo} ${JSON.stringify(rights)}`)
						made += 1
						return there.app
							? { token: Redacted.make(`ghs_${made}`), until: now + HOUR }
							: undefined
					},
				),
		},
		{
			replaceSecret: ({ vault, credential }, value) =>
				Effect.sync(() => {
					done.push(`replace ${vault} ${credential} ${Redacted.value(value)}`)
					return there.credential
				}),
		},
	)
	const going = () => {
		const ada = person(ADA, 3)
		board.code.host(
			{ id: "s1", title: "s1", prompt: "Go", project: "p1", model: "claude-opus-5" },
			ada,
			"s1",
		)
		board.code.attach("s1", "run_1", ada, "s1a")
	}
	return { board, done, there, lends, going }
}

describe("a repository token the workspace's GitHub app lends a project", () => {
	it.effect("is replaced before a start when little of it is left, and not before", () =>
		Effect.gen(function* () {
			const { board, done, lends } = setUp()
			const host = withLentTokens(
				{ start: ({ project }) => Effect.sync(() => `run of ${done.push(`start ${project}`)}`) },
				lends.freshen,
			)
			const start = (project: string) =>
				host.start({ kiraId: "s1", title: "s1", project, model: "m", text: "Go", attempt: "a" })
			yield* start("p1")
			assert.deepStrictEqual(done, ["start p1"])
			yield* TestClock.adjust("45 minutes")
			yield* start("p1")
			yield* start("p2")
			assert.deepStrictEqual(done.slice(1), [
				'ask acme/web {"contents":"write"}',
				"replace v1 c1 ghs_1",
				"start p1",
				"start p2",
			])
			assert.strictEqual(board.github.lent("p1")?.until, 45 * MINUTE + HOUR)
		}),
	)

	it.effect("is kept fresh while a session is going, and left alone once none is", () =>
		Effect.gen(function* () {
			const { lends, going, done } = setUp()
			assert.isNull(yield* lends.clock.nextDue(0))
			going()
			assert.strictEqual(yield* lends.clock.nextDue(0), HOUR / 2)
			yield* TestClock.adjust("30 minutes")
			yield* lends.clock.tend(HOUR / 2)
			assert.lengthOf(done, 2)
			assert.strictEqual(yield* lends.clock.nextDue(HOUR / 2), HOUR)
		}),
	)

	it.effect("is given up once the app is off the repository, or the project is on another", () =>
		Effect.gen(function* () {
			for (const lost of ["app", "credential"] as const) {
				const { board, there, lends } = setUp()
				there[lost] = false
				yield* TestClock.adjust("45 minutes")
				yield* lends.freshen("p1")
				assert.isUndefined(board.github.lent("p1"))
			}
			const { board, lends, done } = setUp()
			const elsewhere = "https://github.com/acme/other"
			board.projects.edit("p1", "repo", REPO, elsewhere, person(ADA, 9), "moved")
			yield* lends.freshen("p1")
			assert.isEmpty(done)
			assert.isUndefined(board.github.lent("p1"))
		}),
	)
})
