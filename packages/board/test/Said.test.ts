import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { backup, restore } from "../src/Backup.ts"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { CodeEvent } from "../src/CodeFeed.ts"
import { makeDoor } from "../src/Door.ts"
import { SAID_IN_ONE_MOST, SAID_MESSAGE_MOST } from "../src/Said.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"

const event = (seq: number, type: string, text: string, more: Partial<CodeEvent> = {}) =>
	CodeEvent.make({
		seq,
		id: `e${seq}`,
		type,
		at: new Date(1000 + seq).toISOString(),
		text,
		tool: null,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
		...more,
	})
const asked = (seq: number, text: string, more: Partial<CodeEvent> = {}) =>
	event(seq, "user.message", text, more)
const answered = (seq: number, text: string) => event(seq, "agent.message", text)

/** Ada and Bob; Ada's bot, her chat with it at rest, and a coding session of hers at rest. */
const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "Keep my week tidy." },
		person(ADA, 2),
		"https://door.example",
	)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "digest-1" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(ADA, 4))
	board.hosted.attach(CHAT, "run_chat", 5)
	board.hosted.stood(CHAT, "idle", 6)
	board.code.host(
		{ id: "s", title: "Fix the cart", prompt: "Fix it", model: "m" },
		person(ADA, 4),
		"s",
	)
	board.code.attach("s", "run_code", person(ADA, 5), "attach")
	board.code.stood("s", "idle", 6)
	/** What the clock does with a hosted conversation that is due. */
	const read = (session: string, events: ReadonlyArray<CodeEvent>) => {
		const due = board.said.due(50).find((each) => each.session === session)
		assert.isDefined(due, `${session} is due`)
		board.said.keep(due, events)
	}
	const found = (words: string, reader = ADA) => board.search(words, 6, reader).said
	return { sql, board, read, found }
}

describe("what was said in conversations", () => {
	it("finds a phrase from an old session, at the turn it was said in", () => {
		const { read, found } = setUp()
		read("s", [
			asked(1, "Fix the cart"),
			answered(4, "The basket forgot its total."),
			asked(9, "And the vouchers?"),
			answered(12, "Vouchers were rounded twice, by the tangerine helper."),
		])
		const [hit] = found("tangerine helper")
		assert.deepInclude(hit, {
			session: "s",
			title: "Fix the cart",
			bot: null,
			by: "agent",
			turn: "e9",
		})
		assert.include(hit?.line, "tangerine")
		assert.strictEqual(found("forgot its total")[0]?.turn, "e1")
		// each member may follow any coding session, so each finds what was said in it
		assert.strictEqual(found("tangerine helper", BOB).length, 1)
	})

	it("shows a conversation with a bot to its person alone", () => {
		const { board, read, found } = setUp()
		read(CHAT, [asked(1, "Remind me of the surprise party"), answered(3, "Noted, quietly.")])
		assert.deepInclude(found("surprise party")[0], { session: CHAT, bot: { id: MAX, name: "Max" } })
		assert.deepStrictEqual(found("surprise party", BOB), [])
		assert.deepStrictEqual(found("surprise party", MAX), [])
		assert.deepStrictEqual(found("surprise party", "run:run_1"), [])
		// shared with everyone, the bot still tells nobody what its person said
		board.hosted.edit(MAX, { shared: true }, person(ADA, 7))
		assert.deepStrictEqual(found("surprise party", BOB), [])
	})

	it("keeps no conversation but their own in a person's backup", () => {
		const { sql, read } = setUp()
		read(CHAT, [asked(1, "Remind me of the surprise party")])
		read("s", [asked(1, "Fix the cart")])
		const texts = (reader?: string) => backup(sql, reader).tables["said"]?.map((row) => row["text"])
		assert.sameMembers(texts(ADA) ?? [], ["Remind me of the surprise party", "Fix the cart"])
		assert.deepStrictEqual(texts(BOB), ["Fix the cart"])
		// a restored workspace finds the same words
		const other = memory()
		const board = makeBoard(other)
		restore(other, backup(sql))
		assert.strictEqual(board.search("surprise party", 6, ADA).said.length, 1)
	})

	it("adds only what is new when a conversation goes on, and shows it once", () => {
		const { board, read, found } = setUp()
		read("s", [asked(1, "Fix the walrus"), answered(2, "The walrus is fixed.")])
		assert.isUndefined(board.said.due(50).find((each) => each.session === "s"))
		board.code.stood("s", "working", 20)
		assert.isUndefined(board.said.due(50).find((each) => each.session === "s"))
		board.code.stood("s", "idle", 30)
		assert.strictEqual(board.said.due(50).find((each) => each.session === "s")?.after, 2)
		read("s", [
			asked(1, "Fix the walrus"),
			answered(2, "The walrus is fixed."),
			answered(5, "The walrus again."),
		])
		assert.deepStrictEqual(
			found("walrus").map(({ session, line, turn }) => ({ session, line, turn })),
			[{ session: "s", line: "The walrus again.", turn: "e1" }],
		)
	})

	it("leaves out what kira wrote and what tools gave back, and cuts what is too long", () => {
		const { sql, read, found } = setUp()
		read("s", [
			asked(1, "zebra rules", { kira: { kind: "about", line: "About this session" } }),
			asked(2, "Go"),
			event(3, "agent.tool_result", "zebra output"),
			answered(4, `long ${"x".repeat(SAID_MESSAGE_MOST)}`),
			...Array.from({ length: 12 }, (_, at) =>
				answered(5 + at, `part ${at} ${"y".repeat(SAID_MESSAGE_MOST - 10)}`),
			),
		])
		assert.deepStrictEqual(found("zebra"), [])
		const [kept] = rows(
			sql,
			Schema.Struct({ size: Schema.Int, longest: Schema.Int, last: Schema.Int }),
			"SELECT SUM(length(text)) AS size, MAX(length(text)) AS longest, MAX(seq) AS last FROM said",
		)
		assert.isDefined(kept)
		assert.isAtMost(kept.size, SAID_IN_ONE_MOST)
		assert.isAtMost(kept.longest, SAID_MESSAGE_MOST)
		// the newest are the ones that stay
		assert.strictEqual(kept.last, 16)
	})

	it("forgets a bot's conversations when it is deleted for good, and does not read them again", () => {
		const { board, read, found } = setUp()
		read(CHAT, [asked(1, "Remind me of the surprise party")])
		board.disconnectBot(MAX, person(ADA, 7))
		assert.strictEqual(found("surprise party").length, 1)
		board.deleteBot(MAX, person(ADA, 8))
		assert.deepStrictEqual(found("surprise party"), [])
		assert.isUndefined(board.said.due(50).find((each) => each.session === CHAT))
	})

	it("forgets a removed person's conversations with bots, and keeps the coding sessions", () => {
		const { board, read, found } = setUp()
		read(CHAT, [asked(1, "Remind me of the surprise party")])
		read("s", [asked(1, "Fix the surprise cart")])
		board.people.setRole(BOB, "owner", person(ADA, 7))
		board.removePerson(ADA, person(ADA, 8), "remove")
		assert.deepStrictEqual(found("surprise party"), [])
		assert.strictEqual(found("surprise cart", BOB).length, 1)
		assert.isUndefined(board.said.due(50).find((each) => each.session === CHAT))
	})

	it("keeps nothing of a conversation whose bot was deleted while it was being read", () => {
		const { board, found } = setUp()
		const due = board.said.due(50).find((each) => each.session === CHAT)
		assert.isDefined(due)
		board.disconnectBot(MAX, person(ADA, 7))
		board.deleteBot(MAX, person(ADA, 8))
		board.said.keep(due, [asked(1, "Remind me of the surprise party")])
		assert.deepStrictEqual(found("surprise party"), [])
	})

	it("tells an agent of coding sessions when it asks, as outside words, and never of a bot chat", () => {
		const { board, read } = setUp()
		read(CHAT, [asked(1, "The tangerine party")])
		read("s", [asked(1, "Go"), answered(2, "The tangerine helper.")])
		const CLAUDE = `agent_${"c".repeat(32)}`
		board.bots.connect(CLAUDE, "Claude", person(ADA, 7))
		const caller = {
			actor: actorOf(ADA, CLAUDE, "mcp", 8),
			link: (path: string) => `https://kira.example${path}`,
			newId: (type: string) => `${type}_1`,
		}
		const door = makeDoor(board)
		assert.deepStrictEqual(door.search({ text: "tangerine" }, caller).sessions, [])
		assert.deepStrictEqual(door.search({ text: "tangerine", said: true }, caller).sessions, [
			{
				id: "s",
				title: "Fix the cart",
				by: "agent",
				line: "The tangerine helper.",
				url: "https://kira.example/code/s?turn=e1",
				outside: true,
			},
		])
	})
})
