import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { BotId } from "../src/Bots.ts"
import { REVIEW_WITHIN } from "../src/BotReviews.ts"
import { serverNameOf } from "../src/Connections.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Which held calls a second model may look at before a bot's person is asked: a call to an app of a
// bot in that mode, in its own person's conversation, while nothing from outside may have reached it.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const T0 = Date.UTC(2026, 11, 24, 8)

/** Max, whose calls are reviewed, at rest on a yes in Ada's chat; its app's "send" asks each time. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "Look after the team's notes." },
		person(ADA, 2),
		null,
	)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.connections.start(
		{ id: "c1", owner: MAX, server: "https://chat.example.com/mcp", bringsOutside: false },
		person(ADA, 4),
		"start",
	)
	board.connections.checked(
		"c1",
		{ attempt: 1, ok: true, tools: [{ name: "send", description: "Sends.", readOnly: false }] },
		5,
	)
	board.connections.confirm(
		"c1",
		board.connections.get("c1")?.foundDigest ?? "",
		["send"],
		person(ADA, 6),
		"confirm",
	)
	board.hosted.edit(MAX, { mode: "reviewed" }, person(ADA, 8))
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Tell the team" }, person(ADA, T0))
	board.hosted.attach(CHAT, "run_1", T0)
	board.hosted.stood(CHAT, "waiting", T0 + 1)
	const connection = board.connections.get("c1")
	assert.isDefined(connection)
	const held = { id: "call_1", tool: "send", server: serverNameOf(connection) }
	const take = (call: Parameters<typeof board.botReviews.take>[1][number] = held, at = T0 + 2) =>
		board.botReviews.take(CHAT, [call], at).map((each) => each.call)
	const lines = (at = T0 + 3) =>
		board.timeline
			.of({ bot: BotId.make(MAX), kind: "asked", take: 9 }, person(ADA, at))
			.did.flatMap((did) =>
				did._tag === "Reviewed" ? [[did.app, did.tool, did.state, did.why]] : [],
			)
	return { board, held, take, lines }
}

describe("a call a second model looks at first", () => {
	it("is taken once, and what came of it is a line of the bot's activity", () => {
		const { board, held, take, lines } = setUp()
		assert.deepStrictEqual(
			board.botSites.waiting().map(({ chat, run }) => [chat, run]),
			[[CHAT, "run_1"]],
		)
		assert.deepStrictEqual(board.botReviews.take(CHAT, [held], T0 + 2), [
			{
				call: "call_1",
				tool: "send",
				address: "https://chat.example.com/mcp",
				instructions: "Look after the team's notes.",
				model: null,
			},
		])
		assert.deepStrictEqual(take(), [])
		assert.isTrue(board.botReviews.going(CHAT, T0 + 3))
		assert.deepStrictEqual(lines(), [["chat.example.com", "send", "asking", ""]])
		assert.isTrue(board.botReviews.allow(CHAT, held, "You asked for it.", T0 + 3))
		assert.isFalse(board.botReviews.going(CHAT, T0 + 3))
		assert.deepStrictEqual(lines(T0 + 4), [
			["chat.example.com", "send", "allowed", "You asked for it."],
		])
	})

	it("is left to the person when its review never finished", () => {
		const { board, take, lines } = setUp()
		take()
		const later = T0 + 2 + REVIEW_WITHIN
		assert.isFalse(board.botReviews.going(CHAT, later))
		assert.deepStrictEqual(lines(later), [
			["chat.example.com", "send", "referred", "The review never finished."],
		])
	})

	it("is never a question, a command, another app's or a tool the person did not confirm", () => {
		const { held, take } = setUp()
		assert.deepStrictEqual(take({ id: "call_2", tool: "bash" }), [])
		assert.deepStrictEqual(take({ ...held, tool: "delete" }), [])
		assert.deepStrictEqual(take({ ...held, server: "app_other" }), [])
	})

	it("is the person's own in any other mode, and while the bot is paused", () => {
		const { board, take } = setUp()
		for (const [at, mode] of (["careful", "usual", "free"] as const).entries()) {
			board.hosted.edit(MAX, { mode }, person(ADA, T0 + 2 + at))
			assert.deepStrictEqual(take(), [], mode)
		}
		board.hosted.edit(MAX, { mode: "reviewed" }, person(ADA, T0 + 5))
		board.bots.set(MAX, "paused", true, person(ADA, T0 + 6))
		assert.deepStrictEqual(take(), [])
	})

	it("is the person's own once words from outside may have reached the bot", () => {
		const read = setUp()
		read.board.bots.mark(MAX, T0 + 1, "a web page")
		assert.deepStrictEqual(read.take(), [])
		const holds = setUp()
		holds.board.connections.bringsOutside("c1", false, true, person(ADA, T0 + 1), "outside")
		assert.deepStrictEqual(holds.take(), [])
	})

	it("is looked at still where an app that may carry such words has every tool off", () => {
		const { board, take } = setUp()
		board.connections.start(
			{ id: "c2", owner: MAX, server: "https://mail.example.com/mcp" },
			person(ADA, 9),
			"start-2",
		)
		const tools = [{ name: "search", description: "Finds mail.", readOnly: true }]
		board.connections.checked("c2", { attempt: 1, ok: true, tools }, 10)
		const found = board.connections.get("c2")?.foundDigest ?? ""
		board.connections.confirm("c2", found, ["search"], person(ADA, 11), "confirm-2")
		assert.deepStrictEqual(take(), [])
		board.connections.setPolicy("c2", "search", "ask", "off", person(ADA, 12), "off-2")
		assert.deepStrictEqual(take(), ["call_1"])
	})

	it("is not let through where the person changed their mind during the review", () => {
		const { board, held, take, lines } = setUp()
		take()
		board.hosted.edit(MAX, { mode: "usual" }, person(ADA, T0 + 3))
		assert.isFalse(board.botReviews.allow(CHAT, held, "You asked for it.", T0 + 4))
		assert.strictEqual(lines(T0 + 5)[0]?.[2], "referred")
		const marked = setUp()
		marked.take()
		marked.board.bots.mark(MAX, T0 + 3, "a web page")
		assert.isFalse(marked.board.botReviews.allow(CHAT, marked.held, "Fine.", T0 + 4))
	})

	it("is its person's to read of, not a teammate's", () => {
		const { board, take } = setUp()
		take()
		assert.throws(
			() => board.timeline.of({ bot: BotId.make(MAX), take: 9 }, person(BOB, T0 + 3)),
			"no such bot, or it's someone else's",
		)
	})
})
