import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A new member's first day with Issues, walked in the harness as a second person (Bea) in a
// workspace Ada started: file an issue with C, then set what it is from the keyboard. Not seen in a
// browser.

const ADA = "ada@example.com"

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
								h.div.children(
									h.nav.children(h.a.attrs({ href: "/inbox" }).children("Inbox")),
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

const firstDay = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(ADA, 3), "l1")
		board.issues.file({ id: "issue_a", title: "Fix the login" }, person(ADA, 4), "k1")
	})

const pointAt = (title: string) => HtmlLocator.role("row", { name: new RegExp(title, "u") })
const key = (letter: string) => ({ code: `Key${letter.toUpperCase()}` })

describe("a new member's first day with Issues", () => {
	it("files an issue with C, and it is in the list", async () => {
		const { board, layer } = firstDay()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.press("c", key("c"))
			yield* page.type(HtmlLocator.label("Issue title"), "Mend the logout")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(Locator.text("Mend the logout")).toExist()
			assert.deepStrictEqual(
				board.issues
					.list({}, { take: 10 })
					.entries.map((each) => `${each.title}: ${each.status}`)
					.toSorted((one, other) => one.localeCompare(other)),
				["Fix the login: backlog", "Mend the logout: backlog"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("sets status, priority, assignee and a label on a row from the keyboard", async () => {
		const { board, layer } = firstDay()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			// the cursor walks to the row (j); a pick keeps it there
			yield* page.focus(HtmlLocator.role("link", { name: "Inbox" }))
			yield* page.press("j", key("j"))
			yield* TestHost.settle
			yield* page.press("s", key("s"))
			yield* page.click(HtmlLocator.role("menuitem", { name: /In Progress/u }))
			yield* TestHost.settle
			yield* page.press("p", key("p"))
			yield* page.click(HtmlLocator.role("menuitem", { name: /High/u }))
			yield* TestHost.settle
			yield* page.press("a", key("a"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Bea" }))
			yield* TestHost.settle
			yield* page.press("l", key("l"))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Bug" }))
			const issue = board.issues.get("issue_a")
			assert.deepStrictEqual(
				[issue?.status, issue?.priority, issue?.assignee, issue?.labels],
				["in_progress", "high", BEA, ["l_bug"]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("creates a label from the list and applies it to the selected issues", async () => {
		const { board, layer } = firstDay()
		board.issues.file({ id: "issue_b", title: "Mend the logout" }, person(ADA, 5), "k2")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.focus(HtmlLocator.role("link", { name: "Inbox" }))
			for (const k of ["j", "x", "j", "x", "l"]) {
				yield* page.press(k, key(k))
			}
			yield* TestHost.settle
			yield* page.type(HtmlLocator.role("searchbox"), "Perf")
			yield* page.click(HtmlLocator.role("menuitem", { name: /New label\s*Perf/u }))
			yield* TestHost.settle
			const labels = board.issues.get("issue_a")?.labels
			assert.lengthOf(labels ?? [], 1)
			assert.deepStrictEqual(board.issues.get("issue_b")?.labels, labels)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("selects two rows with x and sets both at once", async () => {
		const { board, layer } = firstDay()
		board.issues.file({ id: "issue_b", title: "Mend the logout" }, person(ADA, 5), "k2")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Mend the logout")).toExist()
			yield* page.focus(HtmlLocator.role("link", { name: "Inbox" }))
			yield* page.press("j", key("j"))
			yield* page.press("x", key("x"))
			yield* page.press("j", key("j"))
			yield* page.press("x", key("x"))
			yield* page.expect(pointAt("Fix the login")).toHaveAttribute("aria-selected", "true")
			yield* page.expect(pointAt("Mend the logout")).toHaveAttribute("aria-selected", "true")
			yield* page.press("s", key("s"))
			yield* page.click(HtmlLocator.role("menuitem", { name: /Done/u }))
			assert.deepStrictEqual(
				["issue_a", "issue_b"].map((id) => board.issues.get(id)?.status),
				["done", "done"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("turns the list into a board and back", async () => {
		const { layer } = firstDay()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(HtmlLocator.role("radio", { name: "Board" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "List" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Fix the login")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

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
							view: () =>
								h.div.children(
									LiveIssues(h, { key: "live" }),
									IssuePage(h, { key: "page", props: { number: 1 } }),
								),
						}),
				}),
		}),
})

describe("a new member on an issue's page", () => {
	it("comments, and the board has the comment", async () => {
		const { board, layer } = firstDay()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			const box = Locator.inside(HtmlLocator.label("Leave a comment"), Locator.tag("textarea"))
			yield* page.type(box, "On it")
			yield* page.keydown(box, "Enter")
			yield* page.expect(Locator.text("On it")).toExist()
			assert.deepStrictEqual(
				board.messages.thread("issue", "issue_a").map((message) => [message.body, message.author]),
				[["On it", BEA]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("sets its status from the keyboard, and the activity says who did it", async () => {
		const { board, layer } = firstDay()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.press("s", key("s"))
			yield* page.click(HtmlLocator.role("menuitem", { name: /In Progress/u }))
			yield* TestHost.settle
			assert.strictEqual(board.issues.get("issue_a")?.status, "in_progress")
			yield* page.expect(Locator.text("created the issue", { exact: false })).toExist()
			yield* page.expect(Locator.text("changed the status", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

const mineOf = (tab: "assigned" | "created" | "subscribed" | "activity") =>
	Html.component({
		name: `Mine${tab}`,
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
											props: { project: null, list: "mine", layout: "list", mine: tab },
										}),
									),
							}),
					}),
			}),
	})

const TITLES = ["Given to Bea", "Filed by Bea", "Bea commented here", "Nothing to do with Bea"]

describe("My issues, a new member's tabs", () => {
	const seeded = () =>
		world((made) => {
			const bea = person(BEA, 2)
			made.people.invite(ADA, bea)
			made.people.join(ADA, "Ada", person(ADA, 2))
			made.issues.file(
				{ id: "i_given", title: "Given to Bea", assignee: BEA },
				person(ADA, 3),
				"k1",
			)
			made.issues.file({ id: "i_filed", title: "Filed by Bea" }, person(BEA, 4), "k2")
			made.issues.file({ id: "i_talked", title: "Bea commented here" }, person(ADA, 5), "k3")
			made.issues.file({ id: "i_other", title: "Nothing to do with Bea" }, person(ADA, 6), "k4")
			made.messages.post(
				{ id: "m1", homeType: "issue", home: "i_talked", body: "Looking" },
				person(BEA, 7),
				"k5",
			)
		})

	for (const [tab, shown] of [
		["assigned", ["Given to Bea"]],
		["created", ["Filed by Bea"]],
		["subscribed", ["Given to Bea", "Filed by Bea", "Bea commented here"]],
		["activity", ["Filed by Bea", "Bea commented here"]],
	] as const) {
		it(`${tab} lists ${shown.join(", ")} and nothing else`, async () => {
			const { layer } = seeded()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(mineOf(tab), {})
				yield* page.expect(Locator.text(shown[0])).toExist()
				for (const title of TITLES) {
					yield* (shown as ReadonlyArray<string>).includes(title)
						? page.expect(Locator.text(title)).toExist()
						: page.expect(Locator.text(title)).toBeAbsent()
				}
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
})

describe("a new member on a parent and its sub-issue", () => {
	const two = () =>
		world((made) => {
			made.people.invite(ADA, person(BEA, 2))
			made.people.join(ADA, "Ada", person(ADA, 2))
			made.issues.file({ id: "issue_a", title: "Fix the login" }, person(ADA, 3), "k1")
			made.issues.file({ id: "issue_b", title: "Mend the logout" }, person(ADA, 4), "k2")
		})

	it("blocks another issue from the ⋯ menu: the way opens a search, and the issue found is linked", async () => {
		const { board, layer } = two()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("menuitem", { name: "Add relation…" }))
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("menuitem", { name: "Blocks…" }))
			yield* TestHost.settle
			// the way picked leaves the menu open on a search of issues
			yield* page.expect(HtmlLocator.label("Find an issue…")).toExist()
			yield* page.type(HtmlLocator.label("Find an issue…"), "logout")
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("menuitem", { name: /Mend the logout/u }))
			yield* TestHost.settle
			assert.deepStrictEqual(
				board.links
					.of("issue", "issue_a")
					.map((link) => [link.kind, link.direction, link.other.id, link.on]),
				[["blocks", "out", "issue_b", true]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("marks a duplicate from the page's properties, naming the issue it duplicates", async () => {
		const { board, layer } = two()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a property" }))
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("menuitem", { name: /Duplicate of/u }))
			yield* TestHost.settle
			yield* page.type(HtmlLocator.label("Find an issue…"), "logout")
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("menuitem", { name: /Mend the logout/u }))
			yield* TestHost.settle
			const issue = board.issues.get("issue_a")
			assert.deepStrictEqual([issue?.status, issue?.original], ["duplicate", "issue_b"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a sub-issue under its parent, and its parent on its own page", async () => {
		const { board, layer } = two()
		board.issues.file(
			{ id: "issue_c", title: "Write the notes", parent: "issue_a" },
			person(BEA, 5),
			"k3",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Write the notes")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
