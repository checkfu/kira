import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { moreReposRefused, reposOf } from "../src/ProjectRepos.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A project may have repositories beside its first: how they are kept and read, and which of them a
// session is given.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)
const at = (name: string) => `https://github.com/acme/${name}`

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.projects.create({ id: "p1", title: "Shop", repo: at("web"), code: true }, ada(2), "p1")
	return board
}
const isRefusedOf = (work: () => void) => {
	try {
		work()
		return false
	} catch (error) {
		return isRefused(error) && error.tag === "BadInput"
	}
}

describe("a project's repositories", () => {
	it("are its one, as they always were, until others are named, each with its branch", () => {
		const board = setUp()
		const read = () => reposOf(board.projects.get("p1") ?? { repo: null })
		assert.deepStrictEqual(read(), [{ repo: at("web"), name: "web", base: null }])
		const more = `${at("api")} next\n\n${at("docs")}`
		board.projects.edit("p1", "base_branch", null, "develop", ada(3), "b")
		board.projects.edit("p1", "more_repos", null, more, ada(3), "m")
		assert.deepStrictEqual(read(), [
			{ repo: at("web"), name: "web", base: "develop" },
			{ repo: at("api"), name: "api", base: "next" },
			{ repo: at("docs"), name: "docs", base: null },
		])
		// one of them made the first is not there twice
		board.projects.edit("p1", "repo", at("web"), at("api"), ada(4), "r")
		assert.deepStrictEqual(
			read().map(({ name }) => name),
			["api", "docs"],
		)
		assert.deepStrictEqual(reposOf({ repo: null, more_repos: more }), [])
	})

	it("have folders no two of them share, whatever their capitals", () => {
		assert.deepStrictEqual(
			reposOf({
				repo: at("web"),
				more_repos: "https://github.com/other/Web\nhttps://github.com/third/web",
			}).map(({ name }) => name),
			["web", "other-Web", "third-web"],
		)
	})

	it("are refused in words: what is no address, no branch, there twice, or one too many", () => {
		const board = setUp()
		const eight = Array.from({ length: 8 }, (_, one) => at(`r${one}`)).join("\n")
		assert.isNull(moreReposRefused(eight.split("\n").slice(1).join("\n")))
		for (const text of [
			"acme/api",
			`${at("api")} --evil`,
			`${at("api")} next more`,
			`${at("api")}\nhttps://github.com/Acme/API`,
			eight,
		]) {
			assert.isNotNull(moreReposRefused(text), text)
			// SEEN: a project's own repository was saved as another one, and then shown as none
			assert.isNotNull(moreReposRefused(at("Shop"), at("shop")))
			assert.isTrue(
				isRefusedOf(() => board.projects.edit("p1", "more_repos", null, text, ada(3), text)),
				text,
			)
		}
	})

	it("each move the project's pull requests, and link one to the session whose branch it is of", () => {
		const board = setUp()
		board.projects.edit("p1", "more_repos", null, at("api"), ada(3), "m")
		board.code.host({ id: "s1", title: "Go", prompt: "Go", project: "p1" }, ada(4), "s1")
		board.pullRequests.seen(
			{
				repo: "acme/api",
				number: 3,
				title: "The other half",
				url: `${at("api")}/pull/3`,
				state: "open",
				body: "",
				branch: "kira/s1",
				head: "a".repeat(40),
			},
			100,
		)
		assert.deepStrictEqual(
			board.pullRequests.ofSession("s1").map(({ repo, number }) => [repo, number]),
			[["acme/api", 3]],
		)
	})
})

describe("a cloud session of a project with several repositories", () => {
	const start = (
		board: ReturnType<typeof setUp>,
		id: string,
		withoutRepos?: ReadonlyArray<string>,
	) =>
		board.code
			.host(
				{
					id,
					title: "Go",
					prompt: "Go",
					project: "p1",
					...(withoutRepos === undefined ? {} : { withoutRepos }),
				},
				ada(5),
				id,
			)
			.repos?.map(({ repo }) => repo)

	it("is given each unless one is left out, as they were when it was started", () => {
		const board = setUp()
		assert.isUndefined(start(board, "s0"))
		const more = `${at("api")} next\n${at("docs")}`
		board.projects.edit("p1", "more_repos", null, more, ada(3), "m")
		assert.deepStrictEqual(start(board, "s1"), [at("web"), at("api"), at("docs")])
		assert.deepStrictEqual(start(board, "s2", [at("api")]), [at("web"), at("docs")])
		// its first is always its own: with every other left out it is a session of one, as before
		assert.isUndefined(start(board, "s3", [at("api"), at("docs")]))
		board.projects.edit("p1", "more_repos", more, null, ada(6), "m2")
		assert.deepStrictEqual(board.code.get("s1")?.repos, [
			{ repo: at("web"), name: "web", base: null },
			{ repo: at("api"), name: "api", base: "next" },
			{ repo: at("docs"), name: "docs", base: null },
		])
		assert.strictEqual(board.code.get("s0")?.repos, undefined)
	})

	it("is refused where what is left out is not one of the others", () => {
		const board = setUp()
		board.projects.edit("p1", "more_repos", null, at("api"), ada(3), "m")
		assert.isTrue(isRefusedOf(() => start(board, "s1", [at("web")])))
		assert.isTrue(isRefusedOf(() => start(board, "s2", [at("else")])))
	})

	it("has the first alone where it starts on someone else's code", () => {
		const board = setUp()
		board.projects.edit("p1", "more_repos", null, at("api"), ada(3), "m")
		board.pullRequests.seen(
			{
				repo: "acme/web",
				number: 7,
				title: "Theirs",
				url: `${at("web")}/pull/7`,
				state: "open",
				body: "",
				branch: "theirs",
				fork: true,
				head: "a".repeat(40),
			},
			100,
		)
		const session = board.code.host(
			{ id: "s1", title: "Go", prompt: "Go", project: "p1", base: { kind: "pull", number: 7 } },
			ada(5),
			"s1",
		)
		assert.isUndefined(session.repos)
	})
})
