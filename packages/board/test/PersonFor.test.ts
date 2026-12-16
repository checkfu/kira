import { assert, describe, it } from "vitest"
import { dayOf, person, personFor } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"

const at = 1_800_000_000_000

describe("the person an actor acts for", () => {
	it("is the person an agent acts for", () => {
		const agent: Actor = { by: "claude", kind: "agent", for: "ada@example.com", door: "mcp", at }
		assert.strictEqual(personFor(agent), "ada@example.com")
	})

	it("is a person themselves, as they act for themselves", () => {
		assert.strictEqual(personFor(person("ada@example.com", at)), "ada@example.com")
		// a person whose actor names nobody it acts for is still themselves
		const alone: Actor = { by: "ada@example.com", kind: "person", for: null, door: "screen", at }
		assert.strictEqual(personFor(alone), "ada@example.com")
	})

	it("is the system's own name for a system actor, which acts for nobody", () => {
		const system: Actor = { by: "code", kind: "system", for: null, door: "system", at }
		assert.strictEqual(personFor(system), "code")
	})
})

describe("the day a moment falls on", () => {
	it("is its UTC day", () => {
		assert.strictEqual(dayOf(Date.UTC(2026, 11, 31, 23, 59, 59)), "2026-12-31")
		assert.strictEqual(dayOf(Date.UTC(2027, 0, 1, 0, 0, 0)), "2027-01-01")
	})
})
