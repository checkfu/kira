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

describe("an old address", () => {
	it("from when bots were called agents goes to the same page under /bots", () => {
		assert.strictEqual(landsOn("/agents"), "/bots (redirected)")
		assert.strictEqual(landsOn("/agents/changes/ada/5"), "/bots/changes/ada/5 (redirected)")
		assert.strictEqual(landsOn("/agents/import/imp_1"), "/bots/import/imp_1 (redirected)")
	})

	it("of a page Bots no longer has goes where that page's work went", () => {
		// a day of changes is found from Bots again
		assert.strictEqual(landsOn("/bots/session/agent_1/2027-01-15"), "/bots (redirected)")
		assert.strictEqual(landsOn("/agents/session/agent_1/2027-01-15"), "/bots (redirected)")
		assert.strictEqual(landsOn("/bots/refused"), "/bots (redirected)")
		assert.strictEqual(landsOn("/agents/refused"), "/bots (redirected)")
		assert.strictEqual(landsOn("/bots/skills"), "/bots (redirected)")
		assert.strictEqual(landsOn("/agents/skills"), "/bots (redirected)")
		// the list of groups is gone: a group is a conversation in the one list
		assert.strictEqual(landsOn("/bots/groups"), "/bots (redirected)")
		assert.strictEqual(landsOn("/agents/groups"), "/bots (redirected)")
		// the apps connected as bots live in Settings now
		assert.strictEqual(landsOn("/bots/connected"), "/settings/mcp (redirected)")
		assert.strictEqual(landsOn("/agents/connected"), "/settings/mcp (redirected)")
		// the connectors page has its own word
		assert.strictEqual(landsOn("/bots/connections"), "/bots/connectors (redirected)")
		assert.strictEqual(landsOn("/agents/connections"), "/bots/connectors (redirected)")
	})

	it("and the new addresses are their own", () => {
		assert.strictEqual(landsOn("/bots"), "/bots")
		assert.strictEqual(landsOn("/bots/connectors"), "/bots/connectors")
	})
})
