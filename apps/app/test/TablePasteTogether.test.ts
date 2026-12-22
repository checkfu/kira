import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { TablePage } from "../src/TablePage.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in an audit: a paste of cells was one write of cells each, all of them on one queue for the
// whole page, so a paste of a few hundred cells reached the board one after another, however many
// rows they were in. Writes to different rows name different cells, and need not wait for each other.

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
						Toaster(h, {
							children: h.div.children(
								LiveIssues(h, { key: "live" }),
								TablePage(h, { key: "page", props: { id: "t1", layout: null } }),
							),
						}),
				}),
		}),
})

const ROWS = 8

/** `ROWS` rows with a size each; the board takes a write of cells only once `gate` opens. */
const launch = (arrived: { count: number; rows: Array<string> }, gate: Deferred.Deferred<void>) =>
	world(
		(board) => {
			board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
			board.tables.addField(
				"t1",
				{ id: "f_size", name: "Size", kind: "number" },
				person(BEA, 3),
				"k-f1",
			)
			for (let at = 1; at <= ROWS; at += 1) {
				board.tables.addRow(
					{ id: `r${at}`, table: "t1", cells: { f_size: at } },
					person(BEA, 3 + at),
					`k-r${at}`,
				)
			}
		},
		[],
		{ environments: [], vaults: [] },
		null,
		[],
		null,
		null,
		null,
		null,
		null,
		null,
		Effect.sync(() => {
			arrived.count += 1
		}).pipe(Effect.andThen(Deferred.await(gate))),
	)

const paste = Effect.gen(function* () {
	const page = yield* HtmlPlay.make(TheTable, {})
	yield* page.click(HtmlLocator.role("gridcell", { name: /^1$/u }))
	yield* page.fire(HtmlLocator.role("grid"), "paste", {
		text: "11\n12\n13\n14\n15\n16\n17\n18",
		files: [],
	})
	yield* TestHost.settle
})

describe("a paste of cells down several rows", () => {
	it("sends the rows' writes together, not one after another", async () => {
		const arrived = { count: 0, rows: [] as Array<string> }
		const gate = Deferred.makeUnsafe<void>()
		const { board, layer } = launch(arrived, gate)
		await Effect.gen(function* () {
			yield* paste
			// none has landed yet, and every row's write is already on its way
			assert.isAbove(arrived.count, 1)
			assert.strictEqual(arrived.count, ROWS)
			const otherGate = Deferred.makeUnsafe<void>()
			const otherArrived = { count: 0, rows: [] }
			const other = launch(otherArrived, otherGate)
			yield* Effect.gen(function* () {
				yield* paste
				assert.strictEqual(otherArrived.count, ROWS, "a separate client has its own write permits")
				yield* Deferred.succeed(otherGate, undefined)
				yield* TestHost.settle
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(other.layer, TestClock.layer()), { local: true }),
			)
			yield* Deferred.succeed(gate, undefined)
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		assert.deepStrictEqual(
			board.tables.rows("t1", { take: 20 }).rows.map((row) => row.cells["f_size"]),
			[11, 12, 13, 14, 15, 16, 17, 18],
		)
	})
})
