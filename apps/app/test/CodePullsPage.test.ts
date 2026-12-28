import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { CodePullsPage } from "../src/CodePullsPage.ts"
import { GitHubConnectionOf } from "../src/GitHubConnection.ts"
import type { PullsShown } from "../src/routes.ts"
import { BEA, world } from "./world.ts"

// Every open pull request on one page, on a real board in memory.

const HEAD = "a".repeat(40)
const bea = person(BEA, 2)

/** Two projects on two repositories: Bea's session's pull request, one that fails its checks, and one of ada's. */
const seeded = (board: Board) => {
	for (const [id, title] of [
		["p1", "Web"],
		["p2", "Api"],
	] as const) {
		board.projects.create({ id, title, code: true }, bea, `make-${id}`)
		board.projects.edit(
			id,
			"repo",
			null,
			`https://github.com/acme/${title.toLowerCase()}`,
			bea,
			`repo-${id}`,
		)
	}
	board.issues.file({ id: "i1", title: "Login breaks", project: "p1" }, bea, "i1")
	board.code.host({ id: "s1", title: "Fix login", project: "p1", prompt: "Go" }, bea, "s1")
	const pull = (
		repo: string,
		number: number,
		title: string,
		over: { readonly branch?: string; readonly body?: string; readonly author?: string } = {},
	) =>
		board.pullRequests.seen(
			{
				repo: `acme/${repo}`,
				number,
				title,
				url: `https://github.com/acme/${repo}/pull/${number}`,
				state: "open",
				body: "",
				branch: "feature",
				head: HEAD,
				...over,
			},
			number,
		)
	pull("web", 7, "Make login work", { branch: "kira/s1", body: "Fixes KIR-1" })
	pull("api", 8, "Limit the rate", { author: "ada-gh" })
	pull("api", 9, "Write the docs", { author: "Bea-GH" })
	board.pullRequests.checked(
		{
			repo: "acme/api",
			sha: HEAD,
			name: "test",
			status: "completed",
			conclusion: "failure",
			url: null,
		},
		20,
	)
}

/** Who the reader is on GitHub: nobody until they signed in there. */
const github = (you: string | null) =>
	GitHubConnectionOf.toLayer(
		Effect.succeed(() =>
			Effect.succeed({
				app: {
					name: "kira",
					page: "https://github.com/apps/kira",
					install: "https://github.com/apps/kira/installations/new",
					madeBy: BEA,
					madeAt: 1,
					lost: false,
					repos: [],
				},
				cannot: null,
				you,
				byHand: false,
			}),
		),
	)

const opened = (show: PullsShown, you: string | null = null, seed = seeded) => {
	const { layer } = world(seed)
	return <A, E>(
		steps: (page: Effect.Success<ReturnType<typeof make>>) => Effect.Effect<A, E, never>,
	) =>
		Effect.gen(function* () {
			yield* steps(yield* make(show))
		}).pipe(Effect.scoped, Effect.provide([layer, github(you)]), Effect.runPromise)
}
const make = (show: PullsShown) => HtmlPlay.make(CodePullsPage, { show })
const link = (name: string | RegExp) => HtmlLocator.role("link", { name })

describe("The page of all pull requests", () => {
	it("lists the open ones of two projects with their checks, their session and what they fix", () =>
		opened("open")((page) =>
			Effect.gen(function* () {
				yield* page.expect(link("Make login work")).toHaveAttribute("href", "/code/pull/acme/web/7")
				yield* page.expect(link("Limit the rate")).toExist()
				yield* page.expect(Locator.text("acme/web#7")).toExist()
				yield* page.expect(Locator.text("by ada-gh")).toExist()
				yield* page.expect(link("Session: Fix login")).toHaveAttribute("href", "/code/s1")
				yield* page.expect(link("Fixes KIR-1")).toExist()
				yield* page.expect(Locator.text("Checks failing")).toHaveCount(2)
				yield* page
					.expect(link("Work on this, #8"))
					.toHaveAttribute("href", "/code/project/p2?pull=8")
			}),
		))

	it("reaches failures beyond the newest hundred without claiming there are none", () =>
		opened("failing", null, (board) => {
			seeded(board)
			for (let number = 100; number < 200; number++) {
				board.pullRequests.seen(
					{
						repo: "acme/web",
						number,
						title: "Newer",
						url: `https://github.com/acme/web/pull/${number}`,
						state: "open",
						body: "",
						branch: "feature",
					},
					number,
				)
			}
		})((page) =>
			Effect.gen(function* () {
				const older = HtmlLocator.role("button", { name: "Older pull requests" })
				const newer = HtmlLocator.role("button", { name: "Newer pull requests" })
				yield* page.expect(Locator.text("No open pull request has failing checks")).toBeAbsent()
				yield* page.click(older)
				yield* page.expect(link("Limit the rate")).toExist()
				yield* page.expect(older).toBeAbsent()
				yield* page.click(newer)
				yield* page.expect(link("Limit the rate")).toBeAbsent()
				yield* page.expect(older).toExist()
			}),
		))

	it("narrows to the ones whose checks fail", () =>
		opened("failing")((page) =>
			Effect.gen(function* () {
				yield* page.expect(link("Limit the rate")).toExist()
				yield* page.expect(link("Make login work")).toBeAbsent()
			}),
		))

	it("narrows to the ones no member reviewed", () =>
		opened("review", null, (board) => {
			seeded(board)
			board.pullComments.heard(
				{
					repo: "acme/web",
					number: 7,
					id: "review:1",
					author: "grace",
					writer: "member",
					verdict: "changes_requested",
					body: "Not yet",
					path: null,
					line: null,
					url: null,
					did: "written",
				},
				30,
			)
		})((page) =>
			Effect.gen(function* () {
				yield* page.expect(link("Limit the rate")).toExist()
				yield* page.expect(link("Make login work")).toBeAbsent()
			}),
		))

	it("takes for the reader's own those of their sessions, and says how to see the rest", () =>
		opened("mine")((page) =>
			Effect.gen(function* () {
				yield* page.expect(link("Make login work")).toExist()
				yield* page.expect(link("Write the docs")).toBeAbsent()
				yield* page.expect(link("sign in to GitHub")).toExist()
			}),
		))

	it("and those they opened on GitHub under the name they signed in with", () =>
		opened(
			"mine",
			"bea-gh",
		)((page) =>
			Effect.gen(function* () {
				yield* page.expect(link("Make login work")).toExist()
				yield* page.expect(link("Write the docs")).toExist()
				yield* page.expect(link("Limit the rate")).toBeAbsent()
				yield* page.expect(link("sign in to GitHub")).toBeAbsent()
			}),
		))

	it("leads to GitHub's settings before the code host has told of any", () =>
		opened("open", null, () => {})((page) =>
			Effect.gen(function* () {
				yield* page.expect(Locator.text("No pull request is open")).toExist()
				yield* page.expect(link("GitHub settings")).toHaveAttribute("href", "/settings/github")
			}),
		))
})
