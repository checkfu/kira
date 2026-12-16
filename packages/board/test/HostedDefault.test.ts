import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { isRefused } from "../src/Refused.ts"
import type { HostedBot } from "../src/HostedBots.ts"
import { memory } from "./sqlite.ts"
import { person } from "../src/Values.ts"
import { assert, describe, it } from "vitest"

// The bot Kira makes for a person who has none: one each, theirs to change like any bot's, and
// never a second one — not while they have a bot, and not once they retired it.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)
const bot = (at: number) => actorOf(ADA, `agent_${"a".repeat(32)}`, "screen", at)

const withAda = (): Board => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	return board
}

describe("the bot Kira makes for a person with none", () => {
	it("makes one named Kira, theirs alone, and answers it again", () => {
		const board = withAda()
		const made = board.hosted.ensureDefault(ada(2), null)
		assert.strictEqual(made.name, "Kira")
		assert.strictEqual(made.owner, ADA)
		assert.deepStrictEqual(
			board.hosted.of(ADA).map((each) => each.name),
			["Kira"],
		)
		// asked again, the same one: never a second
		assert.strictEqual(board.hosted.ensureDefault(ada(3), null).id, made.id)
		assert.strictEqual(board.hosted.of(ADA).length, 1)
	})

	it("answers the first bot they have, and makes none", () => {
		const board = withAda()
		board.hosted.make(
			{ id: `agent_${"b".repeat(32)}`, name: "Rex", emoji: "🦊", instructions: "" },
			ada(2),
			null,
		)
		const made = board.hosted.ensureDefault(ada(3), null)
		assert.strictEqual(made.name, "Rex")
		assert.deepStrictEqual(
			board.hosted.of(ADA).map((each) => each.name),
			["Rex"],
		)
	})

	it("is not remade after its person retires it", () => {
		const board = withAda()
		const made = board.hosted.ensureDefault(ada(2), null)
		board.disconnectBot(made.id, ada(3))
		// asked with none of their own and Kira retired: refused, and no second Kira
		const asked = refused(() => board.hosted.ensureDefault(ada(4), null))
		assert.strictEqual(asked?.tag, "DefaultRetired")
		assert.deepStrictEqual(board.hosted.of(ADA), [])
	})

	it("is refused for a bot, as making one is", () => {
		const board = withAda()
		const asked = refused(() => board.hosted.ensureDefault(bot(2), null))
		assert.strictEqual(asked?.tag, "PeopleOnly")
		assert.deepStrictEqual(board.hosted.of(ADA), [])
	})
})

/** What a board call refused, when it refused it. */
const refused = (ask: () => HostedBot): { readonly tag: string } | undefined => {
	try {
		ask()
		return undefined
	} catch (error) {
		return isRefused(error) ? error : undefined
	}
}
