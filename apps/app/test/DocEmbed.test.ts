import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	AS_LINK,
	asLink,
	EMBED_NOTE,
	linkChoices,
	PREVIEW_NOTE,
	titled,
	toTitle,
	withCards,
	withoutCards,
} from "../src/DocCards.ts"
import { ReadWebPage } from "../src/Kira.ts"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { BlocksView } from "../src/ui/uicontext/components/EditorBlocks.ts"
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

	it("loads nothing until its reader presses: the site's name and a button stand there", async () => {
		const Read = Html.component({
			name: "Read",
			model: Schema.Struct({}),
			message: Schema.TaggedUnion({ Never: {} }),
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) => h.div.children(BlocksView(h, { blocks: drawn(SHOWN) })),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Read, {})
			yield* page.expect(Locator.tag("iframe")).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Show page from maps.example" }))
				.toHaveText("Show page")
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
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

	/** Pastes the page's address on a line of its own, picks the choice `downs` below Link, and saves. */
	const picked = (downs: number, asked: Array<string> = [], frame: string | null = PAGE) => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: "Before.\n" }, person(BEA, 2), "k")
		})
		const titles = ReadWebPage.toLayer(
			Effect.succeed(({ url }) =>
				Effect.sync(() => {
					asked.push(url)
					return { title: "Area 7, a map", frame }
				}),
			),
		)
		return Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
			const first = page.root.model()?.blocks ?? []
			const pasted: ReadonlyArray<Block> = [
				...first,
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
				trigger: { kind: "link", block: "two", from: 0, query: PAGE },
			})
			// the page says whether it may be shown, while the menu is open
			yield* TestHost.settle
			for (const key of [
				...Array.from({ length: downs }, () => "ArrowDown" as const),
				"Enter" as const,
			]) {
				yield* page.mounted(AttachEditor, { _tag: "PressedMenuKey", key, blocks: pasted })
			}
			yield* saved
			return {
				notes: page.root.model()?.blocks.map((block) => block.note),
				text: board.docs.get("d")?.text ?? "",
			}
		}).pipe(Effect.scoped, Effect.provide([withOutside(layer), titles]), Effect.runPromise)
	}

	it("is made by picking Embed for the address just pasted, with a line to write on after it", async () => {
		const { notes, text } = await picked(2)
		assert.deepStrictEqual(notes, [undefined, EMBED_NOTE, undefined])
		assert.include(text, `<!-- block: ${EMBED_NOTE} -->`)
	})

	it("is framed from the address its page gives for that, which the line's note keeps", async () => {
		const frame = "https://play.example/embed/7?a=1&b=x|y"
		const { text } = await picked(2, [], frame)
		const kept = "https://play.example/embed/7?a=1&b=x%7Cy"
		assert.include(text, `[${PAGE}](${PAGE}) <!-- block: embed=${kept} -->`)
		const blocks = drawn(text, true)
		const card = blocks.find((block) => block.type === "embed")
		assert.deepInclude(card?.embed, { href: PAGE, media: "frame", src: kept })
		// read and written again it is the same text, and as a link again nothing is left of it
		assert.strictEqual(textOf(withoutCards(blocks)).trim(), text.trim())
		assert.isUndefined(asLink(fromMarkdown(text)[1]!).note)
	})

	it("is never offered for a page that refuses to be shown, nor before its page has said", async () => {
		const offered = (page: Parameters<typeof linkChoices>[0]) =>
			linkChoices(page).map((choice) => choice.id)
		assert.deepStrictEqual(offered(null), ["link", "preview"])
		assert.deepStrictEqual(offered({ href: PAGE, frame: null }), ["link", "preview"])
		assert.deepStrictEqual(offered({ href: PAGE, frame: "http://a.example/" }), ["link", "preview"])
		assert.deepStrictEqual(offered({ href: PAGE, frame: PAGE }), ["link", "preview", "embed"])
		// two steps down from Link is Link again: there is no third choice to reach
		const { text } = await picked(2, [], null)
		assert.notInclude(text, "<!--")
	})

	it("is never framed from this app's own address, nor one that isn't https", () => {
		for (const frame of [`${ORIGIN}/design/d1`, "http://a.example/", "javascript:alert(1)", ""]) {
			const line = `[a](${PAGE}) <!-- block: embed=${frame} -->`
			assert.notStrictEqual(drawn(line)[0]?.type, "embed", line)
		}
	})

	it("is not made by picking Link: the text is the address and nothing else", async () => {
		const asked: Array<string> = []
		const { notes, text } = await picked(0, asked)
		assert.deepStrictEqual(notes, [undefined, undefined])
		assert.notInclude(text, "<!--")
		// asked once, for what it may offer
		assert.deepStrictEqual(asked, [PAGE])
	})

	it("as a preview is a card of the page's title, kept as the link's words", async () => {
		const asked: Array<string> = []
		const { text } = await picked(1, asked)
		assert.deepStrictEqual(asked, [PAGE, PAGE])
		assert.include(text, `[Area 7, a map](${PAGE}) <!-- block: ${PREVIEW_NOTE} -->`)
		const card = drawn(text).find((block) => block.type === "embed")?.embed
		assert.deepInclude(card, { title: "Area 7, a map", detail: "maps.example", href: PAGE })
		assert.isUndefined(card?.media)
	})

	it("asks a title only for a link just chosen, never for one an undo or another person brought", () => {
		const bare = fromMarkdown(`[${PAGE}](${PAGE})`)
		const chosen = bare.map((block) => ({ ...block, note: PREVIEW_NOTE }))
		const id = bare[0]?.id ?? ""
		assert.deepStrictEqual(toTitle(bare, chosen), { block: id, href: PAGE })
		assert.isUndefined(toTitle(chosen, chosen))
		assert.isUndefined(toTitle(titled(chosen, id, PAGE, "A map"), chosen))
		assert.isUndefined(toTitle([], chosen))
		// its words were changed while the title was on its way: they stay
		const mine = [{ ...chosen[0]!, content: [{ text: "Mine", href: PAGE }] }]
		assert.deepStrictEqual(titled(mine, id, PAGE, "A map"), mine)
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
