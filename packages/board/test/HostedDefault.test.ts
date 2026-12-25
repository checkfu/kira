import { unmigrated } from "./sqlite.ts"
import { assert, describe, it } from "vitest"
import { Schema } from "effect"
import { migrate, rows } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"

const ADA = "ada@example.com"

// Bots made before the assistant was spelled kira: only the default bot, still named and told as it
// was made, changes. A bot its person renamed or rewrote, or made by hand, is left alone.

const OLD_WORDS =
	"You are Kira, this workspace's assistant. Keep answers short, ask before you change anything, and say what you did."

describe("the default bot made before it was named kira", () => {
	it("is renamed and its default instructions reworded, and the host is to hear of it", () => {
		const sql = unmigrated()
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
		migrate(sql, MIGRATIONS.slice(0, step + 1))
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
