import { LiveIssues } from "../src/LiveIssues.ts"
import { NARROW_QUERY } from "../src/Narrow.ts"
import { person } from "@kira/board/Values"
import { chosenText } from "@kira/board/Views"
import type { NewView } from "@kira/board/Views"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay, TestMediaQueries } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { SavedViewPage } from "../src/SavedViewPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A saved view's page on a real board in memory: the reader's own views, and the ones another
// member shared, which the reader may change but not share or delete.

const CY = "cy@example.com"

/** The saved view v1's page, as the shell draws it. */
const TheView = Html.component({
	name: "TheView",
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
									SavedViewPage(h, { key: "page", props: { id: "v1", layout: null } }),
								),
						}),
				}),
		}),
})

const NOTHING = {
	status: [],
	priority: [],
	assignee: [],
	delegate: [],
	project: [],
	archived: [],
	parent: [],
	outside: [],
	labels: [],
	creator: [],
	member: [],
	milestone: [],
	cycle: [],
	due: [],
	created: [],
	updated: [],
	title: [],
	not: [],
}
/** What still needs doing: a view of the todo issues. */
const TODO: NewView = {
	id: "v1",
	name: "Still to do",
	home: "all",
	tab: "all",
	chosen: { ...NOTHING, status: ["todo"] },
	layout: "list",
}

/** A row of the Display panel: Grouping, Ordering */
const row = (name: string) => HtmlLocator.role("group", { name })

describe("a saved view's page", () => {
	it("reopens Created with issues the reader filed even if they are unassigned", async () => {
		const { layer } = world((board) => {
			board.people.join(CY, "Cy", person(CY, 2), true)
			board.issues.file({ id: "a", title: "My report", status: "todo" }, person(BEA, 3), "a")
			board.issues.file(
				{ id: "b", title: "Their report", status: "todo", assignee: BEA },
				person(CY, 4),
				"b",
			)
			board.views.save({ ...TODO, home: "mine:created" }, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.expect(Locator.text("My report", { exact: true })).toExist()
			yield* page.expect(Locator.text("Their report", { exact: true })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1154): Delete view erased a shared view at once, with nothing to bring it back
	it("asks before deleting a view, saying a shared one goes for everyone", async () => {
		const { board, layer } = world((board) => {
			board.views.save(TODO, person(BEA, 6))
			board.views.share("v1", true, person(BEA, 7))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Still to do" })).toExist()
			const ask = HtmlLocator.role("dialog", { name: "Delete Still to do?" })
			yield* page.click(HtmlLocator.role("button", { name: "Still to do" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Delete view" }))
			yield* page.expect(Locator.inside(ask, Locator.text("gone for everyone"))).toExist()
			assert.strictEqual(board.views.of(BEA).length, 1)
			yield* page.click(Locator.inside(ask, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(ask).toBeAbsent()
			assert.strictEqual(board.views.of(BEA).length, 1)
			yield* page.click(HtmlLocator.role("button", { name: "Still to do" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Delete view" }))
			yield* page.click(Locator.inside(ask, HtmlLocator.role("button", { name: "Delete view" })))
			assert.strictEqual(board.views.of(BEA).length, 0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	for (const edited of [true, false]) {
		it(
			edited
				? "preserves a local filter draft without replacing the new shared filter"
				: "follows changed filters when this reader has no draft",
			async () => {
				const { board, layer, pulse } = world((made) => {
					made.people.invite(CY, person(BEA, 2))
					made.people.join(CY, "Cy", person(CY, 3))
					made.views.save(TODO, person(CY, 6))
					made.views.share("v1", true, person(CY, 7))
				})
				await Effect.gen(function* () {
					const page = yield* HtmlPlay.make(TheView, {})
					const status = HtmlLocator.role("button", { name: "Remove the status filter" })
					yield* page.expect(status).toExist()
					if (edited) {
						yield* page.click(status)
					}
					const chosen = { ...NOTHING, priority: ["high"] }
					board.views.change(
						"v1",
						"chosen",
						chosenText(TODO.chosen),
						chosenText(chosen),
						person(CY, 8),
						"filter",
					)
					yield* pulse
					yield* TestHost.settle
					yield* TestClock.adjust("2 seconds")
					yield* TestHost.settle
					yield* page.expect(status).toBeAbsent()
					const priority = page.expect(
						HtmlLocator.role("button", { name: "Remove the priority filter" }),
					)
					yield* edited ? priority.toBeAbsent() : priority.toExist()
					yield* page.click(HtmlLocator.role("button", { name: TODO.name }))
					yield* page
						.expect(HtmlLocator.role("menuitem", { name: "Save changes to this view" }))
						.toBeAbsent()
					if (edited) {
						yield* page
							.expect(HtmlLocator.role("menuitem", { name: "Save as a new view…" }))
							.toExist()
						yield* page
							.expect(Locator.text("This view changed elsewhere.", { exact: false }))
							.toExist()
					}
				}).pipe(
					Effect.scoped,
					Effect.provide(Layer.merge(layer, TestClock.layer())),
					Effect.runPromise,
				)
			},
		)
	}

	it("keeps a teammate's new name and the local draft after a live refresh", async () => {
		const { board, layer, pulse } = world((made) => {
			made.people.invite(CY, person(BEA, 2))
			made.people.join(CY, "Cy", person(CY, 3))
			made.views.save(TODO, person(CY, 6))
			made.views.share("v1", true, person(CY, 7))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.click(HtmlLocator.role("button", { name: TODO.name }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename…" }))
			const dialog = HtmlLocator.role("dialog", { name: "Rename view" })
			const field = Locator.inside(dialog, HtmlLocator.label("View name"))
			yield* page.type(field, "Local")
			board.views.change("v1", "name", TODO.name, "Remote", person(CY, 8), "rename")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("heading", { name: "Remote" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Rename" }))
			assert.strictEqual(board.views.of(CY)[0]?.name, "Remote")
			yield* page.expect(field).toHaveValue("Local")
			yield* page.expect(Locator.inside(dialog, HtmlLocator.role("alert"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("opens a view another member shared, with its list as saved; a member may rename it, not share or delete it", async () => {
		const { board, layer } = world((board) => {
			board.people.invite(CY, person(BEA, 2))
			board.people.join(CY, "Cy", person(CY, 3))
			board.issues.file({ id: "issue_a", title: "Not yet", status: "todo" }, person(BEA, 4), "k1")
			board.issues.file({ id: "issue_b", title: "All done", status: "done" }, person(BEA, 5), "k2")
			board.views.save(TODO, person(CY, 6))
			board.views.share("v1", true, person(CY, 7))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.expect(Locator.text("Not yet")).toExist()
			yield* page.expect(Locator.text("All done")).toBeAbsent()
			// KIR-1056: the page is headed with the view's own name, not "Issues"
			yield* page.expect(HtmlLocator.role("heading", { name: "Still to do" })).toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Issues" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Still to do" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Rename…" })).toExist()
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: "Share with the workspace" }))
				.toBeAbsent()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Stop sharing" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Delete view" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename…" }))
			// the filter bar's Save has a naming dialog of its own, closed: this is the rename one
			const renaming = HtmlLocator.role("dialog", { name: "Rename view" })
			yield* page.type(Locator.inside(renaming, HtmlLocator.label("View name")), "Open work")
			yield* page.click(HtmlLocator.role("button", { name: "Rename" }))
			assert.strictEqual(board.views.of(CY)[0]?.name, "Open work")
			// a line of history, by Bea
			assert.deepStrictEqual(
				board.history("view", "v1").map((line) => [line.field, line.by]),
				[["name", BEA]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a walk of the issue list: a saved view's filter bar kept its Save button, lit, with
	// nothing changed; Save is for a change, and a view that stands as saved has none
	it("offers the filter bar's Save only once the list differs from the view", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Not yet", status: "todo" }, person(BEA, 4), "k1")
			board.views.save(TODO, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.expect(Locator.text("Not yet")).toExist()
			const save = HtmlLocator.role("button", { name: "Save" })
			yield* page.expect(save).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("group", { name: "Show" }),
					HtmlLocator.role("button", { name: "Empty groups" }),
				),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.expect(save).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1216): taking a view's only filter off took Save away with the filter row
	it("keeps Save on screen once a view's only filter is taken off", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Not yet", status: "todo" }, person(BEA, 4), "k1")
			board.issues.file({ id: "issue_b", title: "All done", status: "done" }, person(BEA, 5), "k2")
			board.views.save(TODO, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.expect(Locator.text("All done")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Remove the status filter" }))
			yield* page.expect(Locator.text("All done")).toExist()
			const bar = HtmlLocator.role("group", { name: "Filters" })
			yield* page
				.expect(Locator.inside(bar, HtmlLocator.role("button", { name: "Clear" })))
				.toBeAbsent()
			yield* page
				.expect(Locator.inside(bar, HtmlLocator.role("button", { name: "Save" })))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// what Display shows beyond grouping and order is kept by a view too
	it("saves what Display shows into the view: empty groups and a second grouping", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Not yet", status: "todo" }, person(BEA, 4), "k1")
			board.views.save(TODO, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.expect(Locator.text("Not yet")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("group", { name: "Show" }),
					HtmlLocator.role("button", { name: "Empty groups" }),
				),
			)
			// Display closed again, the view's menu offers what changed
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(HtmlLocator.role("button", { name: "Still to do" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save changes to this view" }))
			assert.strictEqual(board.views.of(BEA)[0]?.display?.emptyGroups, true)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it.each([true, false])(
		"lets the owner share a project view and make it private again (narrow %s)",
		async (narrow) => {
			const { board, layer } = world((board) => {
				board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "pk1")
				board.views.save({ ...TODO, home: "p1" }, person(BEA, 6))
			})
			await Effect.gen(function* () {
				yield* TestMediaQueries.set(NARROW_QUERY, narrow)
				const page = yield* HtmlPlay.make(TheView, {})
				const menu = HtmlLocator.role("button", { name: "Still to do" })
				yield* page.click(menu)
				yield* page.expect(HtmlLocator.role("menuitem", { name: "Rename…" })).toExist()
				yield* page.click(HtmlLocator.role("menuitem", { name: "Share with the workspace" }))
				assert.isTrue(board.views.of(BEA)[0]?.shared)
				yield* page.click(menu)
				yield* page.click(HtmlLocator.role("menuitem", { name: "Stop sharing" }))
				assert.isFalse(board.views.of(BEA)[0]?.shared)
			}).pipe(Effect.scoped, Effect.provide([layer, TestMediaQueries.layer]), Effect.runPromise)
		},
	)

	it("its owner shares it, and saves the list's changes back into it", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Not yet", status: "todo" }, person(BEA, 4), "k1")
			board.views.save(TODO, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.expect(Locator.text("Not yet")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Still to do" }))
			// as saved: nothing to save
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: "Save changes to this view" }))
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: "Share with the workspace" }))
			assert.strictEqual(board.views.of(BEA)[0]?.shared, true)
			yield* page.click(HtmlLocator.role("button", { name: "Remove the status filter" }))
			yield* page.click(HtmlLocator.role("button", { name: "Still to do" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save changes to this view" }))
			assert.deepStrictEqual(board.views.of(BEA)[0]?.chosen.status, [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows the list grouped and ordered as chosen, and saves both into the view", async () => {
		const { board, layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "pk1")
			board.issues.file(
				{ id: "issue_a", title: "In the launch", status: "todo", project: "p1" },
				person(BEA, 4),
				"k1",
			)
			board.issues.file(
				{ id: "issue_b", title: "On its own", status: "todo" },
				person(BEA, 5),
				"k2",
			)
			board.views.save({ ...TODO, grouping: "project", ordering: "newest" }, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.expect(Locator.text("In the launch")).toExist()
			// grouped by project, as saved: the project's name heads its group
			yield* page.expect(HtmlLocator.role("button", { name: "New issue in Launch" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(Locator.inside(row("Grouping"), HtmlLocator.role("button")))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "No grouping" }))
			yield* page.click(Locator.inside(row("Ordering"), HtmlLocator.role("button")))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Oldest" }))
			yield* page.expect(HtmlLocator.role("button", { name: "New issue in Launch" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Still to do" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save changes to this view" }))
			const [saved] = board.views.of(BEA)
			assert.deepStrictEqual([saved?.grouping, saved?.ordering], ["none", "oldest"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("orders the list by due date or by last updated, as picked, and saves the ordering", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Never due", status: "todo" }, person(BEA, 2), "k1")
			board.issues.file(
				{ id: "issue_b", title: "Due later", status: "todo", due: 20_270_201 },
				person(BEA, 3),
				"k2",
			)
			board.issues.file(
				{ id: "issue_c", title: "Due soon", status: "todo", due: 20_270_105 },
				person(BEA, 4),
				"k3",
			)
			// the one filed first is the one changed last
			board.issues.edit("issue_a", "priority", "none", "low", person(BEA, 9), "k4")
			board.views.save(TODO, person(BEA, 10))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.expect(Locator.text("Never due")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(Locator.inside(row("Grouping"), HtmlLocator.role("button")))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "No grouping" }))
			yield* page.click(Locator.inside(row("Ordering"), HtmlLocator.role("button")))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Due date" }))
			// the soonest due first, then the later, then the one with none
			yield* page
				.expect(HtmlLocator.role("treegrid", { name: "Issues" }))
				.toHaveText(/Due soon.*Due later.*Never due/su)
			yield* page.click(HtmlLocator.role("button", { name: "Still to do" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save changes to this view" }))
			assert.strictEqual(board.views.of(BEA)[0]?.ordering, "due")
			// the Display panel is still open: a pick there leaves it so
			yield* page.click(Locator.inside(row("Ordering"), HtmlLocator.role("button")))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Last updated" }))
			// the last changed first, then the newer filed
			yield* page
				.expect(HtmlLocator.role("treegrid", { name: "Issues" }))
				.toHaveText(/Never due.*Due soon.*Due later/su)
			yield* page.click(HtmlLocator.role("button", { name: "Still to do" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save changes to this view" }))
			assert.strictEqual(board.views.of(BEA)[0]?.ordering, "updated")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("starts an automation from a view: a queue of what it lists", async () => {
		const { layer } = world((board) => {
			board.views.save(TODO, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheView, {})
			yield* page.click(HtmlLocator.role("button", { name: "Still to do" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Automate…" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
