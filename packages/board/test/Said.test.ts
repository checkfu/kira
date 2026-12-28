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

it("opens earlier words in the group only while the group is active", () => {
	const { board, read, found } = setUp()
	read(CHAT, [asked(1, "Where are the sandpipers?")])
	const sam = `agent_${"b".repeat(32)}`
	board.hosted.make({ id: sam, name: "Sam", emoji: "🦉", instructions: "" }, person(ADA, 7), null)
	board.hosted.made(sam, { agent: "agent_2", vault: "vlt_2", keyDigest: "d2" }, 8)
	const id = "group_abcdefgh"
	board.botGroups.create(
		{ id, title: "Planning", bots: [MAX, sam], chats: [CHAT] },
		person(ADA, 9),
		"group",
	)
	const group = () => found("sandpipers")[0]?.group
	assert.strictEqual(group(), id)
	assert.isEmpty(found("sandpipers", BOB))
	board.botGroups.edit(id, "archived", false, true, person(ADA, 10), "archive")
	assert.isNull(group())
	board.botGroups.edit(id, "archived", true, false, person(ADA, 11), "restore")
	assert.strictEqual(group(), id)
})

describe("a bot's own earlier conversations", () => {
	const THEIRS = "chat_00000002"
	const DAY = 24 * 60 * 60_000
	/** Ada's bot shared with Bob, who talked with it too; and the door as the bot has it. */
	const shared = () => {
		const { board, sql, read } = setUp()
		board.hosted.edit(MAX, { shared: true }, person(ADA, 7))
		board.hosted.startChat({ id: THEIRS, bot: MAX, text: "Hi" }, person(BOB, 8))
		board.hosted.attach(THEIRS, "run_theirs", 9)
		board.hosted.stood(THEIRS, "idle", 10)
		read(CHAT, [asked(1, "Which venue for the party?"), answered(3, "We chose the boathouse.")])
		read(THEIRS, [asked(1, "Is my salary party news?"), answered(3, "Nothing yet.")])
		const door = makeDoor(board)
		const calling = (who: string, at = DAY, by = MAX) => ({
			actor: actorOf(who, by, "mcp", at),
			link: (path: string) => path,
			newId: (type: string) => `${type}_1`,
		})
		const found = (who: string, words = "party", by = MAX) =>
			door
				.search({ text: words, conversations: true }, calling(who, DAY, by))
				.conversations.map(({ id }) => id)
		return { board, sql, door, calling, found, read }
	}

	it("are found for the person it had them with, and never a teammate's", () => {
		const { board, door, calling, found } = shared()
		assert.deepStrictEqual(found(ADA), [CHAT])
		assert.deepStrictEqual(found(BOB), [THEIRS])
		assert.deepStrictEqual(found(ADA, "salary"), [])
		// nor any in a chat of hers that somebody else woke
		const woken = calling(ADA)
		const bare = { ...woken, actor: { ...woken.actor, bare: true } }
		assert.notInclude(
			JSON.stringify(door.search({ text: "party", conversations: true }, bare).conversations ?? []),
			"boathouse",
		)
		assert.throws(() => door.get({ conversation: CHAT }, bare))
		for (const [who, id] of [
			[ADA, THEIRS],
			[BOB, CHAT],
		] as const) {
			assert.throws(() => door.get({ conversation: id }, calling(who)), /You have no conversation/u)
		}
		// nor by any other agent of the same person's, nor in a run whose steps every member reads
		const CLAUDE = `agent_${"c".repeat(32)}`
		board.bots.connect(CLAUDE, "Claude", person(ADA, 11))
		assert.deepStrictEqual(found(ADA, "party", CLAUDE), [])
		const run = { ...calling(ADA), actor: { ...calling(ADA).actor, run: "run_1" } }
		assert.deepStrictEqual(
			door.search({ text: "party", conversations: true }, run).conversations,
			[],
		)
		assert.throws(() => door.get({ conversation: CHAT }, run), /You have no conversation/u)
		// and only when asked for
		assert.deepStrictEqual(door.search({ text: "party" }, calling(ADA)).conversations, [])
	})

	it("are read from the message a search found, one put away too", () => {
		const { sql, door, calling } = shared()
		sql.run("UPDATE code_sessions SET archived = 1 WHERE id = ?", CHAT)
		const [hit] = door.search(
			{ text: "boathouse", conversations: true },
			calling(ADA),
		).conversations
		assert.deepInclude(hit, { id: CHAT, by: "you", line: "We chose the boathouse." })
		const said = (after?: string) =>
			door
				.get({ conversation: CHAT, after }, calling(ADA))
				.conversation?.said.map(({ by, text }) => [by, text])
		assert.deepStrictEqual(said(), [
			["person", "Which venue for the party?"],
			["you", "We chose the boathouse."],
		])
		assert.deepStrictEqual(said(hit?.place), [["you", "We chose the boathouse."]])
	})

	const ownChat = () => {
		const { board, read } = setUp()
		const door = makeDoor(board)
		const call = {
			actor: actorOf(ADA, MAX, "mcp", DAY),
			link: (path: string) => path,
			newId: (type: string) => type,
		}
		return { board, read, door, call }
	}

	it("keeps whole characters on each page of an archived conversation", () => {
		const { board, read, door, call } = ownChat()
		const decision = "Orchid decision ".padEnd(11_999, "x") + "🪴 confirmed"
		read(CHAT, [asked(1, "Which venue?"), answered(2, decision)])
		board.editChat(CHAT, "archived", false, true, person(ADA, 7), "archive")
		const hit = door.search({ text: "Orchid", conversations: true }, call).conversations[0]
		assert.isDefined(hit)
		const from = (after: string) => door.get({ conversation: CHAT, after }, call).conversation
		const first = from(hit.place)
		assert.isString(first?.cursor)
		const second = from(first?.cursor ?? "")
		assert.isNull(second?.cursor)
		assert.deepStrictEqual(
			first?.said.map((line) => line.text),
			[decision.slice(0, 11_999)],
		)
		assert.deepStrictEqual(
			second?.said.map((line) => line.text),
			["🪴 confirmed"],
		)
	})

	it("does not restart from an invalid place or return a partial character", () => {
		const { read, door, call } = ownChat()
		read(CHAT, [asked(1, "🪴 Orchid")])
		const place = door.search({ text: "Orchid", conversations: true }, call).conversations[0]?.place
		assert.isDefined(place)
		const id = place.split(":")[0]
		for (const after of ["bad", `${id}:1`, `${id}:900`]) {
			assert.throws(() => door.get({ conversation: CHAT, after }, call), /no conversation/u)
		}
	})

	it("come a page at a time, with every word once", () => {
		const { board, door, calling, read } = shared()
		board.hosted.stood(CHAT, "working", 20)
		board.hosted.stood(CHAT, "idle", 21)
		const long = ["a", "b", "c"].map((letter) => letter.repeat(9000))
		read(CHAT, [
			asked(1, "Which venue for the party?"),
			answered(3, "We chose the boathouse."),
			...long.map((text, at) => answered(4 + at, text)),
			...Array.from({ length: 150 }, (_, at) => answered(10 + at, `n${at};`)),
		])
		let after: string | undefined
		let words = ""
		let pages = 0
		do {
			const page = door.get({ conversation: CHAT, after }, calling(ADA)).conversation
			const size = page?.said.reduce((sum, { text }) => sum + text.length, 0) ?? 0
			assert.isAtMost(size, 12_000)
			words += page?.said.map(({ text }) => text).join("") ?? ""
			after = page?.cursor ?? undefined
			pages += 1
		} while (after !== undefined && pages < 20)
		assert.strictEqual(
			words,
			`Which venue for the party?We chose the boathouse.${long.join("")}${Array.from({ length: 150 }, (_, at) => `n${at};`).join("")}`,
		)
	})

	it("mark the bot when it read words from outside on a day of one, and not otherwise", () => {
		const clean = shared()
		clean.door.get({ conversation: CHAT }, clean.calling(ADA))
		assert.isUndefined(clean.board.bots.marked(MAX, DAY))
		for (const read of [
			(it: ReturnType<typeof shared>) =>
				it.door.search({ text: "party", conversations: true }, it.calling(ADA)).conversations[0],
			(it: ReturnType<typeof shared>) =>
				it.door.get({ conversation: CHAT }, it.calling(ADA)).conversation,
		]) {
			const it = shared()
			it.board.bots.mark(MAX, 5, "a web page")
			assert.strictEqual(read(it)?.outside, true)
			assert.isDefined(it.board.bots.marked(MAX, DAY))
		}
	})

	it("leave out a side question, which its conversations never hear of", () => {
		const { sql, found, door, calling } = shared()
		sql.run("UPDATE code_sessions SET aside_of = 'x' WHERE id = ?", CHAT)
		assert.deepStrictEqual(found(ADA), [])
		assert.throws(() => door.get({ conversation: CHAT }, calling(ADA)), /You have no conversation/u)
	})
})

describe("what was said in conversations", () => {
	it("finds an active coding session behind twenty newer archived sessions", () => {
		const { board, read } = setUp()
		read("s", [asked(1, "Acme London")])
		read(CHAT, [asked(2, "Acme elsewhere")])
		for (let n = 1; n <= 20; n += 1) {
			const id = `old${n}`
			const actor = person(ADA, 10 * n)
			board.code.host({ id, title: id, prompt: "Plan" }, actor, `make${n}`)
			board.code.attach(id, `run${n}`, actor, `attach${n}`)
			board.code.stood(id, "idle", 10 * n + 1)
			read(id, [asked(n + 2, "Acme")])
			board.code.edit(id, "archived", false, true, actor, `archive${n}`)
		}
		const door = makeDoor(board)
		for (const reader of [ADA, BOB]) {
			const call = {
				actor: person(reader, 300, "mcp"),
				link: (path: string) => path,
				newId: () => "id",
			}
			const given = { text: "Acme", said: true }
			assert.deepStrictEqual(
				door.search(given, call).sessions.map((hit) => hit.id),
				["s"],
			)
			assert.lengthOf(door.search({ ...given, archived: true }, call).sessions, 20)
		}
		assert.isTrue(board.search("Acme", 1, ADA).said[0]?.archived)
	})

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
			Schema.Struct({
				size: Schema.Int,
				longest: Schema.Int,
				last: Schema.Int,
				written: Schema.Int,
				kept: Schema.Int,
			}),
			`SELECT SUM(length(text)) AS size, MAX(length(text)) AS longest, MAX(seq) AS last,
				MAX(id) AS written, COUNT(*) AS kept FROM said`,
		)
		assert.isDefined(kept)
		assert.isAtMost(kept.size, SAID_IN_ONE_MOST)
		assert.isAtMost(kept.longest, SAID_MESSAGE_MOST)
		// the newest are the ones that stay
		assert.strictEqual(kept.last, 16)
		// and the older ones were never written, only to be taken out again
		assert.strictEqual(kept.written, kept.kept)
	})

	it("keeps the comments a person sent on a session's changes, which kira put together", () => {
		const { read, found } = setUp()
		read("s", [
			asked(1, "Fix the cart"),
			asked(2, "A comment on your changes: zebra", {
				kira: { kind: "comments", line: "A comment on its changes" },
			}),
		])
		assert.lengthOf(found("zebra"), 1)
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

	it("opens the later matching turn when two replies have the same timestamp", () => {
		const { board, read, found } = setUp()
		const at = new Date(10_000).toISOString()
		read("s", [
			asked(1, "Go"),
			event(2, "agent.message", "Shared v1", { at }),
			asked(3, "Update"),
			event(4, "agent.message", "Shared v2", { at }),
			asked(5, "Another"),
			answered(6, "Shared earlier"),
		])
		assert.deepInclude(found("shared")[0], { turn: "e3", line: "Shared v2" })
		const caller = {
			actor: actorOf(ADA, MAX, "mcp", 8),
			link: (path: string) => path,
			newId: (type: string) => type,
		}
		const [hit] = makeDoor(board).search({ text: "shared", said: true }, caller).sessions
		assert.deepInclude(hit, { line: "Shared v2", url: "/code/s?turn=e3" })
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
