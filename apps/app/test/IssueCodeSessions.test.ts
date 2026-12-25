import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeFromIssue } from "../src/CodeHomePage.ts"
import { IssueCodeSessions } from "../src/IssueCodeSessions.ts"
import { NowProvider } from "../src/Now.ts"
import { codeSessionHref } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An issue's coding sessions, on a real board in memory: the ones that work on it, and a start
// from it, linked unless its person lets the issue go.

const REPO = "https://github.com/acme/web"

const OnIssue = Html.component({
	name: "OnIssue",
	props: Schema.Struct({ archived: Schema.Boolean }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		IssueCodeSessions(h, {
			key: "code",
			props: { issue: "i1", issueKey: "KIR-1", archived: h.props.archived },
		}),
})

const FromIssue = Html.component({
	name: "FromIssue",
	props: Schema.Struct({ issue: Schema.String }),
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
						ToastProvider(h, {
							key: "toasts",
							view: () => CodeFromIssue(h, { key: "from", props: { key: h.props.issue } }),
						}),
				}),
		}),
})

/** An issue in a project on a repository, the project of Code on that repository, and an archived issue. */
const withIssue = (sessions = 0) =>
	world(
		(board) => {
			board.projects.create({ id: "p1", title: "Launch", repo: REPO }, person(BEA, 2), "p1")
			board.projects.create(
				{ id: "w1", title: "acme/web", repo: REPO, code: true },
				person(BEA, 2),
				"w1",
			)
			board.projects.create(
				{ id: "w2", title: "acme/docs", repo: "https://github.com/acme/docs", code: true },
				person(BEA, 2),
				"w2",
			)
			board.issues.file(
				{ id: "i1", title: "Login fails", project: "p1", status: "todo" },
				person(BEA, 3),
				"i1",
			)
			board.issues.file({ id: "i2", title: "Old" }, person(BEA, 3), "i2")
			board.issues.edit("i2", "archived", false, true, person(BEA, 4), "a2")
			for (let n = 0; n < sessions; n += 1) {
				board.code.host(
					{ id: `code_${n}`, title: `Try ${n}`, prompt: "Go", issue: "i1" },
					person(BEA, 4 + n),
					`s${n}`,
				)
			}
		},
		["sonnet"],
	)

const START = HtmlLocator.role("link", { name: "Start coding session" })
const PROMPT = HtmlLocator.role("combobox", { name: "Start a session" })

describe("an issue's coding sessions", () => {
	it("lists the sessions that work on it, each a link that says how it stands, and a start", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnIssue, { archived: false })
			yield* page.expect(HtmlLocator.role("heading", { name: "Coding sessions" })).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: /Try 0.*Starting/u }))
				.toHaveAttribute("href", codeSessionHref("code_0"))
			yield* page.expect(HtmlLocator.role("link", { name: /Try 1/u })).toExist()
			yield* page.expect(START).toHaveAttribute("href", "/code/issue/KIR-1")
		}).pipe(Effect.scoped, Effect.provide(withIssue(2).layer), Effect.runPromise)
	})

	it("is one small control before there is one, and nothing on an archived issue", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnIssue, { archived: false })
			yield* page.expect(START).toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Coding sessions" })).toBeAbsent()
			const archived = yield* HtmlPlay.make(OnIssue, { archived: true })
			yield* archived.expect(START).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withIssue().layer), Effect.runPromise)
	})
})

describe("a start from an issue", () => {
	it("names the issue, in Code's project on its project's repository, and links the session to it", async () => {
		const { board, layer } = withIssue()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FromIssue, { issue: "KIR-1" })
			yield* page.expect(PROMPT).toHaveValue("Work on KIR-1.")
			yield* page
				.expect(HtmlLocator.role("link", { name: "KIR-1 Login fails" }))
				.toHaveAttribute("href", "/issue/KIR-1/login-fails")
			yield* page.keydown(PROMPT, "Enter")
			yield* page.expect(PROMPT).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [session] = board.code.list(BEA, {}, { take: 10 }).entries
		assert.deepStrictEqual([session?.issue, session?.project], ["i1", "w1"])
		assert.strictEqual(board.issues.get("i1")?.status, "todo")
	})

	it("links nothing once its person lets the issue go", async () => {
		const { board, layer } = withIssue()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FromIssue, { issue: "KIR-1" })
			yield* page.click(HtmlLocator.role("button", { name: "Don't link KIR-1" }))
			yield* page.expect(HtmlLocator.role("link", { name: "KIR-1 Login fails" })).toBeAbsent()
			yield* page.keydown(PROMPT, "Enter")
			yield* page.expect(PROMPT).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [session] = board.code.list(BEA, {}, { take: 10 }).entries
		assert.deepStrictEqual([session?.issue, session?.project], [null, "w1"])
	})

	it("says so when the issue is archived", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FromIssue, { issue: "KIR-2" })
			yield* page
				.expect(Locator.text("That issue isn't there to work on: it may be archived or gone."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withIssue().layer), Effect.runPromise)
	})
})
