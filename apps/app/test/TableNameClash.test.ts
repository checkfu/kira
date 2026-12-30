import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { NAME_NOT_SAVED, nameWas, TablePage, typedOver } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN with two people on one table: the first began typing in its name and went on typing; the
// second renamed it and left the field, and theirs was saved. The first then left the field:
// their name replaced the second's on both pages, and neither page said a thing. The rename said
// the name "was" what the page held as it saved, and the page had re-read the second's name while
// the first was typing, so the board's check passed over it.
//
// The page here hears the pulse and re-reads before the save, as it does on a real board.

const SAM = "sam@example.com"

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
								h.div.children(
									// what listens to the workspace's pulse, as in the app
									LiveIssues(h, { key: "live" }),
									TablePage(h, {
										key: "page",
										props: { id: "t1", layout: null },
									}),
								),
						}),
				}),
		}),
})

const launch = () =>
	world((board) => {
		board.people.invite(SAM, person(BEA, 1))
		board.people.join(SAM, "Sam", person(SAM, 1))
		board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
		board.tables.addField(
			"t1",
			{ id: "f_name", name: "Name", kind: "text" },
			person(BEA, 3),
			"k-f1",
		)
		board.tables.addRow(
			{ id: "r1", table: "t1", cells: { f_name: "Write the post" } },
			person(BEA, 5),
			"k-r1",
		)
	})

const title = HtmlLocator.role("textbox", { name: "Title" })

/** The page hears that the board moved, and reads again. */
const heard = (pulse: Effect.Effect<unknown>) =>
	Effect.gen(function* () {
		yield* pulse
		yield* TestHost.settle
		yield* TestClock.adjust("2 seconds")
		yield* TestHost.settle
	})

const namesOf = (board: ReturnType<typeof launch>["board"]) =>
	board
		.history("table", "t1")
		.filter((line) => line.field === "title")
		.map((line) => [line.was, line.now, line.by])

/** Someone else renames the table, as their own page would: against the name they saw. */
const otherNamed = (board: ReturnType<typeof launch>["board"]) => {
	board.tables.edit("t1", "title", "Launch tasks", "Release tasks", person(SAM, 30), "k-other")
}

describe("a table's name two people write", () => {
	it("keeps their name when a refused autosave is followed by blur without edits", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* heard(pulse)
			yield* page.type(title, "Launch checklist")
			otherNamed(board)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* heard(pulse)
			yield* page.expect(Locator.text(NAME_NOT_SAVED)).toExist()
			yield* page.change(title, "Launch checklist")
			assert.deepStrictEqual(namesOf(board), [["Launch tasks", "Release tasks", SAM]])
			yield* page.expect(title).toHaveValue("Launch checklist")
			yield* page.expect(Locator.text(NAME_NOT_SAVED)).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("keeps the first one's when the second leaves the field after the page re-read it", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(title).toHaveValue("Launch tasks")
			yield* page.type(title, "Launch check")
			// someone else names it while this one is still typing, and the page hears of it
			otherNamed(board)
			yield* heard(pulse)
			yield* page.type(title, "Launch checklist")
			yield* page.change(title, "Launch checklist")
			yield* heard(pulse)
			// theirs is kept, and was never replaced
			assert.strictEqual(board.tables.get("t1")?.title, "Release tasks")
			assert.deepStrictEqual(namesOf(board), [["Launch tasks", "Release tasks", SAM]])
			// this person is told, where the page says what was refused
			yield* page.expect(Locator.text(NAME_NOT_SAVED)).toExist()
			// their words are still in the field, to read or to write again
			yield* page.expect(title).toHaveValue("Launch checklist")
			// and the table goes by the name that was kept
			yield* page.expect(HtmlLocator.role("grid", { name: "Release tasks" })).toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Release tasks" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("takes the words that were not saved once they are changed and the field is left again", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(title).toHaveValue("Launch tasks")
			yield* page.type(title, "Launch checklist")
			otherNamed(board)
			yield* heard(pulse)
			yield* page.change(title, "Launch checklist")
			yield* heard(pulse)
			yield* page.expect(Locator.text(NAME_NOT_SAVED)).toExist()
			// told, they write it again: now it is put in place of the other's, knowingly
			yield* page.type(title, "Launch checklist, final")
			// still said while they type: nothing of theirs is saved yet
			yield* page.expect(Locator.text(NAME_NOT_SAVED)).toExist()
			yield* page.change(title, "Launch checklist, final")
			yield* heard(pulse)
			assert.strictEqual(board.tables.get("t1")?.title, "Launch checklist, final")
			yield* page.expect(Locator.text(NAME_NOT_SAVED)).toBeAbsent()
			yield* page.expect(title).toHaveValue("Launch checklist, final")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("shows the other's name again when the words not saved are cleared", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(title).toHaveValue("Launch tasks")
			yield* page.type(title, "Launch checklist")
			otherNamed(board)
			yield* heard(pulse)
			yield* page.change(title, "Launch checklist")
			yield* heard(pulse)
			yield* page.expect(Locator.text(NAME_NOT_SAVED)).toExist()
			yield* page.type(title, "")
			yield* page.change(title, "")
			yield* page.expect(Locator.text(NAME_NOT_SAVED)).toBeAbsent()
			yield* page.expect(title).toHaveValue("Release tasks")
			assert.strictEqual(board.tables.get("t1")?.title, "Release tasks")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("still takes a name nobody else changed, though the page re-read meanwhile", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(title).toHaveValue("Launch tasks")
			yield* page.type(title, "Launch checklist")
			// someone else writes a cell of the table meanwhile
			board.tables.setCells(
				"r1",
				{ f_name: "Write the post" },
				{ f_name: "Post" },
				person(SAM, 30),
				"k-other",
			)
			yield* heard(pulse)
			yield* page.change(title, "Launch checklist")
			yield* heard(pulse)
			// as it was sent before: against the stored name
			assert.deepStrictEqual(namesOf(board), [["Launch tasks", "Launch checklist", BEA]])
			yield* page.expect(Locator.text(NAME_NOT_SAVED)).toBeAbsent()
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
			yield* page.expect(title).toHaveValue("Launch checklist")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

describe("what a rename says the name was", () => {
	it("is the name held as the typing began, however many times the page read since", () => {
		const began = typedOver(null, "Launch c", "Launch tasks")
		assert.deepStrictEqual(began, { _tag: "Typing", words: "Launch c", saw: "Launch tasks" })
		const on = typedOver(began, "Launch checklist", "Release tasks")
		assert.deepStrictEqual(on, { _tag: "Typing", words: "Launch checklist", saw: "Launch tasks" })
		assert.strictEqual(nameWas(on, "Release tasks"), "Launch tasks")
	})

	it("is the name on its way when the typing began before the board answered for it", () => {
		const on = typedOver(
			{ _tag: "Sent", words: "Launch checklist" },
			"Launch checklist 2",
			"Launch tasks",
		)
		assert.deepStrictEqual(on, {
			_tag: "Typing",
			words: "Launch checklist 2",
			saw: "Launch checklist",
		})
	})

	it("is the name held now when nothing was typed, or the person has been told", () => {
		assert.strictEqual(nameWas(null, "Launch tasks"), "Launch tasks")
		const atWarning = "Launch checklist"
		const told = typedOver(
			{ _tag: "NotSaved", words: atWarning, atWarning },
			"Launch",
			"Release tasks",
		)
		assert.deepStrictEqual(told, { _tag: "NotSaved", words: "Launch", atWarning })
		assert.strictEqual(nameWas(told, "Release tasks"), "Release tasks")
	})
})
