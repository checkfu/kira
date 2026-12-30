import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ToastProvider } from "effect/ui/kit"
import { DocPage } from "../src/DocPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { UndoKey } from "../src/UndoKey.ts"
import { NowProvider } from "../src/Now.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { arrivalOf, AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { DocTable } from "../src/DocTable.ts"
import { listOf, withViews } from "../src/DocViews.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A table in a doc is the view its line names: the rows that view keeps, in its order, under the
// columns it shows. A row past the first page is found too.

const Doc = Html.component({
	name: "Doc",
	props: Schema.Struct({ href: Schema.String }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ToastProvider(h, {
			props: {},
			view: () =>
				h.div.children(
					DocTable(h, {
						key: "table",
						props: {
							block: "b1",
							label: "Tasks",
							href: h.props.href,
							table: listOf(h.props.href, "https://kira.test")?.table ?? "",
							view: listOf(h.props.href, "https://kira.test")?.tableView ?? null,
							readOnly: true,
							unnamed: false,
						},
					}),
				),
		}),
})

const WholeDoc = Html.component({
	name: "WholeDoc",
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
								DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
						}),
				}),
		}),
})

/** The doc as the shell has it, with its toasts drawn, so what they say can be read. */
const ToastedDoc = Html.component({
	name: "ToastedDoc",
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
							children: DocPage(h, {
								key: "page",
								props: { id: "doc_a", site: "https://kira.test" },
							}),
						}),
				}),
		}),
})

/** The doc as the shell has it, with what listens to the workspace's pulse drawn beside it. */
const LiveDoc = Html.component({
	name: "LiveDoc",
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
								DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
							),
						}),
				}),
		}),
})

/** The same, with C's New issue beside it, as the shell has it: a key that reaches it opens its dialog. */
const WholeDocWithC = Html.component({
	name: "WholeDoc",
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
									NewIssueKey(h, { key: "new", props: { project: null } }),
									DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
								),
						}),
				}),
		}),
})

/** The doc open as the shell has it: its page, and the workspace's undo key kept to the doc. */
const DocWithUndo = Html.component({
	name: "WholeDoc",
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
									UndoKey(h, { key: "undo", props: { inside: { type: "doc", id: "doc_a" } } }),
									DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
								),
						}),
				}),
		}),
})

const bea = (at: number) => person(BEA, at)

/** `rows` rows sized by their place, and a view of those over 1, largest first, with no Note. */
const launch = (
	rows: number,
	more: Parameters<typeof world>[0] = () => {},
	/** what a new row waits for before the board makes it */
	rowAdds: Parameters<typeof world>[11] = null,
) =>
	world(
		(board, sql) => {
			board.tables.create({ id: "t1", title: "Launch" }, bea(2), "k-t1")
			board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, bea(3), "k-f1")
			board.tables.addField("t1", { id: "f_note", name: "Note", kind: "text" }, bea(4), "k-f2")
			board.tables.addField("t1", { id: "f_size", name: "Size", kind: "number" }, bea(5), "k-f3")
			for (let at = 1; at <= rows; at++) {
				board.tables.addRow(
					{ id: `r${at}`, table: "t1", cells: { f_name: `Row ${at}`, f_size: at } },
					bea(5 + at),
					`k-r${at}`,
				)
			}
			const after = 6 + rows
			board.tables.changeView(
				"t1",
				{
					_tag: "Added",
					view: "big",
					as: {
						name: "Big ones",
						layout: "grid",
						order: ["f_size", "f_note"],
						hidden: ["f_note"],
						widths: {},
						filters: [{ id: "one", field: "f_size", op: "gt", value: 1 }],
						sort: [{ field: "f_size", direction: "desc" }],
						group: null,
					},
				},
				bea(after),
				"k-v1",
			)
			more(board, sql)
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
		null,
		rowAdds,
	)

const TEXT = "Before.\n\n[Launch](/table/t1)\n"
const inADoc = (rows: number, rowAdds: Parameters<typeof world>[11] = null) =>
	launch(
		rows,
		(made) => {
			made.docs.create({ id: "doc_a", title: "Plan", text: TEXT }, bea(rows + 50), "k-d1")
		},
		rowAdds,
	)
/** The doc open, with its editor live. */
const opened = Effect.gen(function* () {
	const page = yield* HtmlPlay.make(WholeDoc, {})
	yield* page.mounted(AttachEditor, { _tag: "Live" })
	yield* TestHost.settle
	return page
})

const cells = HtmlLocator.role("rowheader", { name: /^Row /u })
const named = (root: TestHost.TestElement, locator: Locator.Locator) =>
	Locator.all(root, locator).map((each) => HtmlLocator.nameOf(root, each))

describe("a table in a doc", () => {
	it("shows the rows, order and columns of the view its line names", async () => {
		const { layer } = launch(3)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Doc, { href: "/table/t1?view=big" })
			yield* page.expect(HtmlLocator.role("region", { name: "Launch: Big ones" })).toExist()
			assert.deepStrictEqual(named(page.root.container, cells), ["Row 3", "Row 2"])
			assert.deepStrictEqual(named(page.root.container, HtmlLocator.role("columnheader")), [
				"Row",
				"Name",
				"Size",
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows the table's first view when the line names none", async () => {
		const { layer } = launch(3)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Doc, { href: "/table/t1" })
			yield* TestHost.settle
			assert.deepStrictEqual(named(page.root.container, cells), ["Row 1", "Row 2", "Row 3"])
			// nobody writes this doc now: no row is offered
			yield* page.expect(HtmlLocator.role("button", { name: "New" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reads every row before it says which come first", async () => {
		const { layer } = launch(230)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Doc, { href: "/table/t1?view=big" })
			yield* TestHost.settle
			yield* page.expect(cells).toHaveCount(10)
			yield* page.expect(HtmlLocator.role("rowheader", { name: "Row 230" })).toExist()
			yield* page.expect(Locator.text("219 more")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is shown by another view when one is picked, and the doc's line keeps which", async () => {
		const { board, layer } = launch(3, (made) => {
			made.docs.create(
				{ id: "doc_a", title: "Plan", text: "Before.\n\n[Launch](/table/t1)\n" },
				bea(50),
				"k-d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(WholeDoc, {})
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* TestHost.settle
			const view = (name: string) => HtmlLocator.role("button", { name: `View of Launch: ${name}` })
			yield* page.click(view("All rows"))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Big ones" }))
			yield* page.expect(view("Big ones")).toExist()
			assert.deepStrictEqual(named(page.root.container, cells), ["Row 3", "Row 2"])
			// looking away sends the text at once
			yield* TestHost.setVisible(false)
			yield* TestHost.settle
			assert.include(board.docs.get("doc_a")?.text, "[Launch](/table/t1?view=big)")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is one step of the writer's own to undo, and theirs alone", () => {
		const doc = (words: string, href: string) =>
			withViews(
				[
					{ id: "one", type: "paragraph", content: [{ text: words }] },
					{ id: "two", type: "paragraph", content: [{ text: "Launch", href }] },
				],
				"https://kira.test",
			)
		const arrival = (words: string, href: string) =>
			arrivalOf(
				doc("Before.", "/table/t1"),
				{ blocks: doc(words, href), own: null, placed: 1 },
				{ own: 0, placed: 0 },
			)
		assert.strictEqual(arrival("Before.", "/table/t1?view=big"), "own")
		// another table, or someone else's words with it, is not only a view picked
		assert.strictEqual(arrival("Before.", "/table/t2?view=big"), "replace")
		assert.strictEqual(arrival("Theirs.", "/table/t1?view=big"), "replace")
	})
})

describe("writing in a table in a doc", () => {
	const note = HtmlLocator.role("textbox", { name: /Note/u })

	it("keeps what is typed in a cell, and leaves the doc's text alone", async () => {
		const { board, layer } = inADoc(2)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("rowheader", { name: /Row 1/u }))
			yield* page.press("ArrowRight")
			yield* page.press("Enter")
			yield* page.type(note, "Soon")
			yield* page.submit(note)
			yield* TestHost.settle
			assert.strictEqual(board.tables.row("r1")?.cells["f_note"], "Soon")
			// the table's own undo, in the table
			yield* page.press("z", { ctrl: true })
			yield* TestHost.settle
			assert.isUndefined(board.tables.row("r1")?.cells["f_note"])
			yield* TestHost.setVisible(false)
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("doc_a")?.text, TEXT)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("undoes a paste without hiding an appended row edited elsewhere", async () => {
		const { board, layer } = inADoc(1)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("rowheader", { name: /Row 1/u }))
			yield* page.fire(HtmlLocator.role("grid"), "paste", { text: "First\nSecond", files: [] })
			yield* page.expect(HtmlLocator.role("rowheader", { name: /Second/u })).toExist()
			const second = board.tables.rows("t1", { take: 2 }).rows[1]?.id ?? ""
			board.tables.setCells(second, {}, { f_note: "Keep" }, bea(100), "add-note")
			yield* page.click(HtmlLocator.role("rowheader", { name: /First/u }))
			yield* page.press("z", { ctrl: true })
			yield* page.expect(Locator.text("1 row changed", { exact: false })).toExist()
			assert.isFalse(board.tables.row(second)?.archived)
			assert.strictEqual(board.tables.row(second)?.cells["f_note"], "Keep")
			assert.strictEqual(board.tables.row("r1")?.cells["f_name"], "Row 1")
			assert.strictEqual(board.docs.get("doc_a")?.text, TEXT)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("adds a row under the last, shown though the rows before it are not all", async () => {
		const { board, layer } = inADoc(12)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "New" }))
			yield* TestHost.settle
			assert.strictEqual(board.tables.get("t1")?.rows, 13)
			// the grid scrolls to it, so the rows drawn are those at the end: the new row is among them, open
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("puts the cursor in the new row's name, ready to type", async () => {
		const { layer } = inADoc(1)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "New" }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN on a stage: New, a name and Enter made the row and another empty one (3 became 5)
	it("New, a name and Enter make exactly one row", async () => {
		const { board, layer } = inADoc(1)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "New" }))
			yield* TestHost.settle
			const editor = HtmlLocator.role("textbox", { name: /Name/u })
			yield* page.type(editor, "Book the room")
			yield* page.submit(editor)
			yield* TestHost.settle
			assert.strictEqual(board.tables.get("t1")?.rows, 2)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN on live: the row is made after a round trip, and what was typed meanwhile opened New issue
	it("New, then check and Enter before the row exists: one row named check, no dialog", async () => {
		const made = Deferred.makeUnsafe<void>()
		const { board, layer } = inADoc(1, Deferred.await(made))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(WholeDocWithC, {})
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "New" }))
			for (const key of ["c", "h", "e", "c", "k"]) {
				yield* page.press(key)
			}
			yield* page.press("Enter")
			yield* Deferred.succeed(made, undefined)
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("Issue title")).toBeAbsent()
			assert.strictEqual(board.tables.get("t1")?.rows, 2)
			assert.isTrue(
				board.tables.rows("t1", { take: 10 }).rows.some((row) => row.cells["f_name"] === "check"),
			)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN by the tester: on a table's page Undo takes back the name, then the row; in a doc's table
	// the first took back the name, and the others did nothing: the row stayed
	it("Undo takes back a new row's name, then the row, as on the table's page", async () => {
		const { board, layer } = inADoc(1)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(DocWithUndo, {})
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "New" }))
			yield* TestHost.settle
			const editor = HtmlLocator.role("textbox", { name: /Name/u })
			yield* page.type(editor, "Book the room")
			yield* page.submit(editor)
			yield* TestHost.settle
			assert.strictEqual(board.tables.get("t1")?.rows, 2)
			const named = () =>
				board.tables
					.rows("t1", { take: 10 })
					.rows.filter((row) => row.cells["f_name"] === "Book the room").length
			assert.strictEqual(named(), 1)
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* TestHost.settle
			assert.strictEqual(named(), 0)
			assert.strictEqual(board.tables.get("t1")?.rows, 2)
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* TestHost.settle
			assert.strictEqual(board.tables.get("t1")?.rows, 1)
			// a third takes back nothing more of the table
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* TestHost.settle
			assert.strictEqual(board.tables.get("t1")?.rows, 1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("shows more rows where it is", async () => {
		const { layer } = inADoc(12)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(HtmlLocator.role("rowheader")).toHaveCount(10)
			yield* page.click(HtmlLocator.role("button", { name: "Load more" }))
			yield* page.expect(HtmlLocator.role("rowheader")).toHaveCount(12)
			yield* page.expect(HtmlLocator.role("button", { name: "Load more" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("adds a column after the last, where the table is", async () => {
		const { board, layer } = inADoc(1)
		await Effect.gen(function* () {
			const page = yield* opened
			const name = HtmlLocator.role("textbox", { name: "Column name" })
			const columns = () => board.tables.get("t1")?.fields.map((field) => field.name)
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(name, "Owner")
			yield* page.change(HtmlLocator.label("Type"), "person")
			yield* page.submit(name)
			yield* TestHost.settle
			assert.deepStrictEqual(columns(), ["Name", "Note", "Size", "Owner"])
			assert.strictEqual(board.tables.get("t1")?.fields.at(-1)?.kind, "person")
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Owner/u })).toExist()
			// the form is shut again
			yield* page.expect(HtmlLocator.role("dialog")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("opens the table's own page from its heading", async () => {
		const { layer } = inADoc(1)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open Launch as page" }))
				.toHaveAttribute("href", "/table/t1")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("a cell of a table in a doc the board refuses", () => {
	const note = HtmlLocator.role("textbox", { name: /Note/u })

	it("says so in a toast, as the table's own page does, with the words typed", async () => {
		const { board, layer } = inADoc(2)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedDoc, {})
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("rowheader", { name: /Row 1/u }))
			yield* page.press("ArrowRight")
			yield* page.press("Enter")
			yield* page.type(note, "Soon")
			// the row is archived by someone else before these words are sent
			board.tables.editRow("r1", "archived", false, true, bea(90), "k-arch")
			yield* page.submit(note)
			yield* TestHost.settle
			assert.isUndefined(board.tables.row("r1")?.cells["f_note"])
			yield* page
				.expect(Locator.text("Couldn't save Note of “Row 1”. That row was archived."))
				.toExist()
			yield* page.expect(Locator.text("You wrote: “Soon”")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("a row someone else archives while a cell of it is typed in, in a doc's table", () => {
	const note = HtmlLocator.role("textbox", { name: /Note/u })

	it("stays on the page with its editor and the words typed, and Enter says they were not saved", async () => {
		const { board, layer, pulse } = inADoc(2)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(LiveDoc, {})
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("rowheader", { name: /Row 1/u }))
			yield* page.press("ArrowRight")
			yield* page.press("Enter")
			yield* page.type(note, "E2 T-E2")
			// another tab archives the row, and this page hears of it and reads the rows again
			board.tables.editRow("r1", "archived", false, true, bea(90), "k-arch")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(note).toHaveValue("E2 T-E2")
			yield* page.submit(note)
			yield* TestHost.settle
			yield* page.expect(Locator.text("Yours was: E2 T-E2", { exact: false })).toExist()
			assert.isUndefined(board.tables.row("r1")?.cells["f_note"])
		}).pipe(
			Effect.scoped,
			Effect.provide(withOutside(Layer.merge(layer, TestClock.layer()))),
			Effect.runPromise,
		)
	})

	it("stays too when the cell is the row's title", async () => {
		const { board, layer, pulse } = inADoc(2)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(LiveDoc, {})
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("rowheader", { name: /Row 1/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Name/u })
			yield* page.type(editor, "E2 T-E2")
			board.tables.editRow("r1", "archived", false, true, bea(90), "k-arch")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(editor).toHaveValue("E2 T-E2")
		}).pipe(
			Effect.scoped,
			Effect.provide(withOutside(Layer.merge(layer, TestClock.layer()))),
			Effect.runPromise,
		)
	})
})
