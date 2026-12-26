import { assert, describe, it } from "vitest"
import { asksMoreNote, holdsNote } from "../src/bots/Choices.ts"

const NOON = new Date(2026, 11, 15, 12).getTime()
const HOUR = 3_600_000

describe("why a bot asks before more than it was set to", () => {
	it("says what it read and when that ends, here, and nothing once it has", () => {
		const read = { _tag: "Read" as const, what: "in KIR-12", until: NOON + 4 * HOUR }
		const note = asksMoreNote("free", read, NOON) ?? ""
		assert.include(note, "It read words from outside, in KIR-12. This ends today at ")
		assert.include(asksMoreNote("reviewed", read, NOON) ?? "", "with no second model")
		assert.include(
			asksMoreNote("free", { ...read, until: NOON + 20 * HOUR }, NOON) ?? "",
			"This ends tomorrow at ",
		)
		assert.isNull(asksMoreNote("free", read, read.until))
	})

	it("names the apps it has under them alone, and what ends it, by whoever can", () => {
		const apps = ["mail.example.com"]
		assert.isNull(asksMoreNote("free", { _tag: "Holds", apps }, NOON))
		const note = holdsNote("free", apps, { own: true, admins: false })
		assert.include(note, "mail.example.com may bring it words from outside, so it also asks")
		assert.include(note, "This ends when you turn off")
		assert.include(note, "It keeps no notes")
		// the workspace's: it keeps its notes and makes pictures as ever, and an admin's switch ends it
		const shared = holdsNote("free", apps, { own: false, admins: true })
		assert.include(shared, "it also asks before it hands work on")
		// it asks for that on any day
		assert.notInclude(shared, "coding session")
		assert.notInclude(shared, "notes")
		assert.notInclude(shared, "picture")
		assert.include(shared, "This ends when an admin turns off")
		assert.isNull(holdsNote("usual", apps, { own: true, admins: false }))
		assert.isNull(holdsNote("free", [], { own: false, admins: false }))
	})
})
