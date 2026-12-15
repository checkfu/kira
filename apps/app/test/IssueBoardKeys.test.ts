import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { ON_A_BOARD } from "../src/KeysSheet.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { boardStep } from "../src/ui/uicontext/components/RecordBoard.core.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The issue board had no keys: the list moved by J and K, opened by Enter and changed a field by
// its letter, and the same issues drawn as cards answered none of them. The board takes the
// list's keys, and two of its own for its second direction: H and L (or the arrows) go to the
// column beside, to the card nearest the row left.

/** The issues as a board, beside a sidebar link, as the shell draws it. */
const TheBoard = Html.component({
	name: "TheBoard",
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
									IssuesPage(h, {
										key: "page",
										props: { project: null, list: "all", layout: "board" },
									}),
								),
						}),
				}),
		}),
})

/**
 * Two in Todo and three In Progress; Backlog holds none. A column shows its newest first, so each
 * is filed last to first: Todo reads Fix, Mend, and In Progress reads Plan, Write, Tell.
 */
const seeded = () =>
	world((board) => {
		const file = (id: string, title: string, status: "todo" | "in_progress", at: number) =>
			board.issues.file({ id, title, status }, person(BEA, at), `k${at}`)
		file("issue_b", "Mend the logout", "todo", 2)
		file("issue_a", "Fix the login", "todo", 3)
		file("issue_e", "Tell the team", "in_progress", 4)
		file("issue_d", "Write the notes", "in_progress", 5)
		file("issue_c", "Plan the launch", "in_progress", 6)
	})

/** a card of the board, by its issue's title */
const card = (title: string) =>
	Locator.make(`the card of "${title}"`, (root) =>
		Locator.elements(root).filter(
			(node) =>
				node.attrs?.["data-board-card"] !== undefined && Locator.textOf(node).includes(title),
		),
	)

const link = HtmlLocator.role("link", { name: "Inbox" })

/** the board drawn and read, with the focus on the sidebar's link, as arriving by it leaves it */
const arrived = Effect.gen(function* () {
	const page = yield* HtmlPlay.make(TheBoard, {})
	yield* page.expect(Locator.text("Tell the team")).toExist()
	yield* page.focus(link)
	return page
})

const press = <E, R>(
	page: { readonly press: (key: string) => Effect.Effect<void, E, R> },
	key: string,
) => Effect.andThen(page.press(key), TestHost.settle)

describe("the issue board's keys", () => {
	it("j from outside lands on the first card; j and k move within its column and stop at its ends", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* arrived
			yield* press(page, "j")
			yield* page.expect(card("Fix the login")).toBeFocused()
			yield* press(page, "j")
			yield* page.expect(card("Mend the logout")).toBeFocused()
			// the column's last card: there is none below
			yield* press(page, "j")
			yield* page.expect(card("Mend the logout")).toBeFocused()
			yield* press(page, "k")
			yield* page.expect(card("Fix the login")).toBeFocused()
			yield* press(page, "ArrowDown")
			yield* page.expect(card("Mend the logout")).toBeFocused()
			yield* press(page, "ArrowUp")
			yield* page.expect(card("Fix the login")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("l goes to the next column's card on the nearest row, and h comes back", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* arrived
			yield* press(page, "j")
			yield* press(page, "j")
			yield* page.expect(card("Mend the logout")).toBeFocused()
			// the second row of Todo, to the second row of In Progress
			yield* press(page, "l")
			yield* page.expect(card("Write the notes")).toBeFocused()
			yield* press(page, "j")
			yield* page.expect(card("Tell the team")).toBeFocused()
			// Todo has no third row: its last card is the nearest
			yield* press(page, "h")
			yield* page.expect(card("Mend the logout")).toBeFocused()
			// Backlog holds no card, and there is no column before it: the card keeps the focus
			yield* press(page, "ArrowLeft")
			yield* page.expect(card("Mend the logout")).toBeFocused()
			yield* press(page, "ArrowRight")
			yield* page.expect(card("Write the notes")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("Enter opens the focused card's issue", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* arrived
			yield* press(page, "j")
			yield* press(page, "j")
			yield* press(page, "Enter")
			const at = yield* Router.currentRoute(AppRoute)
			assert.strictEqual(at._tag, "Issue")
			assert.strictEqual(at._tag === "Issue" ? at.params.key : "", "KIR-1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("s opens the status picker for the focused card, with its status ticked", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* arrived
			yield* press(page, "j")
			yield* press(page, "s")
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Done" })).toExist()
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: "Todo" }))
				.toHaveAttribute("aria-current", "true")
			// Escape shuts it and the card has the focus again
			yield* press(page, "Escape")
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Done" })).toBeAbsent()
			yield* page.expect(card("Fix the login")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("p changes the focused card's priority, and the card keeps the focus", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* arrived
			yield* press(page, "j")
			yield* press(page, "p")
			yield* page.click(HtmlLocator.role("menuitem", { name: "High" }))
			yield* TestHost.settle
			assert.strictEqual(board.issues.get("issue_a")?.priority, "high")
			yield* page.expect(card("Fix the login")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("after a status picked by s, the focus follows the card to its new column", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* arrived
			yield* press(page, "j")
			yield* press(page, "s")
			yield* page.click(HtmlLocator.role("menuitem", { name: "In Progress" }))
			yield* TestHost.settle
			assert.strictEqual(board.issues.get("issue_a")?.status, "in_progress")
			yield* page.expect(card("Fix the login")).toBeFocused()
			// it is In Progress's card now: h goes back to Todo, where one card is left
			yield* press(page, "h")
			yield* page.expect(card("Mend the logout")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("where a key takes the board's focus", () => {
	const columns = [
		{ value: "backlog", cards: [] },
		{ value: "todo", cards: [{ id: "a" }, { id: "b" }] },
		{ value: "doing", cards: [{ id: "c" }, { id: "d" }, { id: "e" }] },
		{ value: "done", cards: [] },
		{ value: "canceled", cards: [{ id: "f" }] },
	]

	it("with no card focused, any move lands on the first card", () => {
		assert.strictEqual(boardStep(columns, null, "Down"), "a")
		assert.strictEqual(boardStep(columns, "gone", "Left"), "a")
	})

	it("skips a column with no cards, and keeps to the nearest row", () => {
		assert.strictEqual(boardStep(columns, "e", "Right"), "f")
		assert.strictEqual(boardStep(columns, "f", "Left"), "c")
		assert.strictEqual(boardStep(columns, "e", "Left"), "b")
	})

	it("stays put at an edge", () => {
		assert.strictEqual(boardStep(columns, "a", "Up"), "a")
		assert.strictEqual(boardStep(columns, "a", "Left"), "a")
		assert.strictEqual(boardStep(columns, "f", "Right"), "f")
		assert.strictEqual(boardStep(columns, "e", "Down"), "e")
	})

	it("no cards at all: nothing to focus", () => {
		assert.isNull(boardStep([{ value: "todo", cards: [] }], null, "Down"))
	})
})

/** what the keys sheet says a key does on the board */
const does = (key: string) => ON_A_BOARD.find((entry) => entry.keys.includes(key))?.does

describe("the keys sheet", () => {
	it("lists the board's keys, from the table the board binds", () => {
		assert.strictEqual(does("j"), "Next issue in the column")
		assert.strictEqual(does("l"), "The column to the right")
		assert.strictEqual(does("enter"), "Open the issue")
		assert.strictEqual(does("s"), "Change status on the focused issue")
	})
})
