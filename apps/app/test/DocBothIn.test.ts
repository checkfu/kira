import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { heldOf, typing } from "./docCase.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// Two people typing in one line. SEEN in a browser: one at its end, the other at its start, and the
// second was asked to choose whose words stay, though neither had touched the other's.

const ADA = "ada@example.com"

/** The board's text, and the page, after Ada makes the line `theirs` while the reader makes it `mine`. */
const met = (mine: string, theirs: string) => {
	const { board, layer } = world((made) => {
		made.docs.create({ id: "d", title: "Plan", text: "First line\n\nTwo\n" }, person(BEA, 2), "k1")
	})
	const held = heldOf(board)
	const item = held.items[0]?.id ?? ""
	board.docs.editBody(
		"d",
		held.seq,
		[{ id: "o", item, action: "set", slot: "content", before: "First line", after: theirs }],
		person(ADA, 10),
		"theirs",
	)
	return Effect.gen(function* () {
		const page = yield* HtmlPlay.fromCase(typing(board, held, 0, mine))
		for (let n = 0; n < 4; n++) {
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
		}
		return {
			asked: Object.keys(page.root.model()?.clash ?? {}).length > 0,
			shown: page.root
				.model()
				?.blocks[0]?.content.map((run) => run.text)
				.join(""),
			kept: board.docs.get("d")?.text.split("\n")[0],
		}
	}).pipe(
		Effect.scoped,
		Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
		Effect.runPromise,
	)
}

describe("two people typing in one block", () => {
	it("at different places in it keep both their words, and neither is asked", async () => {
		const both = "Then First line, at last"
		assert.deepStrictEqual(await met("First line, at last", "Then First line"), {
			asked: false,
			shown: both,
			kept: both,
		})
	})

	it("over the same words are asked, with nothing written over", async () => {
		const after = await met("First row", "First draft")
		assert.deepStrictEqual(after, { asked: true, shown: "First row", kept: "First draft" })
	})
})
