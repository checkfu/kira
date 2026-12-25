import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { appliedOf } from "../src/HostedBots.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The agent service keeps a conversation's agent as it was when the conversation began: a change of
// the bot's skills or model reaches only a conversation begun after it. Each chat says what changed
// of its bot since it began, by what the host kept then, so that its person can be told, and offered
// the Reset that is there already.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const FIRST = "chat_00000001"
const SECOND = "chat_00000002"

const start = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt", keyDigest: "d" }, 3)
	board.hosted.heard(MAX, 10, appliedOf(["art_1@1"], "kimi", ""))
	board.hosted.startChat({ id: FIRST, bot: MAX, text: "Hello", main: true }, person(ADA, 11))
	board.hosted.attach(FIRST, "sesn_1", 12)
	return board
}
const changed = (board: ReturnType<typeof start>, chat = FIRST) =>
	board.hosted.chatsOf(ADA).find((each) => each.id === chat)?.changed

describe("what a bot changed since its conversation began", () => {
	it("is nothing while the bot is as it was", () => {
		const board = start()
		assert.deepStrictEqual(changed(board), [])
		// told again with the same, in another order: nothing changed
		board.hosted.heard(MAX, 20, appliedOf(["art_1@1"], "kimi", ""))
		assert.deepStrictEqual(changed(board), [])
	})

	it("says skills when one was added, or a version of one came", () => {
		const board = start()
		board.hosted.heard(MAX, 20, appliedOf(["art_1@1", "art_2@1"], "kimi", ""))
		assert.deepStrictEqual(changed(board), ["skills"])
		board.hosted.heard(MAX, 30, appliedOf(["art_1@2"], "kimi", ""))
		assert.deepStrictEqual(changed(board), ["skills"])
	})

	it("says the model when it was changed, and both when both were", () => {
		const board = start()
		board.hosted.heard(MAX, 20, appliedOf(["art_1@1"], "claude", ""))
		assert.deepStrictEqual(changed(board), ["model"])
		board.hosted.heard(MAX, 30, appliedOf([], "claude", ""))
		assert.deepStrictEqual(changed(board), ["skills", "model"])
	})

	it("is nothing for a conversation begun after the change, and for one from before this was kept", () => {
		const board = start()
		board.hosted.heard(MAX, 20, appliedOf(["art_1@1", "art_2@1"], "kimi", ""))
		board.hosted.startChat({ id: SECOND, bot: MAX, text: "Again" }, person(ADA, 21))
		board.hosted.attach(SECOND, "sesn_2", 22)
		assert.deepStrictEqual(changed(board, SECOND), [])
		assert.deepStrictEqual(changed(board, FIRST), ["skills"])
	})

	it("tells a conversation its bot's new instructions once, and not one begun after them", () => {
		const board = start()
		assert.isNull(board.hosted.instructionsToTell(FIRST))
		board.hosted.edit(MAX, { instructions: "Plan my week." }, person(ADA, 20))
		board.hosted.heard(MAX, 21, appliedOf(["art_1@1"], "kimi", "Plan my week."))
		// the conversation's agent keeps what it was made with: it is told with the next message
		assert.strictEqual(board.hosted.instructionsToTell(FIRST), "Plan my week.")
		board.hosted.instructionsTold(FIRST, "Plan my week.")
		assert.isNull(board.hosted.instructionsToTell(FIRST))
		// changed again, and taken away
		board.hosted.edit(MAX, { instructions: "" }, person(ADA, 30))
		board.hosted.heard(MAX, 31, appliedOf(["art_1@1"], "kimi", ""))
		assert.strictEqual(board.hosted.instructionsToTell(FIRST), "")
		// begun after the change, a conversation has them
		board.hosted.startChat({ id: SECOND, bot: MAX, text: "Again" }, person(ADA, 32))
		board.hosted.attach(SECOND, "sesn_2", 33)
		assert.isNull(board.hosted.instructionsToTell(SECOND))
	})

	it("keeps the apps a bot made with skills was told of before its skills", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
		const skill = { id: "s1", name: "weekly-report", when: "A week is over", text: "Write it." }
		board.skills.make(skill, person(ADA, 3), "skill")
		board.skills.give(MAX, [], ["s1"], person(ADA, 4), "give")
		board.hosted.made(MAX, { agent: "agent_host", vault: "vlt", keyDigest: "d" }, 5)
		board.hosted.toolsHeld(MAX, ["mcp__app_a__search"])
		assert.deepStrictEqual(board.hosted.appsHeld(MAX), ["app_a"])
		board.hosted.heard(MAX, 6, appliedOf(["art_1@1"], "kimi", ""))
		assert.deepStrictEqual(board.hosted.appsHeld(MAX), ["app_a"])
	})

	it("keeps no apps for a bot taken off the host while its agent was being told of them", () => {
		const board = start()
		board.hosted.signInsGone(ADA, 10)
		board.hosted.toolsHeld(MAX, ["mcp__app_a__search"])
		assert.deepStrictEqual(board.hosted.appsHeld(MAX), [])
	})

	it("tells a conversation the tools of its bot's connected apps when they change, once, and not one begun after", () => {
		const board = start()
		// nothing known of its tools: nothing to say
		assert.isNull(board.hosted.toolsToTell(FIRST))
		board.hosted.toolsHeld(MAX, ["mcp__app_a__search"])
		// the conversation began with none: it is told what there is now
		assert.deepStrictEqual(board.hosted.toolsToTell(FIRST), ["mcp__app_a__search"])
		board.hosted.toolsTold(FIRST, ["mcp__app_a__search"])
		assert.isNull(board.hosted.toolsToTell(FIRST))
		// told what the host heard of skills and the model again: the tools stay as they were held
		board.hosted.heard(MAX, 20, appliedOf(["art_1@1"], "kimi", ""))
		assert.isNull(board.hosted.toolsToTell(FIRST))
		// another tool, then none: it is told each change, none included
		board.hosted.toolsHeld(MAX, ["mcp__app_a__search", "mcp__app_a__send"])
		assert.deepStrictEqual(board.hosted.toolsToTell(FIRST), [
			"mcp__app_a__search",
			"mcp__app_a__send",
		])
		board.hosted.toolsTold(FIRST, ["mcp__app_a__search", "mcp__app_a__send"])
		board.hosted.toolsHeld(MAX, [])
		assert.deepStrictEqual(board.hosted.toolsToTell(FIRST), [])
		// a conversation begun after holds what the bot holds
		board.hosted.startChat({ id: SECOND, bot: MAX, text: "Again" }, person(ADA, 40))
		board.hosted.attach(SECOND, "sesn_2", 41)
		assert.isNull(board.hosted.toolsToTell(SECOND))
	})

	it("tells a teammate's conversation nothing of its person's apps", () => {
		const board = start()
		board.people.invite(BEN, person(ADA, 13))
		board.people.join(BEN, "Ben", person(BEN, 13))
		board.hosted.edit(MAX, { shared: true }, person(ADA, 14))
		board.hosted.startChat({ id: SECOND, bot: MAX, text: "Hi" }, person(BEN, 15))
		board.hosted.attach(SECOND, "sesn_2", 16)
		board.hosted.toolsHeld(MAX, ["mcp__app_a__search"])
		assert.isNotNull(board.hosted.toolsToTell(FIRST))
		assert.isNull(board.hosted.toolsToTell(SECOND))
	})
})
