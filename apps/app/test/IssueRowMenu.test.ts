import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A right click on an issue's row did nothing of Kira's. It opens the row's menu: the fields' own
// choices, then what the actions palette does, for that row or for every selected one.

const TheList = Html.component({
	name: "TheList",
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
								IssuesPage(h, {
									key: "page",
									props: { project: null, list: "all", layout: "list" },
								}),
						}),
				}),
		}),
})

const rowOf = (title: string) =>
	Locator.make(`the row of ${title}`, (root) =>
		Locator.elements(root).filter(
			(node) => node.attrs?.["role"] === "row" && Locator.textOf(node).includes(title),
		),
	)

const item = (name: RegExp) => HtmlLocator.role("menuitem", { name })
const choice = (name: RegExp) => HtmlLocator.role("menuitemradio", { name })

const filed = () =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "First one" }, person(BEA, 2), "k1")
		board.issues.file({ id: "issue_b", title: "Second one" }, person(BEA, 3), "k2")
	})

const open = { clientX: 40, clientY: 40, button: 2 }

describe("an issue row's menu", () => {
	it("opens on a right click, and sets a field from its submenu", async () => {
		const { board, layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.fire(rowOf("First one"), "contextmenu", open)
			yield* TestHost.settle
			for (const name of [/^Status/u, /^Priority/u, /^Assignee/u, /^Labels/u, /^Project/u]) {
				yield* page.expect(item(name)).toExist()
			}
			yield* page.fire(item(/^Priority/u), "keydown", { key: "ArrowRight" })
			yield* TestHost.settle
			yield* page.click(choice(/High/u))
			yield* TestHost.settle
			assert.strictEqual(board.issues.get("issue_a")?.priority, "high")
			assert.strictEqual(board.issues.get("issue_b")?.priority, "none")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes a copy of one issue, with its title, priority and project, as a new issue", async () => {
		const { board, layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "pk")
			board.issues.file(
				{ id: "issue_a", title: "First one", priority: "high", project: "p1" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.fire(rowOf("First one"), "contextmenu", open)
			yield* TestHost.settle
			yield* page.click(item(/^Make a copy/u))
			yield* TestHost.settle
			const made = board.issues
				.list({}, { order: "oldest", take: 10 })
				.entries.filter((each) => each.id !== "issue_a")
			assert.deepStrictEqual(
				made.map((each) => [each.title, each.priority, each.project]),
				[["First one", "high", "p1"]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("sets and clears the due day", async () => {
		const { board, layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.fire(rowOf("First one"), "contextmenu", open)
			yield* TestHost.settle
			yield* page.fire(item(/^Due date/u), "keydown", { key: "ArrowRight" })
			yield* TestHost.settle
			yield* page.click(choice(/Tomorrow/u))
			yield* TestHost.settle
			assert.isNumber(board.issues.get("issue_a")?.due)
			yield* page.fire(rowOf("First one"), "contextmenu", open)
			yield* TestHost.settle
			yield* page.fire(item(/^Due date/u), "keydown", { key: "ArrowRight" })
			yield* TestHost.settle
			yield* page.click(choice(/No due date/u))
			yield* TestHost.settle
			assert.isNull(board.issues.get("issue_a")?.due)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts a label on, as the palette does", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "First one" }, person(BEA, 2), "k1")
			board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 2), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.fire(rowOf("First one"), "contextmenu", open)
			yield* TestHost.settle
			yield* page.fire(item(/^Labels/u), "keydown", { key: "ArrowRight" })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: /Bug/u }))
			yield* TestHost.settle
			assert.deepStrictEqual(board.issues.get("issue_a")?.labels, ["l_bug"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes the issue a favorite, then offers to take it off", async () => {
		const { layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.fire(rowOf("First one"), "contextmenu", open)
			yield* TestHost.settle
			yield* page.click(item(/^Favorite$/u))
			yield* TestHost.settle
			yield* page.fire(rowOf("First one"), "contextmenu", open)
			yield* TestHost.settle
			yield* page.expect(item(/^Remove from favorites$/u)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("acts on every selected row, and leaves one issue's link and key out", async () => {
		const { board, layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			for (const title of ["First one", "Second one"]) {
				yield* page.fire(rowOf(title), "pointerenter", { pointerType: "mouse" })
				yield* page.press("x", { code: "KeyX" })
				yield* TestHost.settle
			}
			yield* page.fire(rowOf("First one"), "contextmenu", open)
			yield* TestHost.settle
			yield* page.expect(item(/^Copy link$/u)).toHaveCount(0)
			yield* page.click(item(/^Archive$/u))
			yield* TestHost.settle
			assert.isTrue(board.issues.get("issue_a")?.archived)
			assert.isTrue(board.issues.get("issue_b")?.archived)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
