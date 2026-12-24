import { person } from "@kira/board/Values"
import type { Board } from "@kira/board/Board"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { EditIssue } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { AppRoute } from "../src/routes.ts"
import { TablePage } from "../src/TablePage.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import type { Line } from "./cutLine.ts"
import { overLine } from "./cutLine.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on live: a record's title typed in and never left was lost to a reload, since it was
// saved only as its field was left. Each title here is typed in, the field kept, and time passes:
// the board holds the words, and the field still shows them as typed.

/** A record's page as the shell draws it: under the words, the clock and the toasts. */
const TheIssue = Html.component({
	name: "TheIssue",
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
							props: {},
							view: () => IssuePage(h, { key: "page", props: { number: 1 } }),
						}),
				}),
		}),
})

/** The project's page, the same way. */
const TheProject = Html.component({
	name: "TheProject",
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
							props: {},
							view: () => ProjectPage(h, { key: "page", props: { id: "p1" } }),
						}),
				}),
		}),
})

/** The table's page, the same way. */
const TheTable = Html.component({
	name: "TheTable",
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
							props: {},
							view: () =>
								TablePage(h, {
									key: "page",
									props: { id: "t1", layout: null },
								}),
						}),
				}),
		}),
})

const made = () =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "Fix the login" }, person(BEA, 2), "k1")
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 3), "k2")
		board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 4), "k3")
	})

/** The titles a record's history holds, one per save, oldest first. */
const titlesOf = (board: Board, type: string, id: string) =>
	board
		.history(type, id)
		.filter((line) => line.field === "title")
		.map((line) => line.now)

/** Typing pauses, long enough for the save to go and be answered. */
const paused = Effect.gen(function* () {
	yield* TestClock.adjust("2 seconds")
	yield* TestHost.settle
})

describe("a record's title typed in and never left", () => {
	it("on an issue: kept once typing pauses, as one line, and the field keeps what was typed", async () => {
		const { board, layer } = made()
		const title = HtmlLocator.role("textbox", { name: "Title" })
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "fix-the-login" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(title).toHaveValue("Fix the login")
			yield* page.type(title, "Fix the sign-in ")
			assert.deepStrictEqual(titlesOf(board, "issue", "issue_a"), [])
			yield* paused
			assert.deepStrictEqual(titlesOf(board, "issue", "issue_a"), ["Fix the sign-in"])
			// the space typed last is still there to type on after
			yield* page.expect(title).toHaveValue("Fix the sign-in ")
			// leaving the field after that sends nothing more
			yield* page.change(title, "Fix the sign-in ")
			yield* paused
			assert.deepStrictEqual(titlesOf(board, "issue", "issue_a"), ["Fix the sign-in"])
			yield* page.expect(title).toHaveValue("Fix the sign-in")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("on a project: its name is kept once typing pauses", async () => {
		const { board, layer } = made()
		const name = HtmlLocator.role("textbox", { name: "Project name" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(name).toHaveValue("Launch")
			yield* page.type(name, "Launch week")
			yield* paused
			assert.deepStrictEqual(titlesOf(board, "project", "p1"), ["Launch week"])
			yield* page.expect(name).toHaveValue("Launch week")
			// typing on saves again, after the next pause
			yield* page.type(name, "Launch week two")
			yield* paused
			assert.deepStrictEqual(titlesOf(board, "project", "p1"), ["Launch week", "Launch week two"])
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("on a table: its name is kept once typing pauses", async () => {
		const { board, layer } = made()
		const title = HtmlLocator.role("textbox", { name: "Title" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(title).toHaveValue("Launch tasks")
			yield* page.type(title, "Release tasks")
			yield* paused
			assert.deepStrictEqual(titlesOf(board, "table", "t1"), ["Release tasks"])
			yield* page.expect(title).toHaveValue("Release tasks")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})
})

describe("an issue's title typed while the board can't be reached", () => {
	// SEEN: the words left the field with an error, and were nowhere after the network was back
	it("stays in its field, and is kept once it can be, the last words last", async () => {
		const { board, layer } = made()
		const line: Line = { is: "cut" }
		const edits = Layer.fresh(EditIssue.layer).pipe(Layer.provide(overLine(line, "IssueEdit")))
		const title = HtmlLocator.label("Title")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			for (const words of ["Fix the sign-in", "Fix the sign-in page"]) {
				yield* page.type(title, words)
				yield* TestClock.adjust("8 seconds")
				yield* TestHost.settle
				yield* page.expect(title).toHaveValue(words)
			}
			assert.deepStrictEqual(titlesOf(board, "issue", "issue_a"), [])
			line.is = "losing answers"
			yield* TestClock.adjust("10 seconds")
			line.is = "up"
			yield* TestClock.adjust("15 seconds")
			yield* TestHost.settle
			yield* page.expect(title).toHaveValue("Fix the sign-in page")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(edits, layer).pipe(Layer.provideMerge(TestClock.layer()))),
			Effect.runPromise,
		)
		assert.strictEqual(board.issues.get("issue_a")?.title, "Fix the sign-in page")
	})
})
