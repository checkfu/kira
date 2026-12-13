import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { OpenRows } from "../src/OpenRows.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A person's open rows under their issues, on a real board in memory: their rows still to do or
// doing, each opening its row, and nothing at all when they have none.

const Stage = Html.component({
	name: "OpenRowsStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => OpenRows(h, { key: "rows", props: {} }),
})

const launch = (assigned: boolean) =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
		board.tables.addField(
			"t1",
			{ id: "f_name", name: "Name", kind: "text" },
			person(BEA, 3),
			"k-f1",
		)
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
			person(BEA, 4),
			"k-f2",
		)
		const add = (id: string, name: string, state: string, at: number) => {
			board.tables.addRow(
				{ id, table: "t1", cells: { f_name: name, f_state: state } },
				person(BEA, at),
				`k-${id}`,
			)
			if (assigned) {
				board.tables.editRow(id, "assignee", null, BEA, person(BEA, at + 1), `k-as-${id}`)
			}
		}
		add("r1", "Write the post", "On it", 10)
		add("r2", "Ship the build", "Shipped", 20)
	})

describe("a person's open rows", () => {
	it("lists their rows still open, each opening its row", async () => {
		const { layer } = launch(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("heading", { name: "Rows · 1" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /Write the post/u })).toExist()
			yield* page.expect(Locator.text("Ship the build")).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("link", { name: /Write the post/u }))
				.toHaveAttribute("href", "/row/r1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows nothing when they have no open rows", async () => {
		const { layer } = launch(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("heading", { name: /Rows/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
