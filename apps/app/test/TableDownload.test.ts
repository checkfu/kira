import { FIRST_VIEW } from "@kira/board/TableViews"
import { Locator } from "effect/ui/testing"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, TestFiles } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { TablePage } from "../src/TablePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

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
							children: [TablePage(h, { key: "page", props: { id: "t1", layout: null } })],
						}),
				}),
		}),
})

const bea = (at: number) => person(BEA, at)

describe("a table downloaded as a sheet", () => {
	for (const change of ["removed", "widened"] as const) {
		it(`does not expose hidden columns if the view was ${change} after opening the menu`, async () => {
			const { board, layer } = world((made) => {
				made.tables.create({ id: "t1", title: "Roster" }, bea(1), "table")
				for (const id of ["Name", "Address"]) {
					made.tables.addField("t1", { id, name: id, kind: "text" }, bea(2), id)
				}
				const { id: _, ...plain } = FIRST_VIEW
				made.tables.changeView(
					"t1",
					{ _tag: "Added", view: "all", as: { ...plain, name: "All" } },
					bea(3),
					"all",
				)
				made.tables.changeView(
					"t1",
					{ _tag: "Shown", view: "first", field: "Address", shown: false },
					bea(4),
					"hide",
				)
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheTable, {})
				yield* page.click(HtmlLocator.role("button", { name: "More" }))
				board.tables.changeView(
					"t1",
					change === "removed"
						? { _tag: "Removed", view: "first" }
						: { _tag: "Shown", view: "first", field: "Address", shown: true },
					bea(5),
					"other",
				)
				yield* page.click(HtmlLocator.role("menuitem", { name: "Download as CSV" }))
				assert.lengthOf(yield* TestFiles.downloads, 0)
				yield* page
					.expect(
						Locator.text(
							"The table or view changed. Check the columns and filters before downloading again.",
						),
					)
					.toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(withOutside(layer), TestFiles.layer)),
				Effect.runPromise,
			)
		})
	}

	it("has every row the view shows, past the page's own, in its order, without the hidden columns", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_1", title: "Ship it" }, bea(2), "k-i")
			board.tables.create({ id: "t1", title: "Launch tasks" }, bea(3), "k-t1")
			const field = (id: string, name: string, kind: "text" | "number" | "person" | "link") =>
				board.tables.addField("t1", { id, name, kind }, bea(4), `k-${id}`)
			field("f_name", "Name", "text")
			field("f_size", "Size", "number")
			field("f_secret", "Secret", "text")
			field("f_owner", "Owner", "person")
			field("f_issue", "Issue", "link")
			// more rows than the page reads at first
			for (let size = 1; size <= 250; size += 1) {
				board.tables.addRow(
					{
						id: `row_${size}`,
						table: "t1",
						cells: {
							f_name: `Task ${size}`,
							f_size: size,
							f_secret: "hidden words",
							...(size === 250
								? { f_owner: BEA, f_issue: { type: "issue" as const, id: "issue_1" } }
								: {}),
						},
					},
					bea(10 + size),
					`k-row-${size}`,
				)
			}
			const [view] = board.tables.get("t1")?.views ?? []
			if (view === undefined) {
				throw new Error("a table has a view")
			}
			const change = board.tables.changeView
			change(
				"t1",
				{ _tag: "Shown", view: view.id, field: "f_secret", shown: false },
				bea(400),
				"c1",
			)
			change(
				"t1",
				{ _tag: "Sorted", view: view.id, sort: [{ field: "f_size", direction: "desc" }] },
				bea(401),
				"c2",
			)
			change(
				"t1",
				{
					_tag: "Filtered",
					view: view.id,
					filter: { id: "filter_1", field: "f_size", op: "gt", value: 20 },
				},
				bea(402),
				"c3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Download as CSV" }))
			const [file] = yield* TestFiles.downloads
			assert.strictEqual(file?.name, "Launch tasks.csv")
			const text = file === undefined ? "" : yield* Effect.promise(() => file.text())
			const lines = text.trim().split("\r\n")
			assert.strictEqual(lines[0], "Name,Size,Owner,Issue")
			assert.strictEqual(lines[1], "Task 250,250,Bea,KIR-1 Ship it")
			assert.strictEqual(lines.at(-1), "Task 21,21,,")
			assert.lengthOf(lines, 231)
			assert.notInclude(text, "hidden words")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestFiles.layer)),
			Effect.runPromise,
		)
	})
})
