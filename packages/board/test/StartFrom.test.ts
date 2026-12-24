import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { startFrom } from "../src/StartFrom.ts"
import type { SessionBase } from "../src/SessionBase.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Where a new session starts from, as the person picked it, read into what is kept: a branch is kept
// as it is named; a pull request is looked up among the project's own, and what is not known of
// it is not taken for good news.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
	board.projects.edit("p1", "repo", null, "https://github.com/acme/web", ada(2), "p1r")
	board.projects.create({ id: "p2", title: "Bare" }, ada(2), "p2")
	const seen = (
		over: {
			number?: number
			state?: "open" | "merged" | "closed"
			branch?: string
			fork?: boolean
			author?: string
		} = {},
	) =>
		board.pullRequests.seen(
			{
				repo: "acme/web",
				number: over.number ?? 7,
				title: "Make login work",
				url: "https://github.com/acme/web/pull/7",
				state: over.state ?? "open",
				body: "",
				branch: over.branch ?? "fix/login",
				...(over.fork === undefined ? {} : { fork: over.fork }),
				...(over.author === undefined ? {} : { author: over.author }),
				head: "a".repeat(40),
			},
			100,
		)
	return { sql, board, seen }
}

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.isTrue(isRefused(error) && error.tag === tag, `${tag}, got ${String(error)}`)
		return
	}
	assert.fail(`expected ${tag}`)
}

describe("where a new session starts from", () => {
	it("is the project's base branch when the person picks nothing", () => {
		const { sql } = setUp()
		assert.isUndefined(startFrom(sql, "p1", undefined))
		assert.isUndefined(startFrom(sql, null, undefined))
	})

	it("keeps a branch by its name, once it is a name git can be given", () => {
		const { sql } = setUp()
		assert.deepStrictEqual(startFrom(sql, "p1", { kind: "branch", name: "release/2.1" }), {
			kind: "branch",
			name: "release/2.1",
		})
		// a dash first, a space, a quote: refused, before anything reads them
		for (const name of ["--upload-pack=x", "-b", "two words", 'say"hi', "it's", "a..b", "a@{1}"]) {
			refused("BadInput", () => startFrom(sql, "p1", { kind: "branch", name }))
		}
	})

	it("keeps a pull request of the project's own repository, with the branch and the fork the host said", () => {
		const { sql, seen } = setUp()
		seen({ fork: false })
		assert.deepStrictEqual(startFrom(sql, "p1", { kind: "pull", number: 7 }), {
			kind: "pull",
			number: 7,
			branch: "fix/login",
			fork: false,
		})
		seen({ number: 8, branch: "from-a-fork", fork: true })
		assert.deepStrictEqual(startFrom(sql, "p1", { kind: "pull", number: 8 }), {
			kind: "pull",
			number: 8,
			branch: "from-a-fork",
			fork: true,
		} satisfies SessionBase)
	})

	it("takes a pull request nobody has said the fork of for a fork", () => {
		const { sql, seen } = setUp()
		seen()
		assert.deepStrictEqual(startFrom(sql, "p1", { kind: "pull", number: 7 }), {
			kind: "pull",
			number: 7,
			branch: "fix/login",
			fork: true,
		})
	})

	it("refuses a pull request that is not open, not known, not this project's, or whose branch is no name", () => {
		const { sql, seen } = setUp()
		seen({ state: "merged", fork: false })
		refused("BadInput", () => startFrom(sql, "p1", { kind: "pull", number: 7 }))
		refused("NotFound", () => startFrom(sql, "p1", { kind: "pull", number: 99 }))
		seen({ number: 9, fork: false })
		// a project with no repository has no pull requests; another project's are not this one's
		refused("BadInput", () => startFrom(sql, "p2", { kind: "pull", number: 9 }))
		refused("BadInput", () => startFrom(sql, null, { kind: "pull", number: 9 }))
		// a branch the host named with a character no git name has is not kept, so it cannot be started from
		seen({ number: 10, branch: "--evil", fork: false })
		refused("BadInput", () => startFrom(sql, "p1", { kind: "pull", number: 10 }))
	})
})

describe("a project's base branch", () => {
	it("is a branch name or none, set by someone who may edit the project, and undone like any change", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", ada(1))
		made.projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
		assert.isNull(made.projects.get("p1")?.base_branch ?? null)
		made.projects.edit("p1", "base_branch", null, "develop", ada(3), "b1")
		assert.strictEqual(made.projects.get("p1")?.base_branch, "develop")
		for (const name of ["--evil", "two words", 'q"uote', "a..b"]) {
			refused("BadInput", () =>
				made.projects.edit("p1", "base_branch", "develop", name, ada(4), `x${name}`),
			)
		}
		made.projects.edit("p1", "base_branch", "develop", null, ada(5), "b2")
		assert.isNull(made.projects.get("p1")?.base_branch ?? null)
	})
})

describe("the pull requests a project's session can start from", () => {
	it("are the open ones on its repository, newest first, each with who opened it and its checks", () => {
		const { board, seen } = setUp()
		seen({ number: 5, state: "closed", branch: "old" })
		seen({ number: 7, fork: false, author: "bea" })
		seen({ number: 9, branch: "patch-1", fork: true, author: "mallory" })
		// told of by a host that did not say who, or where its head is
		seen({ number: 8, branch: "unsaid" })
		board.pullRequests.checked(
			{
				repo: "acme/web",
				sha: "a".repeat(40),
				name: "test",
				status: "completed",
				conclusion: "failure",
				url: null,
			},
			101,
		)
		const title = "Make login work"
		const pull = (number: number, branch: string, author: string | null, fork: boolean) => ({
			number,
			title,
			author,
			branch,
			fork,
			checks: "failing" as const,
		})
		assert.deepStrictEqual(board.pullRequests.toStartFrom("p1"), [
			pull(9, "patch-1", "mallory", true),
			pull(8, "unsaid", null, true),
			pull(7, "fix/login", "bea", false),
		])
		// told of again without a name, it keeps the one it had
		seen({ number: 7, fork: false })
		assert.strictEqual(board.pullRequests.toStartFrom("p1").at(-1)?.author, "bea")
		assert.deepStrictEqual(board.pullRequests.toStartFrom("p2"), [])
		assert.deepStrictEqual(board.pullRequests.toStartFrom("nosuch"), [])
	})
})
