import { person } from "@kira/board/Values"
import { PLAIN_DISPLAY } from "@kira/board/Views"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { withoutCards } from "../src/DocCards.ts"
import { chartsIn, listOf, viewsIn, withCharts, withViews } from "../src/DocViews.ts"
import { nothingChosen } from "../src/FilterBar.ts"
import { fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { heldOf, typing } from "./docCase.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// A live list in a doc: a line that is only a link to a filtered issue list.

const SITE = "https://kira.test"
const line = (id: string, text: string, href?: string): Block => ({
	id,
	type: "paragraph",
	content: [href === undefined ? { text } : { text, href }],
})

describe("a live list in a doc", () => {
	it("is a link to one of this workspace's issue lists with a filter, and nothing else", () => {
		assert.deepStrictEqual(listOf("/?status=todo", SITE)?.chosen.status, ["todo"])
		assert.strictEqual(listOf(`${SITE}/my-issues?priority=urgent`, SITE)?.list, "assigned")
		assert.strictEqual(listOf("/my-issues?tab=assigned&status=todo", SITE)?.list, "assigned")
		assert.strictEqual(listOf("/project/proj_a/issues?status=done", SITE)?.project, "proj_a")
		// a list with no filter, or one only the address could not read, is a link
		assert.isUndefined(listOf("/", SITE))
		assert.isUndefined(listOf("/?status=flying", SITE))
		assert.isUndefined(listOf("/?view=board", SITE))
		assert.isUndefined(listOf("/my-issues?tab=created", SITE))
		// another site's list, another page of this one, a protocol-relative address
		assert.isUndefined(listOf("https://elsewhere.test/?status=todo", SITE))
		assert.isUndefined(listOf("/docs", SITE))
		assert.isUndefined(listOf("//elsewhere.test/?status=todo", SITE))
	})

	it("is a link to a saved view, whose own filter it reads when drawn", () => {
		assert.strictEqual(listOf("/view/v1", SITE)?.saved, "v1")
		assert.strictEqual(listOf(`${SITE}/view/v1?layout=board`, SITE)?.saved, "v1")
		assert.isNull(listOf("/?status=todo", SITE)?.saved ?? null)
	})

	it("shows only top-level backlog issues for a Backlog view with sub-issues hidden", async () => {
		const { board, layer } = world((made) => {
			const by = person(BEA, 2)
			made.issues.file({ id: "a", title: "Plan launch", status: "backlog" }, by, "a")
			made.issues.file({ id: "b", title: "Write notes", status: "backlog", parent: "a" }, by, "b")
			made.issues.file({ id: "c", title: "Old release", status: "done" }, by, "c")
			made.views.save(
				{
					id: "v1",
					name: "Up next",
					home: "all",
					tab: "backlog",
					chosen: nothingChosen,
					layout: "list",
					display: { ...PLAIN_DISPLAY, subIssues: false },
				},
				by,
			)
			made.docs.create({ id: "d", title: "Plan", text: "[Up next](/view/v1)" }, by, "d")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* TestHost.settle
			const view = Locator.get(page.root.container, HtmlLocator.role("region", { name: "Up next" }))
			const text = Locator.textOf(view)
			assert.include(text, "Plan launch")
			assert.notInclude(text, "Write notes")
			assert.notInclude(text, "Old release")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps the personal tab and the filter in each link's rows and heading", async () => {
		const links = [
			["Assigned", "/my-issues?status=todo", ["Pack bags"]],
			["Created", "/my-issues?tab=created&status=todo", ["Buy tickets"]],
			[
				"Subscribed",
				"/my-issues?tab=subscribed&status=todo",
				["Pack bags", "Buy tickets", "Get visas"],
			],
			["Activity", "/my-issues?tab=activity&status=todo", ["Buy tickets", "Book hotel"]],
		] as const
		const { board, layer } = world((made) => {
			const sam = "sam@example.com"
			const reader = person(BEA, 2)
			const other = person(sam, 3)
			made.people.invite(sam, reader)
			made.people.join(sam, "Sam", other)
			made.issues.file({ id: "a", title: "Pack bags", status: "todo", assignee: BEA }, other, "a")
			made.issues.file({ id: "b", title: "Buy tickets", status: "todo" }, reader, "b")
			made.issues.file({ id: "c", title: "Get visas", status: "todo" }, other, "c")
			made.notices.follow("issue", "c", true, reader)
			made.issues.file({ id: "d1", title: "Reserve", status: "todo" }, other, "d1")
			made.issues.edit("d1", "title", "Reserve", "Book hotel", reader, "edit")
			made.issues.file({ id: "e", title: "Plan route", status: "done", assignee: BEA }, reader, "e")
			const text = links.map(([name, href]) => `[${name}](${href})`).join("\n\n")
			made.docs.create({ id: "d", title: "Plan", text }, reader, "d")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* TestHost.settle
			for (const [name, href, expected] of links) {
				yield* page.expect(HtmlLocator.role("link", { name })).toHaveAttribute("href", href)
				const view = Locator.get(page.root.container, HtmlLocator.role("region", { name }))
				const rows = Locator.all(view, Locator.tag("li"))
				assert.lengthOf(rows, expected.length, name)
				for (const title of expected) {
					assert.include(Locator.textOf(view), title, name)
				}
			}
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is a link to a table, drawn as the table's rows", () => {
		assert.strictEqual(listOf("/table/table_a", SITE)?.table, "table_a")
		assert.strictEqual(listOf(`${SITE}/table/table_a`, SITE)?.table, "table_a")
		assert.isNull(listOf("/view/v1", SITE)?.table ?? null)
	})

	it("draws such a line as a database block and writes it back word for word", () => {
		const blocks = [
			line("a", "Open bugs", "/?status=todo,in_progress"),
			line("b", "Just words"),
			line("c", "Home", "/"),
		]
		assert.deepStrictEqual(
			viewsIn(blocks, SITE).map((view) => [view.block, view.label, view.chosen.status]),
			[["a", "Open bugs", ["todo", "in_progress"]]],
		)
		const drawn = withViews(blocks, SITE)
		assert.deepStrictEqual(
			drawn.map((block) => block.type),
			["database", "paragraph", "paragraph"],
		)
		assert.deepStrictEqual(withoutCards(drawn), blocks)
	})
})

describe("a live chart in a doc", () => {
	const chart = (text: string) => `Before.\n\n\`\`\`kira-chart\n${text}\n\`\`\`\n\nAfter.`
	const good = '{"title": "By status", "view": "lake_issues", "group": "status"}'

	it("is a kira-chart block, drawn over its place and kept as the text it is", () => {
		const blocks = fromMarkdown(chart(good))
		const [found] = chartsIn(blocks, null)
		assert.strictEqual(found?.title, "By status")
		assert.deepStrictEqual(
			[found?.question.shape, found?.question.measure, found?.question.filters],
			["bar", { count: true }, []],
		)
		const drawn = withCharts(blocks, null)
		assert.deepStrictEqual(
			drawn.map((block) => block.type),
			["paragraph", "database", "paragraph"],
		)
		assert.deepStrictEqual(withoutCards(drawn), blocks)
		// what is copied off the page is the chart's text, not its title
		assert.strictEqual(toMarkdown(drawn), toMarkdown(blocks))
	})

	it("is text while it is being written", () => {
		const blocks = fromMarkdown(chart(good))
		const id = blocks[1]?.id ?? ""
		assert.deepStrictEqual(chartsIn(blocks, id), [])
		assert.deepStrictEqual(withCharts(blocks, id), blocks)
	})

	it("stays code when it can't be read, or says something a question has no word for", () => {
		for (const bad of [
			'{"title": "Half',
			'{"view": "lake_issues"}',
			'{"title": "Nowhere", "view": "secrets"}',
			'{"title": "Mistyped", "view": "lake_issues", "filter": []}',
		]) {
			const blocks = fromMarkdown(chart(bad))
			assert.deepStrictEqual(chartsIn(blocks, null), [], bad)
			assert.deepStrictEqual(withCharts(blocks, null), blocks, bad)
		}
	})
})
