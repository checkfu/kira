import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { leftOutNote, pastedRows } from "../src/PastedRows.ts"
import { linkRead } from "../src/TableLinks.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The kinds a table's column came to have after the first six, each in its cell: added from the
// page, changed by mouse and by keys, gathered, and pasted as text.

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

const launch = () =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Launch" }, bea(2), "k-t1")
		board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, bea(3), "k-f1")
		board.tables.addField("t1", { id: "f_done", name: "Done", kind: "checkbox" }, bea(4), "k-f2")
		board.tables.addRow({ id: "r1", table: "t1", cells: { f_name: "Post" } }, bea(5), "k-r1")
		board.tables.addRow(
			{ id: "r2", table: "t1", cells: { f_name: "Demo", f_done: "Yes" } },
			bea(6),
			"k-r2",
		)
	})

const button = (name: string) => HtmlLocator.role("button", { name })
const header = (name: string) => HtmlLocator.role("columnheader", { name: new RegExp(name, "u") })

describe("a checkbox column", () => {
	it("is added from the page", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(button("Add a column"))
			yield* page.type(HtmlLocator.label("Column name"), "Paid")
			yield* page.change(HtmlLocator.label("Type"), "checkbox")
			yield* page.click(button("Add column"))
			assert.deepInclude(board.tables.get("t1")?.fields.at(-1), { name: "Paid", kind: "checkbox" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("cannot be added without a name", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(button("Add a column"))
			yield* page.expect(button("Add column")).toBeDisabled()
			yield* page.type(HtmlLocator.label("Column name"), "   ")
			yield* page.expect(button("Add column")).toBeDisabled()
			yield* page.type(HtmlLocator.label("Column name"), "Paid")
			yield* page.expect(button("Add column")).toBeDisabled(false)
			assert.lengthOf(board.tables.get("t1")?.fields ?? [], 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is checked with a press, and unchecked with Space", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const boxes = HtmlLocator.role("checkbox", { name: "Done" })
			yield* page.expect(boxes).toHaveCount(2)
			yield* page.click(Locator.inside(HtmlLocator.role("row", { name: /Post/u }), boxes))
			assert.strictEqual(board.tables.row("r1")?.cells["f_done"], "Yes")
			yield* page.click(HtmlLocator.role("rowheader", { name: /Demo/u }))
			yield* page.press("ArrowRight")
			yield* page.press(" ")
			assert.isUndefined(board.tables.row("r2")?.cells["f_done"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("groups the rows by whether it is checked", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(button("Done column menu"))
			yield* page.click(Locator.inside(header("Done"), button("Group by this column")))
			yield* page.expect(HtmlLocator.role("gridcell", { name: /^Done: /u })).toHaveCount(2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes a paste of yes and no as spreadsheets write them, and says what it could not read", () => {
		const { board } = launch()
		const fields = board.tables.get("t1")?.fields ?? []
		const pasted = pastedRows("Name\tDone\nA\tTRUE\nB\tno\nC\tmaybe", fields)
		assert.deepStrictEqual(
			pasted.rows.map((row) => row["f_done"]),
			["Yes", null, null],
		)
		assert.strictEqual(
			leftOutNote(pasted.unread),
			"1 cell in row 3 wasn't yes or no, and was left empty.",
		)
	})
})

const tagged = () => {
	const made = launch()
	made.board.tables.addField(
		"t1",
		{ id: "f_tags", name: "Tags", kind: "multi", choices: [{ name: "Web" }, { name: "Phone" }] },
		bea(7),
		"k-tags",
	)
	return made
}

describe("a column of several choices", () => {
	it("is added with its choices", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(button("Add a column"))
			yield* page.type(HtmlLocator.label("Column name"), "Where")
			yield* page.change(HtmlLocator.label("Type"), "multi")
			yield* page.type(HtmlLocator.label("Choices"), "Web, Phone")
			yield* page.click(button("Add column"))
			assert.deepInclude(board.tables.get("t1")?.fields.at(-1), {
				kind: "multi",
				choices: [{ name: "Web" }, { name: "Phone" }],
			})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes several picks in one opening, and shows each", async () => {
		const { board, layer } = tagged()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("rowheader", { name: /Post/u }))
			yield* page.press("ArrowRight")
			yield* page.press("ArrowRight")
			yield* page.press("Enter")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Web" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Phone" }))
			assert.strictEqual(board.tables.row("r1")?.cells["f_tags"], "Web\nPhone")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Web" }))
			assert.strictEqual(board.tables.row("r1")?.cells["f_tags"], "Phone")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps a withdrawn choice until it is unchecked, then stops offering it", async () => {
		const { board, layer } = tagged()
		board.tables.setCells("r1", {}, { f_tags: "Web" }, bea(8), "pick")
		board.tables.editField("t1", "f_tags", { choices: [{ name: "Phone" }] }, bea(9), "withdraw")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("rowheader", { name: /Post/u }))
			yield* page.press("ArrowRight")
			yield* page.press("ArrowRight")
			yield* page.press("Enter")
			const web = HtmlLocator.role("menuitemcheckbox", { name: "Web" })
			yield* page.expect(web).toHaveAttribute("aria-checked", "true")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Phone" }))
			assert.strictEqual(board.tables.row("r1")?.cells["f_tags"], "Web\nPhone")
			yield* page.click(web)
			assert.strictEqual(board.tables.row("r1")?.cells["f_tags"], "Phone")
			yield* page.expect(web).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is pasted as names with commas, and left empty when one is not a choice", () => {
		const { board } = tagged()
		const fields = board.tables.get("t1")?.fields ?? []
		const pasted = pastedRows("Name\tTags\nA\tPhone, Web\nB\tWeb, Desk", fields)
		assert.deepStrictEqual(
			pasted.rows.map((row) => row["f_tags"]),
			["Phone\nWeb", null],
		)
	})
})

const sites = () => {
	const made = launch()
	made.board.tables.addField("t1", { id: "f_site", name: "Site", kind: "url" }, bea(7), "k-s")
	return made
}

describe("a column of web addresses", () => {
	it("is typed as text, kept with https, and shown as a link that opens on its own", async () => {
		const { board, layer } = sites()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("rowheader", { name: /Post/u }))
			yield* page.press("ArrowRight")
			yield* page.press("ArrowRight")
			yield* page.press("Enter")
			const editor = HtmlLocator.label("Site")
			yield* page.type(editor, "example.com/post")
			yield* page.keydown(editor, "Enter")
			assert.strictEqual(board.tables.row("r1")?.cells["f_site"], "https://example.com/post")
			const link = HtmlLocator.role("link", { name: "example.com/post", hidden: true })
			yield* page.expect(link).toHaveAttribute("href", "https://example.com/post")
			yield* page.expect(link).toHaveAttribute("target", "_blank")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what it takes of words that are none, and keeps the cell as it was", async () => {
		const { board, layer } = sites()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("rowheader", { name: /Post/u }))
			yield* page.press("ArrowRight")
			yield* page.press("ArrowRight")
			yield* page.press("Enter")
			const editor = HtmlLocator.label("Site")
			yield* page.type(editor, "javascript:alert(1)")
			yield* page.keydown(editor, "Enter")
			assert.isUndefined(board.tables.row("r1")?.cells["f_site"])
			yield* page.expect(Locator.text("Site takes a web address", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is pasted with emails and phone numbers, each read as its kind", () => {
		const { board } = sites()
		board.tables.addField("t1", { id: "f_mail", name: "Mail", kind: "email" }, bea(8), "k-m")
		board.tables.addField("t1", { id: "f_tel", name: "Tel", kind: "phone" }, bea(9), "k-p")
		const fields = board.tables.get("t1")?.fields ?? []
		const pasted = pastedRows(
			"Name\tSite\tMail\tTel\nA\texample.com\tbea@example.com\t555 0100\nB\tsoon\tbea\tnone",
			fields,
		)
		assert.deepStrictEqual(pasted.rows, [
			{
				f_name: "A",
				f_site: "https://example.com",
				f_mail: "bea@example.com",
				f_tel: "555 0100",
			},
			{ f_name: "B", f_site: null, f_mail: null, f_tel: null },
		])
		assert.lengthOf(pasted.unread, 3)
	})
})

const linked = () => {
	const made = launch()
	const { board } = made
	board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, bea(7), "k-d1")
	board.docs.create({ id: "doc_b", title: "Budget", text: "Words.\n" }, bea(8), "k-d2")
	board.tables.addField("t1", { id: "f_about", name: "About", kind: "link" }, bea(9), "k-f3")
	board.tables.setCells("r1", {}, { f_about: { type: "doc", id: "doc_a" } }, bea(10), "k-c1")
	return made
}

describe("a link column", () => {
	it("shows what it links by its title, as a link to its page", async () => {
		const { layer } = linked()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const link = HtmlLocator.role("link", { name: /Plan/u, hidden: true })
			yield* page.expect(link).toHaveAttribute("href", "/doc/doc_a")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is picked by name from the keyboard, and replaces the one it held", async () => {
		const { board, layer } = linked()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /Plan/u }))
			yield* page.press("Enter")
			yield* page.type(HtmlLocator.label("Filter about"), "Bud")
			yield* TestClock.adjust("300 millis")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("menuitem", { name: /Budget/u })).toExist()
			// found after the typing, so no key has highlighted it: Enter picks it still
			yield* page.keydown(HtmlLocator.label("Filter about"), "Enter")
			assert.deepStrictEqual(board.tables.row("r1")?.cells["f_about"], { type: "doc", id: "doc_b" })
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("keeps what it links when its menu is opened and Enter pressed", async () => {
		const { board, layer } = linked()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /Plan/u }))
			yield* page.press("Enter")
			yield* TestClock.adjust("300 millis")
			yield* TestHost.settle
			yield* page.keydown(HtmlLocator.label("Filter about"), "Enter")
			assert.deepStrictEqual(board.tables.row("r1")?.cells["f_about"], { type: "doc", id: "doc_a" })
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("is read from a key or an address, and from nothing else", () => {
		assert.deepStrictEqual(linkRead("KIR-12", "KIR"), { type: "issue", id: "KIR-12" })
		assert.deepStrictEqual(linkRead("KIR-12 Fix the door", "KIR"), { type: "issue", id: "KIR-12" })
		assert.deepStrictEqual(linkRead("https://kira.test/issue/KIR-12/fix-the-door", "KIR"), {
			type: "issue",
			id: "KIR-12",
		})
		assert.deepStrictEqual(linkRead("/doc/doc_a", "KIR"), { type: "doc", id: "doc_a" })
		assert.isUndefined(linkRead("ABC-12", "KIR"))
		assert.isUndefined(linkRead("the plan", "KIR"))
	})

	it("is pasted as an address, and left empty for words that name nothing", () => {
		const { board } = linked()
		const pasted = pastedRows(
			"Name\tAbout\nA\t/doc/doc_b\nB\tthe plan",
			board.tables.get("t1")?.fields ?? [],
		)
		assert.deepStrictEqual(pasted.rows, [
			{ f_name: "A", f_about: { type: "doc", id: "doc_b" } },
			{ f_name: "B", f_about: null },
		])
		assert.lengthOf(pasted.unread, 1)
	})
})
