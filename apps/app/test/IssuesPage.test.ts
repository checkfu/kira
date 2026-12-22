import { person } from "@kira/board/Values"
import { DateTime, Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay, TestGlobalEvents } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { KeepDisplay, ReadDisplay } from "../src/DisplayKept.ts"
import type { DisplayKept } from "../src/DisplayKept.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NewIssueKey, shellTakesC } from "../src/NewIssueKey.ts"
import { chosenOf } from "../src/ListAddress.ts"
import { AppRoute } from "../src/routes.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The issue list on a real board in memory, driven as a person drives it:
// what it reads is what the board holds, and what it files is in the board after.

/** The issue list as the shell draws it: under the words, the clock and the toasts. */
const AllIssues = Html.component({
	name: "AllIssues",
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
								h.div.children(
									LiveIssues(h, { key: "live" }),
									IssuesPage(h, {
										key: "page",
										props: { project: null, list: "all", layout: "list" },
									}),
								),
						}),
				}),
		}),
})

/** A project's issues, as its page draws them. */
const ProjectIssues = Html.component({
	name: "ProjectIssues",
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
								h.div.children(
									LiveIssues(h, { key: "live" }),
									IssuesPage(h, {
										key: "page",
										props: { project: "p1", list: "all", layout: "list" },
									}),
								),
						}),
				}),
		}),
})

/** The issues as a board: a column per status. */
const IssuesBoard = Html.component({
	name: "IssuesBoard",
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
									props: { project: null, list: "all", layout: "board" },
								}),
						}),
				}),
		}),
})

/** The issue list with the shell's C beside it, where the shell takes C on the issue list, as the app has it. */
const IssuesWithC = Html.component({
	name: "IssuesWithC",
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
								h.div.children(
									LiveIssues(h, { key: "live" }),
									shellTakesC("Issues") &&
										NewIssueKey(h, { key: "new-issue-key", props: { project: null } }),
									IssuesPage(h, {
										key: "page",
										props: { project: null, list: "all", layout: "list" },
									}),
								),
						}),
				}),
		}),
})

/** The list opened from an address that filters it: `/?status=todo,flying&priority=urgent,soonish`. */
const TodoIssues = Html.component({
	name: "TodoIssues",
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
								h.div.children(
									LiveIssues(h, { key: "live" }),
									IssuesPage(h, {
										key: "page",
										props: {
											project: null,
											list: "all",
											layout: "list",
											chosen: chosenOf({ status: "todo,flying", priority: "urgent,soonish" }),
										},
									}),
								),
						}),
				}),
		}),
})

/** The header's New issue: the one that opens the dialog, apart from an empty board's own button. */
const headerNew = Locator.make("the header's New issue", (root) =>
	Locator.elements(root).filter(
		(node) =>
			node.tag === "button" &&
			Locator.textOf(node).trim() === "New issue" &&
			node.attrs?.["aria-haspopup"] !== undefined,
	),
)

/** A list row by its title. */
const rowOf = (title: string) =>
	Locator.make(`the row of ${title}`, (root) =>
		Locator.elements(root).filter(
			(node) => node.attrs?.["role"] === "row" && Locator.textOf(node).includes(title),
		),
	)

describe("the issue list", () => {
	it("shows an issue someone else filed once the workspace's pulse moves", async () => {
		const { board, layer, pulse } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(HtmlLocator.role("button", { name: "New issue" })).toExist()
			board.issues.file({ id: "issue_b", title: "Filed elsewhere" }, person(BEA, 3), "k2")
			yield* pulse
			yield* TestHost.settle
			// the screens read a moment after the pulse moves, not at once
			yield* TestClock.adjust("2 seconds")
			yield* page.expect(Locator.text("Filed elsewhere")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("shows the board's issues and files a new one into it", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Already here" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Already here")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New issue" }))
			yield* page.type(HtmlLocator.label("Issue title"), "Ship it")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(Locator.text("Ship it")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			board.issues
				.list({}, { take: 10 })
				.entries.map((issue) => issue.title)
				.sort(),
			["Already here", "Ship it"],
		)
	})

	// SEEN: after filing, nothing showed where the issue went: its row's tint was gone in two seconds
	it("keeps the row it just filed marked, as the projects list does", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Already here" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Already here")).toExist()
			yield* page.click(headerNew)
			yield* page.type(HtmlLocator.label("Issue title"), "Ship it")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(Locator.text("Ship it")).toExist()
			// past the two seconds it once lasted; it is let go at five (FiledRowMark.test.ts)
			yield* TestClock.adjust("3 seconds")
			yield* TestHost.settle
			assert.notStrictEqual(
				page.root.get(rowOf("Ship it")).attrs?.["class"],
				page.root.get(rowOf("Already here")).attrs?.["class"],
			)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN in a browser: filed with C, the new row looked like every other: the shell's dialog filed
	// it, and the list that marks what it files never heard
	it("marks the row of an issue filed with C, as one filed from its button", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Already here" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(IssuesWithC, {})
			yield* page.expect(Locator.text("Already here")).toExist()
			yield* page.press("c", { code: "KeyC" })
			// the one dialog C opened
			const opened = HtmlLocator.role("dialog")
			yield* page.expect(opened).toHaveCount(1)
			yield* page.type(Locator.inside(opened, HtmlLocator.label("Issue title")), "Ship it")
			yield* page.click(
				Locator.inside(opened, HtmlLocator.role("button", { name: "Create issue" })),
			)
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* TestClock.adjust("3 seconds")
			yield* TestHost.settle
			assert.notStrictEqual(
				page.root.get(rowOf("Ship it")).attrs?.["class"],
				page.root.get(rowOf("Already here")).attrs?.["class"],
			)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// under deploy skew a board from before labels-on-filing takes the issue and drops its labels
	it("puts the labels picked on an issue a board filed without them", async () => {
		const { board, layer } = world((made) => {
			made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
			// the board as it was before: it files the issue and says nothing of labels
			const file = made.issues.file
			Object.assign(made.issues, {
				file: (
					issue: Parameters<typeof file>[0],
					actor: Parameters<typeof file>[1],
					key: string,
				) => {
					const { labels: _, ...without } = issue
					return file(without, actor, key)
				},
			})
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.click(headerNew)
			yield* page.click(HtmlLocator.role("button", { name: "Add label" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Bug" }))
			// the menu is closed before the form goes on: a press outside it only closes it
			yield* page.keydown(HtmlLocator.role("searchbox"), "Escape")
			yield* page.type(HtmlLocator.label("Issue title"), "Crash on save")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const filed = board.issues.byNumber(1)
		assert.deepStrictEqual(filed?.labels, ["l_bug"])
		assert.deepStrictEqual(
			board.history("issue", filed?.id ?? "").map((line) => line.field),
			["created", "labels"],
		)
	})

	// SEEN: a first-time person read "File the first one above." with nothing to press where they looked
	it("offers New issue, with its key, where an empty board says there are none", async () => {
		const { board, layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("No issues yet")).toExist()
			yield* page.expect(Locator.text("or press")).toExist()
			const offered = Locator.make("the empty state's New issue", (root) =>
				Locator.elements(root).filter(
					(node) =>
						node.tag === "button" &&
						Locator.textOf(node).trim() === "New issue" &&
						node.attrs?.["aria-haspopup"] === undefined,
				),
			)
			yield* page.click(offered)
			yield* page.type(HtmlLocator.label("Issue title"), "The first")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			board.issues.list({}, { take: 10 }).entries.map((issue) => issue.title),
			["The first"],
		)
	})

	it("files into a status from the plus on that status's header", async () => {
		const { board, layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Being done", status: "in_progress" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Being done")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New issue in In Progress" }))
			yield* page.type(HtmlLocator.label("Issue title"), "Beside it")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(Locator.text("Beside it")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			board.issues
				.list({}, { take: 10 })
				.entries.map((issue) => `${issue.title}: ${issue.status}`)
				.sort(),
			["Being done: in_progress", "Beside it: in_progress"],
		)
	})

	it("opens with the filter its address names, and puts what is chosen back in its address", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Still to do", status: "todo", priority: "urgent" },
				person(BEA, 2),
				"k1",
			)
			board.issues.file(
				{ id: "issue_b", title: "Done and gone", status: "done" },
				person(BEA, 2),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TodoIssues, {})
			// a status no list has is dropped, not an error
			yield* page.expect(Locator.text("Still to do")).toExist()
			yield* page.expect(Locator.text("Done and gone")).toBeAbsent()
			// what is chosen is a bar of its own, a chip to a field: its field, "is", its value and its
			// remove, as one chip; a "+" adds another, and Clear and Save end the bar (KIR-258)
			const chips = HtmlLocator.role("group", { name: "Filters" })
			const inChips = (name: string | RegExp) =>
				Locator.inside(chips, HtmlLocator.role("button", { name }))
			yield* page.expect(Locator.inside(chips, Locator.text("Status"))).toExist()
			yield* page.expect(Locator.inside(chips, Locator.text("is"))).toExist()
			yield* page.expect(inChips("Change the status filter: Todo")).toExist()
			yield* page.expect(inChips("Change the priority filter: Urgent")).toExist()
			yield* page.expect(inChips("Add a filter")).toExist()
			yield* page.expect(inChips("Clear")).toExist()
			yield* page.expect(inChips("Save")).toExist()
			// taking a filter off puts what is left in the address, in place of what was there
			yield* page.click(HtmlLocator.role("button", { name: "Remove the status filter" }))
			const left = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual([left._tag, left.search], ["Issues", { priority: "urgent" }])
			yield* page.click(HtmlLocator.role("button", { name: "Remove the priority filter" }))
			yield* page.expect(Locator.text("Done and gone")).toExist()
			// with nothing chosen there is no row
			yield* page.expect(chips).toBeAbsent()
			const cleared = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual([cleared._tag, cleared.search], ["Issues", {}])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the issue list's labels", () => {
	it("shows each issue's labels, and is narrowed to a label from the filter, in its address", async () => {
		const { layer } = world((board) => {
			board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
			board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
			board.issues.file({ id: "issue_b", title: "New header" }, person(BEA, 2), "k2")
			board.issues.edit("issue_a", "labels", "[]", '["l_bug"]', person(BEA, 3), "e1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("New header")).toExist()
			yield* page.expect(Locator.text("Bug")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Labels" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Bug" }))
			yield* page.press("Escape")
			yield* page.expect(Locator.text("Login breaks")).toExist()
			yield* page.expect(Locator.text("New header")).toBeAbsent()
			const narrowed = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual([narrowed._tag, narrowed.search], ["Issues", { labels: "l_bug" }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the issue list's status groups", () => {
	// SEEN: a list once led with In Progress after a filter was put on and taken off. The groups
	// keep the statuses' own order, the board's columns', whatever the filter did before
	it("come in the statuses' own order, before a filter and after it is taken off", async () => {
		const { layer } = world((board) => {
			board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
			board.issues.file({ id: "a", title: "Parked", status: "backlog" }, person(BEA, 2), "k1")
			board.issues.file({ id: "b", title: "Going", status: "in_progress" }, person(BEA, 2), "k2")
			board.issues.file({ id: "c", title: "Looking", status: "in_review" }, person(BEA, 2), "k3")
			board.issues.file({ id: "d", title: "Finished", status: "done" }, person(BEA, 2), "k4")
			board.issues.edit("a", "labels", "[]", '["l_bug"]', person(BEA, 3), "e1")
		})
		const order = Locator.make("the status groups, in order", (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.attrs?.["role"] === "row" &&
					node.attrs["aria-level"] === "1" &&
					node.attrs["aria-expanded"] !== undefined,
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Finished")).toExist()
			const before = page.root.all(order).map((node) => Locator.textOf(node))
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Labels" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Bug" }))
			yield* page.press("Escape")
			yield* page.expect(Locator.text("Finished")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Remove the labels filter" }))
			yield* page.expect(Locator.text("Finished")).toExist()
			const after = page.root.all(order).map((node) => Locator.textOf(node))
			for (const seen of [before, after]) {
				assert.deepStrictEqual(
					seen.map((text) => /^(Backlog|In Progress|In Review|Done)/u.exec(text)?.[1]),
					["In Progress", "In Review", "Backlog", "Done"],
				)
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** Display's Grouping, changed to the grouping named. */
const groupedBy = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	name: string,
) =>
	Effect.gen(function* () {
		yield* page.click(HtmlLocator.role("button", { name: "Display" }))
		yield* page.click(
			Locator.inside(HtmlLocator.role("group", { name: "Grouping" }), HtmlLocator.role("button")),
		)
		yield* page.click(HtmlLocator.role("menuitemradio", { name }))
	})

/** One of Display's choices, a menu opened in its row: Sub-grouping, Ordering. */
const choseDisplay = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	row: string,
	name: string,
) =>
	Effect.gen(function* () {
		yield* page.click(HtmlLocator.role("button", { name: "Display" }))
		yield* page.click(
			Locator.inside(HtmlLocator.role("group", { name: row }), HtmlLocator.role("button")),
		)
		yield* page.click(HtmlLocator.role("menuitemradio", { name }))
	})

/** Display's Show pills, Sub-issues and Empty groups: pressed with Display open. */
const showToggled = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	name: string,
) =>
	page.click(
		Locator.inside(
			HtmlLocator.role("group", { name: "Show" }),
			HtmlLocator.role("button", { name }),
		),
	)

const levels = (level: string) =>
	Locator.make(`the groups of level ${level}`, (root) =>
		Locator.elements(root).filter(
			(node) =>
				node.attrs?.["role"] === "row" &&
				node.attrs["aria-level"] === level &&
				node.attrs["aria-expanded"] !== undefined,
		),
	)

const filedThree = () =>
	world((board) => {
		board.issues.file({ id: "a", title: "First filed" }, person(BEA, 2), "k1")
		board.issues.file({ id: "b", title: "Second filed" }, person(BEA, 3), "k2")
		board.issues.file({ id: "c", title: "Third filed" }, person(BEA, 4), "k3")
	})

/** The issues as the manual order has them. */
const manualOrder = (board: ReturnType<typeof filedThree>["board"]) =>
	board.issues.list({}, { order: "manual", take: 10 }).entries.map((each) => each.id)

// The manual order: one order for everyone, a row moved to where it goes.
describe("the issue list ordered by hand", () => {
	it("is offered by Display, and starts as the newest first", async () => {
		const { board, layer } = filedThree()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("First filed")).toExist()
			yield* choseDisplay(page, "Ordering", "Manual")
			yield* TestHost.settle
			assert.deepStrictEqual(manualOrder(board), ["c", "b", "a"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves a row with Alt and the arrow, and that is the order the board keeps for everyone", async () => {
		const { board, layer } = filedThree()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("First filed")).toExist()
			yield* choseDisplay(page, "Ordering", "Manual")
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.press("j", { code: "KeyJ" })
			yield* page.press("ArrowDown", { code: "ArrowDown", alt: true })
			assert.deepStrictEqual(manualOrder(board), ["b", "c", "a"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("what Display shows beside grouping", () => {
	it("groups within each group by a second field", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "a", title: "Urgent todo", status: "todo", priority: "urgent" },
				person(BEA, 2),
				"k1",
			)
			board.issues.file(
				{ id: "b", title: "Low todo", status: "todo", priority: "low" },
				person(BEA, 2),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Low todo")).toExist()
			assert.lengthOf(page.root.all(levels("2")), 0)
			yield* choseDisplay(page, "Sub-grouping", "Priority")
			yield* TestHost.settle
			assert.lengthOf(page.root.all(levels("1")), 1)
			assert.lengthOf(page.root.all(levels("2")), 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws a group that has no rows, when asked", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "Only one", status: "todo" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Only one")).toExist()
			assert.lengthOf(page.root.all(levels("1")), 1)
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* showToggled(page, "Empty groups")
			yield* TestHost.settle
			assert.isAbove(page.root.all(levels("1")).length, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves sub-issues out of the rows, until asked for them again", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "The parent" }, person(BEA, 2), "k1")
			board.issues.file({ id: "b", title: "Its child", parent: "a" }, person(BEA, 2), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Its child")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* showToggled(page, "Sub-issues")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Its child")).toBeAbsent()
			yield* page.expect(Locator.text("The parent")).toExist()
			yield* showToggled(page, "Sub-issues")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Its child")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the issue list grouped by labels", () => {
	// ASKED: Display groups by labels, as it does by status or project; issues with none come last
	it("heads a group per label, in the labels' order, with No labels last", async () => {
		const { layer } = world((board) => {
			board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
			board.labels.create({ id: "l_ui", name: "Look", color: "blue" }, person(BEA, 1), "l2")
			board.issues.file({ id: "a", title: "Login breaks" }, person(BEA, 2), "k1")
			board.issues.file({ id: "b", title: "New header" }, person(BEA, 2), "k2")
			board.issues.file({ id: "c", title: "Plain one" }, person(BEA, 2), "k3")
			board.issues.edit("a", "labels", "[]", '["l_bug"]', person(BEA, 3), "e1")
			board.issues.edit("b", "labels", "[]", '["l_ui"]', person(BEA, 3), "e2")
		})
		const groups = Locator.make("the groups, in order", (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.attrs?.["role"] === "row" &&
					node.attrs["aria-level"] === "1" &&
					node.attrs["aria-expanded"] !== undefined,
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Plain one")).toExist()
			yield* groupedBy(page, "Labels")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Plain one")).toExist()
			assert.deepStrictEqual(
				page.root
					.all(groups)
					.map((node) => /^(Bug|Look|No labels)/u.exec(Locator.textOf(node))?.[1]),
				["Bug", "Look", "No labels"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

const dated = () =>
	world((board) => {
		board.issues.file({ id: "a", title: "Later one", due: 20_261_230 }, person(BEA, 2), "k1")
		board.issues.file({ id: "b", title: "Sooner one", due: 20_261_220 }, person(BEA, 2), "k2")
		board.issues.file({ id: "c", title: "Undated one" }, person(BEA, 2), "k3")
	})

describe("the issue list grouped by milestone", () => {
	it("heads a group per milestone of the project, in its order, with No milestone last", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "pk")
			board.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, person(BEA, 1), "m1")
			board.milestones.create({ id: "m2", project: "p1", name: "Beta" }, person(BEA, 1), "m2")
			board.issues.file({ id: "a", title: "In beta", project: "p1" }, person(BEA, 2), "k1")
			board.issues.file({ id: "b", title: "In alpha", project: "p1" }, person(BEA, 2), "k2")
			board.issues.file({ id: "c", title: "In none" }, person(BEA, 2), "k3")
			board.issues.edit("a", "milestone", null, "m2", person(BEA, 3), "e1")
			board.issues.edit("b", "milestone", null, "m1", person(BEA, 3), "e2")
		})
		const groups = Locator.make("the groups, in order", (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.attrs?.["role"] === "row" &&
					node.attrs["aria-level"] === "1" &&
					node.attrs["aria-expanded"] !== undefined,
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("In none")).toExist()
			yield* groupedBy(page, "Milestone")
			yield* TestHost.settle
			yield* page.expect(Locator.text("In none")).toExist()
			assert.deepStrictEqual(
				page.root
					.all(groups)
					.map((node) => /^(Alpha|Beta|No milestone)/u.exec(Locator.textOf(node))?.[1]),
				["Alpha", "Beta", "No milestone"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the issue list narrowed to a milestone", () => {
	it("keeps the issues in the milestone picked from the Filter menu", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "pk")
			board.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, person(BEA, 1), "m1")
			board.issues.file({ id: "a", title: "In alpha", project: "p1" }, person(BEA, 2), "k1")
			board.issues.file({ id: "b", title: "In nothing", project: "p1" }, person(BEA, 2), "k2")
			board.issues.edit("a", "milestone", null, "m1", person(BEA, 3), "e1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("In nothing")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.type(HtmlLocator.label("Filter by…"), "Alpha")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: /^Milestone › Alpha/ }))
			yield* page.expect(Locator.text("In nothing")).toBeAbsent()
			yield* page.expect(Locator.text("In alpha")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the issue list grouped by due day and by month filed", () => {
	const groups = Locator.make("the groups, in order", (root) =>
		Locator.elements(root).filter(
			(node) =>
				node.attrs?.["role"] === "row" &&
				node.attrs["aria-level"] === "1" &&
				node.attrs["aria-expanded"] !== undefined,
		),
	)
	it("heads a group per due day, the soonest first, with No due date last", async () => {
		const { layer } = dated()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Undated one")).toExist()
			yield* groupedBy(page, "Due date")
			yield* TestHost.settle
			const heads = page.root.all(groups).map((node) => Locator.textOf(node))
			assert.lengthOf(heads, 3)
			assert.include(heads[0] ?? "", "20")
			assert.include(heads[0] ?? "", "Dec")
			assert.match(heads[1] ?? "", /^Dec/u)
			assert.match(heads[2] ?? "", /^No due date/u)
			assert.notStrictEqual(heads[0], heads[1])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("heads a group per month filed, named in words", async () => {
		const { layer } = dated()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Undated one")).toExist()
			yield* groupedBy(page, "Created")
			yield* TestHost.settle
			const month = DateTime.formatLocal(DateTime.makeUnsafe(2), {
				locale: "en-US",
				month: "long",
				year: "numeric",
			})
			const heads = page.root.all(groups).map((node) => Locator.textOf(node))
			assert.lengthOf(heads, 1)
			assert.include(heads[0] ?? "", month)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** The cards' titles, in the order the page shows them. */
const titlesShown = Locator.make("the titles shown", (root) =>
	Locator.elements(root).filter(
		(node) =>
			node.tag !== undefined &&
			/^Filed (first|second)$/u.test(Locator.textOf(node)) &&
			!(node.children ?? []).some(
				(child) => child.tag !== undefined && Locator.textOf(child) === Locator.textOf(node),
			),
	),
)

describe("the issue board's Display", () => {
	// SEEN: the board dropped the Display button; its columns are the groups, so it offers the order
	it("offers the order alone, and each column reads in the order picked", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "Filed first" }, person(BEA, 2), "k1")
			board.issues.file({ id: "b", title: "Filed second" }, person(BEA, 2), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(IssuesBoard, {})
			yield* page.expect(Locator.text("Filed first")).toExist()
			const shown = () => page.root.all(titlesShown).map((node) => Locator.textOf(node))
			// the board's own order: by priority, the newest first
			assert.deepStrictEqual(shown(), ["Filed second", "Filed first"])
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			// a board's columns are its groups: no Grouping row
			yield* page.expect(HtmlLocator.role("group", { name: "Grouping" })).toBeAbsent()
			yield* page.click(
				Locator.inside(HtmlLocator.role("group", { name: "Ordering" }), HtmlLocator.role("button")),
			)
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Oldest" }))
			assert.deepStrictEqual(shown(), ["Filed first", "Filed second"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the issue list's Display panel", () => {
	it("holds the layout, grouping, order and properties, and a dot says it is not the list's own", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "Filed first" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Filed first")).toExist()
			const display = HtmlLocator.role("button", { name: "Display" })
			const changed = Locator.make("Display's dot", (root) =>
				Locator.elements(root).filter((node) => node.attrs?.["data-changed"] !== undefined),
			)
			yield* page.expect(changed).toBeAbsent()
			yield* page.click(display)
			yield* page.expect(HtmlLocator.role("radiogroup", { name: "Layout" })).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "Grouping" })).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "Ordering" })).toExist()
			const created = Locator.inside(
				HtmlLocator.role("group", { name: "Display properties" }),
				HtmlLocator.role("button", { name: "Created" }),
			)
			yield* page.expect(created).toHaveAttribute("aria-pressed", "true")
			yield* page.click(created)
			yield* page.expect(created).toHaveAttribute("aria-pressed", "false")
			yield* page.expect(changed).toExist()
			yield* page.click(created)
			yield* page.expect(created).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(changed).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** A button in a project's tabs row. */
const inTabs = (name: string) =>
	Locator.inside(
		HtmlLocator.role("navigation", { name: "Project" }),
		HtmlLocator.role("button", { name }),
	)

describe("a project's issue list", () => {
	it("has one row: its tabs at the start, Filter and Display at the end, and no views row", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "p1")
			board.issues.file({ id: "a", title: "Filed first", project: "p1" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ProjectIssues, {})
			yield* page.expect(inTabs("Filter")).toExist()
			yield* page.expect(inTabs("Display")).toExist()
			// the issue views and the saved views are not rows of its own: they are filters
			yield* page.expect(HtmlLocator.role("radiogroup", { name: "Views" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Views" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** A button in the filter bar. */
const inBar = (name: string) =>
	Locator.inside(
		HtmlLocator.role("group", { name: "Filters" }),
		HtmlLocator.role("button", { name }),
	)

describe("the filter bar's Save and Clear", () => {
	it("saves the filtered list as the views menu would, and clears what is chosen", async () => {
		const { layer, board } = world((b) => {
			b.issues.file(
				{ id: "issue_a", title: "Still to do", status: "todo", priority: "urgent" },
				person(BEA, 2),
				"k1",
			)
			b.issues.file({ id: "issue_b", title: "Done and gone", status: "done" }, person(BEA, 2), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TodoIssues, {})
			yield* page.click(inBar("Save"))
			const naming = HtmlLocator.role("dialog", { name: "Save view" })
			yield* page.type(Locator.inside(naming, HtmlLocator.label("View name")), "Urgent to do")
			yield* page.click(Locator.inside(naming, HtmlLocator.role("button", { name: "Save" })))
			const saved = board.views.of(BEA)
			assert.deepStrictEqual(
				saved.map((view) => [view.name, view.chosen.status, view.chosen.priority]),
				[["Urgent to do", ["todo"], ["urgent"]]],
			)
			// Clear takes every filter off at once, and the bar with them
			yield* page.click(inBar("Clear"))
			yield* page.expect(Locator.text("Done and gone")).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "Filters" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the issue list's kept Display", () => {
	it("keeps what a person turned off, grouped or ordered, for the next list they open", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "Filed first" }, person(BEA, 2), "k1")
		})
		const kept = new Map<string, string>()
		Object.assign(globalThis, {
			localStorage: {
				getItem: (key: string) => kept.get(key) ?? null,
				setItem: (key: string, value: string) => void kept.set(key, value),
				removeItem: (key: string) => void kept.delete(key),
			},
		})
		const created = Locator.inside(
			HtmlLocator.role("group", { name: "Display properties" }),
			HtmlLocator.role("button", { name: "Created" }),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(created)
			yield* page.click(
				Locator.inside(HtmlLocator.role("group", { name: "Ordering" }), HtmlLocator.role("button")),
			)
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Oldest" }))
			assert.deepStrictEqual(JSON.parse(kept.get("issues-display") ?? "null"), {
				hidden: ["created"],
				grouping: null,
				ordering: "oldest",
				subGrouping: null,
				subIssues: true,
				emptyGroups: false,
				folded: [],
			})
			// a reload: a new page reads what was kept, and shows it
			const next = yield* HtmlPlay.make(AllIssues, {})
			yield* next.click(HtmlLocator.role("button", { name: "Display" }))
			yield* next.expect(created).toHaveAttribute("aria-pressed", "false")
			yield* next
				.expect(
					Locator.inside(
						HtmlLocator.role("group", { name: "Ordering" }),
						HtmlLocator.role("button", { name: "Oldest" }),
					),
				)
				.toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(layer),
			Effect.ensuring(Effect.sync(() => Reflect.deleteProperty(globalThis, "localStorage"))),
			Effect.runPromise,
		)
	})
})

/** How many times the board is asked for its list, where the kept Display is read a moment late. */
const readsWith = async (
	display: DisplayKept | null,
	stage: typeof AllIssues | typeof IssuesBoard,
) => {
	const { board, layer } = world((made) => {
		made.issues.file({ id: "a", title: "Filed first" }, person(BEA, 2), "k1")
	})
	const asked: Array<string> = []
	const { list } = board.issues
	Object.assign(board.issues, {
		list: (...args: Parameters<typeof list>) => {
			asked.push(JSON.stringify(args))
			return list(...args)
		},
	})
	const late = ReadDisplay.toLayer(
		Effect.succeed(() => Effect.promise(() => Promise.resolve(display))),
	)
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(stage, {})
		yield* page.expect(Locator.text("Filed first")).toExist()
	}).pipe(Effect.scoped, Effect.provide(late.pipe(Layer.provideMerge(layer))), Effect.runPromise)
	return asked
}

// UIX-5: the page asked for the list as it starts, then again as its person had left it
describe("the issue list's first read", () => {
	const KEPT: DisplayKept = {
		hidden: [],
		grouping: null,
		ordering: "oldest",
		subGrouping: null,
		subIssues: false,
		emptyGroups: false,
		folded: [],
	}

	it("asks for the list once, as this browser keeps it shown", async () => {
		const asked = await readsWith(KEPT, AllIssues)
		assert.strictEqual(asked.length, 1, asked.join("\n"))
		assert.include(asked[0], '"order":"oldest"')
	})

	it("asks the board's columns as many times with a kept Display as with none", async () => {
		const plain = await readsWith(null, IssuesBoard)
		const kept = await readsWith(KEPT, IssuesBoard)
		assert.strictEqual(kept.length, plain.length, kept.join("\n"))
	})
})

describe("the issue list, by keyboard", () => {
	it("opens the focused issue on Enter, as its keymap says", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Fix the login", status: "todo" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			// the first j lands on the status group's heading, the next on its one row
			const list = HtmlLocator.role("treegrid", { name: "Issues" })
			yield* page.keydown(list, "j")
			yield* page.keydown(list, "j")
			yield* page.keydown(list, "Enter")
			const at = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(
				[at._tag, at._tag === "Issue" ? at.params.key : null],
				["Issue", "KIR-1"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN in a bug bash: F on the issue list did nothing; Filter was reached only by the pointer. F
// opens the Filter menu at its fields, as the keys sheet says
describe("the issue list's F", () => {
	it("opens the Filter menu, at its fields", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Fix the login" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.press("f", { code: "KeyF" })
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Status" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Priority" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN in a bug bash: with the pointer on a row and no row focused by keys, S, x and Enter did
// nothing for that row. The pointer's row is what the keys act on until j or k moves focus
const filed = () =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "First one" }, person(BEA, 2), "k1")
		board.issues.file({ id: "issue_b", title: "Second one" }, person(BEA, 3), "k2")
	})
const pointAt = (title: string) => HtmlLocator.role("row", { name: new RegExp(title, "u") })

describe("the issue list's row under the pointer", () => {
	it("takes S: its status picker opens, and a pick sets that row's status", async () => {
		const { board, layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("First one")).toExist()
			yield* page.fire(pointAt("First one"), "pointerenter", { pointerType: "mouse" })
			yield* page.press("s", { code: "KeyS" })
			yield* page.click(HtmlLocator.role("menuitem", { name: /Done/u }))
			assert.strictEqual(board.issues.get("issue_a")?.status, "done")
			assert.strictEqual(board.issues.get("issue_b")?.status, "backlog")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes x, and Enter opens it", async () => {
		const { layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("First one")).toExist()
			yield* page.fire(pointAt("First one"), "pointerenter", { pointerType: "mouse" })
			yield* page.press("x", { code: "KeyX" })
			yield* page.expect(pointAt("First one")).toHaveAttribute("aria-selected", "true")
			yield* page.expect(pointAt("Second one")).toHaveAttribute("aria-selected", "false")
			yield* page.press("Enter", { code: "Enter" })
			const at = yield* Router.currentRoute(AppRoute)
			assert.strictEqual(at._tag, "Issue")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	// SEEN by the tester, 12 of 12: x over a hovered row selects it, and Escape did not clear it,
	// because Escape was heard only when a row had keyboard focus
	it("takes Escape from anywhere on the page: the selection is cleared", async () => {
		const { layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("First one")).toExist()
			yield* page.fire(pointAt("First one"), "pointerenter", { pointerType: "mouse" })
			yield* page.press("x", { code: "KeyX" })
			yield* page.expect(pointAt("First one")).toHaveAttribute("aria-selected", "true")
			yield* page.press("Escape", { code: "Escape" })
			yield* page.expect(pointAt("First one")).toHaveAttribute("aria-selected", "false")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves Escape to a dialog: the selection stays", async () => {
		const { layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("First one")).toExist()
			yield* page.fire(pointAt("First one"), "pointerenter", { pointerType: "mouse" })
			yield* page.press("x", { code: "KeyX" })
			yield* page.click(HtmlLocator.role("button", { name: "New issue" }))
			yield* page.press("Escape", { code: "Escape" })
			// the dialog holds the page: the list never hears it
			yield* page.expectIgnored()
			yield* TestHost.settle
			yield* page.expect(pointAt("First one")).toHaveAttribute("aria-selected", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in review: with New issue focused and the mouse resting on a row, Enter opened the row
	// and the button was never pressed
	it("leaves Enter and its keys to a focused button outside the list", async () => {
		const { layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("First one")).toExist()
			yield* page.focus(HtmlLocator.role("button", { name: "New issue" }))
			// as the browser does: an element's focus passes the window first
			yield* TestGlobalEvents.fire("window", "focus")
			yield* page.fire(pointAt("First one"), "pointerenter", { pointerType: "mouse" })
			yield* page.press("Enter", { code: "Enter" })
			yield* page.expectIgnored()
			yield* page.press("s", { code: "KeyS" })
			yield* page.expectIgnored()
			yield* TestHost.settle
			const at = yield* Router.currentRoute(AppRoute)
			assert.notStrictEqual(at._tag, "Issue")
			yield* page.expect(HtmlLocator.role("menuitem", { name: /Done/u })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, TestGlobalEvents.layer)),
			Effect.runPromise,
		)
	})
})

describe("the issue list's row", () => {
	// SEEN: a row ended with its date, a wide gap, then the assignee at the edge; the assignee comes
	// before the date, and the date ends the row. The often-empty cells (due date, delegate) come
	// before the project, so the project, the assignee and the date end the row together (RowEnd)
	it("ends with the project, the assignee, then the day it was filed", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Ship it", assignee: BEA, due: 20_261_220 },
				person(BEA, 2),
				"k1",
			)
		})
		// what each of the row's cells after its title says it is: "Project", "Assignee", "Created"
		let cells: ReadonlyArray<string> = []
		const row = Locator.make("the row of Ship it", (root) => {
			const rows = Locator.elements(root).filter(
				(node) => node.attrs?.["role"] === "row" && Locator.textOf(node).includes("Ship it"),
			)
			cells = rows.flatMap((found) =>
				Locator.elements(found).flatMap((node) =>
					node.attrs?.["role"] === "gridcell" && /^[A-Z][a-z ]+: /u.test(Locator.textOf(node))
						? [Locator.textOf(node).split(":")[0] ?? ""]
						: [],
				),
			)
			return rows
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(row).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// label(s) and what a row often leaves empty first, then the project, the assignee and the dates
		assert.deepStrictEqual(cells.slice(-5), [
			"Delegate",
			"Project",
			"Assignee",
			"Due date",
			"Created",
		])
	})
})

// KIR-264: "My issues" is gone: the Issues page is what is mine in four ways, then the whole list.
// Its pills, in order: Assigned, Created, Subscribed, Activity, All. The one lit is the address's.
const IssuesAt = (list: "all" | "mine", mine: "assigned" | "created" | "subscribed" | "activity") =>
	Html.component({
		name: "IssuesAt",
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
										props: { project: null, list, mine, layout: "list" },
									}),
							}),
					}),
			}),
	})

describe("the Issues page's pills", () => {
	it("are Assigned, Created, Subscribed, Activity and All; Assigned is lit on the personal page", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(IssuesAt("mine", "assigned"), {})
			const pills = page.root
				.all(HtmlLocator.role("radio"))
				.map((node) => Locator.textOf(node).trim())
			assert.deepStrictEqual(pills, ["Assigned", "Created", "Subscribed", "Activity", "All"])
			yield* page
				.expect(HtmlLocator.role("radio", { name: "Assigned" }))
				.toHaveAttribute("aria-checked", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("light All on the whole list, and Created changes the address and lists what I filed", async () => {
		const { layer } = world((made) => {
			made.people.invite("sam@example.com", person(BEA, 1))
			made.people.join("sam@example.com", "Sam", person("sam@example.com", 2))
			made.issues.file({ id: "mine", title: "I filed this" }, person(BEA, 3), "k1")
			made.issues.file(
				{ id: "theirs", title: "Sam filed this" },
				person("sam@example.com", 4),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const router = yield* Router.Router
			const all = yield* HtmlPlay.make(IssuesAt("all", "assigned"), {})
			yield* all
				.expect(HtmlLocator.role("radio", { name: "All" }))
				.toHaveAttribute("aria-checked", "true")
			yield* all.expect(Locator.text("Sam filed this")).toExist()
			yield* all.click(HtmlLocator.role("radio", { name: "Created" }))
			yield* TestHost.settle
			assert.match(router.location().url, /\/my-issues\?tab=created$/u)
			const created = yield* HtmlPlay.make(IssuesAt("mine", "created"), {})
			yield* created.expect(Locator.text("I filed this")).toExist()
			yield* created.expect(Locator.text("Sam filed this")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

// SEEN (KIR-1403): a group folded on the issue list was open again when the person came back
describe("the issue list's folded groups", () => {
	const seeded = () =>
		world((made) => {
			made.issues.file({ id: "a", title: "Going", status: "in_progress" }, person(BEA, 2), "k1")
			made.issues.file({ id: "b", title: "Finished", status: "done" }, person(BEA, 2), "k2")
		})

	it("are folded again when this browser comes back to the list", async () => {
		const { layer } = seeded()
		const kept = ReadDisplay.toLayer(
			Effect.succeed(() =>
				Effect.succeed({
					hidden: [],
					grouping: null,
					ordering: null,
					subGrouping: null,
					subIssues: true,
					emptyGroups: false,
					folded: ["done"],
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Going")).toExist()
			yield* page.expect(Locator.text("Finished")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(kept.pipe(Layer.provideMerge(layer))), Effect.runPromise)
	})

	it("are kept by this browser as they are folded", async () => {
		const { layer } = seeded()
		const keptAs: Array<ReadonlyArray<string>> = []
		const keeping = KeepDisplay.toLayer(
			Effect.succeed(({ kept }) =>
				Effect.sync(() => {
					keptAs.push(kept.folded)
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Finished")).toExist()
			yield* page.click(
				Locator.make("the Done group's heading", (root) =>
					Locator.elements(root).filter(
						(node) => node.attrs?.["role"] === "gridcell" && /^Done/u.test(Locator.textOf(node)),
					),
				),
			)
			yield* page.expect(Locator.text("Finished")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(keeping.pipe(Layer.provideMerge(layer))),
			Effect.runPromise,
		)
		assert.deepStrictEqual(keptAs.at(-1), ["done"])
	})
})

it("offers a way back instead of creation in a missing project", async () => {
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(ProjectIssues, {})
		yield* page.expect(Locator.text("There's no such project")).toExist()
		yield* page
			.expect(HtmlLocator.role("link", { name: "Go to Projects" }))
			.toHaveAttribute("href", "/projects")
		yield* page.expect(HtmlLocator.role("button", { name: /^New (issue|doc|table)/u })).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
})
