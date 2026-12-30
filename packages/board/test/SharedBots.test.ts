import { Result, Schema } from "effect"
import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { PERSONS_ONLY } from "../src/DoorSchemas.ts"
import type { Command } from "../src/DoorSchemas.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { rows } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { refusedAs } from "./refused.ts"
import { memory } from "./sqlite.ts"

/**
 * A bot its person shares: every member chats with it in chats of their own, and in a teammate's
 * chat it acts for that teammate, on a door key of theirs, never for its person. This is the one
 * way to act as somebody in the product that is new, so each way it could act as its person is
 * pinned here.
 */

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CY = "cy@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_0123456789ab"
const DAY = 1_800_000_000_000
const ada = (at: number): Actor => person(ADA, at)
const ben = (at: number): Actor => person(BEN, at)

/** Ada's bot Max, made on the host and shared; Ben has a chat with it and a key of his own. */
const sharing = (keyed = true, sql: Sql = memory()) => {
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, ada(1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(2), null)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt_ada", keyDigest: "digest_ada" }, 3)
	board.hosted.edit(MAX, { shared: true }, ada(4))
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello" }, ben(5))
	if (keyed) {
		board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben", keyDigest: "digest_ben" })
	}
	return board
}

/** A third member, who has never chatted with it. */
const addCy = (board: Board) => {
	board.people.invite(CY, ada(1))
	board.people.join(CY, "Cy", person(CY, 1))
}

/** Shares Max with these people alone. */
const only = (board: Board, people: ReadonlyArray<string>, at: number) =>
	board.hosted.edit(MAX, { sharing: { _tag: "People", people } }, ada(at))

/** The keys the server is asked to make: whose, for which bot. */
const wanted = (board: Board, take: number) =>
	board.hosted.keysWanted(take).map(({ bot, person }) => ({ bot, person }))

it("keeps private references across reload and checks current chat access", () => {
	const sql = memory()
	const board = sharing(true, sql)
	const pins = board.hosted
	pins.pinReply(CHAT, "turn", true, ben(6))
	pins.pinReply(CHAT, "turn", true, ben(7))
	assert.isEmpty(pins.replyPins(ada(7)))
	assert.strictEqual(
		refusedAs(() => pins.pinReply(CHAT, "turn", true, ada(7))),
		"NotFound",
	)
	pins.pinReply(CHAT, "turn", false, ada(8))
	assert.deepStrictEqual(makeBoard(sql).hosted.replyPins(ben(8)), [
		{ chat: CHAT, turn: "turn", title: "Hello" },
	])
	pins.edit(MAX, { shared: false }, ada(9))
	assert.deepStrictEqual(pins.replyPins(ben(10)), [{ chat: CHAT, turn: "turn", title: null }])
	assert.strictEqual(
		refusedAs(() => pins.pinReply(CHAT, "other", true, ben(10))),
		"NotFound",
	)
	pins.pinReply(CHAT, "turn", false, ben(11))
	assert.isEmpty(makeBoard(sql).hosted.replyPins(ben(11)))
	pins.edit(MAX, { shared: true }, ada(12))
	pins.pinReply(CHAT, "turn", true, ben(13))
	board.disconnectBot(MAX, ada(14))
	assert.strictEqual(pins.replyPins(ben(15))[0]?.title, "Hello")
})

describe("a shared bot's keys", () => {
	it("asks for a teammate's key at their first chat, and a teammate's key opens the door for them alone", () => {
		const board = sharing(false)
		assert.deepStrictEqual(wanted(board, 10), [{ bot: MAX, person: BEN }])
		// no key yet: their chat waits, and never starts on its person's
		assert.deepStrictEqual(
			board.hosted.unstarted(10).map((one) => one.chat.id),
			[],
		)
		board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben", keyDigest: "digest_ben" })
		assert.deepStrictEqual(wanted(board, 10), [])
		assert.deepStrictEqual(board.hosted.byKey("digest_ben"), { bot: MAX, person: BEN })
		assert.deepStrictEqual(board.hosted.byKey("digest_ada"), { bot: MAX, person: ADA })
		assert.isTrue(board.bots.signedIn(BEN, MAX))
		assert.strictEqual(board.bots.admit(BEN, MAX, "mcp", 6).for, BEN)
		// and it reads as itself, as every bot that lives in kira does: never the teammate's direct
		// conversations, nor its person's
		assert.strictEqual(
			board.readerOf({ by: MAX, kind: "agent", for: BEN, door: "mcp", at: 6 }),
			MAX,
		)
	})

	it("opens a teammate's conversation on their own key and vault, as it does their chats", () => {
		const board = sharing(false)
		const MAIN = "chat_000000a1"
		board.hosted.startChat({ id: MAIN, bot: MAX, text: "Hello", main: true }, person(BEN, 7))
		assert.strictEqual(board.hosted.conversation(MAX, BEN)?.id, MAIN)
		// its owner has none of their own yet: this one is Ben's alone
		assert.isUndefined(board.hosted.conversation(MAX, ADA))
		// it waits for Ben's key, and never starts on its owner's vault
		assert.isFalse(board.hosted.unstarted(10).some((one) => one.chat.id === MAIN))
		board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben", keyDigest: "digest_ben" })
		const [started] = board.hosted.unstarted(10).filter((one) => one.chat.id === MAIN)
		assert.strictEqual(started?.vault, "vlt_ben")
	})

	it("says on a teammate's waiting chat why their key wasn't made, and asks again on a retry", () => {
		const board = sharing(false)
		board.hosted.keyFailed(MAX, BEN, "The agent service answered: no room", 6)
		assert.strictEqual(board.hosted.chat(CHAT)?.failure, "The agent service answered: no room")
		assert.deepStrictEqual(wanted(board, 10), [])
		board.hosted.retryChat(CHAT, ben(7))
		assert.strictEqual(board.hosted.chat(CHAT)?.failure, null)
		assert.deepStrictEqual(wanted(board, 10), [{ bot: MAX, person: BEN }])
	})

	it("lists a shared bot for teammates, never for its person, and a teammate's own chats with it", () => {
		const board = sharing()
		assert.deepStrictEqual(
			board.hosted.sharedWith(BEN).map((bot) => [bot.id, bot.owner, bot.shared]),
			[[MAX, ADA, true]],
		)
		assert.deepStrictEqual(board.hosted.sharedWith(ADA), [])
		assert.deepStrictEqual(
			board.hosted.chats(MAX, BEN).map((chat) => chat.id),
			[CHAT],
		)
		// its person lists none of a teammate's chats
		assert.deepStrictEqual(board.hosted.chats(MAX, ADA), [])
	})

	it("tells a teammate a shared bot failed, never why: that is about its person's setup", () => {
		const board = sharing()
		board.hosted.failed(MAX, "The host said: vault vlt_owner is over its limit", 30)
		assert.strictEqual(
			board.hosted.get(MAX)?.failure,
			"The host said: vault vlt_owner is over its limit",
		)
		assert.deepStrictEqual(
			board.hosted.sharedWith(BEN).map((bot) => [bot.id, bot.state, bot.failure]),
			[[MAX, "failed", null]],
		)
	})

	it("starts a teammate's chat on the host with their vault only, never its person's", () => {
		const board = sharing()
		const [started] = board.hosted.unstarted(10)
		assert.strictEqual(started?.chat.id, CHAT)
		assert.strictEqual(started?.vault, "vlt_ben")
	})

	it("refuses to publish or discard a draft that was replaced or removed", () => {
		const board = sharing()
		const first = "Close duplicates."
		const next = "Ask before closing."
		board.hosted.edit(MAX, { instructions: first }, ben(6))
		board.hosted.edit(MAX, { instructions: next }, ben(7))
		for (const action of [{ publish: first }, { discard: first }]) {
			assert.strictEqual(
				refusedAs(() => board.hosted.edit(MAX, action, ada(8))),
				"Changed",
			)
		}
		assert.strictEqual(board.hosted.get(MAX)?.draft, next)
		board.hosted.edit(MAX, { discard: next }, ben(9))
		for (const action of [{ publish: next }, { discard: next }]) {
			assert.strictEqual(
				refusedAs(() => board.hosted.edit(MAX, action, ada(10))),
				"Changed",
			)
		}
		assert.strictEqual(board.hosted.get(MAX)?.instructions, "")
	})

	for (const audience of [{ _tag: "Everyone" }, { _tag: "People", people: [BEN] }] as const) {
		it(`keeps the ${audience._tag} draft aside while the bot is private`, () => {
			const { hosted } = sharing()
			const draft = "Close duplicates."
			hosted.edit(MAX, { sharing: audience }, ada(6))
			hosted.edit(MAX, { instructions: draft }, ben(7))
			hosted.edit(MAX, { sharing: { _tag: "Mine" } }, ada(8))
			assert.isNull(hosted.of(ADA)[0]?.draft)
			const instructions = "List duplicates."
			hosted.edit(MAX, { instructions }, ada(9))
			for (const action of [{ publish: draft }, { discard: draft }]) {
				assert.strictEqual(
					refusedAs(() => hosted.edit(MAX, action, ada(10))),
					"Changed",
				)
			}
			assert.isNull(hosted.get(MAX)?.draft)
			const shared = hosted.edit(MAX, { sharing: audience }, ada(11))
			assert.strictEqual(shared.instructions, instructions)
			assert.strictEqual(shared.draft, draft)
		})
	}

	it("rejects conflicting draft actions without changing the shared bot", () => {
		const board = sharing()
		const draft = "Close duplicates."
		const before = board.hosted.edit(MAX, { instructions: draft }, ben(6))
		for (const edit of [
			{ publish: draft, discard: draft },
			{ publish: draft, instructions: "Keep them." },
			{ discard: draft, instructions: "Keep them." },
		]) {
			assert.strictEqual(
				refusedAs(() => board.hosted.edit(MAX, edit, ada(7))),
				"BadInput",
			)
		}
		assert.deepStrictEqual(board.hosted.get(MAX), before)
	})

	// KIR-475: no managers. Every member may change a shared bot; history and Undo keep it safe
	it("lets a member who isn't its person edit and publish a shared bot, and leaves its sharing, limit and trust its person's", () => {
		const board = sharing()
		const instructions = () => board.hosted.get(MAX)?.instructions
		board.hosted.edit(MAX, { name: "Rex", purpose: "Keeps the board tidy" }, ben(6))
		assert.strictEqual(board.hosted.get(MAX)?.name, "Rex")
		assert.strictEqual(board.hosted.get(MAX)?.purpose, "Keeps the board tidy")
		// an edit of what it should do waits as a draft: teammates never get half of one
		board.hosted.edit(MAX, { instructions: "Close duplicates." }, ben(7))
		assert.strictEqual(instructions(), "")
		assert.strictEqual(board.hosted.get(MAX)?.draft, "Close duplicates.")
		board.hosted.edit(MAX, { publish: "Close duplicates." }, ben(8))
		assert.strictEqual(instructions(), "Close duplicates.")
		assert.isNull(board.hosted.get(MAX)?.draft)
		board.hosted.edit(MAX, { instructions: "Something else." }, ben(9))
		board.hosted.edit(MAX, { discard: "Something else." }, ben(10))
		assert.strictEqual(instructions(), "Close duplicates.")
		assert.isNull(board.hosted.get(MAX)?.draft)
		// what only its person decides stays so
		for (const edit of [
			{ shared: false },
			{ sharing: { _tag: "Everyone" as const } },
			{ offered: true },
			{ limit: 5_000_000 },
		]) {
			assert.strictEqual(
				refusedAs(() => board.hosted.edit(MAX, edit, ben(11))),
				"NotYours",
			)
		}
		// someone who is not a member cannot
		assert.strictEqual(
			refusedAs(() => board.hosted.edit(MAX, { name: "Eve's" }, person(CY, 12))),
			"NotYours",
		)
	})

	it("keeps no key and no chat for a bot that isn't shared, and changing it stays its person's", () => {
		const board = sharing()
		board.hosted.edit(MAX, { shared: false }, ada(7))
		assert.strictEqual(
			refusedAs(() => board.hosted.edit(MAX, { name: "Mine now" }, ben(8))),
			"NotYours",
		)
		assert.strictEqual(
			refusedAs(() =>
				board.hosted.startChat({ id: "chat_0123456789ac", bot: MAX, text: "Hi" }, ben(8)),
			),
			"NotYours",
		)
		assert.strictEqual(
			refusedAs(() => board.hosted.ownChat(CHAT, ben(8))),
			"NotFound",
		)
		assert.deepStrictEqual(board.hosted.chatsOf(BEN), [])
		assert.deepStrictEqual(board.hosted.chats(MAX, BEN), [])
		assert.deepStrictEqual(board.hosted.sharedWith(BEN), [])
	})

	it("lets no one chat with it who isn't a member yet, invited or not", () => {
		const board = sharing()
		board.people.invite(CY, ada(6))
		assert.strictEqual(
			refusedAs(() =>
				board.hosted.startChat({ id: "chat_0123456789ad", bot: MAX, text: "Hi" }, person(CY, 7)),
			),
			"NotYours",
		)
		assert.deepStrictEqual(wanted(board, 10), [])
	})

	it("drops teammates' keys as it is retired, and keeps their chats for them to read, deleted too", () => {
		const board = sharing()
		board.disconnectBot(MAX, ada(10))
		assert.isUndefined(board.hosted.byKey("digest_ben"))
		// only Ben's vault: the bot's own is kept, so its person can bring it back
		assert.deepStrictEqual(board.hosted.vaultsGone(5), ["vlt_ben"])
		const reads = () => {
			assert.strictEqual(board.hosted.readChat(CHAT, ben(11)).id, CHAT)
			assert.deepStrictEqual(
				board.hosted.chats(MAX, BEN).map((each) => each.id),
				[CHAT],
			)
			assert.deepStrictEqual(
				board.hosted.retired(BEN).map((each) => each.id),
				[MAX],
			)
			assert.strictEqual(
				refusedAs(() => board.hosted.readChat(CHAT, ada(11))),
				"NotFound",
				"never anyone else's",
			)
		}
		reads()
		// only its person brings it back or deletes it
		assert.strictEqual(
			refusedAs(() => board.restoreBot(MAX, ben(12))),
			"NotYours",
		)
		assert.strictEqual(
			refusedAs(() => board.deleteBot(MAX, ben(12))),
			"NotYours",
		)
		board.deleteBot(MAX, ada(13))
		reads()
	})

	it("gives a teammate back a new key at their next chat, never the old one", () => {
		const board = sharing()
		board.removePerson(BEN, ada(10), "gone")
		board.people.invite(BEN, ada(11))
		board.people.join(BEN, "Ben", ben(12))
		// back, but no key until they chat again, and the old one opens nothing
		assert.strictEqual(board.hosted.byKey("digest_ben"), undefined)
		assert.isFalse(board.bots.signedIn(BEN, MAX))
		assert.deepStrictEqual(wanted(board, 13), [])
		board.hosted.startChat({ id: "chat_0123456789ae", bot: MAX, text: "Back" }, ben(13))
		assert.deepStrictEqual(wanted(board, 14), [{ bot: MAX, person: BEN }])
		board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben_2", keyDigest: "digest_ben_2" })
		assert.deepStrictEqual(board.hosted.byKey("digest_ben_2"), { bot: MAX, person: BEN })
		assert.strictEqual(board.hosted.byKey("digest_ben"), undefined)
	})

	it("is shared no longer once its person leaves: it answers no teammate, on any key", () => {
		const sql = memory()
		const board = sharing(true, sql)
		// she leaves, with another owner to stay
		board.people.setRole(BEN, "owner", ada(9))
		board.removePerson(ADA, ada(10), "gone")
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ shared: Schema.Int }),
				"SELECT shared FROM hosted_bots WHERE bot = ?",
				MAX,
			),
			[{ shared: 0 }],
		)
		assert.strictEqual(
			refusedAs(() =>
				board.hosted.startChat({ id: "chat_0123456789af", bot: MAX, text: "Hi" }, ben(11)),
			),
			// disconnected with its person: there is no bot to chat with
			"NotFound",
		)
		assert.deepStrictEqual(wanted(board, 12), [])
		assert.deepStrictEqual(board.hosted.chatsOf(BEN), [])
	})

	it("keeps its trust its person's to set: a teammate can't raise it", () => {
		const board = sharing()
		board.bots.set(MAX, "trusted", false, ada(9))
		assert.strictEqual(
			refusedAs(() => board.bots.set(MAX, "trusted", true, ben(10))),
			"NotYours",
		)
		assert.isFalse(board.bots.get(MAX)?.trusted)
	})

	// each drops the key at the board in the same write, and the door refuses it at once; the
	// host's vault is queued for the server to drop
	const deaths: ReadonlyArray<readonly [string, (board: Board) => void]> = [
		["removed by its person", (board) => board.bots.disconnect(MAX, ada(10))],
		["the teammate removed", (board) => board.removePerson(BEN, ada(10), "gone")],
		["the teammate made a viewer", (board) => void board.setRole(BEN, "viewer", ada(10))],
		[
			"its person gone",
			(board) => {
				board.people.setRole(BEN, "owner", ada(9))
				board.removePerson(ADA, ada(10), "gone")
			},
		],
	]
	for (const [what, end] of deaths) {
		it(`drops a teammate's key when the bot is ${what}`, () => {
			const board = sharing()
			end(board)
			assert.strictEqual(board.hosted.byKey("digest_ben"), undefined)
			assert.isFalse(board.bots.signedIn(BEN, MAX))
			assert.deepStrictEqual(board.hosted.vaultsGone(10), ["vlt_ben"])
			board.hosted.vaultDropped("vlt_ben")
			assert.deepStrictEqual(board.hosted.vaultsGone(10), [])
		})
	}

	const takenOff: ReadonlyArray<readonly [string, (board: Board) => void]> = [
		["unshared", (board) => board.hosted.edit(MAX, { shared: false }, ada(10))],
		[
			"shared with others instead",
			(board) => {
				addCy(board)
				only(board, [CY], 10)
			},
		],
		[
			"taken from them on a list",
			(board) => {
				addCy(board)
				only(board, [BEN, CY], 9)
				only(board, [CY], 10)
			},
		],
	]
	for (const [what, off] of takenOff) {
		it(`ends a teammate's key when the bot is ${what}, and gives a new one in the same vault when they are back`, () => {
			const board = sharing()
			board.hosted.attach(CHAT, "run_ben", 6)
			assert.strictEqual(board.hosted.chatKey(CHAT), "Ready")
			off(board)
			assert.isUndefined(board.hosted.byKey("digest_ben"))
			assert.isFalse(board.bots.signedIn(BEN, MAX))
			assert.isNull(board.hosted.vaultFor(MAX, BEN))
			assert.deepStrictEqual(wanted(board, 10), [])
			assert.deepStrictEqual(board.hosted.vaultsGone(10), [])
			// one that was still being made as they were taken off opens nothing, then or after
			board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben", keyDigest: "digest_late" })
			assert.isUndefined(board.hosted.byKey("digest_late"))
			board.hosted.edit(MAX, { shared: true }, ada(12))
			assert.isUndefined(board.hosted.byKey("digest_late"))
			assert.strictEqual(board.hosted.chatKey(CHAT), "Making")
			assert.deepStrictEqual(
				board.hosted.keysWanted(10).map(({ person, vault }) => ({ person, vault })),
				[{ person: BEN, vault: "vlt_ben" }],
			)
			board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben", keyDigest: "digest_ben_2" })
			assert.deepStrictEqual(board.hosted.byKey("digest_ben_2"), { bot: MAX, person: BEN })
			assert.isUndefined(board.hosted.byKey("digest_ben"))
			assert.strictEqual(board.hosted.chatKey(CHAT), "Ready")
			// and it still goes with its vault once the bot is retired
			board.hosted.edit(MAX, { shared: false }, ada(12))
			board.disconnectBot(MAX, ada(13))
			assert.deepStrictEqual(board.hosted.vaultsGone(10), ["vlt_ben"])
		})
	}

	it("says a chat's key is gone for good once its vault was dropped, whatever key came after", () => {
		const board = sharing()
		board.hosted.attach(CHAT, "run_ben", 6)
		board.disconnectBot(MAX, ada(10))
		board.restoreBot(MAX, ada(11))
		assert.strictEqual(board.hosted.chatKey(CHAT), "Gone")
		const later = "chat_0123456789ae"
		board.hosted.startChat({ id: later, bot: MAX, text: "Again" }, ben(12))
		board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben_2", keyDigest: "digest_ben_2" })
		board.hosted.attach(later, "run_later", 13)
		assert.strictEqual(board.hosted.chatKey(CHAT), "Gone")
		assert.strictEqual(board.hosted.chatKey(later), "Ready")
	})
})

describe("a bot shared with chosen people", () => {
	const toCy = (board: Board, at: number) =>
		board.hosted.startChat({ id: "chat_0123456789b0", bot: MAX, text: "Hi" }, person(CY, at))

	it("is theirs as everyone's was, and nobody else's: whoever stays keeps their key", () => {
		const board = sharing()
		addCy(board)
		only(board, [BEN], 7)
		assert.deepStrictEqual(board.hosted.byKey("digest_ben"), { bot: MAX, person: BEN })
		assert.strictEqual(board.hosted.ownChat(CHAT, ben(8)).id, CHAT)
		// its instructions wait as a draft, as they do on a bot everyone has
		board.hosted.edit(MAX, { instructions: "Close duplicates." }, ben(9))
		assert.strictEqual(board.hosted.get(MAX)?.draft, "Close duplicates.")
		assert.deepStrictEqual(board.hosted.sharedWith(CY), [])
		assert.isFalse(board.hosted.reaches(MAX, CY))
		assert.strictEqual(
			refusedAs(() => toCy(board, 10)),
			"NotYours",
		)
		// everyone's again, and Ben's key stands through that too
		board.hosted.edit(MAX, { sharing: { _tag: "Everyone" } }, ada(11))
		assert.deepStrictEqual(board.hosted.byKey("digest_ben"), { bot: MAX, person: BEN })
		assert.strictEqual(toCy(board, 12).bot, MAX)
		// a page from before the list says it with one switch
		board.hosted.edit(MAX, { shared: false }, ada(13))
		assert.isUndefined(board.hosted.byKey("digest_ben"))
		assert.isFalse(board.hosted.reaches(MAX, BEN))
	})

	it("is gone at once for someone taken off, and comes back with their chats when they are put back", () => {
		const board = sharing()
		addCy(board)
		only(board, [BEN, CY], 7)
		const link = { type: "chatapp", sender: "U0", path: "/p", application: "A0", team: "T0" }
		board.chatChannels.made({ ...link, id: "inc_ben", bot: MAX, person: BEN }, 8)
		board.chatChannels.made({ ...link, id: "inc_ada", bot: MAX, person: ADA }, 8)
		assert.deepStrictEqual(board.chatChannels.over(9), [])
		only(board, [CY], 10)
		assert.isUndefined(board.hosted.byKey("digest_ben"))
		assert.deepStrictEqual(board.hosted.sharedWith(BEN), [])
		assert.deepStrictEqual(board.hosted.chatsOf(BEN), [])
		for (const work of [
			() => board.hosted.ownChat(CHAT, ben(11)),
			() => board.hosted.readChat(CHAT, ben(11)),
		]) {
			assert.strictEqual(refusedAs(work), "NotFound")
		}
		// what they say in their team's chat app reaches it no more: the server takes the link away
		assert.deepStrictEqual(board.chatChannels.over(9), ["inc_ben"])
		only(board, [BEN, CY], 12)
		assert.deepStrictEqual(
			board.hosted.chatsOf(BEN).map((each) => each.id),
			[CHAT],
		)
	})

	it("keeps someone taken off out of their old chats once it is retired, and once it is deleted", () => {
		const board = sharing()
		addCy(board)
		only(board, [BEN, CY], 7)
		const CYS = toCy(board, 8).id
		only(board, [CY], 9)
		const reads = (who: string, chat: string) => {
			const canRead =
				refusedAs(() => board.hosted.readChat(chat, person(who, 20))) === "not refused"
			assert.strictEqual(board.hosted.chats(MAX, who).length, canRead ? 1 : 0)
			assert.strictEqual(board.hosted.retired(who).length, canRead ? 1 : 0)
			return canRead
		}
		const both = () => [reads(BEN, CHAT), reads(CY, CYS)]
		board.disconnectBot(MAX, ada(10))
		assert.deepStrictEqual(both(), [false, true])
		// brought back and put on the list again, they have them as before
		board.restoreBot(MAX, ada(11))
		only(board, [BEN, CY], 12)
		board.disconnectBot(MAX, ada(13))
		assert.deepStrictEqual(both(), [true, true])
		board.restoreBot(MAX, ada(14))
		only(board, [CY], 15)
		board.disconnectBot(MAX, ada(16))
		board.deleteBot(MAX, ada(17))
		assert.deepStrictEqual(both(), [false, true])
	})

	it("leaves the chats of those who had it to read when its person leaves, and of nobody else", () => {
		const board = sharing()
		addCy(board)
		only(board, [BEN, CY], 7)
		const CYS = toCy(board, 8).id
		only(board, [CY], 9)
		board.people.setRole(CY, "owner", ada(10))
		board.removePerson(ADA, person(CY, 11), "gone")
		assert.strictEqual(board.hosted.readChat(CYS, person(CY, 12)).id, CYS)
		assert.strictEqual(
			refusedAs(() => board.hosted.readChat(CHAT, ben(12))),
			"NotFound",
		)
	})

	it("does nothing more for someone taken off: what waited is not sent, what runs is stopped, and a yes runs nothing", () => {
		const board = sharing()
		addCy(board)
		only(board, [BEN, CY], 7)
		board.hosted.attach(CHAT, "run_ben", 8)
		board.codeWaiting.add({ id: "w1", session: CHAT, text: "And then?" }, ben(9))
		const door = makeDoor(board)
		const call: DoorCall = {
			actor: board.bots.admit(BEN, MAX, "mcp", 10),
			link: (path) => path,
			newId: (type) => `${type}_ben`,
		}
		const propose = { path: "ben.md", text: "Ben's" }
		assert.strictEqual(
			refusedAs(() => door.act({ command: "Propose", input: propose, key: "ask" }, call)),
			"NeedsApproval",
		)
		const [asked] = board.approvals.list(10, 10)
		assert.strictEqual(board.codeWaiting.next(CHAT)?.id, "w1")
		assert.deepStrictEqual(
			board.hosted.atWork(100).map(({ run, over }) => ({ run, over })),
			[{ run: "run_ben", over: false }],
		)
		only(board, [CY], 11)
		assert.isUndefined(board.codeWaiting.next(CHAT))
		assert.deepStrictEqual(
			board.hosted.atWork(100).map(({ run, over }) => ({ run, over })),
			[{ run: "run_ben", over: true }],
		)
		assert.strictEqual(door.answer(asked?.id ?? "", true, ben(12)).state, "withdrawn")
		assert.deepStrictEqual(board.noteProposals.of(MAX, ada(13)), [])
	})

	it("tells its person who has it, and nobody else", () => {
		const sql = memory()
		const board = sharing(true, sql)
		addCy(board)
		assert.deepStrictEqual(only(board, [CY, BEN, BEN], 7).people, [BEN, CY])
		assert.deepStrictEqual(board.hosted.of(ADA)[0]?.people, [BEN, CY])
		assert.deepStrictEqual(
			board.hosted.sharedWith(BEN).map(({ shared, people }) => ({ shared, people })),
			[{ shared: true, people: [] }],
		)
		assert.deepStrictEqual(board.hosted.edit(MAX, { name: "Rex" }, ben(8)).people, [])
		// nor does the copy of the workspace either of them may take
		assert.deepStrictEqual(backup(sql, BEN).tables["hosted_bot_people"] ?? [], [])
		assert.strictEqual(backup(sql, ADA).tables["hosted_bot_people"]?.length, 2)
	})

	it("is only for members, and never an empty list", () => {
		const board = sharing()
		for (const people of [[], [CY], [ADA]]) {
			assert.strictEqual(
				refusedAs(() => only(board, people, 7)),
				"BadInput",
			)
		}
		// nothing of a refused list was kept
		assert.isTrue(board.hosted.reaches(MAX, BEN))
	})

	it("takes someone who leaves off the list, so coming back gives them nothing", () => {
		const board = sharing()
		addCy(board)
		only(board, [BEN, CY], 7)
		board.removePerson(BEN, ada(8), "gone")
		assert.deepStrictEqual(board.hosted.of(ADA)[0]?.people, [CY])
		board.people.invite(BEN, ada(9))
		board.people.join(BEN, "Ben", ben(10))
		assert.isFalse(board.hosted.reaches(MAX, BEN))
	})

	it("is on nobody's list once it is deleted for good", () => {
		const sql = memory()
		const board = sharing(true, sql)
		only(board, [BEN], 7)
		board.disconnectBot(MAX, ada(8))
		board.deleteBot(MAX, ada(9))
		assert.deepStrictEqual(sql.all("SELECT * FROM hosted_bot_people"), [])
	})
})

/** What one door command is sent with in Ben's chat, and what comes of it. */
type Row = {
	readonly input: (made: Made) => object
	/** answered, held for a yes (NeedsApproval), or refused as said */
	readonly expect: "answered" | RefusalTag
}
type Made = {
	readonly doc: string
	readonly docBase: string
	readonly design: string
	readonly layers: readonly [string, string]
	readonly whiteboard: string
	readonly table: string
	readonly row: string
	readonly suggestion: string
	readonly message: string
	readonly forAda: number
}

const ROWS = {
	IssueFile: { input: () => ({ title: "Ben's issue" }), expect: "answered" },
	IssueRename: { input: () => ({ issue: "KIR-1", title: "Renamed" }), expect: "answered" },
	IssueSetEstimate: { input: () => ({ issue: "KIR-1", estimate: 3 }), expect: "answered" },
	IssueMove: { input: () => ({ issue: "KIR-1" }), expect: "answered" },
	IssueSetCycle: { input: () => ({ issue: "KIR-1", cycle: null }), expect: "answered" },
	CycleCreate: {
		input: () => ({ name: "Cycle 1", start: "2027-01-04", end: "2027-01-17" }),
		expect: "answered",
	},
	CycleEdit: { input: () => ({ cycle: "Cycle 1", end: "2027-01-18" }), expect: "answered" },
	IssueSetMilestone: { input: () => ({ issue: "KIR-1", milestone: null }), expect: "answered" },
	IssueTemplateSave: { input: () => ({ name: "From Ben's chat" }), expect: "answered" },
	IssueTemplateRemove: { input: () => ({ template: "Nothing" }), expect: "NotFound" },
	MilestoneCreate: {
		input: () => ({ project: "Launch", name: "From Ben's chat" }),
		expect: "answered",
	},
	MilestoneEdit: {
		input: () => ({ project: "Launch", milestone: "Beta", target: "2027-03-31" }),
		expect: "answered",
	},
	MilestoneRemove: { input: () => ({ project: "Launch", milestone: "Beta" }), expect: "answered" },
	IssueDescribe: { input: () => ({ issue: "KIR-1", description: "More" }), expect: "answered" },
	IssueSetStatus: { input: () => ({ issue: "KIR-1", status: "in_progress" }), expect: "answered" },
	IssueSetPriority: { input: () => ({ issue: "KIR-1", priority: "high" }), expect: "answered" },
	IssueSetDue: { input: () => ({ issue: "KIR-1", due: "2027-01-29" }), expect: "answered" },
	IssueAssign: { input: () => ({ issue: "KIR-1", assignee: BEN }), expect: "answered" },
	IssueDelegate: { input: () => ({ issue: "KIR-1", agent: MAX }), expect: "answered" },
	IssueSetLabels: { input: () => ({ issue: "KIR-1", labels: [] }), expect: "answered" },
	LabelCreate: { input: () => ({ name: "From Ben's chat" }), expect: "answered" },
	LabelRename: {
		input: () => ({ label: "From Ben's chat", name: "Ben's" }),
		expect: "answered",
	},
	LabelArchive: { input: () => ({ label: "Ben's" }), expect: "answered" },
	LabelRestore: { input: () => ({ label: "Ben's" }), expect: "answered" },
	IssueArchive: { input: () => ({ issue: "KIR-2" }), expect: "answered" },
	IssueRestore: { input: () => ({ issue: "KIR-2" }), expect: "answered" },
	MessagePost: { input: () => ({ issue: "KIR-1", body: "From Ben's chat" }), expect: "answered" },
	// what it wrote, posted or suggested for its person is theirs: a teammate's turn changes none of it
	MessageEdit: { input: (made) => ({ message: made.message, body: "Edited" }), expect: "NotYours" },
	// the message is an issue's, and only a channel keeps pins
	MessagePin: { input: (made) => ({ message: made.message, pinned: true }), expect: "NotFound" },
	IssueSetParent: { input: () => ({ issue: "KIR-2", parent: "KIR-1" }), expect: "answered" },
	IssueLink: {
		input: () => ({ issue: "KIR-1", kind: "relates", to: "KIR-2" }),
		expect: "answered",
	},
	IssueUnlink: {
		input: () => ({ issue: "KIR-1", kind: "relates", to: "KIR-2" }),
		expect: "answered",
	},
	IssueMarkDuplicate: { input: () => ({ issue: "KIR-2", of: "KIR-1" }), expect: "answered" },
	IssueUnmarkDuplicate: { input: () => ({ issue: "KIR-2" }), expect: "answered" },
	IssueSetProject: { input: () => ({ issue: "KIR-1", project: "Launch" }), expect: "answered" },
	ProjectCreate: { input: () => ({ name: "Ben's project" }), expect: "answered" },
	ProjectRename: {
		input: () => ({ project: "Ben's project", name: "Renamed" }),
		expect: "answered",
	},
	ProjectDescribe: {
		input: () => ({ project: "Launch", description: "More" }),
		expect: "answered",
	},
	ProjectSetStatus: { input: () => ({ project: "Launch", status: "started" }), expect: "answered" },
	ProjectSetPriority: {
		input: () => ({ project: "Launch", priority: "high" }),
		expect: "answered",
	},
	ProjectSetLead: { input: () => ({ project: "Launch", lead: BEN }), expect: "answered" },
	ProjectSetStart: {
		input: () => ({ project: "Launch", start: "2027-01-04" }),
		expect: "answered",
	},
	ProjectSetTarget: {
		input: () => ({ project: "Launch", target: "2027-02-01" }),
		expect: "answered",
	},
	ProjectArchive: { input: () => ({ project: "Renamed" }), expect: "answered" },
	ProjectRestore: { input: () => ({ project: "Renamed" }), expect: "answered" },
	// what it changed for its person is theirs to undo, not a teammate's turn's
	Undo: { input: (made) => ({ change: made.forAda }), expect: "NotYours" },
	LinkAttach: {
		input: () => ({ issue: "KIR-1", address: "https://example.com/spec" }),
		expect: "answered",
	},
	LinkDetach: {
		input: () => ({ issue: "KIR-1", address: "https://example.com/spec" }),
		expect: "answered",
	},
	// the server reads the bytes before the board runs it: with none read it is refused, as it is here
	AttachFile: {
		input: () => ({ issue: "KIR-1", address: "https://example.com/a.png" }),
		expect: "BadInput",
	},
	DocCreate: { input: () => ({ title: "Ben's notes", markdown: "Hi" }), expect: "answered" },
	DocWrite: {
		input: (made) => ({ doc: made.doc, base: made.docBase, markdown: "Rewritten" }),
		expect: "answered",
	},
	DocEditBlocks: {
		input: (made) => ({ doc: made.doc, edits: [{ insert: "More", after: null }] }),
		expect: "answered",
	},
	DocSuggest: {
		input: (made) => ({
			doc: made.doc,
			summary: "A line",
			edits: [{ insert: "Suggested", after: null }],
		}),
		expect: "answered",
	},
	SuggestionReject: {
		input: (made) => ({ suggestion: made.suggestion, hunk: 1 }),
		expect: "NotYours",
	},
	SuggestionWithdraw: { input: (made) => ({ suggestion: made.suggestion }), expect: "NotYours" },
	DocRename: { input: (made) => ({ doc: made.doc, title: "Renamed notes" }), expect: "answered" },
	DocMove: { input: (made) => ({ doc: made.doc, top: true }), expect: "answered" },
	DocSetProject: { input: (made) => ({ doc: made.doc, project: "Launch" }), expect: "answered" },
	DocArchive: { input: (made) => ({ doc: made.doc }), expect: "answered" },
	DocRestore: { input: (made) => ({ doc: made.doc }), expect: "answered" },
	TableCreate: { input: () => ({ title: "Ben's table" }), expect: "answered" },
	TableAddColumn: {
		input: (made) => ({ table: made.table, name: "Size", kind: "number" }),
		expect: "answered",
	},
	RowAdd: {
		input: (made) => ({ table: made.table, rows: [{ Name: "Ben's", Size: 2 }] }),
		expect: "answered",
	},
	RowSet: { input: (made) => ({ row: made.row, set: { Name: "Theirs" } }), expect: "answered" },
	TableChangeColumn: {
		input: (made) => ({ table: made.table, column: "Size", name: "Seats" }),
		expect: "answered",
	},
	// its cells hold something, so it waits for a yes
	TableRemoveColumn: {
		input: (made) => ({ table: made.table, column: "Seats" }),
		expect: "NeedsApproval",
	},
	TableRestoreColumn: {
		input: (made) => ({ table: made.table, column: "Seats" }),
		expect: "NotFound",
	},
	TableAddView: {
		input: (made) => ({ table: made.table, name: "Ben's view" }),
		expect: "answered",
	},
	TableSetView: {
		input: (made) => ({ table: made.table, view: "Ben's view", layout: "board" }),
		expect: "answered",
	},
	TableRemoveView: {
		input: (made) => ({ table: made.table, view: "Ben's view" }),
		expect: "answered",
	},
	TableArchive: { input: (made) => ({ table: made.table }), expect: "answered" },
	TableRestore: { input: (made) => ({ table: made.table }), expect: "answered" },
	RowArchive: { input: (made) => ({ row: made.row }), expect: "answered" },
	RowRestore: { input: (made) => ({ row: made.row }), expect: "answered" },
	DesignCreate: { input: () => ({ title: "Ben's screen" }), expect: "answered" },
	DesignDraw: {
		input: (made) => ({
			design: made.design,
			html: '<div style="width: 390px; height: 200px"></div>',
		}),
		expect: "answered",
	},
	// allowed as drawing is; no page is laid out here, and the board says so
	DesignCapture: {
		input: (made) => ({ design: made.design, address: "https://example.com/" }),
		expect: "NotAllowedHere",
	},
	DesignChange: {
		input: (made) => ({ design: made.design, layer: made.layers[0], name: "Named" }),
		expect: "answered",
	},
	DesignMove: {
		input: (made) => ({ design: made.design, layer: made.layers[1], into: made.layers[0] }),
		expect: "answered",
	},
	DesignAddPage: { input: (made) => ({ design: made.design, name: "Second" }), expect: "answered" },
	DesignRenamePage: {
		input: (made) => ({ design: made.design, page: "Second", name: "Two" }),
		expect: "answered",
	},
	DesignSetPageBackground: {
		input: (made) => ({ design: made.design, page: "Two", color: "#112233" }),
		expect: "answered",
	},
	DesignMovePage: { input: (made) => ({ design: made.design, page: "Two" }), expect: "answered" },
	DesignDuplicate: {
		input: (made) => ({ design: made.design, layer: made.layers[0] }),
		expect: "answered",
	},
	DesignRemovePage: { input: (made) => ({ design: made.design, page: "Two" }), expect: "answered" },
	// the server reads a font's file before the door is asked: here there is none to take off
	DesignSetFont: {
		input: (made) => ({ design: made.design, family: "Brand" }),
		expect: "NotFound",
	},
	DesignSetToken: {
		input: (made) => ({ design: made.design, token: "brand", value: "#336699" }),
		expect: "answered",
	},
	DesignSetMotion: {
		input: (made) => ({
			design: made.design,
			motion: "fade-in",
			steps: [{ at: 0, styles: { opacity: "0" } }],
		}),
		expect: "answered",
	},
	DesignSetTextStyle: {
		input: (made) => ({
			design: made.design,
			style: "body",
			fontFamily: "Inter",
			fontSize: "16px",
			fontWeight: "400",
			lineHeight: "24px",
			letterSpacing: "0px",
		}),
		expect: "answered",
	},
	DesignRemove: {
		input: (made) => ({ design: made.design, layer: made.layers[1] }),
		expect: "answered",
	},
	DesignPushToComponent: {
		input: (made) => ({ design: made.design, layer: made.layers[0] }),
		expect: "BadInput",
	},
	DesignDetach: {
		input: (made) => ({ design: made.design, layer: made.layers[0] }),
		expect: "BadInput",
	},
	DesignResetSlots: {
		input: (made) => ({ design: made.design, layer: made.layers[0] }),
		expect: "BadInput",
	},
	DesignResetInstance: {
		input: (made) => ({ design: made.design, layer: made.layers[0] }),
		expect: "BadInput",
	},
	DesignCombineVariants: {
		input: (made) => ({
			design: made.design,
			frames: [made.layers[0], made.layers[1] ?? made.layers[0]],
		}),
		expect: "BadInput",
	},
	DesignNameVersion: {
		input: (made) => ({ design: made.design, label: "Before the header" }),
		expect: "answered",
	},
	DesignShare: { input: (made) => ({ design: made.design }), expect: "NeedsApproval" },
	DesignUnshare: { input: (made) => ({ design: made.design }), expect: "answered" },
	DesignDone: { input: (made) => ({ design: made.design }), expect: "answered" },
	WhiteboardCreate: { input: () => ({ title: "Ben's board" }), expect: "answered" },
	DesignCopyFile: { input: (made) => ({ design: made.design }), expect: "answered" },
	WhiteboardCopyFile: { input: (made) => ({ whiteboard: made.whiteboard }), expect: "answered" },
	WhiteboardDraw: {
		input: (made) => ({
			whiteboard: made.whiteboard,
			shapes: [{ id: "box", kind: "rect", x: 0, y: 0, w: 100, h: 60 }],
		}),
		expect: "answered",
	},
	WhiteboardPlace: {
		input: (made) => ({ whiteboard: made.whiteboard, item: "none", x: 0, y: 0 }),
		expect: "NotFound",
	},
	WhiteboardEdit: {
		input: (made) => ({ whiteboard: made.whiteboard, shape: "box", set: { x: 20 } }),
		expect: "answered",
	},
	WhiteboardMove: {
		input: (made) => ({ whiteboard: made.whiteboard, shapes: ["box"] }),
		expect: "answered",
	},
	WhiteboardRemove: {
		input: (made) => ({ whiteboard: made.whiteboard, shapes: ["box"] }),
		expect: "answered",
	},
	// held for the teammate's own yes: on the host, never its person's machine
	CodeStart: {
		input: () => ({ prompt: "Fix the crash", issue: "KIR-1" }),
		expect: "NeedsApproval",
	},
	CodeSay: { input: () => ({ code: "nothing", text: "Hi" }), expect: "NotFound" },
	CodeRun: { input: () => ({ code: "nothing", do: "start" }), expect: "NotFound" },
	CodeStop: { input: () => ({ code: "nothing" }), expect: "NotFound" },
	TaskAdd: {
		input: () => ({ prompt: "Morning list", cron: "0 9 * * *", timezone: "UTC" }),
		expect: "NotYours",
	},
	// what a shared bot suggests is for its own person, never a teammate
	TaskSuggest: {
		input: () => ({ what: "Morning list", cron: "0 9 * * *", timezone: "UTC", why: "It helps" }),
		expect: "NotYours",
	},
	WorkOffer: { input: () => ({ issue: "KIR-1", plan: "Fix it" }), expect: "NotYours" },
	TaskChange: { input: () => ({ task: "task_1", paused: true }), expect: "NotYours" },
	TaskRemove: { input: () => ({ task: "task_1" }), expect: "NotYours" },
	// a shared bot keeps and reads no notes for a teammate: they are its person's
	Handoff: { input: () => ({ bot: "Another", what: "Look into the crash" }), expect: "NotYours" },
	HelpersStart: {
		input: () => ({ helpers: [{ what: "Read the logs" }, { what: "Read the code" }] }),
		expect: "NotYours",
	},
	// for an app outside kira: no bot that lives here, whoever's conversation it is in
	BotAsk: { input: () => ({ bot: "Another", message: "Hi" }), expect: "NotAllowedHere" },
	BotSay: { input: () => ({ chat: "chat_1", message: "Hi" }), expect: "NotAllowedHere" },
	// a teammate's chat may have pictures made: here no key pays for them
	PictureMake: {
		input: () => ({ name: "Harbour", prompt: "A harbour" }),
		expect: "NotAllowedHere",
	},
	// a bot works in no folder of its person's computer for a teammate, nor of the teammate's
	MachineRead: { input: () => ({ folder: "App" }), expect: "NotAllowedHere" },
	MachineWrite: {
		input: () => ({ folder: "App", path: "a.md", text: "a" }),
		expect: "NotAllowedHere",
	},
	MachineRun: { input: () => ({ folder: "App", command: "ls" }), expect: "NotAllowedHere" },
	// a teammate's chat may propose a note, which waits for the teammate's own yes
	Propose: { input: () => ({ path: "ben.md", text: "Ben's" }), expect: "NeedsApproval" },
	Remember: { input: () => ({ path: "ben.md", text: "Ben's" }), expect: "NotYours" },
	Forget: { input: () => ({ path: "ben.md" }), expect: "NotYours" },
	ProposeShared: { input: () => ({ path: "rules.md", text: "Be brief" }), expect: "answered" },
	SkillPropose: {
		input: () => ({ name: "weekly", when: "On Fridays", text: "Read what closed." }),
		expect: "NotYours",
	},
	Recall: { input: () => ({ path: "ben.md" }), expect: "NotYours" },
	// no error group is Ben's: it is not there to link
	WatchAdd: { input: () => ({ phrase: "outage", prompt: "Look into it" }), expect: "NotYours" },
	WatchRemove: { input: () => ({ watch: "watch_1" }), expect: "NotYours" },
	InstructionsSet: { input: () => ({ text: "Be terse." }), expect: "NotYours" },
	SelfSet: { input: () => ({ name: "Scout" }), expect: "NotYours" },
	BotMake: { input: () => ({ name: "Scout", instructions: "Scout" }), expect: "NotYours" },
	BotChange: { input: () => ({ bot: "Another", name: "Scout" }), expect: "NotYours" },
	BotRetire: { input: () => ({ bot: "Another" }), expect: "NotYours" },
	ConnectionOffer: {
		input: () => ({ server: "https://tools.example.com/mcp", why: "To read it" }),
		expect: "NotYours",
	},
	SecretAsk: {
		input: () => ({
			name: "KEY_A",
			site: "https://api.example.com",
			header: "Authorization",
			why: "To read it",
		}),
		expect: "NotYours",
	},
	AutomationCreate: { input: () => ({ title: "Ben's automation" }), expect: "NotYours" },
	AutomationSaveDraft: {
		input: () => ({ automation: "auto_1", was: 0, definition: {} }),
		expect: "NotYours",
	},
	AutomationTurnOff: { input: () => ({ automation: "auto_1" }), expect: "NotYours" },
	AutomationArchive: { input: () => ({ automation: "auto_1" }), expect: "NotYours" },
	AutomationRun: { input: () => ({ automation: "auto_1" }), expect: "NotYours" },
	// more than 20 of its changes for the teammate: held for the teammate's own yes
	UndoSession: { input: () => ({}), expect: "NeedsApproval" },
} satisfies Record<Command, Row>

/** Ada's records, made by Max for her before Ben's chat: what a teammate's turn must not act as. */
const world = () => {
	const board = sharing()
	const door = makeDoor(board, true)
	let ids = 0
	const callFor = (who: string, at: number): DoorCall => ({
		actor: { by: MAX, kind: "agent", for: who, door: "mcp", at },
		link: (path) => `https://kira.example${path}`,
		newId: (type) => `${type}_${who === ADA ? "a" : "b"}${(ids += 1)}`,
	})
	const forAda = callFor(ADA, DAY)
	const act = (command: Command, input: unknown, call: DoorCall) =>
		door.act({ command, input, key: `k${(ids += 1)}` }, call)
	act("IssueFile", { title: "Crash" }, forAda)
	act("IssueFile", { title: "Second" }, forAda)
	act("ProjectCreate", { name: "Launch" }, forAda)
	act("MilestoneCreate", { project: "Launch", name: "Beta" }, forAda)
	const doc = act("DocCreate", { title: "Notes", markdown: "Hello" }, forAda).doc?.id ?? ""
	const design = act("DesignCreate", { title: "Screen" }, forAda).doc?.id ?? ""
	act(
		"DesignDraw",
		{
			design,
			html: '<div style="width: 390px; display: flex"></div><div style="width: 200px; display: flex"></div>',
		},
		forAda,
	)
	const table = act("TableCreate", { title: "Deals" }, forAda).table?.id ?? ""
	const row = act("RowAdd", { table, rows: [{ Name: "First" }] }, forAda).rows?.[0] ?? ""
	const whiteboard = act("WhiteboardCreate", { title: "Board" }, forAda).doc?.id ?? ""
	act("MessagePost", { issue: "KIR-1", body: "Ada's note" }, forAda)
	act(
		"DocSuggest",
		{
			doc,
			summary: "Ada's",
			edits: [
				{ insert: "Hers", after: null },
				{ insert: "Also hers", after: null },
			],
		},
		forAda,
	)
	const line = board.standingCalledBy(MAX, 0, DAY + 1).find((one) => one.for === ADA)
	return { board, door, act, callFor, doc, design, table, row, whiteboard, forAda: line?.seq ?? 0 }
}

const isCommand = (name: string): name is Command => name in ROWS

describe("a shared bot at the door, in a teammate's chat", () => {
	it("acts for the teammate with every command, or is refused, and never reads or writes as its person", () => {
		const made = world()
		const { board } = made
		const first = board.issues.list({}, { take: 10 }).entries.find((one) => one.number === 1)
		const message = board.messages.thread("issue", first?.id ?? "").at(-1)?.id
		const [one, two] = board.designs.edit(made.design, 0, [], ada(DAY + 500)).layers
		const ids: Made = {
			doc: made.doc,
			docBase: board.docs.get(made.doc)?.body ?? "",
			design: made.design,
			layers: [one?.id ?? "", two?.id ?? ""],
			table: made.table,
			row: made.row,
			whiteboard: made.whiteboard,
			suggestion: board.suggestions.forDoc(made.doc)[0]?.id ?? "",
			message: message ?? "",
			forAda: made.forAda,
		}
		const start = DAY + 1000
		const trustedBefore = board.bots.get(MAX)?.trusted
		const lastBefore = board.changesSince(0, 10_000, ADA).at(-1)?.seq ?? 0
		const approvalsBefore = new Set(board.approvals.list(0, 100).map((one) => one.id))
		const outcomes: Record<string, string> = {}
		for (const command of Object.keys(ROWS).filter(isCommand)) {
			const row: Row = ROWS[command]
			const result = answering(() => made.act(command, row.input(ids), made.callFor(BEN, start)))
			outcomes[command] = Result.isFailure(result) ? result.failure.refused : "answered"
		}
		assert.deepStrictEqual(
			outcomes,
			Object.fromEntries(Object.entries(ROWS).map(([command, row]) => [command, row.expect])),
		)
		// every refusal of a person's-only command says whose bot it is
		for (const command of PERSONS_ONLY) {
			assert.strictEqual(ROWS[command].expect, "NotYours", command)
		}
		// what the teammate's turn wrote is for the teammate, and nothing for its person
		const written = board.changesSince(lastBefore, 10_000, ADA)
		assert.isAbove(written.length, 0)
		assert.deepStrictEqual(
			[...new Set(written.filter((line) => line.by === MAX).map((line) => line.for))],
			[BEN],
		)
		// what waits for a yes waits for the teammate's
		const asked = board.approvals.list(0, 100).filter((one) => !approvalsBefore.has(one.id))
		assert.isAbove(asked.length, 0)
		assert.deepStrictEqual([...new Set(asked.map((one) => one.for))], [BEN])
		// no command of a teammate's turn changes the bot's trust, which its person set
		assert.strictEqual(board.bots.get(MAX)?.trusted, trustedBefore)
		// and Ada's records the bot made for her still stand: undoing the teammate's session took none
		assert.isTrue(board.standingCalledBy(MAX, 0, start).some((line) => line.for === ADA))
	})

	it("gives the teammate none of its person's memory, and keeps nothing there for them", () => {
		const made = world()
		const forBen = made.callFor(BEN, DAY + 2000)
		assert.strictEqual(made.door.whoami(made.callFor(ADA, DAY + 2000)).memory !== null, true)
		assert.strictEqual(made.door.whoami(forBen).memory, null)
		const own = made.board.docs.memory(MAX)
		assert.strictEqual(
			refusedAs(() =>
				made.act(
					"DocWrite",
					{ doc: own?.id ?? "", base: own?.body ?? "", markdown: "Ben's" },
					forBen,
				),
			),
			"NotYours",
		)
	})
})

describe("a shared bot, on what it made in a teammate's chat", () => {
	it("changes what it made for the teammate as its own, and starts code only on their machines", () => {
		const made = world()
		const forBen = made.callFor(BEN, DAY + 3000)
		made.board.machines.connect({ id: `machine_${"b".repeat(32)}`, name: "Studio" }, ada(DAY))
		made.board.machines.saidAcp(`machine_${"b".repeat(32)}`, true)
		const doc = made.act("DocCreate", { title: "Ben's", markdown: "Hi" }, forBen).doc?.id ?? ""
		const body = made.board.docs.get(doc)?.body ?? ""
		assert.strictEqual(
			made.act("DocWrite", { doc, base: body, markdown: "Ben's own" }, forBen).doc?.id,
			doc,
		)
		made.act("MessagePost", { issue: "KIR-1", body: "Ben's note" }, forBen)
		const first = made.board.issues.list({}, { take: 10 }).entries.find((one) => one.number === 1)
		const own = made.board.messages.thread("issue", first?.id ?? "").at(-1)
		assert.strictEqual(own?.author, BEN)
		made.act("MessageEdit", { message: own?.id ?? "", body: "Ben's, edited" }, forBen)
		// its person's machine is never the teammate's
		assert.strictEqual(
			refusedAs(() =>
				made.act(
					"CodeStart",
					{ prompt: "Fix it", machine: "Studio", harness: "acp", agent: "codex" },
					forBen,
				),
			),
			"NotFound",
		)
	})
})
