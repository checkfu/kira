import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { lineHolding, markedParts } from "../src/DocLine.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const ada = person(ADA, 1)

describe("the line a search shows under a doc's title", () => {
	it("marks final sigma in a partial match without changing the spelling", () => {
		assert.deepStrictEqual(markedParts("κόσμος", "ΟΣ"), [
			{ text: "κόσμ", marked: false },
			{ text: "ος", marked: true },
		])
		assert.deepStrictEqual(markedParts("ΚΟΣΜΟΣ", "κοσ"), [
			{ text: "ΚΟΣ", marked: true },
			{ text: "ΜΟΣ", marked: false },
		])
	})

	it("is the first line that holds each word asked, as the person reads it", () => {
		const text = "# Plan\n\nWe ship on Friday.\n- [ ] Book the room for the launch\n> launch notes"
		assert.strictEqual(lineHolding(text, "launch"), "Book the room for the launch")
		assert.strictEqual(lineHolding(text, "LAUNCH room"), "Book the room for the launch")
		// a line holding only some of the words stands in when none holds all
		assert.strictEqual(lineHolding(text, "friday room"), "We ship on Friday.")
		assert.isUndefined(lineHolding(text, "nothing here"))
		assert.isUndefined(lineHolding(text, "  "))
	})

	it("drops the marks markdown puts before a line, and keeps a long line to the words asked", () => {
		assert.strictEqual(lineHolding("## A heading with words", "words"), "A heading with words")
		assert.strictEqual(lineHolding("1. First step", "first"), "First step")
		const long = `${"a ".repeat(100)}needle ${"b ".repeat(100)}`
		const line = lineHolding(long, "needle")
		assert.isDefined(line)
		assert.isTrue(line?.includes("needle"))
		assert.isTrue((line?.length ?? 0) <= 130)
		assert.isTrue(line?.startsWith("…") && line.endsWith("…"))
	})

	it("is cut into the parts that are the words asked and those that are not", () => {
		assert.deepStrictEqual(markedParts("Book the room for the Launch", "launch room"), [
			{ text: "Book the ", marked: false },
			{ text: "room", marked: true },
			{ text: " for the ", marked: false },
			{ text: "Launch", marked: true },
		])
		assert.deepStrictEqual(markedParts("nothing", "zzz"), [{ text: "nothing", marked: false }])
		assert.deepStrictEqual(markedParts("a+b", "+"), [
			{ text: "a", marked: false },
			{ text: "+", marked: true },
			{ text: "b", marked: false },
		])
	})

	it("marks the original word after a letter that grows in lowercase", () => {
		assert.deepStrictEqual(markedParts("İzmir Atlas🚀", "atlas"), [
			{ text: "İzmir ", marked: false },
			{ text: "Atlas", marked: true },
			{ text: "🚀", marked: false },
		])
	})

	it("keeps the match and whole characters at both edges of a long preview", () => {
		const text = `${"İ".repeat(150)}🚀${"a".repeat(39)}atlas${"b".repeat(74)}🚀${"c".repeat(90)}`
		assert.strictEqual(lineHolding(text, "atlas"), `…${"a".repeat(39)}atlas${"b".repeat(74)}…`)
	})

	it("comes with a doc a search found by its text, and not with one found by its title only", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", ada)
		board.docs.create(
			{ id: "d1", title: "Plan", text: "Intro\n\nBook the room for the launch" },
			ada,
			"d1",
		)
		board.docs.create({ id: "d2", title: "Launch", text: "Nothing of it" }, ada, "d2")
		const found = board.search("launch", 5, ADA).docs
		assert.deepStrictEqual(
			found.map((doc): [string, string | undefined] => [
				doc.id,
				"line" in doc ? doc.line : undefined,
			]),
			[
				["d2", undefined],
				["d1", "Book the room for the launch"],
			],
		)
	})
})
