import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it } from "vitest"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { ReadFolds, withFolds } from "../src/doc/Folds.ts"
import { savedWords } from "../src/doc/Sync.ts"
import { withOutside } from "./outside.ts"
import { heldOf, typing } from "./docCase.ts"
import { BEA, world } from "./world.ts"

// A toggle folded here stays folded after a reload, for this person alone: kept by the browser,
// by the toggle's item, and never in the doc's text.

const TEXT =
	"- One <!-- block: toggle -->\n\n  Inside. <!-- block: indent=1 -->\n\n- Two <!-- block: toggle -->\n"

describe("a doc's folded toggles", () => {
	const store = new Map<string, string>()
	beforeEach(() => {
		store.clear()
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			value: {
				getItem: (key: string) => store.get(key) ?? null,
				setItem: (key: string, value: string) => store.set(key, value),
			},
		})
	})
	afterEach(() => {
		Reflect.deleteProperty(globalThis, "localStorage")
	})

	it("are folded again when the doc is opened again, and the text says nothing of it", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: TEXT }, person(BEA, 2), "k")
		})
		const held = heldOf(board)
		const first = held.items[0]?.id ?? ""
		/** The page opened with these items kept as folded, and which of its blocks are folded. */
		const opened = (items: ReadonlyArray<string>, unread: boolean) =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.fromCase(
					typing(board, held, -1, "", unread ? { unread: true } : {}),
				)
				yield* page.mounted(ReadFolds({ id: "d" }), items)
				yield* TestHost.settle
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
				return page
			})
		const foldedOn = (page: Effect.Success<ReturnType<typeof opened>>) =>
			page.root.model()?.blocks.map((block) => block.collapsed === true)
		await Effect.gen(function* () {
			const page = yield* opened([], false)
			assert.deepStrictEqual(foldedOn(page), [false, false, false])
			const blocks = page.root.model()?.blocks ?? []
			page.root.send(
				DocBodyMessage.ChangedBlocks({
					blocks: blocks.map((block, at) => (at === 0 ? { ...block, collapsed: true } : block)),
				}),
			)
			yield* TestHost.settle
			// a fold is no edit: there is nothing to save, and the page does not say there is
			const folded = page.root.model()
			assert.strictEqual(folded === undefined ? "no page" : savedWords(folded.sync), "")
			yield* TestClock.adjust("8 seconds")
			yield* TestHost.settle
			assert.deepStrictEqual(JSON.parse(store.get("docs-folded") ?? "null"), [
				{ doc: "d", items: [first] },
			])
			assert.strictEqual(board.docs.get("d")?.text, TEXT)
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer()]),
			Effect.runPromise,
		)
		// opened again: before the items are read, and after
		for (const unread of [true, false]) {
			await Effect.gen(function* () {
				const page = yield* opened([first], unread)
				assert.deepStrictEqual(foldedOn(page), [true, false, false], `unread: ${unread}`)
			}).pipe(
				Effect.scoped,
				Effect.provide([withOutside(layer), TestClock.layer()]),
				Effect.runPromise,
			)
		}
	})

	it("are kept for the docs folded in last, and forgotten once all are open", () => {
		const one = withFolds([], "a", ["1"])
		const two = withFolds(one, "b", ["2"])
		assert.deepStrictEqual(
			withFolds(two, "a", ["1", "3"]).map((each) => each.doc),
			["a", "b"],
		)
		assert.deepStrictEqual(withFolds(two, "b", []), one)
		const many = Array.from({ length: 120 }, (_, at) => `${at}`).reduce(
			(before, doc) => withFolds(before, doc, ["1"]),
			one,
		)
		assert.lengthOf(many, 100)
		assert.strictEqual(many[0]?.doc, "119")
	})
})
