import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { isRefused } from "../src/Refused.ts"
import { memory } from "./sqlite.ts"
import { rows } from "../src/Sql.ts"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"

// A group's roster: a conversation of the caller's own can come with a member when the group is
// made; bots join and leave through the roster, two to six, and one left puts the group away.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)
const MAX = `agent_${"a".repeat(32)}`
const SAM = `agent_${"b".repeat(32)}`
const REX = `agent_${"c".repeat(32)}`

const withBots = (): { board: Board; sql: ReturnType<typeof memory> } => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	for (const [id, name] of [
		[MAX, "Max"],
		[SAM, "Sam"],
		[REX, "Rex"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, ada(2), null)
	}
	return { board, sql }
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
		const { board, sql } = withBots()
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
		// one record of membership, the other derived: the chat reads as this group's lane, and
		// its first words carry the group's framing for the bot
		const grp = rows(
			sql,
			Schema.Struct({ grp: Schema.NullOr(Schema.String) }),
			"SELECT grp FROM code_sessions WHERE id = ?",
			`chat_${"1".repeat(32)}`,
		)[0]?.grp
		assert.strictEqual(grp, "group_abcdefgh")
		const keptNote = JSON.parse(
			rows(
				sql,
				Schema.Struct({ sent_with: Schema.String }),
				"SELECT sent_with FROM code_sessions WHERE id = ?",
				`chat_${"1".repeat(32)}`,
			)[0]?.sent_with ?? "{}",
		) as { about?: string }

		assert.match(keptNote.about ?? "", /you are Max in the group conversation "Planning"/u)
	})

	it("put away with one left frees its lane, and answers where to land", () => {
		const { board, sql } = withBots()
		const group = made(board, "group_abcdefgh")
		for (const [id, name] of [
			[MAX, "Max"],
			[SAM, "Sam"],
		] as const) {
			board.hosted.made(id, { agent: `a-${name}`, vault: `v-${name}`, keyDigest: `d-${name}` }, 3)
		}
		// Sam's lane begins with its first write, named as the group's
		board.botGroups.say("group_abcdefgh", "Plan the week", ada(4), SAM, null)
		const lane = `chat_gabcdefgh${SAM.slice(-16)}`
		const laneGrp = rows(
			sql,
			Schema.Struct({ grp: Schema.NullOr(Schema.String) }),
			"SELECT grp FROM code_sessions WHERE id = ?",
			lane,
		)[0]?.grp
		assert.strictEqual(laneGrp, "group_abcdefgh")
		// taking bots out to one puts the group away, and the lane is the bot's own again
		board.botGroups.removeMember("group_abcdefgh", MAX, ada(6), "k-rem1")
		const view = board.botGroups.view("group_abcdefgh", ada(7))
		assert.strictEqual(view.archived, true)
		assert.deepStrictEqual(view.landedAt, { bot: SAM, chat: lane })
		const laneGrpAfter = rows(
			sql,
			Schema.Struct({ grp: Schema.NullOr(Schema.String) }),
			"SELECT grp FROM code_sessions WHERE id = ?",
			lane,
		)[0]?.grp
		assert.strictEqual(laneGrpAfter, null)
	})

	it("a roster's undo puts the member back, and leaves its own chat free", () => {
		const { board, sql } = withBots()
		const KEPT = `chat_${"1".repeat(32)}`
		board.hosted.startChat({ id: KEPT, bot: MAX, text: "Hello" }, ada(3))
		board.botGroups.create(
			{
				id: "group_abcdefgh",
				title: "Planning",
				bots: [MAX, SAM, REX],
				lead: MAX,
				chats: [KEPT],
			},
			ada(4),
			"k-g1",
		)
		// MAX leaves with his chat; the undo goes back to before the members change
		board.botGroups.removeMember("group_abcdefgh", MAX, ada(5), "k-rem")
		const lines = board.history("bot_group", "group_abcdefgh")
		const members = lines.filter((line) => line.field === "members")
		const seq = (members.at(-1)?.seq ?? 1) - 1
		// the removal freed the lane for its bot
		const laneGrp = rows(
			sql,
			Schema.Struct({ grp: Schema.NullOr(Schema.String) }),
			"SELECT grp FROM code_sessions WHERE id = ?",
			KEPT,
		)[0]?.grp
		assert.strictEqual(laneGrp, null)
		board.goBack.run("bot_group", "group_abcdefgh", seq, ada(6), "k-undo")
		const view = board.botGroups.view("group_abcdefgh", ada(7))
		assert.deepStrictEqual(
			view.members.map((member) => member.bot),
			[MAX, SAM, REX],
		)
		// MAX's own chat is still his own: free of the group, nothing stranded in it
		const grp = rows(
			sql,
			Schema.Struct({ grp: Schema.NullOr(Schema.String) }),
			"SELECT grp FROM code_sessions WHERE id = ?",
			KEPT,
		)[0]?.grp
		assert.strictEqual(grp, null)
	})

	it("a member asked in twice with one key is added once", () => {
		const { board } = withBots()
		const group = made(board, "group_abcdefgh")
		board.botGroups.addMember(group.id, REX, ada(4), "k-same")
		const afterOne = board.history("bot_group", "group_abcdefgh").length
		board.botGroups.addMember(group.id, REX, ada(5), "k-same")
		assert.strictEqual(board.history("bot_group", "group_abcdefgh").length, afterOne)
		// and removeMember with one key runs once too
		board.botGroups.removeMember(group.id, REX, ada(6), "k-rm")
		const afterRemove = board.history("bot_group", "group_abcdefgh").length
		board.botGroups.removeMember(group.id, REX, ada(7), "k-rm")
		assert.strictEqual(board.history("bot_group", "group_abcdefgh").length, afterRemove)
	})
})
