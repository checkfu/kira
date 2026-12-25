import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { assert, it } from "vitest"

// Who may use a bot is decided in BotReach.ts and nowhere else: a second reading of `shared` is a
// place that would let someone in, or stop them halfway, when the rule changes.

/** What these call shared is a link and its item, not a bot. */
const OTHERS = new Set(["PublicLinks.ts", "Tables.ts"])

const root = join(import.meta.dirname, "..", "..", "..")
/** A query that reads the column, or code that compares it. */
const READS =
	/\bh\.shared\b|\bhosted_bots\.shared\b|\bFROM hosted_bot_(?:people|readers)\b|\b(?:bot|found|before)\.shared\b/gu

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
		// a shared bot is put on no machine
		"BotMachines.ts: found.shared",
		"BotReach.ts: h.shared, FROM hosted_bot_people, FROM hosted_bot_readers, h.shared, FROM hosted_bot_people",
		// the row as a bot that sets up its person's others is told it
		"BotSiblings.ts: found.shared",
		// and its agent is told of no folder on one
		"BotTending.ts: bot.shared",
		// who may use it, as its person's own copy of it says
		"HostedBotTypes.ts: bot.shared",
		// the list as its person is told it, and as it is changed (`share`) or let go of with the bot;
		// and whether anyone else uses it, so a change of what it is told waits as a draft, and it is not
		// let write in a folder without asking
		"HostedBots.ts: FROM hosted_bot_people, FROM hosted_bot_people, before.shared, before.shared, FROM hosted_bot_people",
		// nor does it work in one
		"MachineActs.ts: bot.shared",
	])
})
