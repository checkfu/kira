import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocBodyMessage } from "../src/doc/Body.ts"
import { heldOf, retyped, typing } from "./docCase.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// SEEN in a browser: a tab closed right after the last key lost the last letters. The editor tells
// the page of its typing a moment later, and the page that hides has no such moment: so it takes the
// text from the editor itself as it goes.

describe("a doc hidden before its editor told of the last letters", () => {
	it("saves the text the editor holds, not the one last told of", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "d", title: "Plan", text: "One\n\nTwo\n" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.fromCase(typing(board, heldOf(board), 0, "One, ty"))
			const held = (page.root.model()?.blocks ?? []).map((block, at) =>
				at === 0 ? retyped(block, "One, typed") : block,
			)
			page.root.send(DocBodyMessage.PageHidden({ typed: held }))
			yield* TestHost.settle
			assert.strictEqual(board.docs.get("d")?.text, "One, typed\n\nTwo\n")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})
