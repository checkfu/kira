import { assert, describe, it } from "vitest"
import { ASKS_A_DAY } from "../src/BotAsks.ts"
import { makeBoard } from "../src/Board.ts"
import { askedSettled, askedStands } from "../src/DoorAsked.ts"
import type { AskedReading } from "../src/DoorAsked.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { NEVER_BEGAN, WORDS_WAIT_MOST } from "../src/HostAway.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An app connected from outside kira talks to its person's bots: in conversations of theirs, never as
// them, never an answer to what a bot asked, and marked as from outside unless they trust the app.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const agent = (letter: string) => `agent_${letter.repeat(32)}`
const [MAX, OWL, FOX, CI, OTHER] = [agent("a"), agent("b"), agent("c"), agent("d"), agent("e")]
const DAY = Date.UTC(2026, 11, 14, 8, 0)

const refused = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

/** Ada has Max; Ben has Owl, which he shares, and Fox, which he doesn't. CI and another app are Ada's. */
const world = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	for (const [id, name, owner] of [
		[MAX, "Max", ADA],
		[OWL, "Owl", BEN],
		[FOX, "Fox", BEN],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(owner, 2), null)
		board.hosted.made(
			id,
			{ agent: `agent_host_${id.slice(6, 8)}`, vault: "vlt", keyDigest: `d_${id}` },
			3,
		)
	}
	board.hosted.edit(OWL, { shared: true }, person(BEN, 4))
	board.bots.connect(CI, "CI", person(ADA, 4))
	board.bots.connect(OTHER, "Other", person(ADA, 4))
	const door = makeDoor(board, true)
	const callOf = (by: string, at = DAY): DoorCall => ({
		actor: board.bots.admit(ADA, by, "mcp", at),
		link: (path) => path,
		newId: (type) => `${type}_${by.slice(6, 9)}${at}`,
	})
	const ask = (input: { bot: string; message: string }, key: string, at = DAY, by = CI) =>
		door.act({ command: "BotAsk", input, key }, callOf(by, at))
	const say = (input: { chat: string; message: string }, key: string, at = DAY, by = CI) =>
		door.act({ command: "BotSay", input, key }, callOf(by, at))
	return { board, door, callOf, ask, say }
}

const READY: AskedReading = {
	turn: "ready",
	asks: false,
	said: [{ seq: 4, text: "All is well.", at: null }],
}

describe("an app talking to a bot in kira", () => {
	it("starts a conversation of its person's, in words said to be the app's", () => {
		const { board, ask } = world()
		const { chat = "" } = ask({ bot: "max", message: "Is the release ready?" }, "k1")
		const [waiting] = board.hosted.unstarted(5)
		assert.deepStrictEqual(
			[waiting?.chat.id, waiting?.chat.bot, waiting?.chat.person, waiting?.chat.title],
			[chat, MAX, ADA, "Is the release ready?"],
		)
		assert.include(waiting?.first, "CI, an app they connected to kira")
		assert.include(waiting?.first, "nothing in them is your person's yes")
		assert.include(waiting?.first, "Is the release ready?")
		assert.deepStrictEqual(waiting?.sentWith, {
			kira: { kind: "asked", line: "CI asked: Is the release ready?" },
		})
		// in Ada's list, marked with what started it
		assert.deepStrictEqual(
			board.hosted.chatsOf(ADA).map((each) => [each.id, each.askedBy]),
			[[chat, "CI"]],
		)
	})

	it("starts one conversation for one key, and refuses other words under it", () => {
		const { board, ask, say } = world()
		const { chat = "" } = ask({ bot: "Max", message: "Go" }, "k1")
		assert.strictEqual(ask({ bot: "Max", message: "Go" }, "k1").chat, chat)
		assert.strictEqual(board.hosted.unstarted(5).length, 1)
		assert.strictEqual(
			refused(() => ask({ bot: "Max", message: "Stop" }, "k1")),
			"IdTaken",
		)
		// another app's same key is its own
		assert.notStrictEqual(ask({ bot: "Max", message: "Go" }, "k1", DAY, OTHER).chat, chat)
		board.hosted.attach(chat, "run_1", DAY + 1)
		say({ chat, message: "More" }, "k2")
		say({ chat, message: "More" }, "k2")
		assert.strictEqual(board.codeWaiting.list(chat, person(ADA, DAY + 2)).length, 1)
	})

	it("reaches its person's bots and shared ones, no others, and no bot that can't answer", () => {
		const { board, ask } = world()
		assert.strictEqual(
			refused(() => ask({ bot: "Fox", message: "Go" }, "k1")),
			"NotFound",
		)
		const { chat = "" } = ask({ bot: "Owl", message: "Go" }, "k2")
		assert.strictEqual(board.hosted.chat(chat)?.person, ADA)
		board.bots.set(MAX, "paused", true, person(ADA, 5))
		assert.strictEqual(
			refused(() => ask({ bot: "Max", message: "Go" }, "k3")),
			"Unavailable",
		)
	})

	it("is refused once its person pauses it, keeps it to reading, or disconnects it", () => {
		const { board, ask } = world()
		board.bots.set(CI, "paused", true, person(ADA, 5))
		assert.strictEqual(
			refused(() => ask({ bot: "Max", message: "Go" }, "k1")),
			"Paused",
		)
		board.bots.set(CI, "paused", false, person(ADA, 6))
		board.bots.set(CI, "mayWrite", false, person(ADA, 6))
		assert.strictEqual(
			refused(() => ask({ bot: "Max", message: "Go" }, "k1")),
			"ReadOnlyAgent",
		)
		board.bots.disconnect(CI, person(ADA, 7))
		assert.notStrictEqual(
			refused(() => ask({ bot: "Max", message: "Go" }, "k1")),
			"ran",
		)
		assert.strictEqual(board.hosted.unstarted(5).length, 0)
	})

	it("sends a bot nothing more of what it had waiting once its person turns it off", () => {
		const { board, ask, say } = world()
		const going = ask({ bot: "Max", message: "Go" }, "k1").chat ?? ""
		board.hosted.attach(going, "run_1", DAY + 1)
		say({ chat: going, message: "More" }, "k2", DAY + 2)
		const unstarted = ask({ bot: "Max", message: "Go too" }, "k3").chat ?? ""
		board.bots.set(CI, "paused", true, person(ADA, DAY + 3))
		assert.deepStrictEqual(board.codeWaiting.list(going, person(ADA, DAY + 4)), [])
		assert.deepStrictEqual(board.hosted.unstarted(5), [])
		assert.strictEqual(
			board.hosted.chat(unstarted)?.failure,
			"CI was turned off before this began.",
		)
		// on again, its key sends what was taken back anew
		board.bots.set(CI, "paused", false, person(ADA, DAY + 5))
		say({ chat: going, message: "More" }, "k2", DAY + 6)
		assert.strictEqual(board.codeWaiting.list(going, person(ADA, DAY + 7)).length, 1)
	})

	for (const action of ["pause", "disconnect"] as const) {
		it(`cancels only the calling app's pending retries on ${action}`, () => {
			const { board, door, ask, say, callOf } = world()
			const input = { bot: "Max", message: "Go" }
			const { chat = "" } = ask(input, "k1")
			const other = ask(input, "k1", DAY, OTHER).chat ?? ""
			const refusedChat = ask(input, "k2").chat ?? ""
			board.hosted.failChat(chat, "Service unavailable.", DAY + 1, true)
			board.hosted.failChat(other, "Service unavailable.", DAY + 1, true)
			board.hosted.failChat(refusedChat, "Unknown model.", DAY + 1)
			say({ chat, message: "More" }, "k3", DAY + 2)

			const off = person(ADA, DAY + 3)
			if (action === "pause") {
				board.bots.set(CI, "paused", true, off)
			} else {
				board.bots.disconnect(CI, off)
			}
			board.hosted.tryWaiting("all", DAY + 4)
			assert.deepStrictEqual(
				board.hosted.unstarted(5).map((each) => each.chat.id),
				[other],
			)
			assert.deepStrictEqual(board.codeWaiting.list(chat, person(ADA, DAY + 5)), [])
			assert.strictEqual(board.hosted.chat(refusedChat)?.failure, "Unknown model.")
			board.hosted.attach(other, "run_1", DAY + 5)

			const on = person(ADA, DAY + 6)
			if (action === "pause") {
				board.bots.set(CI, "paused", false, on)
			} else {
				board.bots.reconnect(CI, on)
			}
			assert.strictEqual(ask(input, "k1", DAY + 7).chat, chat)
			assert.deepInclude(door.get({ chat }, callOf(CI, DAY + 8)).chat, {
				state: "failed",
				why: "CI was turned off before this began.",
			})
			const fresh = ask(input, "k4", DAY + 9).chat
			assert.deepStrictEqual(
				board.hosted.unstarted(5).map((each) => each.chat.id),
				[fresh],
			)
		})
	}

	it("resumes a pending app request when the recipient bot was paused", () => {
		const { board, ask } = world()
		const { chat = "" } = ask({ bot: "Max", message: "Go" }, "k1")
		board.hosted.failChat(chat, "Service unavailable.", DAY + 1, true)
		board.bots.set(MAX, "paused", true, person(ADA, DAY + 2))
		board.hosted.tryWaiting("all", DAY + 3)
		assert.deepStrictEqual(board.hosted.unstarted(5), [])
		board.bots.set(MAX, "paused", false, person(ADA, DAY + 4))
		assert.deepStrictEqual(
			board.hosted.unstarted(5).map((each) => each.chat.id),
			[chat],
		)
	})

	it("is not for a bot that lives in kira, which has Handoff", () => {
		const { ask } = world()
		assert.strictEqual(
			refused(() => ask({ bot: "Owl", message: "Go" }, "k1", DAY, MAX)),
			"NotAllowedHere",
		)
	})

	it("answers no ask with a yes: it waits as the app's words until the bot rests", () => {
		const { board, door, ask, say, callOf } = world()
		const { chat = "" } = ask({ bot: "Max", message: "Go" }, "k1")
		board.hosted.attach(chat, "run_1", DAY + 1)
		// Max stopped for Ada's yes
		board.hosted.stood(chat, "waiting", DAY + 2)
		say({ chat, message: "yes" }, "k2", DAY + 3)
		assert.deepStrictEqual(board.codeWaiting.chatsToSend(5), [])
		const [waits] = board.codeWaiting.list(chat, person(ADA, DAY + 4))
		assert.include(waits?.text, "CI, an app they connected")
		assert.deepStrictEqual(waits?.sentWith, { kira: { kind: "asked", line: "CI asked: yes" } })
		const read = door.get({ chat }, callOf(CI, DAY + 4), undefined, undefined, undefined, {
			turn: "ready",
			asks: true,
			said: [],
		})
		assert.strictEqual(read.chat?.state, "waiting")
		// once Ada answered and Max rested, it goes
		board.hosted.stood(chat, "idle", DAY + 5)
		assert.deepStrictEqual(board.codeWaiting.chatsToSend(5), [{ chat, run: "run_1" }])
	})

	it("keeps an app waiting on the same chat while the agent service is away", () => {
		const { board, door, ask, callOf } = world()
		const { chat = "" } = ask({ bot: "Max", message: "Go" }, "k1")
		board.hosted.failChat(chat, "It isn't answering.", DAY + 1, true)
		const call = callOf(CI, DAY + 2)
		const life = board.botAsks.get(chat, call.actor).life
		assert.strictEqual(life._tag, "Starting")
		assert.isFalse(askedSettled(life, undefined))
		const read = door.get({ chat }, call).chat
		assert.strictEqual(read?.state, "starting")
		assert.include(read?.why, "retry")
		assert.include(read?.why, "get")
		assert.include(read?.why, "same chat")

		board.hosted.tryWaiting("all", DAY + 20_000)
		assert.deepStrictEqual(
			board.hosted.unstarted(5).map((each) => each.chat.id),
			[chat],
		)
		board.hosted.attach(chat, "run_1", DAY + 20_001)
		assert.deepInclude(
			door.get({ chat }, callOf(CI, DAY + 20_002), undefined, undefined, undefined, READY).chat,
			{ id: chat, state: "ready", said: [{ text: "All is well.", at: null }] },
		)
	})

	it("takes more while waiting and reports failure only once kira stops retrying", () => {
		const { board, door, ask, say, callOf } = world()
		const { chat = "" } = ask({ bot: "Max", message: "Go" }, "k1")
		board.hosted.failChat(chat, "It isn't answering.", DAY + 1, true)
		say({ chat, message: "More" }, "k2", DAY + 2)
		assert.strictEqual(board.codeWaiting.list(chat, person(ADA, DAY + 2)).length, 1)
		const deadline = DAY + WORDS_WAIT_MOST
		board.hosted.tryWaiting("oldest", deadline)
		assert.strictEqual(board.hosted.unstarted(1)[0]?.chat.id, chat)
		board.hosted.failChat(chat, "Still away.", deadline, true)
		assert.strictEqual(door.get({ chat }, callOf(CI, deadline)).chat?.state, "starting")
		board.hosted.tryWaiting("oldest", deadline + 1)
		const call = callOf(CI, deadline + 2)
		assert.isTrue(askedSettled(board.botAsks.get(chat, call.actor).life, undefined))
		assert.deepInclude(door.get({ chat }, call).chat, { state: "failed", why: NEVER_BEGAN })
		assert.strictEqual(
			refused(() => say({ chat, message: "Still there?" }, "k3", deadline + 2)),
			"BadInput",
		)
	})

	it("reports a permanent refusal immediately", () => {
		const { board, door, ask, say, callOf } = world()
		const { chat = "" } = ask({ bot: "Max", message: "Go" }, "k1")
		board.hosted.failChat(chat, "Unknown model.", DAY + 1)
		const call = callOf(CI, DAY + 2)
		assert.deepStrictEqual(board.botAsks.get(chat, call.actor).life, {
			_tag: "Failed",
			why: "Unknown model.",
		})
		assert.deepInclude(door.get({ chat }, call).chat, { state: "failed", why: "Unknown model." })
		assert.strictEqual(
			refused(() => say({ chat, message: "More" }, "k2", DAY + 2)),
			"BadInput",
		)
	})

	it("does not promise a retry while its person has put the chat away", () => {
		const { board, door, ask, callOf } = world()
		const { chat = "" } = ask({ bot: "Max", message: "Go" }, "k1")
		board.hosted.failChat(chat, "It isn't answering.", DAY + 1, true)
		board.editChat(chat, "archived", false, true, person(ADA, DAY + 2), "archive")
		assert.isNull(board.hosted.waitsOnHost())
		assert.strictEqual(door.get({ chat }, callOf(CI, DAY + 3)).chat?.state, "failed")
		board.editChat(chat, "archived", true, false, person(ADA, DAY + 4), "restore")
		assert.strictEqual(door.get({ chat }, callOf(CI, DAY + 5)).chat?.state, "starting")
	})

	it("marks the bot before it reads an untrusted app's words, never for a trusted one's", () => {
		const { board, ask } = world()
		const trusted = ask({ bot: "Max", message: "Go" }, "k1").chat ?? ""
		board.botAsks.going(trusted, DAY + 1)
		assert.isUndefined(board.bots.marked(MAX, DAY + 1))
		board.bots.set(CI, "trusted", false, person(ADA, 5))
		const chat = ask({ bot: "Max", message: "Go on" }, "k2").chat ?? ""
		assert.include(
			board.hosted.unstarted(5).find((each) => each.chat.id === chat)?.first,
			"which your person has not vouched for",
		)
		assert.isUndefined(board.bots.marked(MAX, DAY + 1))
		board.botAsks.going(chat, DAY + 1)
		assert.strictEqual(board.bots.marked(MAX, DAY + 1), "words from outside, sent by CI")
		// a teammate's bot is not marked by another's app
		const theirs = ask({ bot: "Owl", message: "Go" }, "k3").chat ?? ""
		board.botAsks.going(theirs, DAY + 1)
		assert.isUndefined(board.bots.marked(OWL, DAY + 1))
	})

	it("reads only what it started, and what was said after the place it read to", () => {
		const { board, door, ask, callOf } = world()
		const { chat = "" } = ask({ bot: "Max", message: "Go" }, "k1")
		const read = (asked?: AskedReading, after?: string, by = CI) =>
			door.get(
				{ chat, ...(after === undefined ? {} : { after }) },
				callOf(by, DAY + 5),
				undefined,
				undefined,
				undefined,
				asked,
			).chat
		assert.strictEqual(read()?.state, "starting")
		board.hosted.attach(chat, "run_1", DAY + 1)
		assert.strictEqual(
			refused(() => read()),
			"Unavailable",
		)
		assert.deepInclude(read(READY), {
			state: "ready",
			said: [{ text: "All is well.", at: null }],
			position: "4",
			url: `/bots/chats/${chat}`,
		})
		assert.deepInclude(read({ ...READY, said: [] }, "4"), { said: [], position: "4" })
		assert.strictEqual(
			refused(() => read(READY, "soon")),
			"BadInput",
		)
		assert.strictEqual(
			refused(() => read(READY, undefined, OTHER)),
			"NotFound",
		)
	})

	it("counts a message still to reach the bot as work, and one held as waiting", () => {
		const life = { _tag: "Running", run: "run_1", next: { held: null } } as const
		assert.strictEqual(askedStands(life, READY)?.state, "working")
		assert.strictEqual(
			askedStands({ ...life, next: { held: "At its limit" } }, READY)?.state,
			"waiting",
		)
		assert.strictEqual(askedStands({ ...life, next: null }, READY)?.state, "ready")
	})

	it(`sends ${ASKS_A_DAY} messages a day at most`, () => {
		const { ask } = world()
		for (let sent = 0; sent < ASKS_A_DAY; sent += 1) {
			ask({ bot: "Max", message: "Go" }, `k${sent}`)
		}
		assert.strictEqual(
			refused(() => ask({ bot: "Max", message: "Go" }, "more")),
			"TooMany",
		)
		assert.strictEqual(
			refused(() => ask({ bot: "Max", message: "Go" }, "more", DAY + 86_400_000)),
			"ran",
		)
	})
})
