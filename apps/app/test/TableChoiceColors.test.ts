import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { EditField } from "../src/kira/Tables.ts"
import { NowProvider } from "../src/Now.ts"
import { RowPage } from "../src/RowPage.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A choice has one colour, and every screen that shows it draws the same pill: its cell, a filter,
// the board's column and the row's page. It is changed from its column's menu.

const Stage = Html.component({
	name: "Stage",
	props: Schema.Struct({ shows: Schema.Literals(["grid", "board", "row"]) }),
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
						Toaster(h, {
							children: [
								h.props.shows === "row"
									? RowPage(h, { key: "page", props: { id: "r1" } })
									: TablePage(h, { key: "page", props: { id: "t1", layout: h.props.shows } }),
							],
						}),
				}),
		}),
})

const bea = (at: number) => person(BEA, at)

/** A table as it was made before choices had colours. */
const launch = () =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Launch" }, bea(2), "k-t1")
		board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, bea(3), "k-f1")
		board.tables.addField(
			"t1",
			{
				id: "f_state",
				name: "State",
				kind: "status",
				choices: [
					{ name: "Not yet", group: "todo" },
					{ name: "On it", group: "doing" },
					{ name: "Shipped", group: "done" },
				],
			},
			bea(4),
			"k-f2",
		)
		board.tables.addRow(
			{ id: "r1", table: "t1", cells: { f_name: "Post", f_state: "On it" } },
			bea(5),
			"k-r1",
		)
		board.tables.changeView(
			"t1",
			{
				_tag: "Filtered",
				view: "first",
				filter: { id: "one", field: "f_state", op: "is", value: ["On it"] },
			},
			bea(6),
			"k-v1",
		)
	})

const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const pill = (tone: string, words: string) =>
	Locator.inside(Locator.attr("data-tone", tone), Locator.text(words))

describe("a choice's colour", () => {
	it("is the same in its cell and its filter, with nothing kept for it", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { shows: "grid" })
			yield* page.expect(pill("yellow", "On it")).toHaveCount(2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("heads its column on the board", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { shows: "board" })
			const heading = HtmlLocator.role("heading", { name: /Shipped/u })
			yield* page.expect(Locator.inside(heading, pill("green", "Shipped"))).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is on the row's own page", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { shows: "row" })
			yield* page.expect(pill("yellow", "On it")).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is changed from the column's menu, and the others keep theirs", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { shows: "grid" })
			yield* page.click(button("State column menu"))
			yield* page.click(button("Choice colors"))
			yield* page.click(button(/Color of On it/u))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Purple" }))
			yield* TestHost.settle
			assert.deepStrictEqual(board.tables.get("t1")?.fields[1]?.choices, [
				{ name: "Not yet", group: "todo", color: "gray" },
				{ name: "On it", group: "doing", color: "purple" },
				{ name: "Shipped", group: "done", color: "green" },
			])
			yield* page.click(button("Done"))
			yield* page.expect(pill("purple", "On it")).toHaveCount(2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps choices and other colors changed while the color menu was open", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { shows: "grid" })
			yield* page.click(button("State column menu"))
			yield* page.click(button("Choice colors"))
			yield* page.click(button(/Color of On it/u))
			const choices = [
				{ name: "On it", group: "doing", color: "yellow" },
				{ name: "Blocked", group: "todo", color: "orange" },
				{ name: "Shipped", group: "done", color: "indigo" },
				{ name: "constructor", group: "todo", color: "red" },
			] as const
			board.tables.editField("t1", "f_state", { choices }, bea(7), "other")
			board.tables.setCells("r1", { f_state: "On it" }, { f_state: "Blocked" }, bea(8), "blocked")
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Purple" }))
			yield* TestHost.settle
			assert.deepStrictEqual(board.tables.get("t1")?.fields[1]?.choices, [
				{ ...choices[0], color: "purple" },
				choices[1],
				choices[2],
				choices[3],
			])
			yield* page.expect(button(/Color of Blocked/u)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps rapid picks in order while the first write is delayed", async () => {
		const { board, layer } = launch()
		const first = Deferred.makeUnsafe<void>()
		const delayed = EditField.toLayer(
			Effect.succeed(({ table, field, change }) =>
				Effect.gen(function* () {
					if ("choice" in change) {
						if (change.color === "purple") {
							yield* Deferred.await(first)
						}
						board.tables.editField(table, field, change, bea(7), change.color)
					}
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { shows: "grid" })
			yield* page.click(button("State column menu"))
			yield* page.click(button("Choice colors"))
			for (const [choice, color] of [
				[/Color of On it/u, "Purple"],
				[/Color of Shipped/u, "Red"],
				[/Color of On it/u, "Blue"],
			] as const) {
				yield* page.click(button(choice))
				yield* page.click(HtmlLocator.role("menuitemradio", { name: color }))
			}
			yield* Deferred.succeed(first, undefined)
			yield* TestHost.settle
			assert.deepStrictEqual(
				board.tables.get("t1")?.fields[1]?.choices.map((choice) => choice.color),
				["gray", "blue", "red"],
			)
		}).pipe(Effect.scoped, Effect.provide([layer, delayed]), Effect.runPromise)
	})

	it("refuses a color for a choice removed while the menu was open", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { shows: "grid" })
			yield* page.click(button("State column menu"))
			yield* page.click(button("Choice colors"))
			yield* page.click(button(/Color of Shipped/u))
			const choices = [{ name: "On it", group: "doing" }] as const
			board.tables.editField("t1", "f_state", { choices }, bea(7), "other")
			const before = board.lastLine()
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Purple" }))
			yield* TestHost.settle
			assert.deepStrictEqual(board.tables.get("t1")?.fields[1]?.choices, choices)
			assert.strictEqual(board.lastLine(), before)
			yield* page.expect(Locator.text("Shipped is no longer a choice of State.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shuts the menu when the colour a choice has is picked again, and sends nothing", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { shows: "grid" })
			yield* page.click(button("State column menu"))
			yield* page.click(button("Choice colors"))
			const before = board.tables.get("t1")?.fields[1]?.choices
			const colour = button(/Color of Shipped/u)
			yield* page.click(colour)
			yield* page.expect(colour).toHaveAttribute("aria-expanded", "true")
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Green" }))
			yield* TestHost.settle
			yield* page.expect(colour).toHaveAttribute("aria-expanded", "false")
			assert.deepStrictEqual(board.tables.get("t1")?.fields[1]?.choices, before)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
