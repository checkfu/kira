import { Effect, Stream } from "effect"
import { assert, it } from "vitest"
import { heard } from "../src/PulseLine.ts"
import type { Moved } from "../src/PulseLine.ts"

// What a page may leave alone at a change. It is the workspace's word for a page that heard of the
// change before it, so a page that missed one, or hears a number alone, knows of nothing.
const heardOf = (...said: ReadonlyArray<number | Moved>) =>
	Stream.fromIterable(said).pipe(heard, Stream.runCollect, Effect.runPromise)

it("leaves alone what each change left, where it follows on from the last one heard", async () => {
	assert.deepStrictEqual(
		await heardOf(
			4,
			{ pulse: 5, since: 4, kept: ["People"] },
			// said again as a number alone, for a page from before
			5,
			{ pulse: 7, since: 5, kept: ["Labels"] },
		),
		[
			{ pulse: 4, kept: [] },
			{ pulse: 5, kept: ["People"] },
			{ pulse: 7, kept: ["Labels"] },
		],
	)
})

it("leaves nothing alone after a change it missed, on opening, or at a number alone", async () => {
	assert.deepStrictEqual(await heardOf(4, { pulse: 9, since: 8, kept: ["People"] }), [
		{ pulse: 4, kept: [] },
		{ pulse: 9, kept: [] },
	])
	assert.deepStrictEqual(await heardOf({ pulse: 9, since: 8, kept: ["People"] }, 10), [
		{ pulse: 9, kept: [] },
		{ pulse: 10, kept: [] },
	])
})
