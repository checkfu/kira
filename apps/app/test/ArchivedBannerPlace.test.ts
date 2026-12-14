import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { ProjectUpdates } from "../src/ProjectUpdates.ts"
import { RowPage } from "../src/RowPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: the archived banner sat above the title on an issue and a project but below it on a row,
// and a project's Updates tab had none. It is said first, above the title, on every record's
// page, from the one place the shared layout gives it.

const PAGES = {
	issue: (h: Html.H<typeof StageMessage.Type>) =>
		IssuePage(h, { key: "page", props: { number: 1 } }),
	project: (h: Html.H<typeof StageMessage.Type>) =>
		ProjectPage(h, { key: "page", props: { id: "p1" } }),
	updates: (h: Html.H<typeof StageMessage.Type>) =>
		ProjectUpdates(h, { key: "page", props: { id: "p1" } }),
	row: (h: Html.H<typeof StageMessage.Type>) => RowPage(h, { key: "page", props: { id: "r1" } }),
}
type Shown = keyof typeof PAGES

const TheRecord = Html.component({
	name: "TheRecord",
	model: Schema.Struct({}),
	message: StageMessage,
	props: Schema.Struct({ page: Schema.Literals(["issue", "project", "updates", "row"]) }),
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

/** Every record archived by Bea: an issue, a project, and a row of a table. */
const archived = () =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k-i")
		board.issues.edit("issue_a", "archived", false, true, person(BEA, 3), "k-ia")
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k-p")
		board.projects.edit("p1", "archived", false, true, person(BEA, 3), "k-pa")
		board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t")
		board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, person(BEA, 3), "k-f")
		board.tables.addRow(
			{ id: "r1", table: "t1", cells: { f_name: "Write the post" } },
			person(BEA, 4),
			"k-r",
		)
		board.tables.editRow("r1", "archived", false, true, person(BEA, 5), "k-ra")
	})

/** What each page's title is: a field on an issue and a project, a heading on a row. */
const TITLES: Readonly<Record<Shown, Locator.Locator>> = {
	issue: HtmlLocator.label("Title"),
	project: HtmlLocator.label("Project name"),
	updates: HtmlLocator.role("textbox", { name: "Write an update" }),
	row: HtmlLocator.role("heading", { name: "Write the post" }),
}

const WHAT: Readonly<Record<Shown, string>> = {
	issue: "issue",
	project: "project",
	updates: "project",
	row: "row",
}

describe("an archived record's banner", () => {
	for (const shown of ["issue", "project", "row"] as const) {
		it(`is said first, above the title, on a${shown === "issue" ? "n" : ""} ${shown}'s page`, async () => {
			const { layer } = archived()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheRecord, { page: shown })
				const banner = Locator.text(`This ${WHAT[shown]} is archived.`, { exact: false })
				yield* page.expect(banner).toExist()
				// every element, in the order a reader meets them; the thread's composer says the same
				// words, far below, so the first is the banner
				const order = page.root.all(Locator.not(Locator.text("no such words here")))
				const said = page.root.all(banner)[0]
				const first = said === undefined ? -1 : order.indexOf(said)
				assert.isAbove(first, -1)
				assert.isBelow(first, order.indexOf(page.root.get(TITLES[shown])))
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		})
	}

	it("is on a project's Updates tab too, and its Restore brings the project back", async () => {
		const { board, layer } = archived()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRecord, { page: "updates" })
			yield* page.expect(Locator.text("This project is archived.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* TestHost.settle
			assert.strictEqual(board.projects.get("p1")?.archived, false)
			yield* page.expect(Locator.text("This project is archived.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
