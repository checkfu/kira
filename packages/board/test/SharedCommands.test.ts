import { assert, describe, it } from "vitest"
import { Api } from "../src/Api.ts"
import { COMMANDS } from "../src/Door.ts"
import { PERSON_ONLY } from "../src/People.ts"
import { BY_ROUTE, REACH } from "../src/Gate.ts"
import type { Reach } from "../src/Gate.ts"

// A screen and a bot send the same commands. Every RPC the screens use is in the gate's REACH
// (Gate.ts) as one of: a read; reachable through the door's `act`, by the commands named; a
// person's alone; or not yet reachable, with why. A new RPC that is none of these fails this
// test, so nothing reaches the screens that bots were simply forgotten for.

describe("screens and bots share commands", () => {
	it("every RPC is a read, reachable through act, a person's alone, or listed as not yet", () => {
		const rpcs = [...Api.requests.keys()].toSorted()
		assert.deepStrictEqual(Object.keys(REACH).toSorted(), rpcs)
		const commands = new Set<string>(COMMANDS)
		const personOnly = new Set<string>(PERSON_ONLY)
		for (const [rpc, reach] of Object.entries<Reach>(REACH)) {
			if (typeof reach === "object" && "act" in reach) {
				assert.isTrue(
					reach.act.every((command) => commands.has(command)),
					rpc,
				)
			}
			if (typeof reach === "object" && "person" in reach) {
				assert.isTrue(personOnly.has(reach.person), rpc)
			}
		}
	})

	it("every door command serves some RPC: none reaches what the screens can't", () => {
		const served = new Set([
			...Object.values<Reach>(REACH).flatMap((reach) =>
				typeof reach === "object" && "act" in reach ? reach.act : [],
			),
			...Object.keys(BY_ROUTE),
		])
		assert.deepStrictEqual(
			COMMANDS.filter((command) => !served.has(command)),
			[],
		)
	})
})
