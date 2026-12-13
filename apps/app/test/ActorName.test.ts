import { assert, describe, it } from "vitest"
import { actorName } from "../src/kira/Selectors.ts"

const MAX = `agent_${"d".repeat(32)}`
const actors = [
	{ email: "ada@example.com", name: "Ada" },
	{ email: "ben@example.com", name: "Ben" },
	// Ada's bot, as every page knows it: her name via its own
	{ email: MAX, name: "Ada", via: "Max" },
]

describe("who a line names", () => {
	it("names a person by name", () => {
		assert.strictEqual(actorName(actors, { by: "ben@example.com" }), "Ben")
	})

	it("names a bot's line as its person via the bot, where the line says no one else", () => {
		assert.strictEqual(actorName(actors, { by: MAX, kind: "agent" }), "Ada via Max")
		assert.strictEqual(actorName(actors, { by: MAX, for: null, kind: "agent" }), "Ada via Max")
	})

	it("names the teammate a shared bot acted for, never its own person", () => {
		assert.strictEqual(
			actorName(actors, { by: MAX, for: "ben@example.com", kind: "agent" }),
			"Ben via Max",
		)
	})

	it("names a bot the page doesn't know as the person it acted for, via a bot", () => {
		assert.strictEqual(
			actorName(actors, { by: `agent_${"e".repeat(32)}`, for: "ben@example.com", kind: "agent" }),
			"Ben via a bot",
		)
	})
})
