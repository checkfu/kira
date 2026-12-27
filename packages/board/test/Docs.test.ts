import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { digestOf, layoutOf, layoutText } from "../src/Docs.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINUTE = 60_000
const ada = (at = 1000): Actor => person(ADA, at)
const ben = (at = 1000): Actor => person(BEN, at)
const claude = (at: number, more: Partial<Actor> = {}): Actor => ({
	by: "agent_claude",
	kind: "agent",
	for: ADA,
	door: "mcp",
	at,
	...more,
})

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BEN, person(ADA, 1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	return made
}
let keys = 0
const key = () => `d${++keys}`
const tagOf = (work: () => void) => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}
const bodyLines = (made: ReturnType<typeof board>, id: string) =>
	made.activity("doc", id).filter((line) => line.field === "body")

const tree = () => {
	const made = board()
	const { docs } = made
	docs.create(
		{ id: "top", title: "Trip", text: "See [@Bags](/doc/bags) and [x](/doc/else)." },
		ada(),
		key(),
	)
	docs.create({ id: "bags", title: "Bags", text: `For @${BEN}.`, home: "doc:top" }, ada(), key())
	docs.create(
		{ id: "list", title: "List", text: "Back to [@Trip](/doc/top).", home: "doc:bags" },
		ada(),
		key(),
	)
	docs.create({ id: "old", title: "Old", home: "doc:top" }, ada(), key())
	docs.create({ id: "under-old", title: "Under old", home: "doc:old" }, ada(), key())
	docs.edit("old", "archived", false, true, ada(), key())
	return made
}

describe("a copy of a doc with docs inside it", () => {
	const copy = {
		id: "new",
		title: "Trip copy",
		text: "See [@Bags](/doc/bags) and [x](/doc/else).",
		copyOf: "top",
		inside: true,
	}

	it("has them all in their places, its links to them going to the copies", () => {
		const made = tree()
		const told = made.notices.inbox(BEN).entries.length
		assert.isAbove(told, 0)
		const again = key()
		made.docs.create(copy, ada(), again)
		made.docs.create(copy, ada(), again)
		const copies = made.docs.list({}).filter((doc) => doc.id.startsWith("new"))
		assert.deepStrictEqual(
			copies.map((doc) => [doc.id, doc.title, doc.home]),
			[
				["new", "Trip copy", null],
				["new-1", "Bags", "doc:new"],
				["new-2", "List", "doc:new-1"],
			],
		)
		assert.strictEqual(made.docs.get("new")?.text, "See [@Bags](/doc/new-1) and [x](/doc/else).")
		assert.strictEqual(made.docs.get("new-2")?.text, "Back to [@Trip](/doc/new).")
		// the docs copied are as they were, and nobody they name is told again
		assert.strictEqual(made.docs.get("list")?.text, "Back to [@Trip](/doc/top).")
		assert.strictEqual(made.notices.inbox(BEN).entries.length, told)
	})

	it("is made whole or not at all: one put where it would nest too deep leaves nothing", () => {
		const { docs } = tree()
		docs.create({ id: "a", title: "A" }, ada(), key())
		docs.create({ id: "b", title: "B", home: "doc:a" }, ada(), key())
		docs.create({ id: "c", title: "C", home: "doc:b" }, ada(), key())
		const before = docs.list({}).length
		assert.strictEqual(
			tagOf(() => docs.create({ ...copy, home: "doc:c" }, ada(), key())),
			"BadInput",
		)
		assert.strictEqual(docs.list({}).length, before)
	})
})

describe("docs", () => {
	it("is made with a title and text, read back whole, and found by words of either", () => {
		const { docs } = board()
		const made = docs.create(
			{ id: "d", title: "Launch plan", text: "Ship on Friday." },
			ada(),
			key(),
		)
		assert.deepStrictEqual(
			[made.title, made.text, made.body, made.home, made.project, made.createdBy],
			["Launch plan", "Ship on Friday.", digestOf("Ship on Friday."), null, null, ADA],
		)
		assert.deepStrictEqual(
			docs.list({ text: "friday" }).map((doc) => doc.id),
			["d"],
		)
		assert.deepStrictEqual(
			docs.list({ text: "launch" }).map((doc) => doc.id),
			["d"],
		)
		assert.deepStrictEqual(docs.list({ text: "monday" }), [])
		// the same id again is refused; the same key again answers the first
		assert.strictEqual(
			tagOf(() => docs.create({ id: "d", title: "Other" }, ada(), key())),
			"IdTaken",
		)
	})

	it("saves the text whole against what the writer loaded: a save over someone else's is refused", () => {
		const made = board()
		const { docs } = made
		const first = docs.create({ id: "d", title: "Notes" }, ada(), key())
		const saved = docs.save("d", first.body, "Ada's words.", ada(2000), key())
		assert.strictEqual(saved.text, "Ada's words.")
		// Ben loaded the empty doc and saves over it: refused, and nothing is overwritten
		assert.strictEqual(
			tagOf(() => docs.save("d", first.body, "Ben's words.", ben(3000), key())),
			"Changed",
		)
		assert.strictEqual(docs.get("d")?.text, "Ada's words.")
		// history carries digests, never the text
		const [line] = bodyLines(made, "d")
		assert.deepStrictEqual([line?.was, line?.now], [first.body, digestOf("Ada's words.")])
		assert.notInclude(JSON.stringify(made.activity("doc", "d")), "Ada's words")
		// each kept version's text can be read back by its digest
		assert.deepStrictEqual(
			[docs.version("d", first.body)?.text, docs.version("d", saved.body)?.text],
			["", "Ada's words."],
		)
		assert.isUndefined(docs.version("d", digestOf("never saved")))
		// the same text again changes nothing; too much text is refused
		docs.save("d", saved.body, "Ada's words.", ada(4000), key())
		assert.strictEqual(bodyLines(made, "d").length, 1)
		assert.strictEqual(
			tagOf(() => docs.save("d", saved.body, "x".repeat(512 * 1024 + 1), ada(5000), key())),
			"BadInput",
		)
	})

	// Seen on a real chat for designs, and docs fold the same way: a bot's saves in one turn are one
	// line, and a turn its person starts after begins another, so an undo takes back that turn alone.
	it("a bot's saves are a line per turn its person starts, and undoing the newest keeps the one before", () => {
		const made = board()
		const { docs } = made
		const MAX = `agent_${"a".repeat(32)}`
		const max = (at: number): Actor => ({ by: MAX, kind: "agent", for: ADA, door: "mcp", at })
		made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(2), null)
		made.hosted.startChat({ id: "chat_0123456789ab", bot: MAX, text: "Write notes" }, ada(3))
		const start = docs.create({ id: "d", title: "Notes", text: "Before." }, max(4), key())
		const one = docs.save("d", start.body, "Intro.", max(5), key())
		// its person says something more: the next save is a new turn
		made.hosted.touched("chat_0123456789ab", MINUTE)
		docs.save("d", one.body, "Intro.\n\nRisks.", max(MINUTE + 5), key())
		assert.strictEqual(bodyLines(made, "d").length, 2)
		const newest = bodyLines(made, "d").at(-1)?.seq ?? 0
		made.undo(newest, ada(2 * MINUTE), key())
		assert.strictEqual(docs.get("d")?.text, "Intro.")
	})

	it("one person's saves within ten minutes of the first are one sitting: one line, and undo puts back what was before it", () => {
		const made = board()
		const { docs } = made
		const start = docs.create({ id: "d", title: "Notes", text: "Before." }, ada(), key())
		const firstKey = key()
		const one = docs.save("d", start.body, "Draft one.", ada(10 * MINUTE), firstKey)
		const two = docs.save("d", one.body, "Draft two.", ada(15 * MINUTE), key())
		// the first save sent again, after a later one rewrote its line: it answers, and changes nothing
		assert.strictEqual(
			docs.save("d", start.body, "Draft one.", ada(16 * MINUTE), firstKey).text,
			"Draft two.",
		)
		const three = docs.save("d", two.body, "Draft three.", ada(19 * MINUTE), key())
		assert.strictEqual(bodyLines(made, "d").length, 1)
		assert.deepStrictEqual(
			[bodyLines(made, "d")[0]?.was, bodyLines(made, "d")[0]?.now],
			[start.body, three.body],
		)
		// the drafts in between are kept no longer: only the text before the sitting and the text now
		assert.deepStrictEqual(
			docs
				.versions("d")
				.map((version) => version.digest)
				.toSorted((a, b) => a.localeCompare(b)),
			[start.body, three.body].toSorted((a, b) => a.localeCompare(b)),
		)
		// undo puts the whole sitting back, and the text follows the digest; undoing that brings it again
		const seq = bodyLines(made, "d")[0]?.seq ?? 0
		made.undo(seq, ada(25 * MINUTE), key())
		assert.strictEqual(docs.get("d")?.text, "Before.")
		const undone = bodyLines(made, "d").at(-1)?.seq ?? 0
		made.undo(undone, ada(26 * MINUTE), key())
		assert.strictEqual(docs.get("d")?.text, "Draft three.")
		// both ends of every line still standing are kept: an undo always finds its text
		assert.includeMembers(
			docs.versions("d").map((version) => version.digest),
			[start.body, three.body],
		)
		// a save after an undo, by someone else, or after ten quiet minutes is a new line
		const later = docs.save("d", three.body, "Much later.", ada(40 * MINUTE), key())
		const bens = docs.save("d", later.body, "Ben adds.", ben(41 * MINUTE), key())
		docs.save("d", bens.body, "Ada again.", ada(42 * MINUTE), key())
		assert.strictEqual(bodyLines(made, "d").length, 6)
		// a sitting that ends where it began leaves no line
		const fresh = docs.create({ id: "e", title: "Other", text: "Same." }, ada(50 * MINUTE), key())
		const changed = docs.save("e", fresh.body, "Different.", ada(51 * MINUTE), key())
		docs.save("e", changed.body, "Same.", ada(52 * MINUTE), key())
		assert.strictEqual(bodyLines(made, "e").length, 0)
		assert.strictEqual(docs.get("e")?.text, "Same.")
	})

	// SEEN: seven minutes of writing, one line more, and a revert of the latest edit emptied the doc
	it("a sitting closes ten minutes after it began, so writing on is a new line and a revert takes back only that", () => {
		const made = board()
		const { docs } = made
		const start = docs.create({ id: "d", title: "Spec", text: "" }, ada(), key())
		let body = start.body
		let text = ""
		// a line a minute for seven minutes: one sitting
		for (let minute = 0; minute <= 7; minute += 1) {
			text = `${text}Line ${minute}.\n\n`
			body = docs.save("d", body, text, ada((10 + minute) * MINUTE), key()).body
		}
		assert.strictEqual(bodyLines(made, "d").length, 1)
		const written = text
		// four minutes on, eleven after it began: a line of its own, though the last save was recent
		text = `${text}One more.\n\n`
		docs.save("d", body, text, ada(21 * MINUTE), key())
		assert.strictEqual(bodyLines(made, "d").length, 2)
		// the first line says when the sitting began
		assert.strictEqual(bodyLines(made, "d")[0]?.at, 10 * MINUTE)
		// the doc says it changed now
		assert.strictEqual(docs.get("d")?.updatedAt, 21 * MINUTE)
		// a revert of the latest takes back the one line more, never the whole doc
		made.undo(bodyLines(made, "d").at(-1)?.seq ?? 0, ada(22 * MINUTE), key())
		assert.strictEqual(docs.get("d")?.text, written)
	})

	it("a bot's sitting runs from its last save, and its line says when it last wrote", () => {
		const made = board()
		const { docs } = made
		// a bot writes the text of a doc its session made
		const start = docs.create({ id: "d", title: "Spec", text: "" }, claude(5 * MINUTE), key())
		const one = docs.save("d", start.body, "One.\n", claude(10 * MINUTE), key())
		const two = docs.save("d", one.body, "One.\n\nTwo.\n", claude(17 * MINUTE), key())
		docs.save("d", two.body, "One.\n\nTwo.\n\nThree.\n", claude(21 * MINUTE), key())
		assert.strictEqual(bodyLines(made, "d").length, 1)
		// its day is read by its latest change: a line dated from the start would hide later writing
		assert.strictEqual(bodyLines(made, "d")[0]?.at, 21 * MINUTE)
	})

	it("a revert of one person's edit never takes another's lines written in the same minutes", () => {
		const made = board()
		const { docs } = made
		const start = docs.create({ id: "d", title: "Spec", text: "Intro.\n\n" }, ada(), key())
		const adas = docs.save("d", start.body, "Intro.\n\nAda's goal.\n\n", ada(10 * MINUTE), key())
		const bens = docs.save(
			"d",
			adas.body,
			"Intro.\n\nAda's goal.\n\nBen's note.\n\n",
			ben(11 * MINUTE),
			key(),
		)
		docs.save(
			"d",
			bens.body,
			"Intro.\n\nAda's goal.\n\nBen's note.\n\nAda's second.\n\n",
			ada(12 * MINUTE),
			key(),
		)
		assert.strictEqual(bodyLines(made, "d").length, 3)
		made.undo(bodyLines(made, "d").at(-1)?.seq ?? 0, ada(13 * MINUTE), key())
		assert.strictEqual(docs.get("d")?.text, "Intro.\n\nAda's goal.\n\nBen's note.\n\n")
	})

	// SEEN: every New doc pressed and left stayed in the list as an empty "Untitled"
	it("removes a doc its maker opened and left untouched, and keeps one anything was done in", () => {
		const made = board()
		const { docs } = made
		const fresh = (id: string) => docs.create({ id, title: "Untitled", text: "" }, ada(), key())
		fresh("a")
		docs.discard("a", ada(2), key())
		assert.isUndefined(docs.get("a"))
		// only its maker removes it
		fresh("b")
		assert.strictEqual(
			tagOf(() => docs.discard("b", ben(2), key())),
			"Changed",
		)
		// written in, renamed, commented on, a doc put under it: each keeps it
		const typed = fresh("c")
		docs.save("c", typed.body, "Words.", ada(2), key())
		fresh("d")
		docs.edit("d", "title", "Untitled", "Plan", ada(2), key())
		docs.edit("d", "title", "Plan", "Untitled", ada(3), key())
		fresh("e")
		made.messages.post({ id: "m1", homeType: "doc", home: "e", body: "Hi" }, ben(2), key())
		fresh("f")
		docs.create({ id: "g", title: "Inside", text: "", home: "doc:f" }, ada(2), key())
		// a bot's, made for its person: about to be written in
		docs.create({ id: "h", title: "Untitled", text: "" }, claude(2), key())
		for (const id of ["c", "d", "e", "f", "h"]) {
			assert.strictEqual(
				tagOf(() => docs.discard(id, ada(9), key())),
				"Changed",
				id,
			)
			assert.isDefined(docs.get(id), id)
		}
	})

	// a body with no words in it is still something done: its line is in the history
	it("keeps an Untitled doc holding only a picture, an issue card or a table", () => {
		const { docs, history } = board()
		const holds = {
			picture: ["image", "![](/files/shot.png)"],
			card: ["paragraph", "[KIR-2](/issue/KIR-2)"],
			table: ["table", "| a |\n| - |\n| 1 |"],
		} as const
		for (const [id, [kind, content]] of Object.entries(holds)) {
			docs.create({ id, title: "Untitled", text: "" }, ada(), key())
			const read = docs.editBody(id, 0, [], ada(2), key())
			docs.editBody(
				id,
				read.seq,
				[
					{
						id: `${id}:1`,
						item: `${id}_block`,
						action: "add",
						slot: "place",
						before: null,
						after: "a0",
						kind,
					},
				],
				ada(3),
				key(),
			)
			docs.editBody(
				id,
				read.seq + 1,
				[
					{
						id: `${id}:2`,
						item: `${id}_block`,
						action: "set",
						slot: "content",
						before: "",
						after: content,
					},
				],
				ada(3),
				key(),
			)
			assert.isTrue(
				history("doc", id).some((line) => line.field === "body"),
				id,
			)
			assert.strictEqual(
				tagOf(() => docs.discard(id, ada(9), key())),
				"Changed",
				id,
			)
			assert.isDefined(docs.get(id), id)
		}
	})

	it("sits at the top, on an issue or under a doc, five levels at most and never under itself", () => {
		const made = board()
		const { docs, issues, projects } = made
		projects.create({ id: "p", title: "Launch" }, ada(), key())
		issues.file({ id: "t", title: "Fix" }, ada(), key())
		docs.create({ id: "top", title: "Top", project: "p" }, ada(), key())
		docs.create({ id: "a", title: "A", home: "doc:top" }, ada(2000), key())
		docs.create({ id: "on", title: "On an issue", home: "issue:t" }, ada(), key())
		// a doc under another shows its top's project; one on an issue has none
		assert.strictEqual(docs.get("a")?.project, "p")
		assert.strictEqual(docs.get("on")?.project, null)
		assert.deepStrictEqual(
			docs.list({ project: "p" }).map((doc) => doc.id),
			["top", "a"],
		)
		assert.deepStrictEqual(
			docs.list({ issue: "t" }).map((doc) => doc.id),
			["on"],
		)
		// only the top names a project; nothing sits under what isn't there, or under itself
		assert.strictEqual(
			tagOf(() =>
				docs.create({ id: "x", title: "X", home: "doc:top", project: "p" }, ada(), key()),
			),
			"BadInput",
		)
		assert.strictEqual(
			tagOf(() => docs.edit("a", "project", null, "p", ada(), key())),
			"BadInput",
		)
		assert.strictEqual(
			tagOf(() => docs.create({ id: "x", title: "X", home: "doc:nope" }, ada(), key())),
			"NotFound",
		)
		assert.strictEqual(
			tagOf(() => docs.edit("top", "home", null, "doc:a", ada(), key())),
			"BadInput",
		)
		// five levels: top, a, b, c, d; a sixth is refused, and so is a move that would make one
		docs.create({ id: "b", title: "B", home: "doc:a" }, ada(), key())
		docs.create({ id: "c", title: "C", home: "doc:b" }, ada(), key())
		docs.create({ id: "d", title: "D", home: "doc:c" }, ada(), key())
		assert.strictEqual(
			tagOf(() => docs.create({ id: "e", title: "E", home: "doc:d" }, ada(), key())),
			"BadInput",
		)
		docs.create({ id: "loose", title: "Loose" }, ada(), key())
		docs.create({ id: "leaf", title: "Leaf", home: "doc:loose" }, ada(), key())
		assert.strictEqual(
			tagOf(() => docs.edit("loose", "home", null, "doc:c", ada(), key())),
			"BadInput",
		)
		// moving a top doc under another clears its own project first, and undo of the move stands alone
		docs.create({ id: "mine", title: "Mine", project: "p" }, ada(), key())
		docs.edit("mine", "home", null, "doc:loose", ada(), key())
		assert.strictEqual(docs.get("mine")?.project, null)
		assert.strictEqual(docs.get("mine")?.home, "doc:loose")
	})

	it("will not create or move docs into a section hidden by an archived ancestor", () => {
		const made = board()
		const { docs } = made
		docs.create({ id: "root", title: "Folder" }, ada(), key())
		docs.create({ id: "section", title: "Section", home: "doc:root" }, ada(), key())
		const handbook = docs.create({ id: "book", title: "Handbook" }, ada(), key())
		docs.edit("root", "archived", false, true, ada(2000), key())
		const chapter = { id: "chapter", title: "Chapter", home: "doc:section" }
		const destination = { home: chapter.home, project: null }
		const before = made.lastLine()
		assert.strictEqual(
			tagOf(() => docs.move("book", handbook, destination, ada(2100), key())),
			"Archived",
		)
		assert.strictEqual(
			tagOf(() => docs.create(chapter, ada(2200), key())),
			"Archived",
		)
		const table = { id: "table", title: "Readings", doc: "section" }
		assert.strictEqual(
			tagOf(() => made.tables.create(table, ada(2250), key())),
			"Archived",
		)
		assert.strictEqual(made.lastLine(), before)
		assert.deepStrictEqual(docs.get("book"), handbook)
		assert.isUndefined(docs.get("chapter"))
		docs.edit("root", "archived", true, false, ada(2300), key())
		assert.strictEqual(
			docs.move("book", handbook, destination, ada(2400), key()).home,
			chapter.home,
		)
		assert.isFalse(docs.create(chapter, ada(2500), key()).hidden)
		assert.strictEqual(made.tables.create(table, ada(2600), key()).id, table.id)
	})

	it("archiving a doc puts away what is under it without touching it, and restoring is one change", () => {
		const made = board()
		const { docs } = made
		docs.create({ id: "top", title: "Top" }, ada(), key())
		docs.create({ id: "under", title: "Under", home: "doc:top" }, ada(), key())
		docs.edit("top", "archived", false, true, ada(2000), key())
		assert.deepStrictEqual(docs.list({}), [])
		assert.deepStrictEqual([docs.get("under")?.archived, docs.get("under")?.hidden], [false, true])
		assert.strictEqual(made.activity("doc", "under").length, 1)
		assert.strictEqual(docs.list({ archived: true }).length, 2)
		// an archived doc takes no save
		assert.strictEqual(
			tagOf(() => docs.save("top", digestOf(""), "No.", ada(2500), key())),
			"Archived",
		)
		docs.edit("top", "archived", true, false, ada(3000), key())
		assert.deepStrictEqual(
			docs.list({}).map((doc) => doc.id),
			["top", "under"],
		)
	})

	it("a bot writes any doc's text directly, each write a line of its history", () => {
		const made = board()
		const { docs } = made
		const adas = docs.create({ id: "d", title: "Notes", text: "Ada's words." }, ada(), key())
		assert.isTrue(docs.writable("d", claude(2000)))
		const lines = made.history("doc", "d").length
		const wrote = docs.save("d", adas.body, "Claude's words.", claude(2000), key())
		assert.strictEqual(docs.get("d")?.text, "Claude's words.")
		assert.strictEqual(made.history("doc", "d").length, lines + 1)
		docs.save("d", wrote.body, "Claude's words.", claude(2100), key())
		assert.strictEqual(made.history("doc", "d").length, lines + 1)
		assert.isTrue(docs.writable("d", claude(2000 + 24 * 60 * 60_000)))
		assert.isTrue(docs.writable("d", { ...claude(2200), by: "agent_other" }))
		assert.isTrue(docs.writable("d", claude(2300, { outside: true })))
		docs.save("d", wrote.body, "Marked words.", claude(2300, { outside: true }), key())
		assert.strictEqual(docs.get("d")?.text, "Marked words.")
		assert.strictEqual(made.history("doc", "d").length, lines + 2)
		docs.create({ id: "e", title: "By a bot", text: "First." }, claude(3000), key())
		// a bot may put its doc away; only a person erases one
		docs.edit("e", "archived", false, true, claude(4200), key())
		assert.strictEqual(
			tagOf(() => docs.purge("e", claude(4300), key())),
			"PeopleOnly",
		)
	})

	it("asks whether a person has written a doc's text with one look in an index, however long its history", () => {
		const sql = memory()
		makeBoard(sql)
		const plan = JSON.stringify(
			sql.all(
				"EXPLAIN QUERY PLAN SELECT 1 FROM changes WHERE type = 'doc' AND record = ? AND field = 'body' AND kind = 'person' LIMIT 1",
				"d",
			),
		)
		assert.include(plan, "changes_person_body")
	})

	it("a marked session starts a doc with its text and writes it directly, each write a line of its history", () => {
		const { docs } = board()
		const marked = claude(1000, { outside: true })
		assert.strictEqual(
			docs.create({ id: "d", title: "Notes", text: "Words." }, marked, key()).text,
			"Words.",
		)
		assert.isTrue(docs.writable("d", marked))
	})

	it("erasing a doc takes its text, its versions and its words; an issue's docs go with the issue", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		const { docs, issues } = made
		const start = docs.create(
			{ id: "d", title: "Secret plan", text: "The first secret." },
			ada(),
			key(),
		)
		docs.save("d", start.body, "The second secret.", ada(20 * MINUTE), key())
		docs.create({ id: "under", title: "Under", home: "doc:d" }, ada(), key())
		// a public link keeps a copy of its words for its guests
		made.publicLinks.make(
			{
				id: "link",
				digest: "a".repeat(64),
				item: { kind: "doc", id: "d" },
				version: null,
				expiresAt: null,
				site: null,
				confirmed: null,
				keys: null,
			},
			ada(21 * MINUTE),
		)
		assert.include(JSON.stringify(sql.all("SELECT kept FROM public_links")), "secret")
		docs.edit("d", "archived", false, true, ada(30 * MINUTE), key())
		// not while a doc is still under it
		assert.strictEqual(
			tagOf(() => docs.purge("d", ada(31 * MINUTE), key())),
			"HasChildren",
		)
		docs.edit("under", "home", "doc:d", null, ada(32 * MINUTE), key())
		docs.purge("d", ada(33 * MINUTE), key())
		assert.isUndefined(docs.get("d"))
		const left = JSON.stringify([
			sql.all("SELECT * FROM doc_versions"),
			sql.all("SELECT * FROM changes"),
			sql.all("SELECT * FROM docs"),
			sql.all("SELECT * FROM public_links"),
		])
		assert.notInclude(left, "secret")
		assert.notInclude(left, "Secret")
		assert.deepStrictEqual(docs.list({ text: "secret", archived: true }), [])
		// an issue's docs, and the docs under them, are erased with the issue
		issues.file({ id: "t", title: "Fix" }, ada(), key())
		docs.create({ id: "on", title: "On it", text: "Hidden words." }, ada(), key())
		docs.edit("on", "home", null, "issue:t", ada(), key())
		docs.create({ id: "deeper", title: "Deeper", home: "doc:on" }, ada(), key())
		issues.edit("t", "archived", false, true, ada(40 * MINUTE), key())
		issues.purge("t", ada(41 * MINUTE), key())
		assert.isUndefined(docs.get("on"))
		assert.isUndefined(docs.get("deeper"))
		assert.notInclude(JSON.stringify(sql.all("SELECT * FROM doc_versions")), "Hidden")
	})

	it("reads only the newest requested versions and keeps older text available", () => {
		const { docs } = board()
		const start = docs.create({ id: "d", title: "Notes", text: "One." }, ada(), key())
		const next = docs.save("d", start.body, "Two.", ada(20 * MINUTE), key())
		assert.deepStrictEqual(
			docs.versions("d", 1).map((v) => v.digest),
			[next.body],
		)
		assert.strictEqual(docs.version("d", start.body)?.text, "One.")
	})

	it("goes with a backup, versions and all, and an older backup without docs still restores", () => {
		const made = board()
		const start = made.docs.create({ id: "d", title: "Notes", text: "One." }, ada(), key())
		made.docs.save("d", start.body, "Two.", ada(20 * MINUTE), key())
		const taken = made.backup()
		const copy = makeBoard(memory())
		copy.restore(taken)
		assert.strictEqual(copy.docs.get("d")?.text, "Two.")
		assert.strictEqual(copy.docs.versions("d").length, 2)
		assert.deepStrictEqual(
			copy.docs.list({ text: "two" }).map((doc) => doc.id),
			["d"],
		)
		// its history still undoes there
		const seq = copy.activity("doc", "d").find((line) => line.field === "body")?.seq ?? 0
		copy.undo(seq, ada(30 * MINUTE), key())
		assert.strictEqual(copy.docs.get("d")?.text, "One.")
		const older = makeBoard(memory())
		const { docs: _, doc_versions: __, ...tables } = taken.tables
		older.restore({ ...taken, tables })
		assert.deepStrictEqual(older.docs.list({}), [])
	})

	it("lists the docs whose text names an issue by its key, and not a longer number's", () => {
		const b = board()
		const make = (id: string, text: string) =>
			b.docs.create({ id, title: id, text }, ada(), `mentions:${id}`)
		make("card", "[the issue](/issue/KIR-12)\n")
		make("plain", "See KIR-12, then rest.\n")
		make("longer", "Only KIR-120 and KIR-121 here.\n")
		make("other", "SKIR-12 is not ours, and nor is KIR-1.\n")
		make("gone", "KIR-12 once.\n")
		b.docs.edit("gone", "archived", false, true, ada(2000), "mentions:archive")
		assert.deepStrictEqual(
			b.docs.list({ mentions: 12 }).map((doc) => doc.id),
			["card", "plain"],
		)
		assert.deepStrictEqual(
			b.docs.list({ mentions: 120 }).map((doc) => doc.id),
			["longer"],
		)
		assert.deepStrictEqual(b.docs.list({ mentions: 7 }), [])
	})

	// SEEN (KIR-1380): after a prefix rename, a doc that named an issue by its old key was in no
	// issue's "Mentioned in"
	it("lists a doc that names the issue by a prefix the workspace had before", () => {
		const b = board()
		b.docs.create({ id: "before", title: "before", text: "See KIR-12.\n" }, ada(2), "m:before")
		b.prefixes.set("ENG", undefined, ada(3), "p1")
		b.docs.create({ id: "after", title: "after", text: "See ENG-12.\n" }, ada(4), "m:after")
		b.docs.create({ id: "other", title: "other", text: "OPS-12 is not ours.\n" }, ada(5), "m:o")
		assert.deepStrictEqual(
			b.docs.list({ mentions: 12 }).map((doc) => doc.id),
			["before", "after"],
		)
	})
})

const png = (id: string, kind = "image/png") => ({
	id,
	name: `${id}.png`,
	kind,
	size: 10,
	digest: "a".repeat(64),
})

const withFiles = () => {
	const made = board()
	made.docs.create({ id: "d", title: "Plan" }, ada(), key())
	for (const file of [png("pic"), png("drawing", "image/svg+xml"), png("loose")]) {
		made.files.begin(file, `blob-${file.id}`, ada())
	}
	made.files.attach("pic", "doc", "d", ada(), key())
	made.files.attach("drawing", "doc", "d", ada(), key())
	return made
}

describe("a doc's icon and cover", () => {
	it("are none until set, are lines of history like its title, and are undone", () => {
		const made = withFiles()
		const look = () => {
			const doc = made.docs.get("d")
			const [listed] = made.docs.list({})
			assert.deepStrictEqual([listed?.icon, listed?.cover], [doc?.icon, doc?.cover])
			return [doc?.icon, doc?.cover]
		}
		assert.deepStrictEqual(look(), [null, null])
		made.docs.edit("d", "icon", null, "🚀", ada(2000), key())
		made.docs.edit("d", "cover", null, "pic", ada(3000), key())
		assert.deepStrictEqual(look(), ["🚀", "pic"])
		const lines = made.activity("doc", "d").slice(-2)
		assert.deepStrictEqual(
			lines.map((line) => line.field),
			["icon", "cover"],
		)
		for (const line of lines) {
			made.undo(line.seq, ada(4000), key())
		}
		assert.deepStrictEqual(look(), [null, null])
	})

	it("are one emoji, and a picture stored with a doc", () => {
		const { docs } = withFiles()
		const set = (field: "icon" | "cover", to: string) =>
			tagOf(() => docs.edit("d", field, docs.get("d")?.[field] ?? null, to, ada(), key()))
		for (const one of ["📄", "❤️", "👍🏽", "👩‍💻", "🇳🇿", "3️⃣", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "⭐"]) {
			assert.strictEqual(set("icon", one), "ran", one)
		}
		for (const other of ["", "A", "12", "🚀🚀", "🚀 ", "<b>"]) {
			assert.strictEqual(set("icon", other), "BadInput", other)
		}
		assert.strictEqual(set("cover", "pic"), "ran")
		for (const other of ["drawing", "loose", "nothing"]) {
			assert.strictEqual(set("cover", other), "NotFound", other)
		}
	})

	it("go with a copy of it", () => {
		const { docs, files } = withFiles()
		docs.edit("d", "icon", null, "🚀", ada(), key())
		docs.edit("d", "cover", null, "pic", ada(), key())
		const copy = docs.create({ id: "c", title: "Plan (copy)", copyOf: "d" }, ben(), key())
		assert.strictEqual(copy.icon, "🚀")
		// the same picture, in a file of the copy's own
		assert.notStrictEqual(copy.cover, "pic")
		assert.strictEqual(
			files.bytesOf(copy.cover ?? "", ben()).blob,
			files.bytesOf("pic", ben()).blob,
		)
	})
})

describe("a doc's layout", () => {
	it("is narrow and full-size until set, is a line of history like its title, and is undone", () => {
		const made = withFiles()
		const layout = () => made.docs.get("d")?.layout
		assert.deepStrictEqual(layout(), { wide: false, small: false })
		made.docs.edit("d", "layout", null, layoutText({ wide: true, small: false }), ada(2000), key())
		assert.deepStrictEqual(layout(), { wide: true, small: false })
		made.docs.edit(
			"d",
			"layout",
			layoutText({ wide: true, small: false }),
			layoutText({ wide: true, small: true }),
			ada(3000),
			key(),
		)
		assert.deepStrictEqual(layout(), { wide: true, small: true })
		const lines = made.activity("doc", "d").filter((line) => line.field === "layout")
		assert.strictEqual(lines.length, 2)
		for (const line of lines.toReversed()) {
			made.undo(line.seq, ada(4000), key())
		}
		assert.deepStrictEqual(layout(), { wide: false, small: false })
	})

	it("says nothing when both are off, and reads what the column holds with a default for the rest", () => {
		assert.strictEqual(layoutText({ wide: false, small: false }), null)
		assert.strictEqual(layoutText({ wide: true, small: false }), '{"wide":true,"small":false}')
		assert.deepStrictEqual(layoutOf(null), { wide: false, small: false })
		assert.deepStrictEqual(layoutOf('{"small":true}'), { wide: false, small: true })
		// words that are not a layout read as none
		assert.deepStrictEqual(layoutOf("wide"), { wide: false, small: false })
	})

	it("refuses what is not a layout, and a change made on what was not seen", () => {
		const { docs } = withFiles()
		for (const other of ["wide", "{}x", '{"wide":"yes"}', "[1]"]) {
			assert.strictEqual(
				tagOf(() => docs.edit("d", "layout", null, other, ada(), key())),
				"BadInput",
				other,
			)
		}
		assert.strictEqual(
			tagOf(() => docs.edit("d", "layout", '{"wide":true,"small":false}', null, ada(), key())),
			"Changed",
		)
	})

	it("goes with a copy of it", () => {
		const { docs } = withFiles()
		docs.edit("d", "layout", null, layoutText({ wide: false, small: true }), ada(), key())
		const copy = docs.create({ id: "c", title: "Plan (copy)", copyOf: "d" }, ben(), key())
		assert.deepStrictEqual(copy.layout, { wide: false, small: true })
	})
})

describe("a doc's edits", () => {
	it("say who changed the text, the blocks each added and removed, what undid it, and what was brought back", () => {
		const made = board()
		const { docs } = made
		const start = docs.create({ id: "d", title: "Plan", text: "One.\n\nTwo.\n" }, ada(), key())
		const second = docs.save(
			"d",
			start.body,
			"One.\n\nTwo, more.\n\nThree.\n",
			ada(20 * MINUTE),
			key(),
		)
		docs.save("d", second.body, "One.\n", { ...ada(40 * MINUTE), by: "ben@example.com" }, key())
		const [bens, adas] = docs.edits("d")
		assert.deepStrictEqual(
			[bens?.by, bens?.kind, bens?.added, bens?.removed, bens?.undone],
			["ben@example.com", "person", 0, 2, false],
		)
		assert.deepStrictEqual([adas?.added, adas?.removed, adas?.restores], [2, 1, null])
		// reverting Ben's edit is an undo of its line; the line says it was undone
		made.undo(bens?.seq ?? 0, ada(50 * MINUTE), key())
		const [revert, undoneBen] = docs.edits("d")
		assert.strictEqual(revert?.undoes, bens?.seq)
		assert.isTrue(undoneBen?.undone)
		assert.strictEqual(docs.get("d")?.text, "One.\n\nTwo, more.\n\nThree.\n")
		// reverting the revert is a redo: Ben's line stands again
		made.undo(revert?.seq ?? 0, ada(60 * MINUTE), key())
		assert.isFalse(docs.edits("d").find((each) => each.seq === bens?.seq)?.undone)
		// the first text brought back says when it was first saved
		const now = docs.get("d")?.body ?? ""
		docs.save("d", now, "One.\n\nTwo.\n", ada(80 * MINUTE), key(), true)
		assert.strictEqual(docs.edits("d")[0]?.restores, start.createdAt)
	})

	// a deployed board binds at most 100 values in one statement: the versions of the 50 lines
	// shown are read with one, however many texts the lines name
	it("read the texts of fifty lines that each name two of their own", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.docs.create({ id: "d", title: "Plan", text: "One.\n" }, ada(), key())
		// lines that do not follow one another, as no typing makes them: each its own pair of texts
		for (let n = 0; n < 50; n++) {
			sql.run(
				`INSERT INTO changes (key, type, record, field, was, now, by, kind, door, at)
				VALUES (?, 'doc', 'd', 'body', ?, ?, ?, 'person', 'app', ?)`,
				`pair-${n}`,
				JSON.stringify(`was-${n}`),
				JSON.stringify(`now-${n}`),
				ADA,
				2000 + n,
			)
		}
		const edits = made.docs.edits("d")
		assert.strictEqual(edits.length, 50)
		// texts no longer kept: what each added and removed is not known
		assert.strictEqual(edits[0]?.added, null)
	})

	it("count up through a revert, though its text is back to one a page had", () => {
		const made = board()
		const { docs } = made
		const start = docs.create({ id: "d", title: "Plan", text: "One.\n" }, ada(), key())
		// a page opens it: what it holds is the body's count
		const opened = docs.blocks("d").length
		assert.isAbove(opened, 0)
		const before = docs.get("d")
		const bots = docs.save(
			"d",
			start.body,
			"One.\n\n- a\n- b\n- c\n",
			{ ...ada(20 * MINUTE), by: "ben@example.com" },
			key(),
		)
		assert.isAbove(bots.edits, before?.edits ?? 0)
		const [line] = docs.edits("d")
		made.undo(line?.seq ?? 0, ada(30 * MINUTE), key())
		const reverted = docs.get("d")
		// the same text, and the same digest, as before the edit: only the count says it moved on
		assert.deepStrictEqual([reverted?.text, reverted?.body], [before?.text, before?.body])
		assert.isAbove(reverted?.edits ?? 0, bots.edits)
	})
})

it("lists the whole tree after the thousandth doc", () => {
	const { docs } = board()
	for (let i = 0; i <= 1000; i++) {
		docs.create({ id: "doc" + i, title: "Page " + i, text: "" }, ada(i + 1), key())
	}
	const listed = docs.list({})
	assert.strictEqual(listed.length, 1001)
	assert.strictEqual(listed.at(-1)?.id, "doc1000")
})

describe("moving a doc", () => {
	const placed = () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.projects.create({ id: "a", title: "Apollo" }, person(ADA, 2), "p-a")
		made.projects.create({ id: "b", title: "Boreas" }, person(ADA, 2), "p-b")
		made.docs.create({ id: "over", title: "Over", project: "b" }, person(ADA, 3), "d-over")
		made.docs.create({ id: "d", title: "Plan", project: "a" }, person(ADA, 3), "d-d")
		return made
	}
	const placeOf = (made: ReturnType<typeof placed>) => {
		const doc = made.docs.get("d")
		return { home: doc?.home, project: doc?.project }
	}
	const TOP_A = { home: null, project: "a" }
	const TOP_B = { home: null, project: "b" }
	const UNDER = { home: "doc:over", project: "b" }

	it("goes from any place to any other, and one undo puts it back exactly there", () => {
		const places = [TOP_A, TOP_B, { home: null, project: null }, UNDER]
		for (const from of places) {
			for (const to of places.filter((each) => each !== from)) {
				const said = JSON.stringify([from, to])
				const made = placed()
				if (from !== TOP_A) {
					made.docs.move("d", TOP_A, from, person(ADA, 4), "first")
				}
				assert.deepStrictEqual(placeOf(made), from, said)
				made.docs.move("d", from, to, person(ADA, 10), "move")
				// sent again after a timeout, it is one move
				made.docs.move("d", from, to, person(ADA, 11), "move")
				assert.deepStrictEqual(placeOf(made), to, said)
				const { line } = made.undoLast(person(ADA, 12), 10, "undo")
				assert.deepStrictEqual(placeOf(made), from, said)
				made.undoLast(person(ADA, 13), 10, "undo")
				assert.deepStrictEqual(placeOf(made), from, said)
				assert.throws(() => made.undoLast(person(ADA, 14), 10, "more"), /Nothing of yours/u)
				// redone by the line its undo wrote, and undone again: whole each time
				const redone = made.undo(line ?? 0, person(ADA, 15), "redo")
				assert.deepStrictEqual(placeOf(made), to, said)
				made.undo(redone.line ?? 0, person(ADA, 16), "again")
				assert.deepStrictEqual(placeOf(made), from, said)
			}
		}
	})

	it("moves nothing when it is not where its mover saw it, or can't go there", () => {
		const made = placed()
		const before = made.pulse()
		assert.throws(() => made.docs.move("d", TOP_B, UNDER, person(ADA, 5), "m0"), /./u)
		assert.throws(
			() => made.docs.move("d", UNDER, { home: null, project: "b" }, person(ADA, 5), "m1"),
			/./u,
		)
		assert.throws(
			() => made.docs.move("d", TOP_A, { home: "doc:none", project: null }, person(ADA, 5), "m2"),
			/./u,
		)
		assert.deepStrictEqual(placeOf(made), TOP_A)
		assert.strictEqual(made.pulse(), before)
	})

	it("redone, it names no project of its own under the doc it went to", () => {
		const made = placed()
		made.docs.move("d", TOP_A, UNDER, person(ADA, 10), "move")
		const { line } = made.undoLast(person(ADA, 11), 10, "undo")
		made.undo(line ?? 0, person(ADA, 12), "redo")
		// taken out to the top alone, it is in no project: the one it had did not come along
		made.docs.edit("d", "home", "doc:over", null, person(ADA, 13), "out")
		assert.deepStrictEqual(placeOf(made), { home: null, project: null })
	})

	it("is taken back whole or not at all", () => {
		const made = placed()
		made.docs.move("d", TOP_A, UNDER, person(ADA, 4), "first")
		made.docs.move("d", UNDER, TOP_A, person(ADA, 10), "move")
		// the doc it was under is put away since: it can't go back there, and keeps its project
		made.docs.edit("over", "archived", false, true, person(BEN, 11), "gone")
		assert.throws(() => made.undoLast(person(ADA, 12), 10, "undo"), /Can't undo/u)
		assert.deepStrictEqual(placeOf(made), TOP_A)
	})

	it("is one undo too when a page from before sets its place alone", () => {
		const made = placed()
		made.docs.edit("d", "home", null, "doc:over", person(ADA, 10), "old")
		assert.deepStrictEqual(placeOf(made), UNDER)
		made.undoLast(person(ADA, 11), 10, "undo")
		assert.deepStrictEqual(placeOf(made), TOP_A)
	})
})
