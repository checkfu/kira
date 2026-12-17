import { WhiteboardChange } from "@kira/board/Whiteboards"
import { Schema } from "effect"
import { Story } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChangeWhiteboard } from "../src/Kira.ts"
import { refusal } from "@kira/board/Refused"
import { SaverMessage, SaverOwner } from "../src/whiteboard/Saver.ts"

// Every order in which steps are taken on two whiteboards and their calls come back, taken or
// refused. Steps are numbered from the last one the board has: the board's count after a call is
// the number of the last step in it, and the whiteboard's title is the number of the last step
// taken on it. So the steps on their way are always those two numbers apart, with none left out.

const STEPS = 4

const stepNumbered = (n: number): WhiteboardChange => ({ _tag: "Remove", ids: [`${n}`] })

const numbersOf = (changes: ReadonlyArray<WhiteboardChange>): ReadonlyArray<number> =>
	changes.flatMap((change) => (change._tag === "Remove" ? change.ids.map(Number) : []))

/** A call as a search shows it: its arguments alone. */
const callOf = Schema.decodeUnknownSync(
	Schema.Struct({ id: Schema.String, changes: Schema.Array(WhiteboardChange) }),
)

describe("the whiteboards' saver, in every order", () => {
	it("sends each step once, in order, one call at a time for each whiteboard", () => {
		const explored = Story.explore(
			SaverOwner,
			{ open: "w" },
			{
				messages: ({ saves }) =>
					["w", "v"].flatMap((id) => {
						const held = saves.find((each) => each.id === id)
						const last =
							held === undefined
								? 0
								: held.saving._tag === "Sending"
									? Number(held.title)
									: held.saving.taken
						return last === STEPS
							? []
							: [
									SaverMessage.Stepped({
										id,
										title: `${last + 1}`,
										changes: [stepNumbered(last + 1)],
									}),
								]
					}),
				commands: [
					[
						ChangeWhiteboard,
						{
							success: ({ changes }) => [{ mark: numbersOf(changes).at(-1) ?? 0 }],
							error: () => [refusal("NotFound")],
						},
					],
				],
				invariant: ({ model, pending }) => {
					for (const id of ["w", "v"]) {
						const held = model.saves.find((each) => each.id === id)
						const out = pending
							.map(({ command }) => callOf(command.args))
							.filter((call) => call.id === id)
						if (held === undefined || held.saving._tag === "Saved") {
							assert.lengthOf(out, 0, `${id} is at rest with a call out`)
							continue
						}
						const { queued, taken } = held.saving
						assert.lengthOf(out, 1, `${id} is sending, by one call`)
						assert.deepStrictEqual(
							[...out.flatMap((call) => numbersOf(call.changes)), ...numbersOf(queued)],
							Array.from({ length: Number(held.title) - taken }, (_, n) => taken + 1 + n),
							`${id}'s steps on their way, in order`,
						)
					}
				},
				depth: 8,
			},
		)
		assert.isAbove(explored.states, 100)
	})
})
