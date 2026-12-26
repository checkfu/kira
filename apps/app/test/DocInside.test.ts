import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { withCards } from "../src/DocCards.ts"
import { withLinkAt } from "../src/doc/Inside.ts"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { CARD, sameWords, wordsOf } from "../src/ui/uicontext/components/Blocks.ts"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { applyBlockType } from "../src/ui/uicontext/components/Editor.core.ts"
import {
	arrivalOf,
	AttachEditor,
	caretAtChange,
	historyOnArrival,
	placedOnly,
	reshownOnly,
	stepOnArrival,
} from "../src/ui/uicontext/components/EditorMount.ts"
import type { Arrival } from "../src/ui/uicontext/components/EditorMount.ts"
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

/**
 * Types "/" on an empty line under the doc's words and picks `name`, the first the menu finds for it,
 * and goes on to type `after` there, before anything is answered.
 */
const pick = (page: Effect.Success<ReturnType<typeof begun>>, name: string, after = "") =>
	Effect.gen(function* () {
		yield* page.mounted(AttachEditor, { _tag: "Live" })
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
		if (after !== "") {
			const caret = { block: "two", offset: after.length }
			yield* page.mounted(AttachEditor, {
				_tag: "Edited",
				blocks: [line("one", "Before."), line("two", after)],
				selection: { anchor: caret, focus: caret },
				change: undefined,
			})
		}
		yield* TestHost.settle
	})

/** A doc to write in. A table made in it is there once `rowAdds` lets its rows be made. */
const seeded = (rowAdds: Effect.Effect<void> | null = null) =>
	world(
		(made) => {
			made.docs.create({ id: WHOLE, title: "Plan", text: "Before.\n" }, person(BEA, 2), "k1")
		},
		[],
		{ environments: [], vaults: [] },
		null,
		[],
		null,
		null,
		null,
		null,
		null,
		null,
		null,
		rowAdds,
	)

/** The file the editor was told to ask for, and on which line. */
const picksOf = Schema.decodeUnknownSync(
	Schema.Struct({
		pickFiles: Schema.NullOr(
			Schema.Struct({ block: Schema.String, accept: Schema.NullOr(Schema.String) }),
		),
	}),
)

describe('"/" in a doc', () => {
	// SEEN: "/image" emptied its line and did nothing more, as a picture not picked yet is no words
	it.each([
		["image", "image/*"],
		["file", null],
	])(
		"asks for the file at once for /%s, and leaves the line until one is picked",
		async (name, accept) => {
			const { layer } = seeded()
			await Effect.gen(function* () {
				const page = yield* begun()
				yield* pick(page, name)
				const { host } = yield* TestHost.TestHost
				const [asked] = host
					.mounts()
					.filter((each) => each.mount.name === "Editor.Attach")
					.map((each) => picksOf(each.mount.args).pickFiles)
				assert.deepStrictEqual(asked, { block: "two", accept })
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		},
	)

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

	it("leaves the caret in the doc when the writer typed on before the table was there", async () => {
		const gate = Deferred.makeUnsafe<void>()
		const { layer } = seeded(Deferred.await(gate))
		await Effect.gen(function* () {
			const page = yield* begun()
			yield* pick(page, "table", "Next we")
			yield* Deferred.succeed(gate, undefined)
			yield* TestHost.settle
			const name = HtmlLocator.role("textbox", { name: "Table name" })
			yield* page.expect(name).toExist()
			yield* page.expect(name).toBeFocused(false)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("makes a table ready to fill in: two columns, three rows, and its name under the caret", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* begun()
			yield* pick(page, "table")
			const made = () => board.tables.inDoc(WHOLE)[0]
			assert.deepStrictEqual(
				made()?.fields.map((field) => [field.name, field.kind]),
				[
					["Name", "text"],
					["Notes", "text"],
				],
			)
			assert.strictEqual(made()?.rows, 3)
			const name = HtmlLocator.role("textbox", { name: "Table name" })
			yield* page.expect(name).toBeFocused()
			yield* page.type(name, "Launch tasks")
			yield* page.press("Enter")
			yield* TestHost.settle
			assert.strictEqual(made()?.title, "Launch tasks")
			yield* page.expect(HtmlLocator.role("region", { name: "Launch tasks" })).toExist()
			// Enter goes on to the first row: what is typed next is its name
			yield* page.press("Enter")
			yield* page.type(HtmlLocator.role("textbox", { name: /^Name/u }), "Write the post")
			yield* page.press("Enter")
			yield* TestHost.settle
			const [first] = board.tables.rows(made()?.id ?? "", { take: 1 }).rows
			assert.deepStrictEqual(Object.values(first?.cells ?? {}), ["Write the post"])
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

// SEEN on live: type "/", pick Table (or Doc): the block is added, and Cmd+Z does not take it away.
// The record is made on the board after the pick, and its link came to the editor as a change from
// someone else that altered the words, which empties undo and redo. It is the reader's own step:
// one Cmd+Z takes the link out and puts the caret where "/" was typed, a second brings back what was
// typed before, and redo puts the very same line back, so no second record is made.
//
// The editor's history runs in its mount, which the test host does not run, so what it follows
// (`stepOnArrival`, `historyOnArrival`) is replayed here over undo kept as pages with their carets.

type Where = { readonly block: string; readonly offset: number }
type Seen = { readonly page: ReadonlyArray<Block>; readonly caret: Where | null }
type Step =
	| { readonly _tag: "Typed"; readonly page: ReadonlyArray<Block>; readonly caret: Where }
	| {
			readonly _tag: "Arrived"
			readonly arrival: Arrival
			readonly page: ReadonlyArray<Block>
			readonly caret?: Where
	  }
	| { readonly _tag: "Undo" }
	| { readonly _tag: "Redo" }

/** What the reader's editor shows after `steps`, undo and redo kept as the mount keeps them. */
const replay = (start: Seen, steps: ReadonlyArray<Step>): Seen => {
	let now = start
	const undo: Array<Seen> = []
	const redo: Array<Seen> = []
	for (const step of steps) {
		if (step._tag === "Typed") {
			undo.push(now)
			redo.length = 0
			now = { page: step.page, caret: step.caret }
		} else if (step._tag === "Arrived") {
			const words = !sameWords(now.page, step.page)
			if (stepOnArrival(step.arrival, words) === "Push") {
				undo.push(now)
				redo.length = 0
			}
			if (historyOnArrival(step.arrival, words) === "Clear") {
				undo.length = 0
				redo.length = 0
			}
			now = { page: step.page, caret: step.caret ?? now.caret }
		} else {
			const [from, to] = step._tag === "Undo" ? [undo, redo] : [redo, undo]
			const back = from.pop()
			if (back !== undefined) {
				to.push(now)
				now = back
			}
		}
	}
	return now
}

const words = (page: ReadonlyArray<Block>) =>
	page.map((block) => block.content.map((run) => run.text).join(""))

const at = (block: string, offset: number) => ({ block, offset })

describe("Cmd+Z after a table or a doc is picked from the / menu", () => {
	const before = [line("one", "Before.")]
	const slash = [line("one", "Before."), line("two", "/table")]
	const cleared = [line("one", "Before."), line("two")]
	const linked: ReadonlyArray<Block> = [
		line("one", "Before."),
		{
			id: "made",
			type: "paragraph",
			content: [{ text: "Untitled table", href: "/table/t1" }],
		},
		line("two"),
	]
	/** typed "/table" on a new line, the pick took "/table" out, then the record's link came */
	const picked = (arrival: Arrival): Array<Step> => [
		{ _tag: "Typed", page: slash, caret: at("two", 6) },
		{ _tag: "Arrived", arrival: "acknowledge", page: cleared, caret: at("two", 0) },
		{ _tag: "Arrived", arrival, page: linked },
	]

	it("is a step of the reader's own, whatever the link did to the words", () => {
		assert.strictEqual(stepOnArrival("own", true), "Push")
		assert.strictEqual(historyOnArrival("own", true), "Keep")
		// nothing else began to push a step, or to keep one: others' words still clear it
		assert.strictEqual(stepOnArrival("replace", true), "None")
		assert.strictEqual(stepOnArrival("echo", true), "None")
		assert.strictEqual(historyOnArrival("replace", true), "Clear")
	})

	it("takes the link away in one step, with the caret back where / was typed", () => {
		const start: Seen = { page: before, caret: null }
		const shown = replay(start, picked("own"))
		assert.deepStrictEqual(words(shown.page), ["Before.", "Untitled table", ""])
		const undone = replay(start, [...picked("own"), { _tag: "Undo" }])
		assert.deepStrictEqual(undone.page, cleared)
		assert.deepStrictEqual(undone.caret, at("two", 0))
		// the caret is where the editor would put it too: its line is there
		assert.deepStrictEqual(caretAtChange(linked, undone.page, null), {
			anchor: at("two", 0),
			focus: at("two", 0),
		})
	})

	it("brings back what was typed before with a second step, and redo puts the same line back", () => {
		const start: Seen = { page: before, caret: null }
		const twice = replay(start, [...picked("own"), { _tag: "Undo" }, { _tag: "Undo" }])
		assert.deepStrictEqual(twice.page, before)
		const redone = replay(start, [
			...picked("own"),
			{ _tag: "Undo" },
			{ _tag: "Undo" },
			{ _tag: "Redo" },
			{ _tag: "Redo" },
		])
		// the very page that had the link: the same line, so the same record, and none made again
		assert.deepStrictEqual(redone.page, linked)
		assert.deepStrictEqual(
			redone.page.flatMap((block) =>
				block.content.flatMap((run) => (run.href === undefined ? [] : [run.href])),
			),
			["/table/t1"],
		)
	})

	it("did nothing to undo before: the link emptied history", () => {
		// the arrival as it was taken, someone else's change: undo and redo are gone
		const start: Seen = { page: before, caret: null }
		const gone = replay(start, [...picked("replace"), { _tag: "Undo" }])
		assert.deepStrictEqual(gone.page, linked)
	})
})

// An arrival holding the reader's link and someone else's new words together is not the reader's own
// step: Cmd+Z would go back past those words. The link must be the whole change.
describe("when a placed link is the whole change", () => {
	const made: Block = {
		id: "made",
		type: "paragraph",
		content: [{ text: "Untitled table", href: "/table/t1" }],
	}
	const before = [line("one", "Before."), line("two")]

	it("is, wherever the link line went in", () => {
		assert.isTrue(placedOnly(before, [line("one", "Before."), made, line("two")]))
		assert.isTrue(placedOnly(before, [made, line("one", "Before."), line("two")]))
		assert.isTrue(placedOnly(before, [line("one", "Before."), line("two"), made]))
		// the board's own ids for the same words do not make it another change
		assert.isTrue(placedOnly(before, [line("a", "Before."), made, line("b")]))
	})

	it("is not, with another person's words in the same arrival", () => {
		assert.isFalse(placedOnly(before, [line("one", "Before. And theirs."), made, line("two")]))
		assert.isFalse(
			placedOnly(before, [line("one", "Before."), made, line("two"), line("three", "Theirs.")]),
		)
		assert.isFalse(placedOnly(before, [line("one", "Before."), made, line("two", "Theirs.")]))
	})

	it("is not, when what came is no one link line, or none", () => {
		assert.isFalse(placedOnly(before, before))
		assert.isFalse(
			placedOnly(before, [line("one", "Before."), line("three", "Not a link."), line("two")]),
		)
		assert.isFalse(
			placedOnly(before, [line("one", "Before."), made, { ...made, id: "again" }, line("two")]),
		)
	})
})

const named = (label: string): Block => ({
	id: "m",
	type: "paragraph",
	content: [{ text: label, mention: { kind: "person", id: "bea@example.com", label } }],
})

// The page hands the editor its text as it is drawn: a table's link is the table, a doc's its card,
// a person their name. Undo is about the words, so none of that may read as someone else's change.
describe("whose change an arrival is, in the text as it is drawn", () => {
	const drawn: Block = {
		id: "made",
		type: "database",
		content: [],
		embed: {
			kind: "Table",
			id: `${CARD}Untitled table`,
			title: "Untitled table",
			href: "/table/t1",
		},
	}
	const link: Block = {
		id: "made",
		type: "paragraph",
		content: [{ text: "Untitled table", href: "/table/t1" }],
	}
	const before = [line("one", "A few words")]
	const taken = { own: 0, placed: 0 }

	it("is the reader's own when the link they picked comes drawn as its table", () => {
		const blocks = [...before, drawn]
		assert.strictEqual(arrivalOf(before, { blocks, own: null, placed: 1 }, taken), "own")
		// and once taken, the same number is no step again
		assert.strictEqual(
			arrivalOf(before, { blocks, own: null, placed: 1 }, { own: 0, placed: 1 }),
			"replace",
		)
	})

	it("is the reader's own when a link is shown another way: a page as its link, an address as its title", () => {
		const href = "https://maps.example/7"
		const shown = (note: string | undefined, text = href): Block => ({
			id: "page",
			type: "paragraph",
			content: [{ text, href }],
			...(note === undefined ? {} : { note }),
		})
		const draw = (...blocks: ReadonlyArray<Block>) =>
			withCards(blocks, "https://kira.test", { issues: undefined, docs: undefined }, String)
		const arrival = (was: ReadonlyArray<Block>, blocks: ReadonlyArray<Block>, placed = 1) =>
			arrivalOf(draw(...was), { blocks: draw(...blocks), own: null, placed }, taken)
		const words = line("one", "A few words")
		assert.strictEqual(arrival([words, shown("embed")], [words, shown(undefined)]), "own")
		assert.strictEqual(
			arrival([shown("preview"), words], [shown("preview", "Area 7"), words]),
			"own",
		)
		// not asked for by the reader, or with someone else's words beside it, it is another's change
		assert.strictEqual(arrival([shown("embed")], [shown(undefined)], 0), "replace")
		const theirs = line("one", "Their words")
		assert.strictEqual(arrival([words, shown("embed")], [theirs, shown(undefined)]), "replace")
		assert.strictEqual(arrival([shown("embed"), words], [shown(undefined), theirs]), "replace")
		// nor when the line goes somewhere else now, or is another line
		const elsewhere = { ...shown(undefined), content: [{ text: "x", href: "https://b.example/" }] }
		assert.strictEqual(arrival([shown("embed")], [elsewhere]), "replace")
		assert.strictEqual(arrival([shown("embed")], [{ ...shown(undefined), id: "new" }]), "replace")
		assert.isFalse(reshownOnly([words], [words]))
	})

	it("is no change of words when a link turns into its table, or a record's name comes", () => {
		assert.isTrue(sameWords([...before, link], [...before, drawn]))
		assert.isTrue(sameWords([named("bea@example.com")], [named("Bea")]))
		// another table, or other words on the line, is a change
		assert.isFalse(sameWords([link], [{ ...link, content: [{ text: "Plan", href: "/table/t1" }] }]))
	})

	it("is no change of words when the page writes its own address short, in a card or in a line", () => {
		const site = "https://kira.test"
		const at = (href: string, text = href): Block => ({
			id: "two",
			type: "paragraph",
			content: [{ text: "See " }, { text, href }],
		})
		assert.isTrue(sameWords([at(`${site}/issue/KIR-1`)], [at("/issue/KIR-1")], site))
		assert.isTrue(sameWords([at(`${site}/doc/doc_a`, "Plan")], [at("/doc/doc_a", "Plan")], site))
		const alone = [{ ...at(`${site}/doc/doc_a`), content: [at(`${site}/doc/doc_a`).content[1]!] }]
		const short = [{ ...at("/doc/doc_a"), content: [at("/doc/doc_a").content[1]!] }]
		const cards = withCards(short, site, { issues: undefined, docs: new Map() }, String)
		assert.strictEqual(cards[0]?.type, "embed")
		assert.isTrue(sameWords(alone, cards, site))
		// the same path on another site is another page
		assert.isFalse(sameWords([at("https://b.example/issue/KIR-1")], [at("/issue/KIR-1")], site))
	})

	it("is the reader's own when a menu made it, and someone else's with their words in it", () => {
		const typed = [line("one", "A few words"), line("two", "/head")]
		const made = applyBlockType(
			typed,
			{ kind: "slash", block: "two", from: 0, query: "head" },
			"heading1",
			() => "new",
		).blocks
		const own = { number: 1, words: wordsOf(made) }
		assert.strictEqual(arrivalOf(typed, { blocks: made, own }, taken), "picked")
		assert.strictEqual(stepOnArrival("picked", true), "Push")
		assert.strictEqual(historyOnArrival("picked", true), "Keep")
		assert.strictEqual(
			arrivalOf(typed, { blocks: [...made, line("theirs", "Bea's line")], own }, taken),
			"replace",
		)
	})
})
