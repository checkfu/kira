import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { withOutside } from "./outside.ts"
import { heldOf, typing } from "./docCase.ts"
import { BEA, world } from "./world.ts"

// SEEN 2026-12-19 (KIR-1184): a key typed bare in a doc was turned into a link while the caret
// was still in its line, and the letters typed in that moment were lost ("KIR-9999" was kept as
// "KIR-9" linked, then "999"). The line being typed in is drawn as typed; its key links once the
// person edits another line, and the doc's text keeps it bare.
describe("an issue's key typed in a doc", () => {
	it("stays words while its line is typed in, and links once another line is", async () => {
		const { board, layer } = world((made) => {
			made.docs.create(
				{ id: "d", title: "Plan", text: "First.\n\nSecond.\n" },
				person(BEA, 2),
				"k1",
			)
		})
		const held = heldOf(board)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 1, "Second."))
			yield* TestHost.settle
			const [first, second] = page.root.model()?.blocks ?? []
			assert.isDefined(first)
			assert.isDefined(second)
			const keyed = { ...first, content: [{ text: "See KIR-9999 and on" }] }
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: [keyed, second] }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("link", { name: "KIR-9999" })).toBeAbsent()
			const further = { ...second, content: [{ text: "Second, and more." }] }
			page.root.send(DocBodyMessage.ChangedBlocks({ blocks: [keyed, further] }))
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("link", { name: "KIR-9999" }))
				.toHaveAttribute("href", "/issue/KIR-9999")
			yield* TestClock.adjust("10 seconds")
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer()]),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, "See KIR-9999 and on\n\nSecond, and more.\n")
	})

	// SEEN 2026-12-19 (KIR-1184): typed with no pause between keys, the line changed under the caret
	// as "KIR-9" became a link, and the letters typed in that moment were lost. Each burst here is
	// sent whole before the page settles, and the page settles between bursts as it does between a
	// person's pauses: whatever the bursts, the line is drawn as typed and the doc keeps every letter.
	it("keeps every letter typed in bursts, whether a burst ends inside the key or after it", async () => {
		const { board, layer } = world((made) => {
			made.docs.create(
				{ id: "d", title: "Plan", text: "First.\n\nSecond.\n" },
				person(BEA, 2),
				"k1",
			)
		})
		const held = heldOf(board)
		const sentence = "See KIR-9999 and then more words after it."
		// where each burst ends: inside "KIR-9999", just after it, and in the words after
		const ends = [7, 8, 9, 12, 13, 25, sentence.length]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, held, 1, "Second."))
			yield* TestHost.settle
			const [first, second] = page.root.model()?.blocks ?? []
			assert.isDefined(first)
			assert.isDefined(second)
			let sent = 0
			for (const end of ends) {
				for (; sent < end; sent += 1) {
					page.root.send(
						DocBodyMessage.ChangedBlocks({
							blocks: [{ ...first, content: [{ text: sentence.slice(0, sent + 1) }] }, second],
						}),
					)
				}
				yield* TestHost.settle
				assert.strictEqual(
					page.root
						.model()
						?.blocks[0]?.content.map(({ text }) => text)
						.join(""),
					sentence.slice(0, end),
				)
				// the line being typed in is words, whatever the key is as far as it is typed
				yield* page.expect(HtmlLocator.role("link", { name: /^KIR-/u })).toBeAbsent()
			}
			// the person goes to another line: the key is a link, whole
			const further = { ...second, content: [{ text: "Second, and more." }] }
			page.root.send(
				DocBodyMessage.ChangedBlocks({
					blocks: [{ ...first, content: [{ text: sentence }] }, further],
				}),
			)
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("link", { name: "KIR-9999" }))
				.toHaveAttribute("href", "/issue/KIR-9999")
			yield* TestClock.adjust("10 seconds")
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer()]),
			Effect.runPromise,
		)
		assert.strictEqual(board.docs.get("d")?.text, `${sentence}\n\nSecond, and more.\n`)
	})
})
