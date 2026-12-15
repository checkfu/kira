import { makeBoard } from "@kira/board/Board"
import { REVIEW_TOOL } from "@kira/board/CodeReviews"
import { branchOf } from "@kira/board/CodeSessions"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { afterEach, vi } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import {
	CHANGES_MOST,
	NO_WAY_TO_READ,
	numbered,
	patchChange,
	reviewOffer,
	shownChange,
} from "../src/CodeReviewing.ts"
import { startRun } from "../src/CodeRuns.ts"
import { makeCodeStandings } from "../src/CodeStandings.ts"
import { scriptedHost, toldOf } from "./host.ts"

// A review of a session's changes, on the host: what its agent is given, and its findings as comments.

const ADA = "ada@example.com"
const START = 1_800_000_000_000
const APP = "/workspace/app/src/app.ts"
const ENV = "/workspace/app/.env"
const REPO = "https://github.com/acme/app"

const changed = (patch: string, ...paths: ReadonlyArray<string>) => ({
	files: paths.map((path) => ({ path, status: "modified" as const })),
	file_count: paths.length,
	patch,
	patch_truncated: false,
})
const FIRST = changed(
	`--- a${APP}\n+++ b${APP}\n@@ -1,3 +1,4 @@\n one\n-two\n+2\n+extra\n three\n--- a${ENV}\n+++ b${ENV}\n@@ -1 +1 @@\n-KEY=old\n+KEY=new\n`,
	APP,
	ENV,
)

/** A session that changed two files, and a review of it asked for; `ring` looks at what is live. */
const setUp = () => {
	const board = makeBoard(memory())
	const host = scriptedHost()
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.projects.create({ id: "p1", title: "Login" }, person(ADA, 2), "p")
	board.projects.edit("p1", "repo", null, REPO, person(ADA, 2), "p-repo")
	board.projects.edit("p1", "vaults", null, "vault_1", person(ADA, 2), "p-vaults")
	board.code.host(
		{ id: "code_1", title: "Fix it", prompt: "Fix it", project: "p1" },
		person(ADA, START),
		"s1",
	)
	board.code.attach("code_1", "run_1", person(ADA, START), "a1")
	board.code.stood("code_1", "idle", START)
	host.changed("run_1", [FIRST], { [APP]: "one\n2\nextra\nthree\n", [ENV]: "KEY=new\n" })
	const review = board.codeReviews.ask("code_1", "code_r", person(ADA, START), "r1")
	const [clock] = makeCodeStandings(board, host, Effect.void)
	return {
		board,
		host,
		begin: startRun(board, host, review, person(ADA, START)),
		ring: (at: number) => clock?.tend(START + at) ?? Effect.void,
		asked: () => host.asked()[0],
		comments: () => board.codeComments.of("code_1", person(ADA, START)).comments,
		stands: () => board.codeReviews.of("code_1").map((each) => each.stands),
	}
}

describe("a review of a hosted session's changes", () => {
	it.effect(
		"starts an agent that only reads, with the changes numbered and no secret in them",
		() =>
			Effect.gen(function* () {
				const { asked, begin, stands } = setUp()
				yield* begin
				const start = asked()
				const text = toldOf(start)
				assert.include(text, `## ${APP} (changed)`)
				assert.include(text, "    1   one\n      - two\n    2 + 2\n    3 + extra\n    4   three")
				assert.include(text, `- ${ENV} (its name says it holds a secret)`)
				assert.notInclude(text, "KEY=")
				// nothing the project gives its sessions to work with, and no branch to work on
				assert.deepStrictEqual(
					[start?.review, start?.branch, start?.repo, start?.vaults, start?.environment],
					[true, undefined, REPO, undefined, undefined],
				)
				assert.notInclude(text, "Do your work on a branch")
				assert.deepStrictEqual(stands(), [{ _tag: "Working" }])
			}),
	)

	it.effect(
		"gives a review of a fork's code nothing of the project, as its session had nothing",
		() =>
			Effect.gen(function* () {
				const { board, host } = setUp()
				const fork = {
					repo: "acme/app",
					number: 9,
					title: "Theirs",
					url: `${REPO}/pull/9`,
					body: "",
				}
				board.pullRequests.seen({ ...fork, branch: "patch-1", state: "open", fork: true }, START)
				board.code.host(
					{
						id: "code_f",
						title: "Look",
						prompt: "Look",
						project: "p1",
						base: { kind: "pull", number: 9 },
					},
					person(ADA, START),
					"sf",
				)
				board.code.attach("code_f", "run_f", person(ADA, START), "af")
				board.code.stood("code_f", "idle", START)
				host.changed("run_f", [FIRST], { [APP]: "one\n2\nextra\nthree\n" })
				const review = board.codeReviews.ask("code_f", "code_rf", person(ADA, START), "rf")
				yield* startRun(board, host, review, person(ADA, START))
				const start = host.asked().find((each) => each.bare === true)
				assert.isDefined(start)
				assert.deepStrictEqual(
					[start?.review, start?.project, start?.vaults],
					[true, undefined, undefined],
				)
			}),
	)

	it.effect("leaves each finding as a comment on its line, once, and tells the agent", () =>
		Effect.gen(function* () {
			const { begin, comments, host, ring, stands } = setUp()
			yield* begin
			host.toolCalled("run_code_r", "sevt_1", REVIEW_TOOL, {
				findings: [
					{ path: APP, line: 3, comment: "Never used" },
					// by the end of its path, and a line the changes do not show
					{ path: "src/app.ts", line: 40, comment: "No newline" },
					{ path: "src/other.ts", line: 1, comment: "Not a file it changed" },
					{ path: ENV, line: 1, comment: "A secret" },
				],
			})
			yield* ring(60_000)
			yield* ring(120_000)
			assert.deepStrictEqual(
				comments().map(({ path, on, from, quoted, text, review }) => [
					path,
					on === "lines" ? from : on,
					quoted,
					text,
					review,
				]),
				[
					[APP, 3, "extra", "Never used", "code_r"],
					// kept on the file, with the line it named: never moved to one near it
					[APP, "file", "", "Line 40: No newline", "code_r"],
					["src/other.ts", "file", "", "Line 1: Not a file it changed", "code_r"],
				],
			)
			assert.strictEqual(host.answers.length, 1)
			// nothing went to the agent whose work it is: a person sends a finding on
			assert.deepStrictEqual(host.heard, [])
			assert.include(host.answers[0]?.text ?? "", "Kept 3 of 4")
			assert.deepStrictEqual(stands(), [{ _tag: "Found", count: 3 }])
		}),
	)

	it.effect(
		"places a finding in the text its reviewer read, though the session went on since",
		() =>
			Effect.gen(function* () {
				const { begin, comments, host, ring } = setUp()
				yield* begin
				const second = changed(
					`--- a${APP}\n+++ b${APP}\n@@ -1,4 +1,5 @@\n+zero\n one\n 2\n extra\n three\n`,
					APP,
				)
				host.changed("run_1", [FIRST, second], { [APP]: "zero\none\n2\nextra\nthree\n" })
				host.toolCalled("run_code_r", "sevt_1", REVIEW_TOOL, {
					findings: [{ path: APP, line: 3, comment: "Never used" }],
				})
				yield* ring(60_000)
				assert.deepStrictEqual(
					comments().map(({ from, quoted }) => [from, quoted]),
					[[3, "extra"]],
				)
			}),
	)

	it.effect("leaves out a file that does not fit whole, and names it on the page too", () =>
		Effect.gen(function* () {
			const { asked, begin, board, host } = setUp()
			const BIG = "/workspace/app/src/big.ts"
			const text = `${"x".repeat(100)}\n`.repeat(CHANGES_MOST / 100)
			const added = text
				.trimEnd()
				.split("\n")
				.map((line) => `+${line}`)
			const big = changed(
				`--- /dev/null\n+++ b${BIG}\n@@ -0,0 +1,${added.length} @@\n${added.join("\n")}\n`,
				BIG,
			)
			host.changed("run_1", [FIRST, big], {
				[APP]: "one\n2\nextra\nthree\n",
				[ENV]: "KEY=new\n",
				[BIG]: text,
			})
			yield* begin
			const told = toldOf(asked())
			assert.include(told, `- ${BIG} (past what one review reads)`)
			assert.notInclude(told, "xxxx")
			assert.deepStrictEqual(
				board.codeReviews
					.of("code_1")[0]
					?.unseen.files.toSorted((a, b) => (a.why < b.why ? -1 : 1)),
				[
					{ path: BIG, why: "no_room" },
					{ path: ENV, why: "secret" },
				],
			)
		}),
	)

	it.effect("asks again for an answer that is no list of findings, and keeps nothing of it", () =>
		Effect.gen(function* () {
			const { begin, comments, host, ring, stands } = setUp()
			yield* begin
			host.toolCalled("run_code_r", "sevt_1", REVIEW_TOOL, { notes: "Looks fine" })
			yield* ring(60_000)
			assert.include(host.answers[0]?.text ?? "", "isn't a list of findings")
			assert.deepStrictEqual(comments(), [])
			assert.deepStrictEqual(stands(), [{ _tag: "Working" }])
		}),
	)
})

const BASE = "a".repeat(40)
const HEAD = "b".repeat(40)

/** A code host with pull request 7 between BASE and HEAD, of these files. */
const codeHost = (status = 200) => {
	const read: Array<string> = []
	vi.stubGlobal("fetch", (input: Request | string | URL) => {
		const { pathname } = new URL(typeof input === "object" && "url" in input ? input.url : input)
		read.push(pathname)
		return Promise.resolve(
			Response.json(
				pathname === "/repos/acme/app/pulls/7"
					? { base: { sha: BASE }, head: { sha: HEAD }, changed_files: 4 }
					: {
							files: [
								{
									filename: "src/app.ts",
									status: "modified",
									patch: "@@ -10,3 +10,4 @@ fn\n one\n-two\n+2\n+extra\n three",
								},
								{ filename: "logo.png", status: "added" },
								{ filename: ".env", status: "modified", patch: "@@ -1 +1 @@\n-KEY=old\n+KEY=new" },
							],
						},
				{ status },
			),
		)
	})
	return read
}

describe("where the agent service can't show what a session changed", () => {
	afterEach(() => {
		vi.unstubAllGlobals()
	})
	const withPull = (made: ReturnType<typeof setUp>) =>
		made.board.pullRequests.seen(
			{
				repo: "acme/app",
				number: 7,
				title: "Fix it",
				url: `${REPO}/pull/7`,
				branch: branchOf("code_1"),
				state: "open",
				body: "",
			},
			START,
		)

	it.effect("offers no review without a pull request, and says why", () =>
		Effect.gen(function* () {
			const { begin, board, host } = setUp()
			assert.deepStrictEqual(yield* reviewOffer(board, host, "code_1", "run_1"), {
				_tag: "Offered",
			})
			host.isOld()
			assert.deepStrictEqual(yield* reviewOffer(board, host, "code_1", "run_1"), {
				_tag: "Unreadable",
				why: NO_WAY_TO_READ,
			})
			// one asked for all the same does not start, for that reason
			yield* begin
			assert.deepStrictEqual(board.codeReviews.of("code_1")[0]?.stands, { _tag: "NotStarted" })
		}),
	)

	it.effect("reads them from the pull request, and places what is found in those commits", () =>
		Effect.gen(function* () {
			const read = codeHost()
			const made = setUp()
			const { asked, begin, board, comments, host, ring } = made
			host.isOld()
			withPull(made)
			assert.deepStrictEqual(yield* reviewOffer(board, host, "code_1", "run_1"), {
				_tag: "Offered",
			})
			yield* begin
			assert.strictEqual(asked()?.branch, branchOf("code_1"))
			const text = toldOf(asked())
			assert.include(text, "   10   one\n      - two\n   11 + 2\n   12 + extra\n   13   three")
			assert.notInclude(text, "KEY=")
			assert.deepStrictEqual(board.codeReviews.of("code_1")[0]?.unseen, {
				files: [
					{ path: "logo.png", why: "unread" },
					{ path: ".env", why: "secret" },
				],
				more: 1,
			})
			host.toolCalled("run_code_r", "sevt_1", REVIEW_TOOL, {
				findings: [
					{ path: "src/app.ts", line: 12, comment: "Never used" },
					{ path: "src/app.ts", line: 2, comment: "Not shown" },
				],
			})
			yield* ring(60_000)
			assert.deepStrictEqual(
				comments().map(({ on, from, quoted }) => [on === "lines" ? from : on, quoted]),
				[
					[12, "extra"],
					["file", ""],
				],
			)
			// the same two commits both times, whatever was pushed since
			const compared = `/repos/acme/app/compare/${BASE}...${HEAD}`
			assert.deepStrictEqual(read, ["/repos/acme/app/pulls/7", compared, compared])
		}),
	)
})

describe("a change as a reviewer reads it", () => {
	it("numbers the lines that are there, and skips what is far from any change", () => {
		const lines = Array.from({ length: 30 }, (_, at) => `line ${at + 1}`)
		const after = lines.with(14, "new").join("\n")
		const read = numbered("changed", shownChange(lines.join("\n"), after)).split("\n")
		assert.deepStrictEqual([read[0], read.at(-1)], ["    9   line 9", "      …"])
		assert.include(read, "      - line 15")
		assert.include(read, "   15 + new")
		// a removed file's lines are its old ones: they are what there is to name
		assert.strictEqual(numbered("removed", shownChange("a\nb\n", "")), "    1 - a\n    2 - b")
	})

	it("reads the code host's part of a diff the same way, with a gap between its parts", () => {
		const patch =
			"@@ -1,2 +1,2 @@\n-a\n+b\n c\n@@ -9 +9 @@ fn\n-x\n+y\n\\ No newline at end of file"
		assert.strictEqual(
			numbered("changed", patchChange(patch)),
			"      - a\n    1 + b\n    2   c\n      …\n      - x\n    9 + y",
		)
	})
})
