import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// SEEN (KIR-1387): a bot named in a message read at the door as its raw id, "@agent_89c8…", which
// nothing else at the door names, where the page draws "@Driver scratch agent"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const CODEX = `agent_${"d".repeat(32)}`

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 2))
	board.bots.connect(CODEX, "Codex", person(BOB, 2))
	board.channels.create({ id: "c1", title: "roads" }, person(ADA, 3), "c1")
	const call = (by: string, bot: string): DoorCall => ({
		actor: actorOf(by, bot, "mcp", 20),
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_x`,
	})
	return { board, call, door: makeDoor(board) }
}

describe("a bot named in a message, read at the door", () => {
	it("comes with its name beside its id, in a thread and in mentions, and the words stay as written", () => {
		const { board, call, door } = setUp()
		const body = `Ping @${CLAUDE} are you there`
		board.messages.post({ id: "m1", homeType: "channel", home: "c1", body }, person(BOB, 5), "m1")
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c1", body: "Nobody named" },
			person(BOB, 6),
			"m2",
		)
		const thread = door.get({ channel: "roads" }, call(BOB, CODEX)).channel?.thread ?? []
		assert.deepStrictEqual(
			thread.map((message) => [message.body, message.bots]),
			[
				[body, [{ id: CLAUDE, name: "Claude" }]],
				["Nobody named", undefined],
			],
		)
		const mentions = door.get({ mentions: true }, call(ADA, CLAUDE)).mentions?.messages ?? []
		assert.deepStrictEqual(
			mentions.map((line) => [line.said, line.bots]),
			[[body, [{ id: CLAUDE, name: "Claude" }]]],
		)
		assert.strictEqual(board.messages.get("m1")?.body, body)
	})
})
