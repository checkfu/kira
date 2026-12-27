import { assert, describe, it } from "vitest"
import { excerpt } from "../src/Search.ts"
import { saidIn } from "../src/Mentions.ts"

// A message found by search reads as the thread shows it: its words, no Markdown marks or list
// dashes, a mention by name, and cut at the edges of words, not through them.

const BEA = { email: "bea@example.com", name: "Bea" }

describe("a found message's words", () => {
	it("are plain words on one line, a list's items one after another", () => {
		assert.strictEqual(
			saidIn("Launch checklist for Monday:\n- copy **review**\n- the `pricing` page\n\n> quoted", [
				BEA,
			]),
			"Launch checklist for Monday: copy review the pricing page quoted",
		)
	})

	it("are cut at word edges around the first word asked for", () => {
		const body =
			"Copy review is done and signed off by everyone, @bea@example.com can you take the **pricing** page before the launch on Monday morning please, and then tell the people waiting on it in the channel"
		const found = excerpt(body, "pricing", [BEA])
		assert.notInclude(found, "**")
		assert.include(found, "@Bea can you take the pricing page")
		// whole words at both ends
		assert.match(found, /^…[A-Za-z@,]+ /u)
		assert.match(found, / [A-Za-z]+…$/u)
		for (const word of found.replaceAll("…", "").split(" ")) {
			assert.include(body.replaceAll("**", "").replace("bea@example.com", "Bea"), word)
		}
	})

	it("keeps the matching word after uppercase dotted letters", () => {
		const body = `${"İ".repeat(90)} Atlas ${"x".repeat(150)}`
		assert.include(excerpt(body, "atlas"), "Atlas")
	})

	it("found only in a mention's stored address, still show the message's start", () => {
		assert.strictEqual(excerpt("Thanks @bea@example.com", "example", [BEA]), "Thanks @Bea")
	})
})
