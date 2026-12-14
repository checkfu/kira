import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A record's activity on a real board in memory: a line of its history is undone from the
// stream, and the record can be taken back to a line. An issue's page and a project's share it.

// Each page as the shell draws it: under the words, the clock and the toasts.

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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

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
						Toaster(h, { children: [ProjectPage(h, { key: "page", props: { id: "p1" } })] }),
				}),
		}),
})

describe("a record's activity", () => {
	it("undoes a line of an issue's history from the stream, and says so", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "title", "Ship it", "Ship it soon", person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Undo: .*Ship it soon/ }))
			assert.strictEqual(board.issues.get("issue_a")?.title, "Ship it")
			yield* page.expect(Locator.text("Undone")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN at 390: every line carried "Undo" and "Go back here" as bare words, a wall of buttons
	it("keeps a line's actions behind one button on a touch screen, each in a sheet it opens", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "title", "Ship it", "Ship it soon", person(BEA, 3), "k2")
		})
		// the line's one button, and the sheet it names by id
		const more = Locator.make("the line's actions button", (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.tag === "button" &&
					/^Actions for: .*Ship it soon/u.test(node.attrs?.["aria-label"] ?? "") &&
					Locator.elements(root).some(
						(sheet) =>
							sheet.attrs?.["popover"] === "auto" &&
							sheet.attrs["id"] === node.attrs?.["popovertarget"],
					),
			),
		)
		// the sheet's own Undo: it shuts the sheet as it is pressed
		const undo = Locator.make("the sheet's Undo", (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.tag === "button" &&
					/^Undo: .*Ship it soon/u.test(node.attrs?.["aria-label"] ?? "") &&
					node.attrs?.["popovertargetaction"] === "hide",
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(more).toExist()
			yield* page.click(undo)
			assert.strictEqual(board.issues.get("issue_a")?.title, "Ship it")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("names GitHub for what a pull request moved, lists the pull request, and undoes the move", async () => {
		const { board, layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "p1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(BEA, 2), "p1r")
			board.issues.file(
				{ id: "issue_a", title: "Ship it", project: "p1", status: "todo" },
				person(BEA, 3),
				"k1",
			)
			board.pullRequests.seen(
				{
					repo: "acme/web",
					number: 7,
					title: "Make login work",
					url: "https://github.com/acme/web/pull/7",
					state: "open",
					body: "Fixes KIR-1",
					branch: "feature",
				},
				4,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Pull requests" })).toExist()
			yield* page.expect(Locator.text("Make login work")).toExist()
			yield* page.expect(Locator.text("GitHub")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: /^Undo: .*In Progress/ }))
			assert.strictEqual(board.issues.get("issue_a")?.status, "todo")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("undoes a line of a project's history the same way", async () => {
		const { board, layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			board.projects.edit("p1", "title", "Launch", "Launch in May", person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Undo: .*Launch in May/ }))
			assert.strictEqual(board.projects.get("p1")?.title, "Launch")
			yield* page.expect(Locator.text("Undone")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("asks before taking an issue back to a line, and closes when told not to", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "title", "Ship it", "Ship it soon", person(BEA, 3), "k2")
			board.issues.edit("issue_a", "title", "Ship it soon", "Ship it now", person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(
				HtmlLocator.role("button", { name: /^Go back to just after: .*Ship it soon/ }),
			)
			yield* page.expect(HtmlLocator.role("button", { name: "Cancel" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Cancel" })).toBeAbsent()
			assert.strictEqual(board.issues.get("issue_a")?.title, "Ship it now")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// the sheet's other action: the same ask as the line's own Go back here
	it("asks before going back from a line's sheet, as from the line", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "title", "Ship it", "Ship it soon", person(BEA, 3), "k2")
			board.issues.edit("issue_a", "title", "Ship it soon", "Ship it now", person(BEA, 4), "k3")
		})
		const goBack = Locator.make("the sheet's Go back here", (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.tag === "button" &&
					/^Go back to just after: .*Ship it soon/u.test(node.attrs?.["aria-label"] ?? "") &&
					node.attrs?.["popovertargetaction"] === "hide",
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(goBack)
			yield* page.expect(HtmlLocator.role("button", { name: "Cancel" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			assert.strictEqual(board.issues.get("issue_a")?.title, "Ship it now")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
