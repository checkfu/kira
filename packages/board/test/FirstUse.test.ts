import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A made-up workspace is used a little: a board that starts may still throw at its first row, as when a
// read names a column its row lacks. `bun run check:quick` runs this file, so it stays at seconds: the
// first of each kind of thing, and the reads a clock makes. What each is to answer is for its own tests.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const ada = (at: number) => person(ADA, at)

/** Ada and Ben, a project, and a bot of Ada's that its host has made. */
const workspace = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BEN, ada(2))
	board.people.join(BEN, "Ben", person(BEN, 3))
	board.projects.create({ id: "p", title: "Launch" }, ada(4), "p")
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(5), null)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 6)
	return board
}

describe("the first use of a workspace", () => {
	it("starts a chat with a bot, and the clocks read it", () => {
		const board = workspace()
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, ada(7))
		assert.lengthOf(board.hosted.unstarted(5), 1)
		assert.lengthOf(board.hosted.chats(MAX, ADA), 1)
		board.hosted.readChat(CHAT, ada(8))
		board.hosted.atWork(1000)
		board.hosted.onTheHost()
		board.tasks.unheard()
		board.codeWaiting.chatsToSend(5)
		board.codeWaiting.next(CHAT)
		board.botBudgets.untold(1000, 5)
		board.costs.nextRead()
	})

	it("changes, shares and pauses a bot", () => {
		const board = workspace()
		board.hosted.edit(MAX, { name: "Heron", sharing: { _tag: "Everyone" } }, ada(7))
		board.bots.set(MAX, "paused", true, ada(8))
		board.bots.set(MAX, "paused", false, ada(9))
		assert.isTrue(board.bots.names().some(({ name }) => name === "Heron"))
	})

	it("tells a device of a message", () => {
		const board = workspace()
		const phone = { id: "phone", endpoint: "https://push.example/p", p256dh: "p", auth: "a" }
		board.push.turnOn({ ...phone, label: "Phone", details: true }, person(BEN, 7))
		const message = { id: "m", homeType: "project", home: "p", body: "@Ben look" } as const
		board.messages.post(message, ada(8), "m")
		assert.lengthOf(
			board.push.due(120_008, () => []),
			1,
		)
	})

	it("files an issue, lists it, and starts the automation that waits for it", () => {
		const board = workspace()
		const sets = {
			assignee: null,
			labels: [],
			priority: "low",
			project: null,
			status: null,
		} as const
		board.triage.add(
			{ automation: "rule_1", title: "Low", bot: MAX, conditions: [], sets, after: "stop" },
			ada(7),
			"rule",
		)
		board.issues.file({ id: "i", title: "It crashed", status: "triage" }, ada(8), "i")
		assert.lengthOf(board.issues.list({}, { take: 5 }).entries, 1)
		const runs = board.automations.list().flatMap(({ id }) => board.automations.runs(id))
		assert.deepStrictEqual(
			runs.map(({ state }) => state),
			["queued"],
		)
	})

	it("takes a member's own backup", () => {
		const board = workspace()
		const lines = board.ownBackup(person(BEN, 7))
		const taken: Array<string> = []
		for (let line = lines.next(8); line !== undefined; line = lines.next(8)) {
			taken.push(line)
		}
		assert.isNotEmpty(taken)
	})
})
