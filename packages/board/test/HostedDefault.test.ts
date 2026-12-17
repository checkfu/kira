import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { isRefused } from "../src/Refused.ts"
import type { HostedBot } from "../src/HostedBots.ts"
import { memory } from "./sqlite.ts"
import { person } from "../src/Values.ts"
import { assert, describe, it } from "vitest"
import { Schema } from "effect"
import { migrate, rows } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"

// The bot kira makes for a person who has none: one each, theirs to change like any bot's, and
// never a second one — not while they have a bot, and not once they retired it.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)
const bot = (at: number) => actorOf(ADA, `agent_${"a".repeat(32)}`, "screen", at)

const withAda = (): Board => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	return board
}

describe("the bot kira makes for a person with none", () => {
	it("makes one named kira, theirs alone, and answers it again", () => {
		const board = withAda()
		const made = board.hosted.ensureDefault(ada(2), null)
		assert.strictEqual(made.name, "kira")
		assert.include(made.instructions, "You are kira,")
		assert.strictEqual(made.owner, ADA)
		assert.deepStrictEqual(
			board.hosted.of(ADA).map((each) => each.name),
			["kira"],
		)
		// asked again, the same one: never a second
		assert.strictEqual(board.hosted.ensureDefault(ada(3), null).id, made.id)
		assert.strictEqual(board.hosted.of(ADA).length, 1)
	})

	it("answers the first bot they have, and makes none", () => {
		const board = withAda()
		board.hosted.make(
			{ id: `agent_${"b".repeat(32)}`, name: "Rex", emoji: "🦊", instructions: "" },
			ada(2),
			null,
		)
		const made = board.hosted.ensureDefault(ada(3), null)
		assert.strictEqual(made.name, "Rex")
		assert.deepStrictEqual(
			board.hosted.of(ADA).map((each) => each.name),
			["Rex"],
		)
	})

	it("is not remade after its person retires it", () => {
		const board = withAda()
		const made = board.hosted.ensureDefault(ada(2), null)
		board.disconnectBot(made.id, ada(3))
		// asked with none of their own and kira retired: refused, and no second kira
		const asked = refused(() => board.hosted.ensureDefault(ada(4), null))
		assert.strictEqual(asked?.tag, "DefaultRetired")
		assert.deepStrictEqual(board.hosted.of(ADA), [])
	})

	it("is refused for a bot, as making one is", () => {
		const board = withAda()
		const asked = refused(() => board.hosted.ensureDefault(bot(2), null))
		assert.strictEqual(asked?.tag, "PeopleOnly")
		assert.deepStrictEqual(board.hosted.of(ADA), [])
	})
})

/** What a board call refused, when it refused it. */
const refused = (ask: () => HostedBot): { readonly tag: string } | undefined => {
	try {
		ask()
		return undefined
	} catch (error) {
		return isRefused(error) ? error : undefined
	}
}

// Bots made before the assistant was spelled kira: only the default bot, still named and told as it
// was made, changes. A bot its person renamed or rewrote, or made by hand, is left alone.

const OLD_WORDS =
	"You are Kira, this workspace's assistant. Keep answers short, ask before you change anything, and say what you did."

describe("the default bot made before it was named kira", () => {
	it("is renamed and its default instructions reworded, and the host is to hear of it", () => {
		const sql = memory()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("You are kira, this workspace"))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run("INSERT INTO people (email, name, joined_at) VALUES (?, 'Ada', 1)", ADA)
		const make = (id: string, name: string, instructions: string, isDefault: boolean) => {
			sql.run(
				"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES (?, ?, ?, 1, 1, 1, 1)",
				id,
				name,
				ADA,
			)
			sql.run(
				`INSERT INTO hosted_bots (bot, name, emoji, instructions, agent, vault, created_at, updated_at)
				VALUES (?, ?, '', ?, 'host-agent', 'vlt', 1, 1)`,
				id,
				name,
				instructions,
			)
			if (isDefault) {
				sql.run("INSERT INTO hosted_bot_defaults (person, bot) VALUES (?, ?)", id, id)
			}
		}
		// defaults, untouched; renamed by its person; told something else; and one made by hand
		make("agent_plain", "Kira", OLD_WORDS, true)
		make("agent_renamed", "Ada's helper", OLD_WORDS, true)
		make("agent_rewritten", "Kira", "Only answer in French.", true)
		make("agent_by_hand", "Kira", OLD_WORDS, false)
		migrate(sql, MIGRATIONS)
		const now = rows(
			sql,
			Schema.Struct({
				bot: Schema.String,
				name: Schema.String,
				client: Schema.String,
				instructions: Schema.String,
				behind: Schema.Int,
			}),
			`SELECT h.bot, h.name, b.client, h.instructions, h.behind FROM hosted_bots AS h
			JOIN bots AS b ON b.id = h.bot ORDER BY h.bot`,
		)
		const by = (id: string) => now.find((row) => row.bot === id)
		assert.deepInclude(by("agent_plain"), {
			name: "kira",
			client: "kira",
			instructions: OLD_WORDS.replace("Kira", "kira"),
			behind: 1,
		})
		assert.deepInclude(by("agent_renamed"), {
			name: "Ada's helper",
			client: "Ada's helper",
			instructions: OLD_WORDS.replace("Kira", "kira"),
		})
		assert.deepInclude(by("agent_rewritten"), {
			name: "kira",
			instructions: "Only answer in French.",
		})
		assert.deepInclude(by("agent_by_hand"), { name: "Kira", instructions: OLD_WORDS, behind: 0 })
	})
})
