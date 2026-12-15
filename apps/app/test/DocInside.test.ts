import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { withLinkAt } from "../src/doc/Inside.ts"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// "/" makes a doc or a table inside the doc being written, and its link is that line of the text.

const docStage = (id: string) =>
	Html.component({
		name: "DocStage",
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
								view: () => DocPage(h, { key: "page", props: { id, site: "https://kira.test" } }),
							}),
					}),
			}),
	})

const WHOLE = `doc_${"a".repeat(32)}`
const CHILD = `doc_${"c".repeat(32)}`

const begun = () => HtmlPlay.make(docStage(WHOLE), {})

const line = (id: string, words = ""): Block => ({
	id,
	type: "paragraph",
	content: words === "" ? [] : [{ text: words }],
})

/** Types "/" on an empty line under the doc's words and picks `name`, the first the menu finds for it. */
const pick = (page: Effect.Success<ReturnType<typeof begun>>, name: string) =>
	Effect.gen(function* () {
		yield* page.mounted(AttachEditor, { _tag: "Live" })
		yield* TestHost.settle
		yield* page.mounted(AttachEditor, {
			_tag: "Edited",
			blocks: [line("one", "Before."), line("two", `/${name}`)],
			selection: {
				anchor: { block: "two", offset: 1 + name.length },
				focus: { block: "two", offset: 1 + name.length },
			},
			change: undefined,
		})
		yield* page.mounted(AttachEditor, {
			_tag: "Triggered",
			trigger: { kind: "slash", block: "two", from: 0, query: name },
		})
		yield* page.mounted(AttachEditor, {
			_tag: "PressedMenuKey",
			key: "Enter",
			blocks: [line("one", "Before."), line("two", `/${name}`)],
		})
		yield* TestHost.settle
	})

const seeded = () =>
	world((made) => {
		made.docs.create({ id: WHOLE, title: "Plan", text: "Before.\n" }, person(BEA, 2), "k1")
	})

describe('"/" in a doc', () => {
	it("makes a table inside it, its link on the line, and lists it nowhere else", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* begun()
			yield* pick(page, "table")
			// looking away sends the text at once
			yield* TestHost.setVisible(false)
			yield* TestHost.settle
			const [table] = board.tables.inDoc(WHOLE)
			assert.strictEqual(table?.home, `doc:${WHOLE}`)
			assert.include(board.docs.get(WHOLE)?.text, `[Untitled table](/table/${table?.id})`)
			// its rows are drawn on the line; under the text it is not listed again
			yield* page.expect(HtmlLocator.role("region", { name: "Untitled table" })).toExist()
			yield* page.expect(HtmlLocator.role("region", { name: "Docs" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("makes a doc inside it, keeps the line that links it, then opens it", async () => {
		const { board, layer } = seeded()
		const went = await Effect.gen(function* () {
			const page = yield* begun()
			yield* pick(page, "doc")
			yield* TestHost.settle
			return (yield* Router.Router).location().url
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const inside = board.docs.list({}).find((doc) => doc.home === `doc:${WHOLE}`)
		assert.include(board.docs.get(WHOLE)?.text, `[Untitled](/doc/${inside?.id})`)
		assert.strictEqual(went, `/doc/${inside?.id}`)
	})

	it("draws a doc its line links as a line of the text: its name now, the whole row its link", async () => {
		const { layer } = world((made) => {
			made.docs.create(
				{ id: WHOLE, title: "Plan", text: `Before.\n\n[Untitled](/doc/${CHILD})\n` },
				person(BEA, 2),
				"k1",
			)
			made.docs.create(
				{ id: CHILD, title: "Press list", home: `doc:${WHOLE}` },
				person(BEA, 3),
				"k2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* begun()
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("link", { name: "Press list" }))
				.toHaveAttribute("href", `/doc/${CHILD}`)
			yield* page.expect(HtmlLocator.role("region", { name: "Docs" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps a doc its line links when it is left untouched: no line points at nothing", async () => {
		const { board, layer } = world((made) => {
			made.docs.create(
				{ id: WHOLE, title: "Plan", text: `Before.\n\n[Untitled](/doc/${CHILD})\n` },
				person(BEA, 2),
				"k1",
			)
			made.docs.create({ id: CHILD, title: "Untitled", home: `doc:${WHOLE}` }, person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			yield* HtmlPlay.make(docStage(CHILD), {})
			yield* TestHost.settle
			yield* (yield* Router.Router).navigate("/docs")
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(board.docs.get(CHILD)?.title, "Untitled")
	})
})

describe("the line a link goes on", () => {
	const link = { href: "/doc/d", label: "Untitled" }
	const ids = (blocks: ReadonlyArray<Block>) =>
		withLinkAt(blocks, "two", link, () => "new").map((block) => block.id)
	it("is above an empty line, so the caret there stays, and under a line with words", () => {
		assert.deepStrictEqual(ids([line("one", "A"), line("two"), line("three")]), [
			"one",
			"new",
			"two",
			"three",
		])
		assert.deepStrictEqual(ids([line("two", "A"), line("three")]), ["two", "new", "three"])
		// the line went meanwhile: the link is not lost
		assert.deepStrictEqual(ids([line("one", "A")]), ["one", "new"])
	})
})
