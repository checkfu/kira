import { assert, describe, it } from "vitest"
import { MENTION_KEPT_MS, MENTIONS_A_READ } from "../src/AgentMentions.ts"
import { actorOf } from "../src/Agents.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const CODEX = `agent_${"d".repeat(32)}`
const ada = (at = 10) => person(ADA, at)
const bob = (at = 10) => person(BOB, at)
const claude = (at = 20) => actorOf(ADA, CLAUDE, "mcp", at)
const codex = (at = 20) => actorOf(BOB, CODEX, "mcp", at)

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.agents.connect(CLAUDE, "Claude", ada(2))
	made.agents.connect(CODEX, "Codex", bob(2))
	made.channels.create({ id: "c1", title: "general" }, ada(3), "c1")
	return made
}
const say = (made: ReturnType<typeof board>, id: string, body: string, actor = bob()) =>
	made.messages.post({ id, homeType: "channel", home: "c1", body }, actor, `post:${id}`)
const read = (made: ReturnType<typeof board>, actor = claude()) =>
	made.agentMentions.read(actor).mentions.map((mention) => mention.message)

describe("agent mentions", () => {
	it("a message that names an agent waits for it, once, and reading marks it seen", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} can you look at this? @${CLAUDE}`, bob(11))
		say(made, "m2", "Nobody named here", bob(12))
		// a name that only starts like an agent's is not one
		say(made, "m3", `@${CLAUDE}0 is not an agent`, bob(13))
		assert.strictEqual(made.agentMentions.count(claude()), 1)
		assert.deepStrictEqual(made.agentMentions.read(claude()), {
			mentions: [{ message: "m1", at: 11 }],
			more: 0,
		})
		assert.strictEqual(made.agentMentions.count(claude()), 0)
		assert.deepStrictEqual(read(made), [])
		// a person's inbox hears nothing of it: an agent is not a person
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
	})

	it("only the agent named reads its own, and a person has none", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} hello`, bob(11))
		assert.deepStrictEqual(read(made, codex()), [])
		assert.strictEqual(made.agentMentions.count(codex()), 0)
		refused("BadInput", () => made.agentMentions.read(ada()))
		refused("BadInput", () => made.agentMentions.count(ada()))
		assert.deepStrictEqual(read(made), ["m1"])
	})

	it("an agent may name an agent, never itself; an edit tells only whom it newly names", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} and @${CODEX}: sync up`, claude(11))
		assert.strictEqual(made.agentMentions.count(claude()), 0)
		assert.deepStrictEqual(read(made, codex()), ["m1"])
		say(made, "m2", "Draft", bob(12))
		made.messages.edit("m2", "body", "Draft", `Draft for @${CLAUDE}`, bob(13), "e1")
		made.messages.edit("m2", "body", `Draft for @${CLAUDE}`, `Final for @${CLAUDE}`, bob(14), "e2")
		assert.deepStrictEqual(made.agentMentions.read(claude()).mentions, [{ message: "m2", at: 13 }])
		// seen stays seen: the later edit named nobody new
		assert.strictEqual(made.agentMentions.count(claude()), 0)
	})

	it("hands the oldest twenty and says how many more; marks only what it handed", () => {
		const made = board()
		for (let n = 0; n < MENTIONS_A_READ + 3; n++) {
			say(made, `m${String(n).padStart(2, "0")}`, `@${CLAUDE} ${n}`, bob(100 + n))
		}
		const first = made.agentMentions.read(claude(200))
		assert.strictEqual(first.mentions.length, MENTIONS_A_READ)
		assert.strictEqual(first.mentions[0]?.message, "m00")
		assert.strictEqual(first.more, 3)
		assert.strictEqual(made.agentMentions.count(claude(200)), 3)
		assert.deepStrictEqual(read(made, claude(201)), ["m20", "m21", "m22"])
	})

	it("leaves out a retracted message, and one older than thirty days, which the read deletes", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} old`, bob(11))
		say(made, "m2", `@${CLAUDE} taken back`, bob(12))
		say(made, "m3", `@${CLAUDE} fresh`, bob(MENTION_KEPT_MS))
		made.messages.edit("m2", "archived", false, true, bob(13), "r1")
		const late = claude(MENTION_KEPT_MS + 11)
		assert.strictEqual(made.agentMentions.count(late), 1)
		assert.deepStrictEqual(read(made, late), ["m3"])
		assert.deepStrictEqual(
			(made.backup().tables["agent_mentions"] ?? []).map((row) => row["message"]),
			["m2", "m3"],
		)
	})

	it("names no agent that is not connected, and drops what named one whose access ends", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} one`, bob(11))
		made.agents.disconnect(CLAUDE, ada(12))
		assert.deepStrictEqual(made.backup().tables["agent_mentions"] ?? [], [])
		say(made, "m2", `@${CLAUDE} two, and @agent_${"e".repeat(32)} who never was`, bob(13))
		assert.deepStrictEqual(made.backup().tables["agent_mentions"] ?? [], [])
	})

	it("writes no history and goes with a backup; a backup from before it still restores", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} one`, bob(11))
		const lines = made.history("message", "m1").length
		read(made)
		assert.strictEqual(made.history("message", "m1").length, lines)
		const taken = made.backup()
		const copy = makeBoard(memory())
		copy.restore(taken)
		assert.strictEqual(copy.agentMentions.count(claude()), 0)
		assert.deepStrictEqual(copy.backup().tables["agent_mentions"], taken.tables["agent_mentions"])
		const { agent_mentions: _, ...before } = taken.tables
		const older = makeBoard(memory())
		older.restore({ ...taken, tables: before })
		assert.strictEqual(older.agentMentions.count(claude()), 0)
		assert.strictEqual(older.messages.get("m1")?.body, `@${CLAUDE} one`)
	})
})
