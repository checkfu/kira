import { person } from "@kira/board/Values"
import { Refused } from "@kira/board/Refused"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { notFiled, SUB_DRAG } from "../src/issue/SubIssues.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { FileIssue } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An issue's sub-issues on a real board in memory: the part keeps what is typed and files
// the new issue itself.

/** The first issue's page as the shell draws it. */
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

const field = HtmlLocator.label("New sub-issue")

/** A filing that fails, as with the workspace away. */
const down = () => Effect.fail(new Refused({ tag: "Unavailable", message: "Not now." }))

describe("an issue's sub-issues", () => {
	it("change a sub-issue's status from its row, without leaving the page", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.file(
				{ id: "issue_b", title: "Write the notes", parent: "issue_a" },
				person(BEA, 3),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("0 of 1 done")).toExist()
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("region", { name: "Sub-issues" }),
					HtmlLocator.role("button", { name: "Status: Backlog" }),
				),
			)
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Done" }))
			assert.strictEqual(board.issues.get("issue_b")?.status, "done")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1291): an archived parent's page had no Sub-issues at all, though its
	// sub-issues were archived with it and its purge was refused for them
	it("an archived issue still lists the sub-issues archived with it", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.file(
				{ id: "issue_b", title: "Write the notes", parent: "issue_a" },
				person(BEA, 3),
				"k2",
			)
			board.issues.edit("issue_a", "archived", false, true, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Sub-issues" }),
						Locator.text("Write the notes"),
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("move a sub-issue by dragging its row onto another: above the middle puts it before, below, after", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			for (const [n, title] of ["First", "Second", "Third"].entries()) {
				board.issues.file(
					{ id: `s${n}`, title, parent: "issue_a" },
					person(BEA, 3 + n),
					`k${3 + n}`,
				)
			}
		})
		const order = () => board.issues.subIssuesOf("issue_a").map((sub) => sub.title)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			const row = (title: string) =>
				Locator.inside(
					HtmlLocator.role("region", { name: "Sub-issues" }),
					HtmlLocator.role("link", { name: new RegExp(title, "u") }),
				)
			const dropOn = (title: string, id: string, y: number) =>
				page.drop(row(title), { data: { [SUB_DRAG]: id }, y, height: 20 })
			yield* page.expect(row("Third")).toExist()
			// Third onto the top half of First: before it
			yield* dropOn("First", "s2", 4)
			assert.deepStrictEqual(order(), ["Third", "First", "Second"])
			// Third onto the bottom half of Second: after it
			yield* dropOn("Second", "s2", 16)
			assert.deepStrictEqual(order(), ["First", "Second", "Third"])
			// onto itself, or a thing that is not a sub-issue's row: nothing
			yield* dropOn("Third", "s2", 4)
			assert.deepStrictEqual(order(), ["First", "Second", "Third"])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("move a sub-issue up or down with Alt and the arrow keys, keeping the key on it", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			for (const [n, title] of ["First", "Second", "Third"].entries()) {
				board.issues.file(
					{ id: `s${n}`, title, parent: "issue_a" },
					person(BEA, 3 + n),
					`k${3 + n}`,
				)
			}
		})
		const order = () => board.issues.subIssuesOf("issue_a").map((sub) => sub.title)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			const link = (title: string) => HtmlLocator.role("link", { name: new RegExp(title, "u") })
			yield* page.expect(link("Third")).toExist()
			yield* page.keydown(link("Third"), "ArrowUp", { alt: true })
			assert.deepStrictEqual(order(), ["First", "Third", "Second"])
			yield* page.keydown(link("Third"), "ArrowUp", { alt: true })
			assert.deepStrictEqual(order(), ["Third", "First", "Second"])
			// at the top, up does nothing; down moves it back
			yield* page.keydown(link("Third"), "ArrowUp", { alt: true })
			assert.deepStrictEqual(order(), ["Third", "First", "Second"])
			yield* page.keydown(link("Third"), "ArrowDown", { alt: true })
			assert.deepStrictEqual(order(), ["First", "Third", "Second"])
			yield* page.keydown(link("Third"), "ArrowDown", { alt: true })
			yield* page.keydown(link("Third"), "ArrowDown", { alt: true })
			assert.deepStrictEqual(order(), ["First", "Second", "Third"])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("each row says how urgent it is and whose, so the list reads without opening them", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.file(
				{
					id: "issue_b",
					title: "Write the notes",
					parent: "issue_a",
					priority: "high",
					assignee: BEA,
				},
				person(BEA, 3),
				"k2",
			)
			board.issues.file(
				{ id: "issue_c", title: "Cut the tag", parent: "issue_a" },
				person(BEA, 4),
				"k3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(HtmlLocator.role("link", { name: /Write the notes/ })).toExist()
			const inSubIssues = (name: string) =>
				Locator.inside(HtmlLocator.role("region", { name: "Sub-issues" }), HtmlLocator.label(name))
			yield* page.expect(inSubIssues("High")).toHaveCount(1)
			yield* page.expect(inSubIssues("Bea")).toHaveCount(1)
			// the row that has neither says nothing of them
			yield* page.expect(inSubIssues("No priority")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("adds one under the issue, shows it, and keeps the field open for the next", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add sub-issues" }))
			yield* page.type(field, "Write the notes")
			yield* page.submit(field)
			const subs = board.issues.subIssuesOf("issue_a")
			assert.deepStrictEqual(
				subs.map((sub) => sub.title),
				["Write the notes"],
			)
			yield* page.expect(HtmlLocator.role("heading", { name: "Sub-issues" })).toExist()
			yield* page.expect(Locator.text("0 of 1 done")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /Write the notes/ })).toExist()
			yield* page.expect(field).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("one that could not be filed is back in the field, with why", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		})
		const services = Layer.merge(withOutside(layer), FileIssue.toLayer(Effect.succeed(down)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add sub-issues" }))
			yield* page.type(field, "Write the notes")
			yield* page.submit(field)
			assert.lengthOf(board.issues.subIssuesOf("issue_a"), 0)
			yield* page.expect(field).toHaveValue("Write the notes")
			yield* page.expect(HtmlLocator.role("alert")).toHaveText("Not now.")
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("names the one not filed when the next is already being typed", () => {
		assert.strictEqual(
			notFiled("Not now.", "Write the notes"),
			"Not now. Not added: Write the notes",
		)
	})

	it("closes the field on Escape and files nothing", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add sub-issues" }))
			yield* page.type(field, "Never mind")
			yield* page.keydown(field, "Escape")
			yield* page.expect(field).toBeAbsent()
			assert.lengthOf(board.issues.subIssuesOf("issue_a"), 0)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is one small control and no heading until there is one", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Add sub-issues" })).toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Sub-issues" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("shows the ones it has and how many are done", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.file(
				{ id: "issue_b", title: "A part", parent: "issue_a", status: "done" },
				person(BEA, 3),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(HtmlLocator.role("link", { name: /A part/ })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("an archived issue offers no way to add one", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "archived", false, true, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Add sub-issues" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: the field had the caret the first time it opened and never again, so Escape could not
	// close it and the title typed went nowhere
	it("has the caret each time the field opens, and Escape shuts it", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		})
		const add = HtmlLocator.role("button", { name: "Add sub-issues" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(add)
			yield* page.expect(field).toBeFocused()
			yield* page.keydown(field, "Escape")
			yield* page.expect(field).toBeAbsent()
			yield* page.click(add)
			yield* page.expect(field).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
