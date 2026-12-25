import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { framing } from "../src/BotGroups.ts"
import { person } from "../src/Values.ts"
import { isRefused } from "../src/Refused.ts"
import { memory } from "./sqlite.ts"
import { assert, describe, it } from "vitest"

// A group's roster: a conversation of the caller's own can come with a member when the group is
// made; bots join and leave through the roster, two to six, and one left puts the group away.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const ada = (at: number) => person(ADA, at)
const MAX = `agent_${"a".repeat(32)}`
const SAM = `agent_${"b".repeat(32)}`
const REX = `agent_${"c".repeat(32)}`

const withBots = (): Board => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	for (const [id, name] of [
		[MAX, "Max"],
		[SAM, "Sam"],
		[REX, "Rex"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, ada(2), null)
	}
	return board
}

const made = (board: Board, id: string) =>
	board.botGroups.create({ id, title: "Planning", bots: [MAX, SAM], lead: MAX }, ada(3), `k-${id}`)

/** What a board call refused, when it refused it. */
const refusedOf = (ask: () => void): string | undefined => {
	try {
		ask()
		return "ran"
	} catch (error) {
		if (isRefused(error)) {
			return error.tag
		}
		throw error
	}
}

describe("a group's roster", () => {
	it("keeps a conversation of the caller's own as a member's, and refuses another's", () => {
		const board = withBots()
		board.hosted.startChat({ id: `chat_${"1".repeat(32)}`, bot: MAX, text: "Hello" }, ada(3))
		const group = board.botGroups.create(
			{
				id: "group_abcdefgh",
				title: "Planning",
				bots: [MAX, SAM],
				lead: MAX,
				chats: [`chat_${"1".repeat(32)}`],
			},
			ada(4),
			"k-g1",
		)
		assert.strictEqual(group.members[0]?.chat, `chat_${"1".repeat(32)}`)
		assert.strictEqual(group.members[1]?.chat, null)
		// one conversation in one group: naming it again, for its own bot, is not one
		const second = (key: string, bots: ReadonlyArray<string>, chat: string) =>
			board.botGroups.create(
				{ id: `group_another${key}`, title: "Other", bots, chats: [chat] },
				ada(8),
				`k-${key}`,
			)
		const notTheirs = "a conversation of your own with that bot"
		assert.throws(() => second("a", [MAX, SAM], `chat_${"1".repeat(32)}`), notTheirs)
		// a chat of Max's, named for Sam: not one
		const free = `chat_${"2".repeat(32)}`
		board.hosted.startChat({ id: free, bot: MAX, text: "Hello again" }, ada(5))
		assert.throws(() => second("b", [SAM, MAX], free), notTheirs)
		// nor is a teammate's with the same bot, shared with them
		board.people.invite(BOB, ada(5))
		board.people.join(BOB, "Bob", person(BOB, 5))
		board.hosted.edit(MAX, { shared: true }, ada(6))
		const bobs = `chat_${"3".repeat(32)}`
		board.hosted.startChat({ id: bobs, bot: MAX, text: "For me alone" }, person(BOB, 7))
		assert.throws(() => second("c", [MAX, SAM], bobs), notTheirs)
		// the one that is hers and in no group is taken
		assert.strictEqual(second("d", [MAX, SAM], free).members[0]?.chat, free)
	})

	it("adds and removes a member, within two to six, and the lead follows", () => {
		const board = withBots()
		const group = made(board, "group_abcdefgh")
		const grown = board.botGroups.addMember(group.id, REX, ada(4), "k-add")
		assert.deepStrictEqual(
			grown.members.map((member) => member.bot),
			[MAX, SAM, REX],
		)
		// already in
		const again = refusedOf(() => board.botGroups.addMember(group.id, REX, ada(5), "k-add2"))
		assert.strictEqual(again, "BadInput")
		// the lead leaves: the first left leads
		const less = board.botGroups.removeMember(group.id, MAX, ada(6), "k-rem")
		assert.deepStrictEqual(
			less.members.map((member) => member.bot),
			[SAM, REX],
		)
		assert.strictEqual(less.lead, SAM)
		// one left: put away with it
		const one = board.botGroups.removeMember(group.id, REX, ada(7), "k-rem2")
		assert.deepStrictEqual(
			one.members.map((member) => member.bot),
			[SAM],
		)
		const read = board.botGroups.get(group.id)
		assert.strictEqual(read?.archived, true)
		// and a put-away group takes no more
		const closed = refusedOf(() => board.botGroups.addMember(group.id, MAX, ada(8), "k-add3"))
		assert.strictEqual(closed, "Archived")
	})

	it("keeps a chat out of the list while it is a live group's lane, and gives it back when the group goes", () => {
		const board = withBots()
		board.hosted.startChat({ id: `chat_${"1".repeat(32)}`, bot: MAX, text: "Hello" }, ada(3))
		board.hosted.startChat({ id: `chat_${"2".repeat(32)}`, bot: SAM, text: "Hi" }, ada(3))
		const listed = () => board.hosted.chatsOf(ADA).map((chat) => chat.id)
		assert.deepStrictEqual(listed().toSorted(), [
			`chat_${"1".repeat(32)}`,
			`chat_${"2".repeat(32)}`,
		])
		// kept as Max's lane at the start: it is the group's, and the list has one conversation less
		const group = board.botGroups.create(
			{
				id: "group_abcdefgh",
				title: "Planning",
				bots: [MAX, SAM],
				lead: MAX,
				chats: [`chat_${"1".repeat(32)}`],
			},
			ada(4),
			"k-g1",
		)
		assert.deepStrictEqual(listed(), [`chat_${"2".repeat(32)}`])
		assert.deepStrictEqual(
			board.hosted.chats(MAX, ADA).map((chat) => chat.id),
			[],
		)
		// a bot taken out takes its lane with it: that chat is an ordinary one again
		board.botGroups.addMember(group.id, REX, ada(5), "k-add")
		board.botGroups.removeMember(group.id, MAX, ada(6), "k-rem")
		assert.deepStrictEqual(listed().toSorted(), [
			`chat_${"1".repeat(32)}`,
			`chat_${"2".repeat(32)}`,
		])
	})

	it("leaves the bot it is down to with a chat that is listed, not one hidden in the put-away group", () => {
		const board = withBots()
		board.hosted.startChat({ id: `chat_${"1".repeat(32)}`, bot: MAX, text: "Hello" }, ada(3))
		const group = board.botGroups.create(
			{
				id: "group_abcdefgh",
				title: "Planning",
				bots: [MAX, SAM],
				lead: MAX,
				chats: [`chat_${"1".repeat(32)}`],
			},
			ada(4),
			"k-g1",
		)
		assert.deepStrictEqual(board.hosted.chatsOf(ADA), [])
		const alone = board.botGroups.removeMember(group.id, SAM, ada(5), "k-rem")
		assert.strictEqual(alone.archived, true)
		// where the person is sent: the bot left, and its conversation, which the list shows
		assert.strictEqual(alone.members[0]?.chat, `chat_${"1".repeat(32)}`)
		assert.deepStrictEqual(
			board.hosted.chatsOf(ADA).map((chat) => chat.id),
			[`chat_${"1".repeat(32)}`],
		)
	})

	it("changes the roster once for its key and whole: a retry of the same press adds no line", () => {
		const board = withBots()
		const group = made(board, "group_abcdefgh")
		const lines = () => board.lastLine()
		board.botGroups.addMember(group.id, REX, ada(4), "k-add")
		const after = lines()
		const again = board.botGroups.addMember(group.id, REX, ada(5), "k-add")
		assert.deepStrictEqual(
			again.members.map((member) => member.bot),
			[MAX, SAM, REX],
		)
		assert.strictEqual(lines(), after)
		board.botGroups.removeMember(group.id, SAM, ada(6), "k-rem")
		board.botGroups.removeMember(group.id, MAX, ada(7), "k-rem2")
		const settled = lines()
		// the same press again, as a retry: nothing more is said
		const replay = board.botGroups.removeMember(group.id, MAX, ada(8), "k-rem2")
		assert.strictEqual(replay.archived, true)
		assert.strictEqual(lines(), settled)
	})

	it("puts a member back with the lane it made, when an undo undoes its leaving", () => {
		const board = withBots()
		board.hosted.made(SAM, { agent: "a-sam", vault: "v-sam", keyDigest: "k-sam" }, 3)
		const group = made(board, "group_abcdefgh")
		// Sam is written to: it has a lane in the group
		const sent = board.botGroups.say(group.id, `@${SAM} hello`, ada(4), SAM)
		assert.strictEqual(sent._tag, "Start")
		const lane = board.botGroups.get(group.id)?.members.find((member) => member.bot === SAM)?.chat
		assert.isString(lane)
		const before = board.lastLine()
		board.botGroups.addMember(group.id, REX, ada(5), "k-add")
		board.botGroups.removeMember(group.id, SAM, ada(6), "k-rem")
		const leaving = board
			.history("bot_group", group.id)
			.find((line) => line.field === "members" && line.seq > before && line.now === `${MAX},${REX}`)
		assert.isDefined(leaving)
		board.undo(leaving?.seq ?? 0, ada(7), "undo-leaving")
		const back = board.botGroups.get(group.id)?.members.find((member) => member.bot === SAM)
		assert.strictEqual(back?.chat, lane)
	})

	/** A group of Max and Sam whose lead's lane is the chat Ada already had with Max, begun and at rest. */
	const withKept = () => {
		const board = withBots()
		board.hosted.made(MAX, { agent: "a-max", vault: "v-max", keyDigest: "k-max" }, 2)
		board.hosted.made(SAM, { agent: "a-sam", vault: "v-sam", keyDigest: "k-sam" }, 2)
		const kept = `chat_${"1".repeat(32)}`
		board.hosted.startChat({ id: kept, bot: MAX, text: "Hello" }, ada(3))
		board.hosted.attach(kept, "run_kept", 4)
		board.hosted.stood(kept, "idle", 5)
		const group = board.botGroups.create(
			{
				id: "group_abcdefgh",
				title: "Planning",
				bots: [MAX, SAM],
				lead: MAX,
				chats: [kept],
			},
			ada(6),
			"k-g1",
		)
		return { board, kept, group }
	}
	const toldOf = (group: string) => framing({ id: group, title: "Planning" }, "Max", ["Max", "Sam"])

	it("tells a chat kept at the group's making of the group with the first words sent to it here, and never after", () => {
		const { board, kept, group } = withKept()
		// the chat Ada already had with Max hears of the group beside the first words sent to it here
		const first = board.botGroups.say(group.id, "Plan the week", ada(7), MAX)
		assert(first._tag === "Send")
		assert.strictEqual(first.chat, kept)
		assert.strictEqual(first.about, toldOf(group.id))
		// told once: the next words go to it as to any lane
		board.hosted.stood(kept, "idle", 8)
		const second = board.botGroups.say(group.id, "And the budget?", ada(9), MAX)
		assert(second._tag === "Send")
		assert.strictEqual(second.about, null)
	})

	it("tells it the same when its first words waited for another bot to finish", () => {
		const { board, group } = withKept()
		// Sam answers first, in a lane of its own; words for Max wait behind it
		const toSam = board.botGroups.say(group.id, `@${SAM} your view?`, ada(7), SAM)
		assert.strictEqual(toSam._tag, "Start")
		if (toSam._tag === "Start") {
			board.hosted.attach(toSam.chat, "run_sam", 8)
			board.hosted.stood(toSam.chat, "working", 9)
		}
		assert.strictEqual(board.botGroups.say(group.id, "Plan the week", ada(10), MAX)._tag, "Waits")
		const lane = board.botGroups.get(group.id)?.members.find((member) => member.bot === SAM)?.chat
		if (lane !== null && lane !== undefined) {
			board.hosted.stood(lane, "idle", 11)
		}
		const claimed = board.botGroups.claim(group.id, 12)
		assert(claimed?._tag === "Send")
		assert.strictEqual(claimed?.text, "Plan the week")
		assert.strictEqual(claimed?.about, toldOf(group.id))
	})
})
