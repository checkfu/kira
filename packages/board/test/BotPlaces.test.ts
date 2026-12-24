import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Where a person keeps their conversations in the Bots sidebar, and one marked unread to come back to.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const NOVA = `agent_${"b".repeat(32)}`
const CHAT = "chat_0123456789ab"
const ada = (at = 5) => person(ADA, at)

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BEN, ada(1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[NOVA, "Nova"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, ada(2), null)
		board.hosted.made(id, { agent: `host_${name}`, vault: "vlt", keyDigest: name }, 3)
	}
	return board
}

const refused = (work: () => void): string | undefined => {
	try {
		work()
		return undefined
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("where a person keeps their conversations", () => {
	it("is one place at a time: pinned, in a section, or neither", () => {
		const { botPlaces } = setUp()
		botPlaces.change({ _tag: "Pinned", item: MAX }, ada())
		assert.deepStrictEqual(botPlaces.of(ADA).places, [{ item: MAX, section: null }])
		botPlaces.change({ _tag: "SectionMade", id: "s1", name: "Work", item: MAX }, ada())
		// asked again, as after an answer that was lost, it is the same
		botPlaces.change({ _tag: "SectionMade", id: "s1", name: "Work", item: MAX }, ada())
		assert.deepStrictEqual(botPlaces.of(ADA), {
			sections: [{ id: "s1", name: "Work", folded: false }],
			places: [{ item: MAX, section: "s1" }],
		})
		botPlaces.change({ _tag: "Unplaced", item: MAX }, ada())
		assert.isEmpty(botPlaces.of(ADA).places)
		assert.isEmpty(botPlaces.of(BEN).sections)
	})

	it("keeps sections in the order given, folded or not, and lets go of what a removed one held", () => {
		const { botPlaces } = setUp()
		botPlaces.change({ _tag: "SectionMade", id: "s1", name: "Work", item: MAX }, ada())
		botPlaces.change({ _tag: "SectionMade", id: "s2", name: "Home", item: NOVA }, ada())
		botPlaces.change({ _tag: "SectionsOrdered", ids: ["s2", "s1"] }, ada())
		botPlaces.change({ _tag: "SectionFolded", id: "s1", folded: true }, ada())
		botPlaces.change({ _tag: "SectionNamed", id: "s1", name: "Launch" }, ada())
		assert.deepStrictEqual(botPlaces.of(ADA).sections, [
			{ id: "s2", name: "Home", folded: false },
			{ id: "s1", name: "Launch", folded: true },
		])
		botPlaces.change({ _tag: "SectionRemoved", id: "s2" }, ada())
		assert.deepStrictEqual(botPlaces.of(ADA).places, [{ item: MAX, section: "s1" }])
	})

	it("takes only what the person talks to, and forgets a bot that is deleted", () => {
		const board = setUp()
		assert.strictEqual(
			refused(() => {
				board.botPlaces.change({ _tag: "Pinned", item: MAX }, person(BEN, 5))
			}),
			"NotFound",
		)
		assert.strictEqual(
			refused(() => {
				board.botPlaces.change({ _tag: "Sectioned", item: MAX, section: "gone" }, ada())
			}),
			"NotFound",
		)
		board.botPlaces.change({ _tag: "Pinned", item: MAX }, ada())
		board.disconnectBot(MAX, ada(6))
		assert.lengthOf(board.botPlaces.of(ADA).places, 1)
		board.deleteBot(MAX, ada(7))
		assert.isEmpty(board.botPlaces.of(ADA).places)
	})
})

describe("a conversation marked unread", () => {
	it("is unread again until its person opens it", () => {
		const { hosted } = setUp()
		const unreadAt = () => hosted.chat(CHAT)?.unreadAt
		assert.strictEqual(
			refused(() => {
				hosted.unread(MAX, ada())
			}),
			"NotFound",
		)
		hosted.startChat({ id: CHAT, bot: MAX, text: "Hello", main: true }, ada(10))
		hosted.attach(CHAT, "run_1", 11)
		hosted.stood(CHAT, "working", 12)
		hosted.stood(CHAT, "idle", 13)
		hosted.seen(CHAT, 13, ada(14))
		assert.isNull(unreadAt())
		hosted.unread(MAX, ada(15))
		assert.strictEqual(unreadAt(), 13)
		hosted.seen(CHAT, 13, ada(16))
		assert.isNull(unreadAt())
	})

	it("of several bots is the last answer in it, and no other person's", () => {
		const board = setUp()
		const { id } = board.botGroups.create(
			{ id: `group_${"1".repeat(32)}`, title: "Launch", bots: [MAX, NOVA], lead: MAX },
			ada(10),
			"k1",
		)
		board.botGroups.say(id, "What is due?", ada(11), NOVA, null)
		const chat = board.botGroups.get(id)?.members.find((each) => each.bot === NOVA)?.chat ?? ""
		board.hosted.attach(chat, "run_2", 12)
		board.hosted.stood(chat, "working", 13)
		board.hosted.stood(chat, "idle", 14)
		board.hosted.seen(chat, 14, ada(15))
		board.hosted.unread(id, ada(16))
		assert.strictEqual(board.hosted.chat(chat)?.unreadAt, 14)
		assert.strictEqual(
			refused(() => {
				board.hosted.unread(id, person(BEN, 11))
			}),
			"NotFound",
		)
	})
})
