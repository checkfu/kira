import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { formatProblems } from "../src/AutomationFormat.ts"
import { mentionsByEmail, mentionsIn } from "../src/Notices.ts"
import { withoutKeys } from "../src/Scrubbed.ts"
import { secretsIn } from "../src/SecretRefs.ts"
import { cautionsIn } from "../src/SkillImport.ts"
import { onOneLineText, person } from "../src/Values.ts"
import { hiddenHeader } from "../src/WebHeaders.ts"
import { memory } from "./sqlite.ts"

// A workspace does one thing at a time, so a text made to be slow would hold up everyone in it. Each
// reader here is given one: the same few letters over and over, with what would end them left out. A
// reader that goes through the text once takes a few milliseconds; one that starts over from every
// place in it takes seconds.

const LONG = 100_000
const over = (words: string, length = LONG) => words.repeat(Math.ceil(length / words.length))

const MEMBERS = [
	{ email: "ada@example.com", name: "Ada" },
	{ email: "byron@example.com", name: "Ada Byron" },
]

const READERS: ReadonlyArray<readonly [name: string, read: () => void]> = [
	["a text whose keys are hidden: names", () => withoutKeys(over("token:"))],
	["a text whose keys are hidden: what closes one", () => withoutKeys(over("key=)))"))],
	["a text whose keys are hidden: signed tokens", () => withoutKeys(over("eyJ-"))],
	["the secrets a text names", () => secretsIn(over("{{secrets."))],
	["a header", () => hiddenHeader("x-other", over("{{", 4000))],
	["a template", () => formatProblems(over("{{"))],
	["a title on one line", () => onOneLineText(`a${over(" ")}b`)],
	["a skill's text", () => cautionsIn(over("curl ", 1_000_000))],
	["who a message names", () => mentionsIn(over("@Ada "), MEMBERS)],
	["a message, those it names by their emails", () => mentionsByEmail(over("@Ada "), MEMBERS)],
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

	it("writes the longer of two names at one place, once", () => {
		assert.strictEqual(
			mentionsByEmail("Thanks @Ada Byron, and @Ada.", MEMBERS),
			"Thanks @byron@example.com, and @ada@example.com.",
		)
	})

	it("searches a text of one letter for words as long as an agent may send", () => {
		const board = makeBoard(memory())
		const ada = person("ada@example.com", 1)
		board.people.join("ada@example.com", "Ada", ada)
		board.issues.file({ id: "i1", title: "Dashes", description: over("-") }, ada, "k1")
		board.issues.file({ id: "i2", title: "Letters", description: over("a") }, ada, "k2")
		const from = performance.now()
		const found = board.search(over("a"), 20, "ada@example.com")
		board.search(over("-"), 20, "ada@example.com")
		assert.isBelow(performance.now() - from, 2000)
		assert.deepStrictEqual(
			found.issues.map((issue) => issue.id),
			["i2"],
		)
	})

	it("searches a table's rows for the same words over and over", () => {
		const board = makeBoard(memory())
		const ada = person("ada@example.com", 1)
		board.people.join("ada@example.com", "Ada", ada)
		board.tables.create({ id: "t1", title: "Rows" }, ada, "t1")
		board.tables.addField("t1", { id: "name", name: "Name", kind: "text" }, ada, "f1")
		for (let at = 0; at < 300; at += 1) {
			board.tables.addRow(
				{ id: `r${at}`, table: "t1", cells: { name: `a b ${at}` } },
				ada,
				`r${at}`,
			)
		}
		const from = performance.now()
		const found = board.tables.found("a b 7 ".repeat(5000), 200)
		assert.isBelow(performance.now() - from, 1000)
		assert.isTrue(found.some((row) => row.id === "r7"))
		assert.isFalse(found.some((row) => row.id === "r8"))
	})
})
