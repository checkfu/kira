import { assert, describe, it } from "vitest"
import { EditHostedBot, HostedBots, HostedBotsShared } from "../src/Kira.ts"

// A teammate reads a shared bot through HostedBotsShared, its person through HostedBots. What a
// change to the bot (a draft kept, published, discarded) invalidates is what both pages re-read:
// the teammate's page showed the draft block only after a reload when only the person's was.

const BOT = `agent_${"b".repeat(32)}`

describe("a change to a bot", () => {
	it("is read again by its person's page and by a teammate's", () => {
		const wasDraft = "Be brief."
		for (const edit of [
			{ instructions: wasDraft },
			{ publish: true, wasDraft },
			{ discard: true, wasDraft },
		]) {
			const read = EditHostedBot.make({ id: BOT, edit }).invalidates
			assert.ok(read.includes(HostedBots), `${JSON.stringify(edit)} reads the bots again`)
			assert.ok(
				read.includes(HostedBotsShared),
				`${JSON.stringify(edit)} reads the shared bots again`,
			)
		}
	})
})
