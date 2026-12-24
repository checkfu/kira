import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { ASIDE_KEPT_MS } from "../src/HostedBots.ts"
import type { NewBotChat } from "../src/HostedBots.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A side question: asked beside a person's conversation with a bot, in a conversation of its own
// that knows what was said there, and that is put away by itself.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const SAM = `agent_${"b".repeat(32)}`
const MAIN = "chat_00000001"
const ASIDE = "chat_00000002"

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	for (const id of [MAX, SAM]) {
		made.hosted.make(
			{ id, name: `Bot ${id.slice(-1)}`, emoji: "🦊", instructions: "" },
			person(ADA, 2),
			null,
		)
		made.hosted.made(id, { agent: `host_${id}`, vault: "vlt", keyDigest: id }, 3)
	}
	made.hosted.startChat({ id: MAIN, bot: MAX, text: "Plan my week", main: true }, person(ADA, 4))
	return made
}
const ask = (b: ReturnType<typeof board>, more: Partial<NewBotChat> = {}, who = ADA) =>
	b.hosted.startChat(
		{ id: ASIDE, bot: MAX, text: "What day is it?", asideOf: MAIN, ...more },
		person(who, 10),
	)

describe("a side question", () => {
	it("is made from its conversation's session, stands apart from it, and is no bot's row in a list", () => {
		const b = board()
		assert.throws(() => ask(b))
		b.hosted.attach(MAIN, "sesn_1", 5)
		assert.strictEqual(ask(b).asideOf, MAIN)
		const [waiting] = b.hosted.unstarted(5)
		assert.deepStrictEqual([waiting?.chat.id, waiting?.from], [ASIDE, "sesn_1"])
		assert.strictEqual(b.hosted.conversation(MAX, ADA)?.id, MAIN)
		assert.deepStrictEqual(
			b.hosted.chatsOf(ADA).map((each) => each.id),
			[MAIN],
		)
		// it is found among the bot's earlier conversations
		assert.include(
			b.hosted.chats(MAX, ADA).map((each) => each.id),
			ASIDE,
		)
	})

	it("is asked only by the conversation's person, of its bot, and not of another side question", () => {
		const b = board()
		b.hosted.attach(MAIN, "sesn_1", 5)
		for (const wrong of [{ bot: SAM }, { main: true }, { asideOf: "chat_00000009" }]) {
			assert.throws(() => ask(b, wrong))
		}
		assert.throws(() => ask(b, {}, BOB))
		ask(b)
		b.hosted.attach(ASIDE, "sesn_2", 11)
		assert.throws(() => ask(b, { id: "chat_00000003", asideOf: ASIDE }))
	})

	it("is put away a week after the last words in it, and its conversation never is", () => {
		const b = board()
		assert.isNull(b.hosted.asideEnds())
		b.hosted.attach(MAIN, "sesn_1", 5)
		ask(b)
		b.hosted.touched(ASIDE, 20)
		assert.strictEqual(b.hosted.asideEnds(), 20 + ASIDE_KEPT_MS)
		b.hosted.endAsides(19 + ASIDE_KEPT_MS)
		assert.isFalse(b.hosted.chat(ASIDE)?.archived)
		b.hosted.endAsides(20 + ASIDE_KEPT_MS)
		assert.isTrue(b.hosted.chat(ASIDE)?.archived)
		assert.isFalse(b.hosted.chat(MAIN)?.archived)
		assert.isNull(b.hosted.asideEnds())
	})
})
