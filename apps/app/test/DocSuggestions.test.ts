import type { Actor } from "@kira/board/Values"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What was suggested for a doc, on its page, on a real board in memory: a person takes a
// change or leaves it.

const TheDoc = Html.component({
	name: "TheDoc",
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

const BOT = `agent_${"c".repeat(32)}`
const bot = (at: number): Actor => ({ by: BOT, kind: "agent", for: BEA, door: "mcp", at })
const TEXT = "# Plan\n\nShip on Friday.\n\nThen rest.\n"
type Board = ReturnType<typeof world>["board"]
/** A doc with one suggestion of three changes: a block reworded, one added, one removed. */
const suggested = (board: Board) => {
	board.docs.create({ id: "doc_a", title: "Plan", text: TEXT }, person(BEA, 2), "k1")
	const blocks = board.docs.blocks("doc_a")
	board.suggestions.suggest(
		{
			id: "s1",
			doc: "doc_a",
			summary: "Move the date",
			edits: [
				{ _tag: "Replace", block: blocks[1]?.id ?? "", markdown: "Ship on Monday." },
				{ _tag: "Insert", markdown: "Tell the team.", after: blocks[1]?.id ?? "" },
				{ _tag: "Delete", block: blocks[2]?.id ?? "" },
			],
		},
		bot(3),
	)
	return blocks
}
const section = HtmlLocator.role("region", { name: "Suggestions" })
const change = (n: number, of = 3) => HtmlLocator.role("listitem", { name: `Change ${n} of ${of}` })
const within = (n: number, name: string) =>
	Locator.inside(change(n), HtmlLocator.role("button", { name }))

describe("a doc's suggestions", () => {
	it("shows no part for them when none is waiting", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: TEXT }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.label("Title")).toHaveValue("Plan")
			yield* page.expect(section).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1311): the card showed the markdown source ("Beta line, **bold** now"), and
	// the doc then drew it bold
	it("draws a change's words as the doc will draw them, not as markdown", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: TEXT }, person(BEA, 2), "k1")
			const blocks = board.docs.blocks("doc_a")
			board.suggestions.suggest(
				{
					id: "s1",
					doc: "doc_a",
					summary: "Bold the date",
					edits: [{ _tag: "Replace", block: blocks[1]?.id ?? "", markdown: "Ship on **Monday**." }],
				},
				bot(3),
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(section).toExist()
			yield* page.expect(Locator.inside(change(1, 1), Locator.tag("strong"))).toHaveText("Monday")
			yield* page.expect(Locator.inside(change(1, 1), Locator.text("**Monday**"))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("lists each change as it read and would read; accepting one changes the doc, rejecting one does not", async () => {
		const { board, layer } = world((board) => {
			suggested(board)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(section).toExist()
			yield* page.expect(Locator.text("Move the date")).toExist()
			yield* page.expect(Locator.text("Rewrite · 1 of 3")).toExist()
			yield* page.expect(Locator.text("Add · 2 of 3")).toExist()
			yield* page.expect(Locator.text("Remove · 3 of 3")).toExist()
			yield* page.click(within(1, "Accept"))
			yield* page.expect(Locator.text("Rewrite · 1 of 3 · Accepted")).toExist()
			assert.strictEqual(board.docs.get("doc_a")?.text, "# Plan\n\nShip on Monday.\n\nThen rest.\n")
			// the accepted change is the person's own line of the doc's history
			assert.strictEqual(board.activity("doc", "doc_a").at(-1)?.by, BEA)
			yield* page.click(within(3, "Reject"))
			yield* page.expect(Locator.text("Remove · 3 of 3 · Rejected")).toExist()
			assert.include(board.docs.get("doc_a")?.text ?? "", "Then rest.")
			// the last one decided settles it, and the part goes
			yield* page.click(within(2, "Accept"))
			yield* page.expect(section).toBeAbsent()
			assert.strictEqual(
				board.docs.get("doc_a")?.text,
				"# Plan\n\nShip on Monday.\n\nTell the team.\n\nThen rest.\n",
			)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("says when the block changed since, and takes the change only when asked again", async () => {
		const { board, layer } = world((board) => {
			const blocks = suggested(board)
			board.docs.editBlocks(
				"doc_a",
				[{ _tag: "Replace", block: blocks[1]?.id ?? "", markdown: "Ship on Thursday." }],
				person(BEA, 5),
				"e1",
			)
			// and the block the third change removes is already gone
			board.docs.editBlocks(
				"doc_a",
				[{ _tag: "Delete", block: blocks[2]?.id ?? "" }],
				person(BEA, 6),
				"e2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(within(1, "Accept"))
			yield* page.expect(Locator.text("This block changed since it was suggested.")).toExist()
			assert.include(board.docs.get("doc_a")?.text ?? "", "Ship on Thursday.")
			yield* page.click(within(1, "Accept anyway"))
			yield* page.expect(Locator.text("Rewrite · 1 of 3 · Accepted")).toExist()
			assert.include(board.docs.get("doc_a")?.text ?? "", "Ship on Monday.")
			yield* page.click(within(3, "Accept"))
			yield* page.expect(Locator.text("Its block is gone, so it can only be rejected.")).toExist()
			yield* page.expect(within(3, "Accept")).toBeAbsent()
			yield* page.click(within(3, "Reject"))
			yield* page.expect(Locator.text("Remove · 3 of 3 · Rejected")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
