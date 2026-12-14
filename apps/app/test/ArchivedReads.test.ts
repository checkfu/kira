import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { RowPage } from "../src/RowPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An archived record's page, the same on each, on a real board in memory: it says it is
// archived, it reads as it was, its title and properties take no change, its thread's composer
// says why it is shut, and Restore in the banner brings it back.

const PAGES = {
	issue: (h: Html.H<typeof StageMessage.Type>) =>
		IssuePage(h, { key: "page", props: { number: 1 } }),
	project: (h: Html.H<typeof StageMessage.Type>) =>
		ProjectPage(h, { key: "page", props: { id: "p1" } }),
	row: (h: Html.H<typeof StageMessage.Type>) => RowPage(h, { key: "page", props: { id: "r1" } }),
}

/** A record's page as the shell draws it: under the words, the clock and the toasts. */
const TheRecord = Html.component({
	name: "TheRecord",
	model: Schema.Struct({}),
	message: StageMessage,
	props: Schema.Struct({ page: Schema.Literals(["issue", "project", "row"]) }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () => Toaster(h, { children: [PAGES[h.props.page](h)] }),
				}),
		}),
})

const restore = HtmlLocator.role("button", { name: "Restore" })
const properties = HtmlLocator.role("group", { name: "Properties" })
const thread = HtmlLocator.role("combobox", { name: "Write in the thread" })

const archivedProject = () =>
	world((board) => {
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		board.projects.edit("p1", "archived", false, true, person(BEA, 3), "k2")
	})

const archivedRow = () =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
		board.tables.addField(
			"t1",
			{ id: "f_name", name: "Name", kind: "text" },
			person(BEA, 3),
			"k-f1",
		)
		board.tables.addRow(
			{ id: "r1", table: "t1", cells: { f_name: "Write the post" } },
			person(BEA, 4),
			"k-r1",
		)
		board.tables.editRow("r1", "archived", false, true, person(BEA, 5), "k-a")
	})

const archivedIssue = () =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		board.issues.edit("issue_a", "archived", false, true, person(BEA, 3), "k2")
	})

describe("an archived project's page", () => {
	it("reads, takes no change, and Restore in the banner brings it back", async () => {
		const { board, layer } = archivedProject()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRecord, { page: "project" })
			yield* page.expect(Locator.text("This project is archived.")).toExist()
			// its name is there to read, and not to type in
			yield* page.expect(HtmlLocator.label("Project name")).toHaveValue("Launch")
			assert.strictEqual(page.root.get(HtmlLocator.label("Project name")).attrs?.["readonly"], "")
			// its properties are drawn, in a group that takes no change
			assert.isDefined(page.root.get(properties).attrs?.["disabled"])
			// its thread is read; the composer says why it takes nothing
			yield* page.expect(thread).toBeDisabled()
			yield* page.click(restore)
			yield* TestHost.settle
			assert.strictEqual(board.projects.get("p1")?.archived, false)
			yield* page.expect(Locator.text("This project is archived.")).toBeAbsent()
			assert.isUndefined(page.root.get(thread).attrs?.["disabled"])
			assert.isUndefined(page.root.get(HtmlLocator.label("Project name")).attrs?.["readonly"])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("an archived row's page", () => {
	it("reads, its thread says why it is shut, and Restore in the banner brings it back", async () => {
		const { board, layer } = archivedRow()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRecord, { page: "row" })
			yield* page.expect(Locator.text("This row is archived.")).toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Write the post" })).toExist()
			yield* page.expect(thread).toBeDisabled()
			yield* page.click(restore)
			yield* TestHost.settle
			assert.strictEqual(board.tables.row("r1")?.archived, false)
			yield* page.expect(Locator.text("This row is archived.")).toBeAbsent()
			assert.isUndefined(page.root.get(thread).attrs?.["disabled"])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("an archived issue's page", () => {
	it("reads, its title and properties take no change, and its composer says why", async () => {
		const { layer } = archivedIssue()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRecord, { page: "issue" })
			yield* page.expect(Locator.text("This issue is archived.")).toExist()
			yield* page.expect(HtmlLocator.label("Title")).toHaveValue("Ship it")
			assert.strictEqual(page.root.get(HtmlLocator.label("Title")).attrs?.["readonly"], "")
			assert.isDefined(page.root.get(properties).attrs?.["disabled"])
			yield* page.expect(thread).toBeDisabled()
			yield* page.expect(restore).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
