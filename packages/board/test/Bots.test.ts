import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { migrate } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { person } from "../src/Values.ts"
import { memory, unmigrated } from "./sqlite.ts"

// What was called an agent in the tables is a bot. The names changed and no row did: a
// workspace made before the rename opens with what it held, and a backup taken before it
// restores.

const ADA = "ada@example.com"

describe("bots, renamed from agents", () => {
	it("a workspace from before the rename keeps its bots, their mentions and their reviewed days", () => {
		const sql = unmigrated()
		// every migration but the rename, as an older kira left the database
		const at = MIGRATIONS.findIndex((migration) =>
			migration.includes("ALTER TABLE agents RENAME TO bots"),
		)
		assert.isAbove(at, 0)
		migrate(sql, MIGRATIONS.slice(0, at))
		const id = `agent_${"a".repeat(32)}`
		sql.run("INSERT INTO people (email, name, joined_at) VALUES (?, 'Ada', 1)", ADA)
		sql.run(
			"INSERT INTO agents (id, client, owner, connected, connected_at) VALUES (?, 'Claude', ?, 1, 2)",
			id,
			ADA,
		)
		sql.run("INSERT INTO agent_mentions (agent, message, at) VALUES (?, 'm1', 3)", id)
		sql.run(
			"INSERT INTO session_reviews (agent, day, through, by, at) VALUES (?, 20270115, 4, ?, 4)",
			id,
			ADA,
		)
		// opening it runs the rest
		const made = makeBoard(sql)
		assert.strictEqual(made.bots.get(id)?.client, "Claude")
		assert.deepStrictEqual(sql.all("SELECT bot, message FROM bot_mentions"), [
			{ bot: id, message: "m1" },
		])
		assert.deepStrictEqual(sql.all("SELECT bot, day FROM session_reviews"), [
			{ bot: id, day: 20_270_115 },
		])
		// and what dropped a gone bot's mentions still does
		sql.run("UPDATE bots SET connected = 0")
		assert.deepStrictEqual(sql.all("SELECT bot FROM bot_mentions"), [])
	})

	it("a backup taken before the rename restores under the new names", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		const bot = made.bots.connect(`agent_${"b".repeat(32)}`, "Claude", person(ADA, 2))
		const taken = made.backup()
		// as an older kira wrote it: the old table name
		const { bots, bot_mentions: mentions, ...rest } = taken.tables
		const older = {
			version: 1 as const,
			tables: { ...rest, agents: bots ?? [], agent_mentions: mentions ?? [] },
		}
		const fresh = makeBoard(memory())
		fresh.restore(older)
		assert.strictEqual(fresh.bots.get(bot.id)?.client, "Claude")
		assert.deepStrictEqual(fresh.backup(), taken)
	})
})
