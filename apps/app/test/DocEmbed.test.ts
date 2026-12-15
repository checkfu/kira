import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AS_LINK, EMBED_NOTE, withCards, withoutCards } from "../src/DocCards.ts"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { withOutside } from "./outside.ts"
import { heldOf, typing } from "./docCase.ts"
import { BEA, world } from "./world.ts"

// An address pasted on a line of its own can show its page in the doc. The line stays a link in
// the text, with a word in its note that says the page is shown: another reader of the text has
// the link, and nothing else is kept. Only another site's https page is ever framed.

const ORIGIN = "https://kira.test"
const PAGE = "https://maps.example/area/7"
const SHOWN = `Before.\n\n[${PAGE}](${PAGE}) <!-- block: ${EMBED_NOTE} -->\n`

const drawn = (text: string, acting = false) =>
	withCards(
		fromMarkdown(text),
		ORIGIN,
		{ issues: undefined, docs: undefined },
		(number) => `KIR-${number}`,
		null,
		acting,
	)
const textOf = (blocks: ReadonlyArray<Block>) => toMarkdown(blocks, { lossless: true })

describe("an embedded page in a doc", () => {
	it("is a frame of the page, and the text stays the link", () => {
		const blocks = drawn(SHOWN, true)
		assert.deepInclude(blocks[1]?.embed, { href: PAGE, media: "frame", title: "maps.example" })
		assert.deepStrictEqual(
			blocks[1]?.embed?.actions?.map((action) => action.id),
			[AS_LINK],
		)
		assert.strictEqual(textOf(withoutCards(blocks)), textOf(fromMarkdown(SHOWN)))
		assert.include(textOf(withoutCards(blocks)), `<!-- block: ${EMBED_NOTE} -->`)
	})

	it("is only ever another site's https page, on a line of its own", () => {
		for (const line of [
			`[a](http://maps.example/) <!-- block: embed -->`,
			`[a](${ORIGIN}/design/d1) <!-- block: embed -->`,
			`[a](/design/d1) <!-- block: embed -->`,
			`See [a](${PAGE}) <!-- block: embed -->`,
			`[a](${PAGE})`,
			`words <!-- block: embed -->`,
		]) {
			assert.notStrictEqual(drawn(line)[0]?.type, "embed", line)
		}
	})

	const saved = Effect.gen(function* () {
		yield* TestHost.settle
		yield* TestHost.setVisible(false)
		yield* TestHost.settle
	})

	it("is made by picking Embed for the address just pasted, with a line to write on after it", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: "Before.\n" }, person(BEA, 2), "k")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
			const [first] = page.root.model()?.blocks ?? []
			assert.isDefined(first)
			const pasted: ReadonlyArray<Block> = [
				first!,
				{ id: "two", type: "paragraph", content: [{ text: PAGE, href: PAGE }] },
			]
			const end = { block: "two", offset: PAGE.length }
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* page.mounted(AttachEditor, {
				_tag: "Edited",
				blocks: pasted,
				selection: { anchor: end, focus: end },
				change: undefined,
			})
			yield* page.mounted(AttachEditor, {
				_tag: "Triggered",
				trigger: { kind: "link", block: "two", from: 0, query: "" },
			})
			// the first choice is the link it is: Down goes to Embed
			yield* page.mounted(AttachEditor, {
				_tag: "PressedMenuKey",
				key: "ArrowDown",
				blocks: pasted,
			})
			yield* page.mounted(AttachEditor, { _tag: "PressedMenuKey", key: "Enter", blocks: pasted })
			yield* saved
			const blocks = page.root.model()?.blocks ?? []
			assert.deepStrictEqual(
				blocks.map((block) => block.note),
				[undefined, EMBED_NOTE, undefined],
			)
			assert.include(board.docs.get("d")?.text, `<!-- block: ${EMBED_NOTE} -->`)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is a link again when asked, and the text says nothing of it", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: SHOWN }, person(BEA, 2), "k")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
			const line = page.root.model()?.blocks[1]
			assert.strictEqual(line?.note, EMBED_NOTE)
			page.root.send(
				DocBodyMessage.PressedCard({ block: line?.id ?? "", action: AS_LINK, issue: null }),
			)
			yield* saved
			const text = board.docs.get("d")?.text ?? ""
			assert.include(text, PAGE)
			assert.notInclude(text, "<!--")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
