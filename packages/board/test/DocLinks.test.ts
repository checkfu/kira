import { assert, describe, it } from "vitest"
import { linksOwn, linksWhole, tablesNamed } from "../src/DocLinks.ts"

const link = (path: string) => `https://app.example${path}`

describe("a doc's links to this app, through the door", () => {
	it("are whole when read and paths again when written", () => {
		const kept = "Blocked by [KIR-2](/issue/KIR-2), see [@Plan](/doc/doc_a)."
		const read = linksWhole(kept, link)
		assert.strictEqual(
			read,
			"Blocked by [KIR-2](https://app.example/issue/KIR-2), see [@Plan](https://app.example/doc/doc_a).",
		)
		assert.strictEqual(linksOwn(read, link), kept)
	})

	it("never take a look-alike address, or one that starts with //", () => {
		const text = "[a](https://app.example.evil/issue/KIR-2) [b](//cdn.example/x)"
		assert.strictEqual(linksOwn(text, link), text)
		assert.strictEqual(linksWhole(text, link), text)
	})

	for (const marker of ["```", "~~~"]) {
		it(`keeps links in a ${marker} example until a matching fence ends the line`, () => {
			const code = [
				marker + "markdown",
				marker + "example",
				"[Sample](/table/t)",
				"  " + marker + "  ",
			].join("\n")
			const kept = code + "\n\n[Old](/table/t)"
			const whole = code + "\n\n[Old](https://app.example/table/t)"
			assert.strictEqual(linksWhole(kept, link), whole)
			assert.strictEqual(linksOwn(whole, link), kept)
			assert.strictEqual(
				tablesNamed(kept, () => "Leads"),
				code + "\n\n[Leads](/table/t)",
			)
		})
	}

	// code reads as typed: an example of a link in it is not a link
	it("leave fenced and inline code as typed, both ways", () => {
		const kept = [
			"See [KIR-2](/issue/KIR-2).",
			"",
			"```md",
			"[KIR-2](/issue/KIR-2) and [x](https://app.example/issue/KIR-3)",
			"```",
			"",
			"~~~",
			"[y](/doc/doc_b)",
			"~~~",
			"",
			"Write `[KIR-2](/issue/KIR-2)` or ``[z](https://app.example/doc/doc_c)`` to link.",
		].join("\n")
		const read = linksWhole(kept, link)
		assert.strictEqual(
			read,
			kept.replace("See [KIR-2](/issue/KIR-2).", "See [KIR-2](https://app.example/issue/KIR-2)."),
		)
		assert.strictEqual(linksOwn(read, link), kept)
		const written = kept.replace(
			"See [KIR-2](/issue/KIR-2).",
			"See [KIR-2](https://app.example/issue/KIR-2).",
		)
		assert.strictEqual(linksOwn(written, link), kept)
	})
})
