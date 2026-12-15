import type { Board } from "@kira/board/Board"
import type { PullCommentSeen } from "@kira/board/PullComments"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { PullComments } from "../src/PullComments.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What was written on a session's pull request, as its page lists it: who wrote it, whether its
// agent read it, and what its owner can press.

const List = Html.component({
	name: "List",
	props: Schema.Struct({
		sends: Schema.Boolean,
		onMachine: Schema.Boolean,
		tells: Schema.NullOr(Schema.Literals(["agent"])),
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
						PullComments(h, {
							key: "list",
							props: {
								session: "code_1",
								...h.props,
								listening: { project: "p1", bots: null },
							},
						}),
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
		board.projects.edit("p1", "review_tells", null, "agent", bea, "p1t")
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

const button = (name: string | RegExp) => HtmlLocator.role("button", { name })

describe("what was written on a session's pull request", () => {
	it("says who wrote each and where, as plain text, and why one waits for a press", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, { sends: true, onMachine: false, tells: "agent" })
			yield* page.expect(Locator.text("<b>Rename</b> this")).toExist()
			yield* page.expect(Locator.text("src/app.ts, line 12")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "grace" }))
				.toHaveAttribute("href", "https://github.com/acme/web/pull/7#r1")
			yield* page
				.expect(Locator.text("By the pull request's author: sent only when you press."))
				.toExist()
			yield* page.expect(button("Send all 3 to the agent")).toExist()
			yield* page.expect(button("Send octocat's comment to the agent")).toExist()
			// a bot is listened to from what it wrote
			yield* page.click(button("Listen to this bot"))
			yield* page.expect(Locator.text("Listen to this bot")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.projects.get("p1")?.review_bots, "lint[bot]")
	})

	it("says what was sent, and offers it no more", async () => {
		const { board, layer } = seeded()
		const ids = board.pullComments.of("code_1", Date.now()).comments.map((each) => each.id)
		const batch = board.pullComments.claim("code_1", ids, person(BEA, Date.now()))
		board.pullComments.sent(batch?.batch ?? "", Date.now())
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, { sends: true, onMachine: false, tells: "agent" })
			yield* page.expect(Locator.text("Sent to the agent")).toHaveCount(3)
			yield* page.expect(button(/to the agent$/u)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("only lists them for a session on a machine", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, { sends: false, onMachine: true, tells: null })
			yield* page.expect(Locator.text("Two warnings")).toExist()
			yield* page.expect(Locator.text("Kira only lists them here", { exact: false })).toExist()
			yield* page.expect(button(/to the agent$/u)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
