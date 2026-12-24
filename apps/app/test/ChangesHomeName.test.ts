import { assert, describe, it } from "vitest"
import { homeName } from "../src/bots/Changes.ts"

// SEEN in a walk (KIR-1240): a person's changes were headed "general" for a channel, and by a raw
// id for a direct conversation. A channel reads as every screen calls it; a direct one by its people.
describe("the heading of a group of changes", () => {
	const home = { id: "c", number: null, table: null } as const
	it("names an issue by its key, a channel with #, and a direct conversation by its people", () => {
		assert.strictEqual(
			homeName({ ...home, type: "issue", number: 12, title: "Login fails", kind: "issue" }, "KIR"),
			"KIR-12 Login fails",
		)
		assert.strictEqual(
			homeName({ ...home, type: "channel", title: "general", kind: "channel" }, "KIR"),
			"# general",
		)
		assert.strictEqual(
			homeName({ ...home, type: "channel", title: "Ada, Ben", kind: "direct" }, "KIR"),
			"Ada, Ben",
		)
	})
})
