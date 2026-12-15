import { assert, describe, it } from "vitest"
import { backup, restore } from "../src/Backup.ts"
import { Schema } from "effect"
import { settled, toMarkdown } from "../src/Body.ts"
import type { Op } from "../src/Body.ts"
import { makeBoard } from "../src/Board.ts"
import { SITTING_OPS } from "../src/DocBody.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { rows } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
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

	it("a sitting of ops closes ten minutes after it began: writing on is a line of its own", () => {
		const { made } = board()
		const [one] = made.docs.editBody("d", 0, [], ada(), "r").items
		let seq = 1
		let words = "One."
		// a change a minute for seven minutes: one sitting
		for (let minute = 0; minute <= 7; minute += 1) {
			const next = `One, ${minute}.`
			seq = made.docs.editBody(
				"d",
				seq,
				[set(`o${minute}`, one?.id ?? "", words, next)],
				ada((10 + minute) * MINUTE),
				`k${minute}`,
			).seq
			words = next
		}
		assert.lengthOf(lines(made), 1)
		made.docs.editBody(
			"d",
			seq,
			[set("o8", one?.id ?? "", words, "One, last.")],
			ada(21 * MINUTE),
			"k8",
		)
		assert.lengthOf(lines(made), 2)
		// a revert of the latest takes back only the last change
		made.undo(lines(made).at(-1)?.seq ?? 0, ada(22 * MINUTE), "u")
		assert.strictEqual(made.docs.get("d")?.text, "One, 7.\n\nTwo.\n")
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

/** The text the doc's items make, or null when it has no item rows. */
const itemsText = (sql: Sql, id: string): string | null => {
	const found = rows(
		sql,
		Schema.Struct({
			id: Schema.String,
			kind: Schema.String,
			place: Schema.String,
			content: Schema.String,
			deleted: Schema.String,
			gap: Schema.String,
		}),
		"SELECT item AS id, kind, place, content, deleted, gap FROM doc_items WHERE doc = ?",
		id,
	)
	return found.length === 0
		? null
		: toMarkdown({ items: new Map(found.map((item) => [item.id, item])), log: [] })
}

describe("the items never go stale", () => {
	it("after every way a doc's text is written, the items make that text or there are none", () => {
		const { made, sql } = board("One.\n\nTwo.\n")
		const text = () => made.docs.get("d")?.text ?? ""
		const digest = () => made.docs.get("d")?.body ?? ""
		const inStep = (after: string) => {
			const made = itemsText(sql, "d")
			assert.isTrue(
				made === null || made === settled(text()),
				`${after}: items say ${JSON.stringify(made)}, the text is ${JSON.stringify(text())}`,
			)
		}
		// a person writing through the door: a bot writes a person's doc only by suggesting
		const bot: Actor = { by: ADA, kind: "person", for: ADA, door: "mcp", at: 20_000 }
		inStep("created")
		// a screen's save of the whole text, before the doc has items
		made.docs.save("d", digest(), "One.\n\nTwo, saved.\n", ada(1000), "s1")
		inStep("saved with no items")
		// the items are made, and ops change them
		const [one] = made.docs.editBody("d", 0, [], ada(2000), "r").items
		assert.isNotNull(itemsText(sql, "d"))
		made.docs.editBody("d", 1, [set("o1", one?.id ?? "", "One.", "One, by op.")], ada(2100), "e1")
		inStep("edited by ops")
		// a screen's save of the whole text
		made.docs.save("d", digest(), "One, by op.\n\n# A heading\n\nTwo, saved.\n", ben(5000), "s2")
		inStep("saved by a screen")
		// the door's save
		made.docs.save("d", digest(), "Rewritten by a bot.\n", bot, "s3")
		inStep("saved through the door")
		// text as a bot may space it: a loose list, extra blank lines, code against a
		// paragraph, no newline at the end
		const loose = "\n# Plan\n\n\n- a\n\n- b\ntext\n```\ncode\n```\nmore\n\n1. one\n2. two"
		made.docs.save("d", digest(), loose, { ...bot, at: 21_000 }, "s3b")
		assert.strictEqual(text(), loose)
		assert.strictEqual(itemsText(sql, "d"), settled(loose))
		inStep("saved through the door, spaced its own way")
		// an undo of that save
		const last = made.history("doc", "d").findLast((line) => line.field === "body")
		made.undo(last?.seq ?? 0, ada(30_000), "u1")
		inStep("undone")
		assert.include(text(), "A heading")
		// a version brought back: its text saved again
		const first = made.docs.versions("d").at(-1)
		const earlier = made.docs.version("d", first?.digest ?? "")?.text ?? ""
		made.docs.save("d", digest(), earlier, ada(40_000), "s4")
		inStep("a version brought back")
		// going back to how the doc was after its first line
		const [created] = made.history("doc", "d")
		made.goBack.run("doc", "d", created?.seq ?? 0, ada(50_000), "g1")
		inStep("gone back")
		// put away and brought back
		made.docs.edit("d", "archived", false, true, ada(60_000), "a1")
		inStep("archived")
		made.docs.edit("d", "archived", true, false, ada(61_000), "a2")
		inStep("restored")
		// every edit above undone as one
		made.undoLast(ada(70_000), 55_000, "ul")
		inStep("the last changes undone")
		if (made.docs.get("d")?.archived === true) {
			made.docs.edit("d", "archived", true, false, ada(75_000), "a3")
		}
		// and the items still take an edit that lands in the text
		const now = made.docs.editBody("d", 0, [], ada(80_000), "r2")
		const target = now.items.find((item) => item.deleted === "")
		const after = made.docs.editBody(
			"d",
			now.seq,
			[set("o9", target?.id ?? "", target?.content ?? "", "Last words.")],
			ada(80_100),
			"e9",
		)
		assert.include(after.doc.text, "Last words.")
		inStep("edited again")
	})

	it("a doc brought in by an import or a backup has no items until it is edited", () => {
		const { made, sql } = board()
		made.docs.editBody("d", 0, [], ada(), "r")
		const taken = backup(sql)
		const fresh = memory()
		const other = makeBoard(fresh)
		restore(fresh, taken)
		assert.isNull(itemsText(fresh, "d"))
		other.docs.create(
			{ id: "imported", title: "Brought in", text: "From elsewhere.\n" },
			ada(9000),
			"i1",
		)
		assert.isNull(itemsText(fresh, "imported"))
	})
})

describe("a version brought back", () => {
	it("is a line of its own, so the text it replaced is kept and can be undone to", () => {
		const { made } = board("First.\n")
		const body = () => made.docs.get("d")?.body ?? ""
		const first = body()
		// typed for a while: one sitting
		made.docs.save("d", body(), "First.\n\nMore.\n", ada(1000), "s1")
		made.docs.save("d", body(), "First.\n\nMore, and more.\n", ada(2000), "s2")
		assert.lengthOf(lines(made), 1)
		// the first version brought back, moments later, by the same person
		made.docs.save("d", body(), "First.\n", ada(3000), "back", true)
		assert.strictEqual(body(), first)
		assert.lengthOf(lines(made), 2)
		// what was typed is still a kept version
		const kept = made.docs
			.versions("d")
			.map((version) => made.docs.version("d", version.digest)?.text)
		assert.include(kept, "First.\n\nMore, and more.\n")
		// and undoing the bring-back puts it back
		made.undo(lines(made).at(-1)?.seq ?? 0, ada(4000), "undo")
		assert.strictEqual(made.docs.get("d")?.text, "First.\n\nMore, and more.\n")
	})
})

describe("undoing a line of a doc that has moved on", () => {
	const three = "One.\n\nTwo.\n\nThree.\n"

	it("puts back the blocks nobody changed since and leaves the rest, as a line that names the first", () => {
		const { made } = board(three)
		const body = () => made.docs.get("d")?.body ?? ""
		// a bot's line rewords the first and the last block
		made.docs.save(
			"d",
			body(),
			"One, reworded.\n\nTwo.\n\nThree, reworded.\n",
			ada(20 * 60_000),
			"s1",
		)
		const bots = lines(made).at(-1)?.seq ?? 0
		// much later, someone rewords the last block again and adds one
		made.docs.save(
			"d",
			body(),
			"One, reworded.\n\nTwo.\n\nThree, reworded twice.\n\nFour.\n",
			ada(60 * 60_000),
			"s2",
		)
		const undone = made.undo(bots, ada(90 * 60_000), "undo")
		assert.deepStrictEqual(undone, {
			type: "doc",
			record: "d",
			left: 1,
			line: lines(made).at(-1)?.seq ?? -1,
		})
		assert.strictEqual(
			made.docs.get("d")?.text,
			"One.\n\nTwo.\n\nThree, reworded twice.\n\nFour.\n",
		)
		assert.strictEqual(lines(made).at(-1)?.undoes, bots)
		// sent again, it is the same undo, not a second one
		made.undo(bots, ada(91 * 60_000), "undo")
		assert.lengthOf(lines(made), 3)
	})

	// a doc's undo goes by its blocks, not by a canvas's parts: a block someone took away since
	// is not brought back by an undo of a change to it
	it("refuses an undo of a change to a block someone deleted since, and does not bring it back", () => {
		const { made } = board(three)
		const body = () => made.docs.get("d")?.body ?? ""
		made.docs.save("d", body(), "One, reworded.\n\nTwo.\n\nThree.\n", ada(20 * 60_000), "s1")
		const mine = lines(made).at(-1)?.seq ?? 0
		// much later, someone deletes that block
		made.docs.save("d", body(), "Two.\n\nThree.\n", ada(60 * 60_000), "s2")
		assert.throws(() => made.undo(mine, ada(90 * 60_000), "undo"), /Someone changed this since/u)
		assert.strictEqual(made.docs.get("d")?.text, "Two.\n\nThree.\n")
	})

	it("is exact, with nothing left, when the doc has not moved on", () => {
		const { made } = board(three)
		made.docs.save(
			"d",
			made.docs.get("d")?.body ?? "",
			"One.\n\nTwo, reworded.\n\nThree.\n",
			ada(1000),
			"s1",
		)
		const undone = made.undo(lines(made).at(-1)?.seq ?? 0, ada(2000), "undo")
		assert.deepStrictEqual(undone, {
			type: "doc",
			record: "d",
			line: lines(made).at(-1)?.seq ?? -1,
		})
		assert.strictEqual(made.docs.get("d")?.text, three)
	})

	it("is refused as changed when nothing the line did still stands", () => {
		const { made } = board(three)
		const body = () => made.docs.get("d")?.body ?? ""
		made.docs.save("d", body(), "One, reworded.\n\nTwo.\n\nThree.\n", ada(20 * 60_000), "s1")
		const first = lines(made).at(-1)?.seq ?? 0
		made.docs.save("d", body(), "One, reworded twice.\n\nTwo.\n\nThree.\n", ada(60 * 60_000), "s2")
		let tag = "none"
		try {
			made.undo(first, ada(90 * 60_000), "undo")
		} catch (error) {
			tag = isRefused(error) ? error.tag : String(error)
		}
		assert.strictEqual(tag, "Changed")
		assert.strictEqual(made.docs.get("d")?.text, "One, reworded twice.\n\nTwo.\n\nThree.\n")
	})

	it("keeps the items of the blocks it did not touch", () => {
		const { made } = board(three)
		const body = () => made.docs.get("d")?.body ?? ""
		const itemsNow = () => made.docs.editBody("d", 0, [], ada(1), `r${Math.random()}`).items
		made.docs.save("d", body(), "One, reworded.\n\nTwo.\n\nThree.\n", ada(20 * 60_000), "s1")
		const first = lines(made).at(-1)?.seq ?? 0
		made.docs.save("d", body(), "One, reworded.\n\nTwo.\n\nThree, later.\n", ada(60 * 60_000), "s2")
		const before = itemsNow().map((item) => item.id)
		made.undo(first, ada(90 * 60_000), "undo")
		assert.deepStrictEqual(
			itemsNow().map((item) => item.id),
			before,
		)
	})
})

describe("a toggle and a column", () => {
	const TOGGLE = "- More <!-- block: toggle -->"
	const INSIDE = "Ship it. <!-- block: indent=1 column=1 color=red -->"
	const TEXT = `${TOGGLE}\n\n${INSIDE}\n\nAfter.\n`

	it("keep their items and their notes through an edit, its undo and a whole save", () => {
		const { made } = board(TEXT)
		const items = made.docs.editBody("d", 0, [], ada(), "r").items
		assert.deepStrictEqual(
			items.map(({ kind, content }) => [kind, content]),
			[
				["listItem", TOGGLE],
				["paragraph", INSIDE],
				["paragraph", "After."],
			],
		)
		const inside = items[1]?.id ?? ""
		const reworded = INSIDE.replace("Ship it.", "Ship it now.")
		const edited = made.docs.editBody(
			"d",
			1,
			[set("o1", inside, INSIDE, reworded, true)],
			ada(2000),
			"k1",
		)
		assert.strictEqual(edited.doc.text, TEXT.replace("Ship it.", "Ship it now."))
		made.undo(lines(made)[0]?.seq ?? 0, ada(3000), "undo")
		const now = made.docs.editBody("d", 0, [], ada(4000), "r2")
		assert.strictEqual(now.doc.text, TEXT)
		assert.deepStrictEqual(
			now.items.map((item) => item.id),
			items.map((item) => item.id),
		)
	})

	it("a page from before they were written can't lose them: its escaped note is the note again", () => {
		const { made } = board(`${TEXT}\nA <u>fine</u> line.\n`)
		made.docs.editBody("d", 0, [], ada(), "r")
		// in the text's order, which is not the order a read's items come in
		const items = made.docs.blocks("d")
		const at = (index: number) => items[index]?.id ?? ""
		const was = (index: number) => items[index]?.content ?? ""
		const edited = made.docs.editBody(
			"d",
			1,
			[
				// what that page's editor writes of words it read the note as
				set("o1", at(0), was(0), String.raw`- More! \<!-- block: toggle --\>`, true),
				set(
					"o2",
					at(1),
					was(1),
					String.raw`Ship. \<!-- block: indent=1 column=1 color=red --\>`,
					true,
				),
				// a note the block never had is words someone typed
				set("o3", at(2), was(2), String.raw`After \<!-- block: toggle --\>`, true),
				set("o4", at(3), was(3), String.raw`A \<u\>finer\</u\> line.`, true),
			],
			ada(2000),
			"k1",
		)
		assert.strictEqual(
			edited.doc.text,
			[
				"- More! <!-- block: toggle -->",
				"Ship. <!-- block: indent=1 column=1 color=red -->",
				String.raw`After \<!-- block: toggle --\>`,
				"A <u>finer</u> line.\n",
			].join("\n\n"),
		)
	})

	it("a suggestion inside them finds its block, and taking it keeps the rest", () => {
		const { made } = board(TEXT)
		const block = made.docs.blocks("d")[1]?.id ?? ""
		const bot: Actor = { by: "agent_a", kind: "agent", for: ADA, door: "mcp", at: 2000 }
		const markdown = INSIDE.replace("Ship it.", "Ship it now.")
		const { hunks } = made.suggestions.suggest(
			{ id: "s", doc: "d", summary: "Sooner", edits: [{ _tag: "Replace", block, markdown }] },
			bot,
		)
		assert.deepStrictEqual([hunks[0]?.was, hunks[0]?.markdown], [INSIDE, markdown])
		made.suggestions.accept("s", 0, false, ada(3000), "a")
		assert.strictEqual(made.docs.get("d")?.text, TEXT.replace("Ship it.", "Ship it now."))
		assert.strictEqual(made.docs.blocks("d")[1]?.id, block)
	})
})
