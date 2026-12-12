import { Option } from "effect"
import { assert, describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"

// Bots were called agents, and their pages were under /agents. Every old address still
// opens its page, now under /bots.

const landsOn = (url: string) =>
	Option.match(AppRoute.resolve(url), {
		onNone: () => "nowhere",
		onSome: (found) => `${AppRoute.print(found.route)}${found.redirected ? " (redirected)" : ""}`,
	})

describe("a bot's old address", () => {
	it("goes to the same page under /bots", () => {
		assert.strictEqual(landsOn("/agents"), "/bots (redirected)")
		assert.strictEqual(landsOn("/agents/refused"), "/bots/refused (redirected)")
		assert.strictEqual(landsOn("/agents/connected"), "/bots/connected (redirected)")
		assert.strictEqual(
			landsOn("/agents/session/agent_1/2027-01-15"),
			"/bots/session/agent_1/2027-01-15 (redirected)",
		)
		assert.strictEqual(landsOn("/agents/changes/ada/5"), "/bots/changes/ada/5 (redirected)")
		assert.strictEqual(landsOn("/agents/import/imp_1"), "/bots/import/imp_1 (redirected)")
	})

	it("and the new one is its own", () => {
		assert.strictEqual(landsOn("/bots"), "/bots")
		assert.strictEqual(
			landsOn("/bots/session/agent_1/2027-01-15"),
			"/bots/session/agent_1/2027-01-15",
		)
	})
})
