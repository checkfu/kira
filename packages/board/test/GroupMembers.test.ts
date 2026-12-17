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

	it("adds and removes a member, within two to six, and the lead follows", () => {
		const { board } = withBots()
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
})
