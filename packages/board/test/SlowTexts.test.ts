import { assert, describe, it } from "vitest"
import { withoutKeys } from "../src/Scrubbed.ts"
import { secretsIn } from "../src/SecretRefs.ts"
import { hiddenHeader } from "../src/WebHeaders.ts"

// A workspace does one thing at a time, so a text made to be slow would hold up everyone in it. Each
// reader here is given one: the same few letters over and over, with what would end them left out. A
// reader that goes through the text once takes a few milliseconds; one that starts over from every
// place in it takes seconds.

const LONG = 100_000
const over = (words: string, length = LONG) => words.repeat(Math.ceil(length / words.length))

const READERS: ReadonlyArray<readonly [name: string, read: () => unknown]> = [
	["a text whose keys are hidden: names", () => withoutKeys(over("token:"))],
	["a text whose keys are hidden: signed tokens", () => withoutKeys(over("eyJ-"))],
	["the secrets a text names", () => secretsIn(over("{{secrets."))],
	["a header", () => hiddenHeader("x-other", over("{{", 4000))],
]

describe("a text made to be slow", () => {
	for (const [name, read] of READERS) {
		it(`is gone through once: ${name}`, () => {
			const from = performance.now()
			read()
			assert.isBelow(performance.now() - from, 1000)
		})
	}

	it("hides the same keys as before", () => {
		assert.strictEqual(
			withoutKeys("token: token:abc token: abcdef1").text,
			"token: token:abc token: …",
		)
		assert.strictEqual(withoutKeys("eyJab.cd eyJab.cd.ef").text, "eyJab.cd …")
		assert.deepStrictEqual(secretsIn("{{secrets.A} {{ secrets.B }} {{secrets.C"), ["B"])
	})
})
