import { person } from "@kira/board/Values"
import type { Board } from "@kira/board/Board"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Case, Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocBody } from "../src/doc/Body.ts"
import { drawn } from "../src/doc/Items.ts"
import { DIRTY as UNSENT } from "../src/doc/Sync.ts"
import type { Held } from "../src/doc/Items.ts"
import { DocPage } from "../src/DocPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import type { Block, Inline, Range } from "../src/ui/uicontext/components/Blocks.ts"
import { setLink, toggleMark } from "../src/ui/uicontext/components/Blocks.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Typing in a doc on a real board in memory. The editor's own typing is the browser's, so a
// page here starts from the state typing leaves (its blocks changed, not yet sent) and the
// test watches what the page then does: send ops, and take in what others changed.

const SITE = "https://kira.test"

/** What a page that has read the doc holds of it. */
const heldOf = (board: Board): Held => {
	const read = board.docs.editBody("d", 0, [], person(BEA, 5), "held")
	return { seq: read.seq, items: read.items }
}

const retyped = (block: Block, words: string | ReadonlyArray<Inline>): Block => ({
	...block,
	content: typeof words === "string" ? [{ text: words }] : words,
})

/** The doc's body with one block retyped and not yet sent: what typing leaves. */
const typing = (
	board: Board,
	held: Held,
	index: number,
	words: string | ReadonlyArray<Inline>,
	known: ReadonlyArray<string>,
) => {
	const doc = board.docs.get("d")
	const page = drawn(held.items)
	return Case.make(DocBody, {
		typed: {
			props: {
				id: "d",
				title: "Plan",
				text: doc?.text ?? "",
				body: doc?.body ?? "",
				archived: false,
				restorable: false,
				versions: [],
				by: "Bea",
				project: null,
				projectHref: null,
				projectId: null,
				top: true,
				under: null,
				home: null,
				site: SITE,
			},
			model: {
				blocks: page.blocks.map((block, at) => (at === index ? retyped(block, words) : block)),
				mentionQuery: "",
				leave: "alone" as const,
				held,
				owners: page.owners,
				agreed: Object.fromEntries(held.items.map((item) => [item.id, item.content])),
				known,
				asked: 0,
				met: false,
				sync: UNSENT,
				said: { _tag: "Quiet" as const },
				tick: 1,
				wait: 1500,
				stopped: false,
				leaving: null,
				error: null,
				title: null,
				titleSent: null,
				spot: null,
				comment: null,
				clash: {},
				letGo: null,
				commentAsks: 0,
				stored: [],
				card: null,
				here: [],
				carets: [],
				archiving: { _tag: "AsRead" as const },
			},
		},
	}).typed
}

const seeded = () =>
	world((board) => {
		board.docs.create({ id: "d", title: "Plan", text: "One.\n\nTwo.\n" }, person(BEA, 2), "k1")
	})

describe("typing in a doc", () => {
	it("sends what was typed as an op on its block, once typing stops", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const body = board.docs.get("d")?.body ?? ""
		await Effect.gen(function* () {
			yield* HtmlPlay.fromCase(typing(board, held, 0, "One, typed.", [body]))
			// not at once: the save waits for typing to stop
			assert.strictEqual(board.docs.get("d")?.text, "One.\n\nTwo.\n")
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One, typed.\n\nTwo.\n")
			// one line of history, and the other block's item was not touched
			const after = board.docs.editBody("d", 0, [], person(BEA, 9), "after")
			assert.deepStrictEqual(
				after.items.map((item) => item.id),
				held.items.map((item) => item.id),
			)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("two pages typing in different blocks both keep their words, and neither is told off", async () => {
		const { board, layer } = seeded()
		const held = heldOf(board)
		const body = board.docs.get("d")?.body ?? ""
		await Effect.gen(function* () {
			// the first page typed in the first block and saved
			yield* HtmlPlay.fromCase(typing(board, held, 0, "One, by the first.", [body]))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One, by the first.\n\nTwo.\n")
			// the second still holds the doc as it was, and typed in the second block
			const second = yield* HtmlPlay.fromCase(typing(board, held, 1, "Two, by the second.", []))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One, by the first.\n\nTwo, by the second.\n")
			// and it shows the first page's words in the block it had not touched
			yield* second.expect(Locator.text("One, by the first.")).toExist()
			yield* second.expect(Locator.text("Two, by the second.")).toExist()
			yield* second.expect(Locator.text("Someone else saved")).toBeAbsent()
			yield* second.expect(Locator.text("changed while you were typing")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

describe("three words on a line marked one after another", () => {
	// SEEN on live: bold on the first word, italic on the second, a link on the third; after a
	// reload the line read as literal asterisks and brackets, the link dead
	it("are saved and read back with exactly those marks on exactly those words", async () => {
		const { board, layer } = world((board) => {
			board.docs.create(
				{ id: "d", title: "Plan", text: "boldword italicword linkword\n" },
				person(BEA, 2),
				"k1",
			)
		})
		const held = heldOf(board)
		const body = board.docs.get("d")?.body ?? ""
		const typed = drawn(held.items).blocks
		const id = typed[0]!.id
		// each word as a double-click on Windows selects it: with the space after it
		const word = (from: number, to: number): Range => ({
			anchor: { block: id, offset: from },
			focus: { block: id, offset: to },
		})
		const bold = toggleMark(typed, word(0, 9), "bold")
		const italic = toggleMark(bold, word(9, 20), "italic")
		const linked = setLink(italic, word(20, 28), "https://example.com")
		const three: ReadonlyArray<Inline> = [
			{ text: "boldword", marks: ["bold"] },
			{ text: " " },
			{ text: "italicword", marks: ["italic"] },
			{ text: " " },
			{ text: "linkword", href: "https://example.com" },
		]
		await Effect.gen(function* () {
			yield* HtmlPlay.fromCase(typing(board, held, 0, linked[0]!.content, [body]))
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(
				board.docs.get("d")?.text,
				"**boldword** _italicword_ [linkword](https://example.com)\n",
			)
			// a reload reads the doc's items afresh
			const reloaded = drawn(heldOf(board).items).blocks
			assert.deepStrictEqual(reloaded[0]?.content, three)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})

/** The doc's page as the shell draws it, with the part that hears the workspace's pulse. */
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
								h.div.children(
									LiveIssues(h, { key: "live" }),
									DocPage(h, { key: "page", props: { id: "d", site: SITE } }),
								),
						}),
				}),
		}),
})

describe("a doc open while someone else edits it", () => {
	it("shows their words once the workspace's pulse moves, with nothing to press", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Two.")).toExist()
			// a bot saves the whole text through the door, behind the page
			const doc = board.docs.get("d")
			board.docs.save(
				"d",
				doc?.body ?? "",
				"One.\n\nTwo, by a bot.\n\nThree.\n",
				person(BEA, 50),
				"door",
			)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Two, by a bot.")).toExist()
			yield* page.expect(Locator.text("Three.")).toExist()
			yield* page.expect(Locator.text("This doc changed elsewhere")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})
