import { assert, describe, it } from "vitest"
import { backup, restore } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { RECALLED_MOST } from "../src/BotRecall.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The notes a message to a bot is about, found by its words, for kira to tell with it.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const HERS = "chat_00000001"
const HIS = "chat_00000002"
const DAY = 24 * 60 * 60_000

const start = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
		person(ADA, 2),
		"https://d",
	)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
	for (const [id, who, run] of [
		[HERS, ADA, "run_1"],
		[HIS, BOB, "run_2"],
	] as const) {
		board.hosted.startChat({ id, bot: MAX, text: "Hi" }, person(who, 5))
		board.hosted.attach(id, run, 6)
	}
	const note = (path: string, text: string, base = "", at = 7) =>
		board.botNotes.save(MAX, path, text, base, person(ADA, at))
	const told = (text: string, chat = HERS, at = 100) =>
		board.botRecall.toTell(chat, text, at).map(({ path }) => path)
	return { sql, board, note, told }
}

describe("the notes a message is about", () => {
	it("are found by its words, whole words with any ending, the best first", () => {
		const { note, told } = start()
		note("people/jo.md", "Jo runs invoicing at Acme. Prefers a call on Fridays.")
		note("trips.md", "The lake house sleeps six.")
		note("acme.md", "Acme renews its contract in March.")
		assert.deepStrictEqual(told("When does the Acme contract renew?"), ["acme.md", "people/jo.md"])
		assert.deepStrictEqual(told("Who sends invoices?"), ["people/jo.md"])
		// common words, and a part of a word, find nothing
		assert.deepStrictEqual(told("What should they do about this? Thanks!"), [])
		assert.deepStrictEqual(told("is there an ice cream place"), [])
		assert.deepStrictEqual(told('"quoted" OR (path:* NEAR^2) -- \' ;'), [])
	})

	it("are the bot's own for its person alone, and the shared ones for everyone", () => {
		const { board, note, told } = start()
		note("acme.md", "Acme pays late.")
		for (const [id, path] of [
			["n1", "clients/acme.md"],
			["n2", "rules.md"],
		] as const) {
			board.sharedNotes.make({ id, path, text: "Acme is a client." }, person(ADA, 8), id)
		}
		assert.deepStrictEqual(told("Tell me of Acme"), ["acme.md", "clients/acme.md"])
		assert.deepStrictEqual(told("Tell me of Acme", HIS), ["clients/acme.md"])
		board.sharedNotes.archive("n1", true, person(ADA, 9), "away")
		assert.deepStrictEqual(told("Tell me of Acme", HIS), [])
		assert.deepStrictEqual(told("Tell me of Acme", "no such conversation"), [])
	})

	it("fit, and of a long one is the part that holds the words", () => {
		const { board, note } = start()
		const filler = "Nothing to see here. ".repeat(200)
		for (let at = 0; at < 9; at += 1) {
			note(`long/${at}.md`, `${filler}The walrus sleeps in room ${at}. ${filler}`)
		}
		const found = board.botRecall.toTell(HERS, "Where is the walrus?", 100)
		assert.isAtLeast(found.length, 3)
		assert.isTrue(found.every(({ text }) => text.includes("walrus")))
		assert.isAtMost(
			found.reduce((sum, { path, text }) => sum + path.length + text.length, 0),
			RECALLED_MOST,
		)
	})

	it("are told once in a conversation, until one changes, a day passes or it begins again", () => {
		const { board, note, told } = start()
		const { base } = note("acme.md", "Acme pays late.")
		board.botRecall.told(HERS, board.botRecall.toTell(HERS, "Acme?", 100), 100)
		assert.deepStrictEqual(told("Acme?"), [])
		assert.deepStrictEqual(told("Acme?", HERS, 101 + DAY), ["acme.md"])
		note("acme.md", "Acme pays on time now.", base, 200)
		assert.deepStrictEqual(told("Acme?"), ["acme.md"])
		assert.deepStrictEqual(told("late?"), [])
	})

	it("lapse after their last day: the bot is given them no more, and its person can restore them", () => {
		const { board, told } = start()
		const bot = (at: number) => ({ by: MAX, kind: "agent", for: ADA, door: "mcp", at }) as const
		const keep = (until: string, at = 7) =>
			board.botNotes.remember("trip.md", "Ada is in Lisbon.", bot(at), until)
		assert.throws(() => keep("1970-01-01", 3 * DAY), /past/u)
		assert.throws(
			() => board.botNotes.remember("memory.md", "x", bot(7), "1970-01-02"),
			/last day/u,
		)
		keep("1970-01-02")
		// the last day is whole
		assert.deepStrictEqual(told("Lisbon?", HERS, 2 * DAY - 1), ["trip.md"])
		assert.strictEqual(board.botNotes.recall("trip.md", bot(2 * DAY - 1))?.until, "1970-01-02")
		const late = bot(2 * DAY)
		assert.deepStrictEqual(told("Lisbon?", HERS, 2 * DAY), [])
		assert.isUndefined(board.botNotes.recall("trip.md", late))
		assert.deepStrictEqual(board.botNotes.searchForBot("Lisbon", late).hits, [])
		assert.deepStrictEqual(board.botNotes.forBot(late), { notes: [], all: 0, memory: null })
		const seen = board.botNotes.get(MAX, ADA, "trip.md")
		assert.strictEqual(seen?.until, "1970-01-02")
		assert.lengthOf(board.botNotes.list(MAX, ADA), 1)
		// saved as it is, it stays, and that is no change of its text
		board.botNotes.save(MAX, "trip.md", seen?.text ?? "", seen?.base ?? "", person(ADA, 2 * DAY))
		assert.deepStrictEqual(told("Lisbon?", HERS, 9 * DAY), ["trip.md"])
		assert.lengthOf(board.botNotes.history(MAX, "trip.md", person(ADA, 1)), 1)
	})

	it("restores a temporary note only through its original last day after undo", () => {
		const { board, told } = start()
		const bot = (at: number) => ({ by: MAX, kind: "agent", for: ADA, door: "mcp", at }) as const
		const undo = (at: number) => {
			const owner = person(ADA, at)
			const [line] = board.botNotes.history(MAX, "trip.md", owner)
			board.botNotes.undo(MAX, line?.seq ?? assert.fail("no history"), owner)
		}
		board.botNotes.remember("trip.md", "Ada is in Lisbon.", bot(10), "1970-01-02")
		board.botNotes.forget("trip.md", bot(11))
		undo(12)
		assert.strictEqual(board.botNotes.recall("trip.md", bot(2 * DAY - 1))?.until, "1970-01-02")
		undo(13)
		assert.isUndefined(board.botNotes.recall("trip.md", bot(14)))
		undo(2 * DAY)
		const late = bot(2 * DAY + 1)
		assert.isUndefined(board.botNotes.recall("trip.md", late))
		assert.deepStrictEqual(board.botNotes.searchForBot("Lisbon", late).hits, [])
		assert.deepStrictEqual(board.botNotes.forBot(late).notes, [])
		assert.deepStrictEqual(told("Lisbon?", HERS, late.at), [])
		assert.deepStrictEqual(
			board.botRecall.changedFor(HERS, late.at)?.notes.map(({ path, text }) => [path, text]),
			[["trip.md", null]],
		)
	})

	it("are told as changed once their person changes or drops them, to that person's conversations", () => {
		const { board, note } = start()
		const max = { by: MAX, kind: "agent", for: ADA, door: "mcp", at: 10 } as const
		const changed = (chat = HERS) => {
			const found = board.botRecall.changedFor(chat, 100)
			if (found !== null) {
				board.botRecall.changedTold(chat, found)
			}
			return found?.notes.map(({ path, text }) => [path, text]) ?? []
		}
		board.botNotes.remember("jo.md", "Jo runs invoicing.", max)
		board.botNotes.remember("tea.md", "Ada likes tea.", max)
		// the bot's own changes are no news to it, nor is a note its person only added
		const { base } = note("acme.md", "Acme pays late.", "", 11)
		assert.deepStrictEqual(changed(), [])
		note("acme.md", "Acme pays on time.", base, 12)
		board.botNotes.drop(MAX, "tea.md", person(ADA, 13))
		assert.deepStrictEqual(changed(HIS), [])
		assert.deepStrictEqual(changed(), [
			["acme.md", "Acme pays on time."],
			["tea.md", null],
		])
		assert.deepStrictEqual(changed(), [])
		// one the bot wrote since, and its person undid
		board.botNotes.remember("dog.md", "Jo has a dog.", { ...max, at: 14 })
		const [made] = board.botNotes.history(MAX, "dog.md", person(ADA, 15))
		board.botNotes.undo(MAX, made?.seq ?? 0, person(ADA, 15))
		assert.deepStrictEqual(changed(), [["dog.md", null]])
		// more than go with one message: the rest go with the next
		const many = Array.from(
			{ length: 12 },
			(_, index) => `many/${String(index).padStart(2, "0")}.md`,
		)
		for (const path of many) {
			board.botNotes.remember(path, "Kept.", { ...max, at: 16 })
		}
		for (const path of many) {
			board.botNotes.drop(MAX, path, person(ADA, 17))
		}
		assert.deepStrictEqual(
			[changed(), changed(), changed()].map((notes) => notes.map(([path]) => path)),
			[many.slice(0, 10), many.slice(10), []],
		)
	})

	it("go with the note, and are found again in a restored workspace", () => {
		const { sql, board, note, told } = start()
		note("acme.md", "Acme pays late.")
		note("jo.md", "Jo is at Acme.")
		board.botNotes.drop(MAX, "jo.md", person(ADA, 9))
		assert.deepStrictEqual(told("Jo at Acme?"), ["acme.md"])
		const other = memory()
		const again = makeBoard(other)
		restore(other, backup(sql))
		assert.deepStrictEqual(
			again.botRecall.toTell(HERS, "Jo at Acme?", 100).map(({ path }) => path),
			["acme.md"],
		)
	})
})
