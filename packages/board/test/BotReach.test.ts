import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { assert, it } from "vitest"

// Who may use a bot is decided in BotReach.ts and nowhere else: a second reading of `shared` is a
// place that would let someone in, or stop them halfway, when the rule changes.

/** What these call shared is a link and its item, not a bot. */
const OTHERS = new Set(["PublicLinks.ts", "Tables.ts"])

const root = join(import.meta.dirname, "..", "..", "..")
/** A query that reads the column, or code that compares it. */
const READS = /\bh\.shared\b|\bhosted_bots\.shared\b|\b(?:bot|found|before)\.shared\b/gu

it("is one rule: nothing else reads whether a bot is shared", () => {
	const reads = ["packages/board/src", "apps/server/src"].flatMap((dir) =>
		readdirSync(join(root, dir)).flatMap((name) => {
			if (!name.endsWith(".ts") || OTHERS.has(name)) {
				return []
			}
			const found = readFileSync(join(root, dir, name), "utf8").match(READS)
			return found === null ? [] : [`${name}: ${found.join(", ")}`]
		}),
	)
	assert.deepStrictEqual(reads.toSorted(), [
		"BotReach.ts: h.shared",
		// the row as a bot that sets up its person's others is told it
		"BotSiblings.ts: found.shared",
		// the row as a page is told it
		"HostedBotRows.ts: h.shared",
		// whether anyone else uses it, so a change of what it is told waits as a draft
		"HostedBots.ts: before.shared",
	])
})
