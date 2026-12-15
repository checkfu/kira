import { person } from "@kira/board/Values"
import { Effect } from "effect"
import type { Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { withCards, withoutCards } from "../src/DocCards.ts"
import { AttachFiles } from "../src/Kira.ts"
import { fileEmbed, fromMarkdown, toMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { withOutside } from "./outside.ts"
import { heldOf, typing } from "./docCase.ts"
import { BEA, world } from "./world.ts"

// A file that is not a picture, dropped in a doc: stored with the doc's files, kept in the text
// as a line that links to it, and drawn as its card.

const MINE = `file_${"a".repeat(32)}`
const OTHER = `file_${"b".repeat(32)}`
const LINE = `[report.pdf](/api/files/${MINE})`

const card: Block = {
	id: "up",
	type: "embed",
	content: [],
	embed: fileEmbed({ name: "report.pdf", size: 2048, type: "application/pdf" }, "blob:local"),
}

/** The doc's text after the card of a file on its way up is put in it, and what the page says. */
const dropped = (answer: Layer.Layer<AttachFiles>) => {
	const { board, layer } = world((made) => {
		made.docs.create({ id: "d", title: "Plan", text: "Before.\n" }, person(BEA, 2), "k")
	})
	return Effect.gen(function* () {
		const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
		page.root.send(
			DocBodyMessage.ChangedBlocks({ blocks: [...(page.root.model()?.blocks ?? []), card] }),
		)
		page.root.send(
			DocBodyMessage.AddedFile({
				block: "up",
				name: "report.pdf",
				type: "application/pdf",
				preview: "blob:local",
			}),
		)
		yield* TestHost.settle
		yield* TestClock.adjust("8 seconds")
		yield* TestHost.settle
		return { text: board.docs.get("d")?.text, error: page.root.model()?.error }
	}).pipe(
		Effect.scoped,
		Effect.provide([withOutside(layer), TestClock.layer(), answer]),
		Effect.runPromise,
	)
}

describe("a file in a doc", () => {
	it("is a line of the text that links to it, once stored", async () => {
		const done = await dropped(
			AttachFiles.toLayer(
				Effect.succeed(({ files }) =>
					Effect.succeed(files.map(({ name, type }) => ({ id: MINE, name, type }))),
				),
			),
		)
		assert.strictEqual(done.text, `Before.\n\n${LINE}\n`)
		assert.isNull(done.error)
	})

	it("that could not be stored leaves the text as it was, and says so", async () => {
		const done = await dropped(AttachFiles.toLayer(Effect.succeed(() => Effect.succeed([]))))
		assert.strictEqual(done.text, "Before.\n")
		assert.strictEqual(done.error, "report.pdf couldn't be stored.")
	})

	it("is asked for from the / menu: the words asked with go, and no card comes until one is picked", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: "Before.\n" }, person(BEA, 2), "k")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), -1, ""))
			const asking: ReadonlyArray<Block> = [
				...(page.root.model()?.blocks ?? []),
				{ id: "two", type: "paragraph", content: [{ text: "/file" }] },
			]
			const end = { block: "two", offset: 5 }
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* page.mounted(AttachEditor, {
				_tag: "Edited",
				blocks: asking,
				selection: { anchor: end, focus: end },
				change: undefined,
			})
			yield* page.mounted(AttachEditor, {
				_tag: "Triggered",
				trigger: { kind: "slash", block: "two", from: 0, query: "file" },
			})
			yield* page.mounted(AttachEditor, { _tag: "PressedMenuKey", key: "Enter", blocks: asking })
			yield* TestHost.settle
			assert.deepStrictEqual(
				page.root
					.model()
					?.blocks.map((block) => [
						block.type,
						block.content.map((inline) => inline.text).join(""),
					]),
				[
					["paragraph", "Before."],
					["paragraph", ""],
				],
			)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is drawn as its card when it is the doc's own, and the text stays word for word", () => {
		const text = `${LINE}\n\nSee ${LINE}.\n\n[theirs](/api/files/${OTHER})\n`
		const blocks = fromMarkdown(text)
		const drawn = withCards(
			blocks,
			"https://kira.test",
			{
				issues: undefined,
				docs: undefined,
				files: new Map([[MINE, { name: "Q3 report.pdf", size: "2 KB" }]]),
			},
			String,
		)
		assert.deepStrictEqual(
			drawn.map((block) => [block.type, block.embed?.title, block.embed?.detail]),
			[
				["embed", "Q3 report.pdf", "2 KB"],
				["paragraph", undefined, undefined],
				["paragraph", undefined, undefined],
			],
		)
		assert.strictEqual(toMarkdown(withoutCards(drawn)), toMarkdown(blocks))
	})

	it("is read above its card when it is a PDF and the browser can, from the address that serves only PDFs", () => {
		const blocks = fromMarkdown(`${LINE}\n`)
		const embed = (pdf?: "page" | "card") =>
			withCards(
				blocks,
				"https://kira.test",
				{
					issues: undefined,
					docs: undefined,
					files: new Map([[MINE, { name: "report.pdf", size: "2 KB", ...(pdf && { pdf }) }]]),
				},
				String,
			)[0]?.embed
		const page = embed("page")
		assert.deepStrictEqual(
			[page?.kind, page?.media, page?.src, page?.href],
			["PDF", "pdf", `/api/files/${MINE}/pdf`, `/api/files/${MINE}`],
		)
		assert.deepStrictEqual(page?.actions, [
			{ id: "open", label: "Open" },
			{ id: "download", label: "Download" },
		])
		// a browser with no viewer: the card, and the same two things to do with it
		const alone = embed("card")
		assert.isUndefined(alone?.media)
		assert.deepStrictEqual(alone?.actions, page?.actions)
		// any other file is the card it was
		const other = embed()
		assert.deepStrictEqual(
			[other?.kind, other?.media, other?.actions],
			["File", undefined, undefined],
		)
	})
})
