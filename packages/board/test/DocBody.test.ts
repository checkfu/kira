import { assert, describe, it } from "vitest"
import { backup, restore } from "../src/Backup.ts"
import type { Op } from "../src/Body.ts"
import { makeBoard } from "../src/Board.ts"
import { SITTING_OPS } from "../src/DocBody.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A doc's body edited by ops on a real board: the text, the history and the items stay in step.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at = 1000): Actor => person(ADA, at)
const ben = (at = 1000): Actor => person(BEN, at)
const MINUTE = 60_000

const board = (text = "One.\n\nTwo.\n") => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.docs.create({ id: "d", title: "Plan", text }, ada(10), "create")
	return { made, sql }
}

const set = (id: string, item: string, before: string, after: string, strict = false): Op => ({
	id,
	item,
	action: "set",
	slot: "content",
	before,
	after,
	...(strict ? { strict: true } : {}),
})

const lines = (made: ReturnType<typeof board>["made"]) =>
	made.history("doc", "d").filter((line) => line.field === "body")

describe("a doc's body, edited by ops", () => {
	it("makes its items from its text when first read, and reading changes nothing", () => {
		const { made } = board()
		const read = made.docs.editBody("d", 0, [], ada(), "r1")
		assert.deepStrictEqual(
			read.items.map(({ kind, content }) => ({ kind, content })),
			[
				{ kind: "paragraph", content: "One." },
				{ kind: "paragraph", content: "Two." },
			],
		)
		assert.strictEqual(read.doc.text, "One.\n\nTwo.\n")
		assert.lengthOf(lines(made), 0)
		// the same items the next time
		assert.deepStrictEqual(made.docs.editBody("d", 0, [], ben(), "r2").items, read.items)
	})

	it("an op rewrites the text, and a sitting's ops are one line of history", () => {
		const { made } = board()
		const [one, two] = made.docs.editBody("d", 0, [], ada(), "r").items
		const first = made.docs.editBody(
			"d",
			1,
			[set("o1", one?.id ?? "", "One.", "One, changed.")],
			ada(2000),
			"k1",
		)
		assert.deepStrictEqual(first.outcomes, ["applied"])
		assert.strictEqual(first.doc.text, "One, changed.\n\nTwo.\n")
		const second = made.docs.editBody(
			"d",
			first.seq,
			[set("o2", two?.id ?? "", "Two.", "Two, too.")],
			ada(3000),
			"k2",
		)
		assert.strictEqual(second.doc.text, "One, changed.\n\nTwo, too.\n")
		assert.strictEqual(made.docs.get("d")?.text, second.doc.text)
		assert.lengthOf(lines(made), 1)
		// what the second call lacked: only the item it changed
		assert.deepStrictEqual(
			second.items.map((item) => item.content),
			["Two, too."],
		)
	})

	it("an op sent again does nothing, and writes no second line", () => {
		const { made } = board()
		const [one] = made.docs.editBody("d", 0, [], ada(), "r").items
		const op = set("o1", one?.id ?? "", "One.", "One, changed.")
		made.docs.editBody("d", 1, [op], ada(2000), "k1")
		const again = made.docs.editBody("d", 1, [op], ada(2500), "k1")
		assert.deepStrictEqual(again.outcomes, ["nothing"])
		assert.strictEqual(again.doc.text, "One, changed.\n\nTwo.\n")
		assert.lengthOf(lines(made), 1)
	})

	it("two people edit different blocks and neither is refused", () => {
		const { made } = board()
		const [one, two] = made.docs.editBody("d", 0, [], ada(), "r").items
		made.docs.editBody("d", 1, [set("a1", one?.id ?? "", "One.", "Ada's.")], ada(2000), "k1")
		const bens = made.docs.editBody(
			"d",
			1,
			[set("b1", two?.id ?? "", "Two.", "Ben's.")],
			ben(2100),
			"k2",
		)
		assert.deepStrictEqual(bens.outcomes, ["applied"])
		assert.strictEqual(bens.doc.text, "Ada's.\n\nBen's.\n")
		// Ben had not seen Ada's block: he is told it
		assert.sameMembers(
			bens.items.map((item) => item.content),
			["Ada's.", "Ben's."],
		)
		// another author's edit began a new sitting: two lines
		assert.lengthOf(lines(made), 2)
	})

	it("an op from a sitting that has ended is Changed, never applied a second time", () => {
		const { made } = board()
		const [one] = made.docs.editBody("d", 0, [], ada(), "r").items
		const id = one?.id ?? ""
		const old = set("o1", id, "One.", "First.")
		made.docs.editBody("d", 1, [old], ada(2000), "k1")
		// a later sitting writes over the same block
		const later = made.docs.editBody(
			"d",
			2,
			[set("o2", id, "First.", "Second.")],
			ada(2000 + 11 * MINUTE),
			"k2",
		)
		assert.strictEqual(later.doc.text, "Second.\n\nTwo.\n")
		// the first op arrives again, as it was first sent
		const retried = made.docs.editBody("d", 1, [old], ada(2000 + 12 * MINUTE), "k1")
		assert.deepStrictEqual(retried.outcomes, ["Changed"])
		assert.strictEqual(retried.doc.text, "Second.\n\nTwo.\n")
		// and its sender is told the whole body, to begin again from
		assert.isTrue(retried.whole)
		assert.deepStrictEqual(
			retried.items.map((item) => item.content),
			["Second.", "Two."],
		)
	})

	it("a strict op whose block moved on is Changed", () => {
		const { made } = board()
		const [one] = made.docs.editBody("d", 0, [], ada(), "r").items
		const id = one?.id ?? ""
		made.docs.editBody("d", 1, [set("o1", id, "One.", "Mine.")], ada(2000), "k1")
		const strict = made.docs.editBody(
			"d",
			1,
			[set("o2", id, "One.", "Stale.", true)],
			ada(2100),
			"k2",
		)
		assert.deepStrictEqual(strict.outcomes, ["Changed"])
		assert.strictEqual(strict.doc.text, "Mine.\n\nTwo.\n")
	})

	it("a text saved whole changes only the items that differ, and ends the sitting", () => {
		const { made } = board()
		const before = made.docs.editBody("d", 0, [], ada(), "r")
		const doc = made.docs.get("d")
		made.docs.save("d", doc?.body ?? "", "One.\n\nTwo, by the door.\n\nThree.\n", ben(5000), "save")
		const after = made.docs.editBody("d", before.seq, [], ada(6000), "r2")
		assert.isTrue(after.whole)
		assert.deepStrictEqual(
			after.items.map((item) => item.content),
			["One.", "Two, by the door.", "Three."],
		)
		// the blocks that were there keep their items
		assert.deepStrictEqual(
			after.items.slice(0, 2).map((item) => item.id),
			before.items.map((item) => item.id),
		)
	})

	it("an undo of the sitting puts the items back with the text", () => {
		const { made } = board()
		const [one] = made.docs.editBody("d", 0, [], ada(), "r").items
		made.docs.editBody("d", 1, [set("o1", one?.id ?? "", "One.", "Changed.")], ada(2000), "k1")
		const [line] = lines(made)
		made.undo(line?.seq ?? 0, ada(3000), "undo")
		const now = made.docs.editBody("d", 0, [], ada(4000), "r2")
		assert.strictEqual(now.doc.text, "One.\n\nTwo.\n")
		assert.deepStrictEqual(
			now.items.map((item) => item.content),
			["One.", "Two."],
		)
		assert.strictEqual(now.items[0]?.id, one?.id)
	})

	it("ArchivedTakesNoEdits: an archived doc refuses ops and still reads", () => {
		const { made } = board()
		const [one] = made.docs.editBody("d", 0, [], ada(), "r").items
		made.docs.edit("d", "archived", false, true, ada(2000), "archive")
		try {
			made.docs.editBody("d", 1, [set("o1", one?.id ?? "", "One.", "No.")], ada(3000), "k1")
			assert.fail("an archived doc took an edit")
		} catch (error) {
			assert.strictEqual(isRefused(error) ? error.tag : String(error), "Archived")
		}
		assert.lengthOf(made.docs.editBody("d", 0, [], ada(3000), "r2").items, 2)
	})

	it("a sitting holds 500 ops at most: the next edit begins a new line", () => {
		const { made } = board()
		const [one] = made.docs.editBody("d", 0, [], ada(), "r").items
		const id = one?.id ?? ""
		let seq = 1
		let text = "One."
		for (let index = 0; index <= SITTING_OPS; index += 1) {
			const next = `Edit ${index}.`
			seq = made.docs.editBody(
				"d",
				seq,
				[set(`o${index}`, id, text, next)],
				ada(2000 + index),
				`k${index}`,
			).seq
			text = next
		}
		assert.lengthOf(lines(made), 2)
	})

	it("a doc holds 512 KB of text at most, by ops as by a save", () => {
		const { made } = board()
		const [one] = made.docs.editBody("d", 0, [], ada(), "r").items
		try {
			made.docs.editBody(
				"d",
				1,
				[set("o1", one?.id ?? "", "One.", "x".repeat(513 * 1024))],
				ada(2000),
				"k1",
			)
			assert.fail("too much text was kept")
		} catch (error) {
			assert.strictEqual(isRefused(error) ? error.tag : String(error), "BadInput")
		}
		// nothing of the refused edit stays
		assert.strictEqual(made.docs.editBody("d", 0, [], ada(), "r2").doc.text, "One.\n\nTwo.\n")
	})

	it("a backup carries the text alone, and a restored doc makes its items from it", () => {
		const { made, sql } = board()
		const [one] = made.docs.editBody("d", 0, [], ada(), "r").items
		made.docs.editBody("d", 1, [set("o1", one?.id ?? "", "One.", "Kept.")], ada(2000), "k1")
		const taken = backup(sql)
		assert.notProperty(taken.tables, "doc_items")
		const fresh = memory()
		const other = makeBoard(fresh)
		restore(fresh, taken)
		const read = other.docs.editBody("d", 0, [], ada(9000), "r")
		assert.deepStrictEqual(
			read.items.map((item) => item.content),
			["Kept.", "Two."],
		)
	})
})
