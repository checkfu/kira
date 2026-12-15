import { assert, describe, it } from "vitest"
import { blockHolding } from "../src/doc/Body.ts"

// A notice that named the reader in a line of a doc opens the doc scrolled to that line. The line is
// the notice's quote of it: its first words, in whatever case and marks the text draws them in.

const blocks = [
	{ textContent: "Launch plan" },
	{ textContent: "Owner: Sam Second" },
	{ textContent: "Body line for @Ada Old Server 2, who reviews it" },
	{ textContent: "Body line for someone else" },
]

describe("the block a notice's line is in", () => {
	it("is found by the first words of the line, in any case or marks", () => {
		assert.strictEqual(blockHolding(blocks, "Body line for @Ada Old Server 2"), blocks[2])
		assert.strictEqual(blockHolding(blocks, "body LINE for ada old server 2, who"), blocks[2])
		assert.strictEqual(blockHolding(blocks, "**Owner:** Sam Second"), blocks[1])
	})

	it("is the first that holds it, and none when no block does or the line says nothing", () => {
		assert.strictEqual(blockHolding(blocks, "Body line for"), blocks[2])
		assert.isUndefined(blockHolding(blocks, "A line the doc does not have"))
		assert.isUndefined(blockHolding(blocks, "  ** "))
		assert.isUndefined(blockHolding([], "Launch plan"))
	})
})
