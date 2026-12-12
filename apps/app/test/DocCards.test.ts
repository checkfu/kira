import { assert, describe, it } from "vitest"
import { cardNumbers, docIdOf, issueNumberOf, withCards, withoutCards } from "../src/DocCards.ts"
import { fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"

const ORIGIN = "https://kira.example"
const keyOf = (number: number) => `KIR-${number}`
const TEXT = [
	"Plan for the week.",
	"[KIR-12](/issue/KIR-12)",
	"See [KIR-12](/issue/KIR-12) for more.",
	"[the launch issue](https://kira.example/issue/KIR-7/ship-it)",
	"[elsewhere](https://other.example/issue/KIR-12)",
	"[gone](/issue/KIR-99)",
].join("\n\n")
const ISSUES = new Map([
	[12, { number: 12, key: "KIR-12", title: "Fix the list", detail: "In Progress · Ada" }],
	[7, { number: 7, key: "KIR-7", title: "Ship it", detail: "Todo" }],
])

describe("an issue's card in a doc", () => {
	it("takes only this workspace's own issue addresses", () => {
		for (const [href, number] of [
			["/issue/KIR-12", 12],
			["/issue/KIR-12/fix-the-list", 12],
			// the address an issue had before: links written then still draw
			["/task/KIR-3/old-address", 3],
			["/task/KIR-3", 3],
			["https://kira.example/issue/KIR-12", 12],
		] as const) {
			assert.strictEqual(issueNumberOf(href, ORIGIN), number, href)
		}
		for (const href of [
			"https://other.example/issue/KIR-12",
			"https://kira.example.evil.test/issue/KIR-12",
			"//other.example/issue/KIR-12",
			"/issue/KIR-12?x=1",
			"/issue/KIR-12/a/b",
			"/issue/12",
			"/issues/KIR-12",
			"/project/KIR-12",
			"javascript:alert(1)",
		]) {
			assert.isUndefined(issueNumberOf(href, ORIGIN), href)
		}
	})

	it("draws a line that is only an issue's link as its card, with the issue as it is now", () => {
		const blocks = fromMarkdown(TEXT)
		assert.deepStrictEqual(cardNumbers(blocks, ORIGIN), [12, 7, 99])
		const drawn = withCards(blocks, ORIGIN, { issues: ISSUES, docs: undefined }, keyOf)
		assert.deepStrictEqual(
			drawn.map((block) => block.type),
			["paragraph", "embed", "paragraph", "embed", "paragraph", "embed"],
		)
		assert.deepStrictEqual(
			[
				drawn[1]?.embed?.kind,
				drawn[1]?.embed?.title,
				drawn[1]?.embed?.detail,
				drawn[1]?.embed?.href,
			],
			["KIR-12", "Fix the list", "In Progress · Ada", "/issue/KIR-12"],
		)
		assert.strictEqual(drawn[3]?.embed?.title, "Ship it")
		// an issue the read did not find: purged, and no error
		assert.deepStrictEqual(
			[drawn[5]?.embed?.kind, drawn[5]?.embed?.title, drawn[5]?.embed?.detail],
			["KIR-99", "This issue was purged", undefined],
		)
		// until the read answers, the lines stay links
		assert.deepStrictEqual(
			withCards(blocks, ORIGIN, { issues: undefined, docs: undefined }, keyOf),
			blocks,
		)
	})

	it("keeps the doc's text word for word: cards are drawn, never stored", () => {
		const blocks = fromMarkdown(TEXT)
		const kept = withoutCards(withCards(blocks, ORIGIN, { issues: ISSUES, docs: undefined }, keyOf))
		assert.deepStrictEqual(kept, blocks)
		assert.strictEqual(toMarkdown(kept), TEXT)
		// a renamed issue changes what is drawn and nothing that is kept
		const renamed = new Map([[12, { number: 12, key: "KIR-12", title: "Renamed", detail: "Done" }]])
		assert.strictEqual(
			toMarkdown(
				withoutCards(withCards(blocks, ORIGIN, { issues: renamed, docs: undefined }, keyOf)),
			),
			TEXT,
		)
	})

	it("draws a line that is only another doc's link as that doc's card", () => {
		const id = `doc_${"a".repeat(32)}`
		const other = `doc_${"b".repeat(32)}`
		assert.strictEqual(docIdOf(`/doc/${id}`, ORIGIN), id)
		assert.strictEqual(docIdOf(`${ORIGIN}/doc/${id}`, ORIGIN), id)
		for (const href of [
			`https://other.example/doc/${id}`,
			`/doc/${id}/x`,
			"/doc/short",
			`/docs/${id}`,
		]) {
			assert.isUndefined(docIdOf(href, ORIGIN), href)
		}
		const text = `[the plan](/doc/${id})\n\n[an old plan](/doc/${other})\n\nSee [the plan](/doc/${id}).`
		const blocks = fromMarkdown(text)
		// no issue is named: nothing to read for issues
		assert.deepStrictEqual(cardNumbers(blocks, ORIGIN), [])
		const docs = new Map([[id, { title: "Launch plan", detail: "Launch" }]])
		const drawn = withCards(blocks, ORIGIN, { issues: undefined, docs }, keyOf)
		assert.deepStrictEqual(
			drawn.map((block) => [
				block.type,
				block.embed?.kind,
				block.embed?.title,
				block.embed?.detail,
			]),
			[
				["embed", "Doc", "Launch plan", "Launch"],
				["embed", "Doc", "This doc is archived or gone", undefined],
				["paragraph", undefined, undefined, undefined],
			],
		)
		assert.strictEqual(toMarkdown(withoutCards(drawn)), text)
	})
})
