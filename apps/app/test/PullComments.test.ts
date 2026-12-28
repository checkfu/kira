import type { Board } from "@kira/board/Board"
import type { PullCommentSeen } from "@kira/board/PullComments"
import { person } from "@kira/board/Values"
import { Clock, Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { LiveIssues } from "../src/LiveIssues.ts"
import { TestClock } from "effect/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { SendPullComments } from "../src/CodeRun.ts"
import { PullComments } from "../src/PullComments.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What was written on a session's pull request, as its page lists it: who wrote it, whether its
// agent was sent it, and what its owner can pick and send.

const List = Html.component({
	name: "List",
	props: Schema.Struct({
		sends: Schema.Boolean,
		on: Schema.NullOr(Schema.Struct({ path: Schema.String, line: Schema.Int })),
	}),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						h.div.children(
							LiveIssues(h, { key: "live" }),
							PullComments(h, {
								key: "list",
								props: { session: "code_1", ...h.props },
							}),
						),
				}),
		}),
})

const said = (
	board: Board,
	id: string,
	over: Partial<PullCommentSeen> & Pick<PullCommentSeen, "writer" | "author" | "body">,
) =>
	board.pullComments.heard(
		{
			repo: "acme/web",
			number: 7,
			id,
			verdict: null,
			path: null,
			line: null,
			url: "https://github.com/acme/web/pull/7#r1",
			did: "written",
			...over,
		},
		Date.now(),
	)

/** A session's pull request with a member's review, its author's comment and a bot's. */
const seeded = () =>
	world((board) => {
		const bea = person(BEA, Date.now())
		board.projects.create({ id: "p1", title: "Web" }, bea, "p1")
		board.projects.edit("p1", "repo", null, "https://github.com/acme/web", bea, "p1r")
		board.code.host({ id: "code_1", title: "Go", prompt: "Go", project: "p1" }, bea, "c1")
		board.code.attach("code_1", "run_1", bea, "a1")
		board.pullRequests.seen(
			{
				repo: "acme/web",
				number: 7,
				title: "Go",
				url: "https://github.com/acme/web/pull/7",
				state: "open",
				body: "",
				branch: "kira/code_1",
			},
			Date.now(),
		)
		said(board, "line:1", {
			writer: "member",
			author: "grace",
			body: "<b>Rename</b> this",
			path: "src/app.ts",
			line: 12,
		})
		said(board, "comment:2", { writer: "author", author: "octocat", body: "Done" })
		said(board, "comment:3", { writer: "bot", author: "lint[bot]", body: "Two warnings" })
	})

/** The box beside what they wrote. */
const pick = (author: string) =>
	HtmlLocator.role("checkbox", { name: `Pick ${author}'s comment on acme/web#7` })
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })

describe("what was written on a session's pull request", () => {
	it("says who wrote each and where, as plain text, and folds the bots'", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, { sends: true, on: null })
			yield* page.expect(Locator.text("<b>Rename</b> this")).toExist()
			yield* page.expect(Locator.text("src/app.ts, line 12")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "grace" }))
				.toHaveAttribute("href", "https://github.com/acme/web/pull/7#r1")
			yield* page.expect(Locator.text("1 from a bot")).toExist()
			// nothing picked, nothing to press
			yield* page.expect(button(/to the agent$/u)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("distinguishes two reviews from the same person on like-numbered pull requests", async () => {
		const { board, layer } = seeded()
		board.projects.edit(
			"p1",
			"more_repos",
			null,
			"https://github.com/acme/api",
			person(BEA, Date.now()),
			"more",
		)
		const repo = "acme/api"
		const url = "https://github.com/acme/api/pull/7"
		board.pullRequests.seen(
			{ repo, number: 7, url, title: "API", state: "open", body: "", branch: "kira/code_1" },
			Date.now(),
		)
		said(board, "comment:2", { repo, url, writer: "member", author: "octocat", body: "Done" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, { sends: true, on: null })
			for (const name of ["web", "api"]) {
				const source = `acme/${name}#7`
				yield* page.expect(Locator.text(source)).toExist()
				yield* page
					.expect(HtmlLocator.role("checkbox", { name: `Pick octocat's comment on ${source}` }))
					.toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("requires a new pick after the selected comment is edited", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, { sends: true, on: null })
			yield* page.click(pick("grace"))
			yield* page.expect(button("Send 1 to the agent")).toExist()
			said(board, "line:1", {
				writer: "member",
				author: "grace",
				did: "edited",
				body: "Change the endpoint",
			})
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Change the endpoint")).toExist()
			yield* page.expect(button(/to the agent$/u)).toBeAbsent()
			yield* page.click(pick("grace"))
			yield* page.expect(button("Send 1 to the agent")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
	})

	it("sends the ones its owner picked, and no other, and says so", async () => {
		const { board, layer } = seeded()
		const sent: Array<ReadonlyArray<string>> = []
		const sends = SendPullComments.toLayer(
			Effect.succeed(({ reviewed }: { readonly reviewed: Readonly<Record<string, string>> }) =>
				Effect.map(Clock.currentTimeMillis, (now) => {
					const comments = Object.keys(reviewed)
					sent.push(comments)
					const batch = board.pullComments.claim("code_1", comments, person(BEA, now), reviewed)
					board.pullComments.sent(batch?.batch ?? "", now)
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, { sends: true, on: null })
			yield* page.click(pick("grace"))
			yield* page.click(pick("octocat"))
			yield* page.click(pick("octocat"))
			yield* page.click(button("Send 1 to the agent"))
			yield* page.expect(Locator.text("Sent to the agent")).toHaveCount(1)
			yield* page.expect(pick("grace")).toBeAbsent()
			yield* page.expect(pick("octocat")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, sends]), Effect.runPromise)
		assert.deepStrictEqual(sent, [["acme/web#7/line:1"]])
	})

	it("only lists them for anyone but its owner, and only those on a line where one is read", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {
				sends: false,
				on: { path: "src/app.ts", line: 12 },
			})
			yield* page.expect(Locator.text("<b>Rename</b> this")).toExist()
			yield* page.expect(Locator.text("Done")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("checkbox", {})).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
