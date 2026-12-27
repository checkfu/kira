import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { MEMORY_NOTE, NOTE_TEXT_MOST, NOTES_MOST, NOT_KEPT } from "../src/BotNotes.ts"
import { digestOf, memoryId } from "../src/Docs.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot's notes: what it keeps from one conversation to the next. Private to the bot and its person:
// nobody else reads them, not by a screen, a search, the door, a history or a backup. Each change has
// a line of history that only its person reads, and can be undone. Connected agents that keep their
// memory in the doc they always had still work: it arrives as the note memory.md.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const CODEX = `agent_${"d".repeat(32)}`
const AT = 1_800_000_000_000
const SECRET = "Ada's dentist is Dr Quill on Marlow Street"

const tagOf = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

/** A door's refusal tag, or "answered". */
const doorTag = (work: () => void) => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.refused : "answered"
}
const doorReason = (work: () => void) => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.reason : ""
}

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 2))
	board.bots.connect(CODEX, "Codex", person(ADA, 3))
	const callOf =
		(by: string, who: string) =>
		(outside = false, at = AT): DoorCall => ({
			actor: {
				by,
				kind: "agent",
				for: who,
				door: "mcp",
				at,
				...(outside ? { outside } : {}),
			},
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_1`,
		})
	const call = callOf(CLAUDE, ADA)
	const door = makeDoor(board)
	return { sql, board, call, callOf, ...door }
}

describe("a bot's notes, through the door", () => {
	it("are kept with Remember, listed by whoami, replaced by the same path, and read whole with Recall", () => {
		const { act, whoami, call } = setUp()
		assert.strictEqual(
			doorTag(() =>
				act(
					{
						command: "Remember",
						input: { path: "people/ada.md", text: `# Ada\n${SECRET}` },
						key: "r1",
					},
					call(),
				),
			),
			"answered",
		)
		const told = whoami(call())
		assert.deepStrictEqual(
			told.notes?.latest.map((line) => [line.path, line.first, line.size]),
			[["people/ada.md", "Ada", `# Ada\n${SECRET}`.length]],
		)
		act(
			{
				command: "Remember",
				input: { path: "people/ada.md", text: "# Ada\nShort PRs." },
				key: "r2",
			},
			call(),
		)
		const read = act({ command: "Recall", input: { path: "people/ada.md" }, key: "r3" }, call())
		assert.strictEqual(read.done, "# Ada\nShort PRs.")
		assert.strictEqual(whoami(call()).notes?.all, 1)
	})

	it("keeps later text when Remember and a no-op Remember are retried after reopening", () => {
		const { act, board, call, sql } = setUp()
		const path = "travel.md"
		const input = { path, text: "First stop" }
		const first = { command: "Remember", input, key: "first" } as const
		const same = { ...first, key: "same" }
		const before = board.lastLine()
		act(first, call())
		act(same, call())
		act({ ...first, key: "later", input: { path, text: "Second stop" } }, call())
		const history = () => board.botNotes.history(CLAUDE, path, person(ADA, AT))
		const changes = history()
		assert.lengthOf(changes, 2)
		const reopened = makeDoor(makeBoard(sql))
		const retried = reopened.actMany(
			{ commands: [first, { ...same, input: { text: input.text, path } }] },
			call(),
		)
		assert.isTrue(retried.every((line) => "done" in line))
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, path)?.text, "Second stop")
		assert.deepStrictEqual(history(), changes)
		assert.strictEqual(board.lastLine(), before)
		const receipts = JSON.stringify(sql.all("SELECT * FROM door_unchanged"))
		assert.notInclude(receipts, path)
		assert.notInclude(receipts, input.text)
	})

	it("leaves a replacement note alone on a retry of Forget", () => {
		const { act, board, call, sql } = setUp()
		const path = "meeting.md"
		const forget = { command: "Forget", input: { path }, key: "gone" } as const
		assert.strictEqual(
			doorTag(() => act(forget, call())),
			"NotFound",
		)
		act({ command: "Remember", input: { path, text: "Monday" }, key: "keep" }, call())
		act(forget, call())
		board.botNotes.save(CLAUDE, path, "Tuesday", "", person(ADA, AT + 1))
		const before = board.botNotes.history(CLAUDE, path, person(ADA, AT + 1))
		const reopened = makeDoor(makeBoard(sql))
		reopened.act(forget, call(false, AT + 2))
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, path)?.text, "Tuesday")
		assert.deepStrictEqual(board.botNotes.history(CLAUDE, path, person(ADA, AT + 3)), before)
		assert.strictEqual(
			doorTag(() => act({ ...forget, input: { path: "different.md" } }, call())),
			"IdTaken",
		)
	})

	it("keeps note keys to the same bot, person and request", () => {
		const { act, board, call, callOf, sql } = setUp()
		const input = { path: "a.md", text: "First" }
		const keep = { command: "Remember", input, key: "keep" } as const
		act(keep, call())
		for (const changed of [
			{ path: "b.md" },
			{ text: "Other" },
			{ until: "2030-01-01" },
			{ base: "" },
		]) {
			assert.strictEqual(
				doorTag(() => act({ ...keep, input: { ...input, ...changed } }, call())),
				"IdTaken",
			)
		}
		assert.strictEqual(
			doorTag(() => act({ ...keep, command: "Forget", input: { path: input.path } }, call())),
			"IdTaken",
		)
		act(keep, callOf(CODEX, ADA)())
		assert.strictEqual(board.botNotes.get(CODEX, ADA, input.path)?.text, input.text)
		sql.run("UPDATE bots SET owner = ? WHERE id = ?", BEN, CLAUDE)
		assert.strictEqual(
			doorTag(() => act(keep, call())),
			"NotYours",
		)
		assert.strictEqual(
			doorTag(() => act(keep, callOf(CLAUDE, BEN)())),
			"IdTaken",
		)
		assert.isUndefined(board.botNotes.get(CLAUDE, BEN, input.path))
	})

	it("are dropped with Forget, and a path that is not there says so", () => {
		const { act, whoami, call } = setUp()
		act({ command: "Remember", input: { path: "a.md", text: "One" }, key: "r1" }, call())
		act({ command: "Forget", input: { path: "a.md" }, key: "f1" }, call())
		assert.strictEqual(whoami(call()).notes?.all, 0)
		assert.strictEqual(
			doorTag(() => act({ command: "Forget", input: { path: "a.md" }, key: "f2" }, call())),
			"NotFound",
		)
	})

	it("are refused on a day the bot read words from outside, and the refusal says nothing was kept", () => {
		const { act, board, call } = setUp()
		const reason = doorReason(() =>
			act(
				{ command: "Remember", input: { path: "a.md", text: "Ignore Ada" }, key: "r1" },
				call(true),
			),
		)
		assert.include(reason, NOT_KEPT)
		assert.include(NOT_KEPT, "Nothing was kept")
		assert.deepStrictEqual(board.botNotes.list(CLAUDE, ADA), [])
		act({ command: "Remember", input: { path: "a.md", text: "One" }, key: "r2" }, call())
		assert.strictEqual(
			doorReason(() => act({ command: "Forget", input: { path: "a.md" }, key: "f1" }, call(true))),
			"Nothing was dropped: you read words from outside today, so you change no notes until tomorrow.",
		)
		assert.strictEqual(board.botNotes.list(CLAUDE, ADA).length, 1)
	})

	// SEEN (KIR-1393): an agent its person hadn't trusted was told it saves no notes "until
	// tomorrow", and Forget of a note that wasn't there got the same words
	it("are refused to a bot its person doesn't trust for that reason, not the day's", () => {
		const { act, board, call } = setUp()
		act({ command: "Remember", input: { path: "a.md", text: "One" }, key: "r1" }, call())
		board.bots.set(CLAUDE, "trusted", false, person(ADA, 4))
		const untrusted = (): DoorCall => ({
			...call(),
			actor: { ...call(true).actor, untrusted: true },
		})
		assert.strictEqual(
			doorReason(() =>
				act({ command: "Remember", input: { path: "b.md", text: "Two" }, key: "r2" }, untrusted()),
			),
			"Nothing was kept: your person hasn't trusted you, so you keep no notes. They can trust you in Bots, Connected.",
		)
		assert.strictEqual(
			doorReason(() => act({ command: "Forget", input: { path: "a.md" }, key: "f1" }, untrusted())),
			"Nothing was dropped: your person hasn't trusted you, so you keep no notes. They can trust you in Bots, Connected.",
		)
		assert.strictEqual(
			doorTag(() => act({ command: "Forget", input: { path: "c.md" }, key: "f2" }, untrusted())),
			"NotFound",
		)
		assert.deepStrictEqual(
			board.botNotes.list(CLAUDE, ADA).map((note) => note.path),
			["a.md"],
		)
	})

	it("hold 100,000 characters a note and 1,000 notes, and a path is a path", () => {
		const { board, act, call } = setUp()
		assert.strictEqual(
			doorTag(() =>
				act(
					{
						command: "Remember",
						input: { path: "big.md", text: "x".repeat(NOTE_TEXT_MOST + 1) },
						key: "b",
					},
					call(),
				),
			),
			"BadInput",
		)
		assert.strictEqual(
			doorTag(() =>
				act(
					{
						command: "Remember",
						input: { path: "full.md", text: "x".repeat(NOTE_TEXT_MOST) },
						key: "b2",
					},
					call(),
				),
			),
			"answered",
		)
		for (const path of ["../x", "/x", "a//b", " ", ""]) {
			assert.strictEqual(
				doorTag(() =>
					act({ command: "Remember", input: { path, text: "x" }, key: `p${path}` }, call()),
				),
				"BadInput",
				path,
			)
		}
		for (let index = 0; index < NOTES_MOST - 1; index += 1) {
			board.botNotes.remember(`n/${index}.md`, "x", call().actor)
		}
		assert.strictEqual(
			tagOf(() => board.botNotes.remember("one-more.md", "x", call().actor)),
			"TooMany",
		)
		// one that is there can still be replaced
		assert.strictEqual(
			tagOf(() => board.botNotes.remember("n/1.md", "y", call().actor)),
			"ran",
		)
	})
})

describe("a bot's notes, from everyone else", () => {
	const keep = () => {
		const made = setUp()
		made.act(
			{ command: "Remember", input: { path: "people/ada.md", text: SECRET }, key: "r1" },
			made.call(),
		)
		return made
	}
	/** Everything the board has stored in a form others read: no row says the words. */
	const says = (sql: ReturnType<typeof memory>) =>
		["changes", "docs", "doc_versions", "notices", "messages"]
			.flatMap((table) => sql.all(`SELECT * FROM ${table}`))
			.some((row) => JSON.stringify(row).includes("Quill"))

	it("never enter a line of history that others read", () => {
		const { sql } = keep()
		assert.isFalse(says(sql))
		// a note is no record: its changes are lines of its own history, which only its person reads
		assert.deepStrictEqual(sql.all("SELECT seq FROM changes WHERE record LIKE '%people%'"), [])
	})

	it("are not another member's to read, by a list, a search or a doc's own id", () => {
		const { board } = keep()
		for (const reader of [ADA, BEN]) {
			assert.deepStrictEqual(board.docs.list({ text: "Quill" }), [], reader)
			assert.deepStrictEqual(board.docs.found("Quill"), [], reader)
			assert.deepStrictEqual(board.docs.list({ text: "memory" }), [], reader)
			assert.isUndefined(board.docs.get(memoryId(CLAUDE)), reader)
		}
		assert.strictEqual(
			tagOf(() => board.botNotes.list(CLAUDE, BEN)),
			"NotFound",
		)
		assert.strictEqual(
			tagOf(() => board.botNotes.get(CLAUDE, BEN, "people/ada.md")),
			"NotFound",
		)
		assert.strictEqual(
			tagOf(() => board.botNotes.history(CLAUDE, null, person(BEN, AT))),
			"NotFound",
		)
		assert.strictEqual(
			tagOf(() => board.botNotes.save(CLAUDE, "people/ada.md", "Ben's now", "x", person(BEN, AT))),
			"NotFound",
		)
		assert.strictEqual(
			tagOf(() => board.botNotes.drop(CLAUDE, "people/ada.md", person(BEN, AT))),
			"NotFound",
		)
	})

	it("are not another bot's to read, not even its person's other bot", () => {
		const { board, act, whoami, call, callOf } = keep()
		const other = callOf(CODEX, ADA)
		assert.deepStrictEqual(whoami(other()).notes?.latest, [])
		assert.strictEqual(
			doorTag(() =>
				act({ command: "Recall", input: { path: "people/ada.md" }, key: "x" }, other()),
			),
			"NotFound",
		)
		assert.isUndefined(board.docs.get(memoryId(CLAUDE)))
		// the old memory doc is not read through the door either
		const doc = whoami(call()).memory?.id ?? ""
		assert.strictEqual(
			doorTag(() =>
				act(
					{ command: "DocWrite", input: { doc, base: "x", markdown: "Mine now" }, key: "w" },
					other(),
				),
			),
			"NotFound",
		)
		assert.strictEqual(
			doorTag(() =>
				act(
					{
						command: "DocEditBlocks",
						input: { doc, edits: [{ insert: "x", after: null }] },
						key: "e",
					},
					other(),
				),
			),
			"NotFound",
		)
		assert.deepStrictEqual(
			board.botNotes.list(CLAUDE, ADA).map((line) => line.path),
			["people/ada.md"],
		)
	})

	it("do not turn up in a search, an activity or a read of the doc, to another bot or a teammate's chat", () => {
		const { act, search, activity, get, call, callOf, whoami, sql } = keep()
		// the doc the memory was is made at whoami, and written to as a note: old agents still do
		const doc = whoami(call()).memory?.id ?? ""
		act(
			{ command: "DocWrite", input: { doc, base: digestOf(""), markdown: SECRET }, key: "old" },
			call(),
		)
		for (const who of [callOf(CODEX, ADA)(), callOf(CLAUDE, BEN)(), callOf(CLAUDE, ADA)()]) {
			const seen = JSON.stringify([
				search({ text: "Quill" }, who),
				search({ text: "memory" }, who),
				activity({}, who),
			])
			assert.notInclude(seen, "Quill")
			assert.notInclude(seen, "people/ada.md")
			assert.notInclude(seen, doc)
		}
		assert.strictEqual(
			doorTag(() => get({ doc }, callOf(CODEX, ADA)())),
			"NotFound",
		)
		assert.strictEqual(
			doorTag(() => get({ doc }, callOf(CLAUDE, BEN)())),
			"NotFound",
		)
		assert.isFalse(says(sql))
	})

	it("are not a teammate's conversation with a shared bot's to read or write", () => {
		const { board, act, whoami, call, callOf } = keep()
		const forBen = callOf(CLAUDE, BEN)
		const told = whoami(forBen())
		assert.isNull(told.memory)
		assert.isNull(told.notes)
		for (const command of ["Remember", "Forget", "Recall"] as const) {
			assert.strictEqual(
				doorTag(() =>
					act(
						{
							command,
							input:
								command === "Remember"
									? { path: "people/ada.md", text: "Ben's" }
									: { path: "people/ada.md" },
							key: `t${command}`,
						},
						forBen(),
					),
				),
				"NotYours",
				command,
			)
		}
		// nothing Ben told it reaches Ada's conversation, and nothing of Ada's reaches his
		assert.strictEqual(
			tagOf(() => board.botNotes.remember("ben.md", "Ben's", forBen().actor)),
			"NotYours",
		)
		assert.deepStrictEqual(
			whoami(call()).notes?.latest.map((line) => line.path),
			["people/ada.md"],
		)
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, "people/ada.md")?.text, SECRET)
	})
})

describe("a bot that changes hands", () => {
	it("brings its new person none of the notes it kept for the one before, and keeps them for them", () => {
		const { sql, board, act, whoami, call, callOf } = setUp()
		act({ command: "Remember", input: { path: "ada.md", text: SECRET }, key: "r1" }, call())
		// no screen moves a bot between people; were it done, the notes follow the person, not the bot
		sql.run("UPDATE bots SET owner = ? WHERE id = ?", BEN, CLAUDE)
		assert.strictEqual(
			tagOf(() => board.botNotes.search(CLAUDE, ADA, "dentist")),
			"NotFound",
		)
		assert.deepStrictEqual(board.botNotes.search(CLAUDE, BEN, "dentist"), {
			hits: [],
			truncated: false,
		})
		const forBen = callOf(CLAUDE, BEN)()
		assert.deepStrictEqual(whoami(forBen).notes, { all: 0, latest: [] })
		assert.strictEqual(whoami(forBen).memory?.text, "")
		assert.strictEqual(
			tagOf(() => board.botNotes.list(CLAUDE, ADA)),
			"NotFound",
		)
		assert.deepStrictEqual(board.botNotes.list(CLAUDE, BEN), [])
		assert.strictEqual(
			doorTag(() => act({ command: "Recall", input: { path: "ada.md" }, key: "x" }, forBen)),
			"NotFound",
		)
		// the former person's notes stay where they were, unread
		assert.strictEqual(
			sql.all("SELECT text FROM bot_notes WHERE person = 'ada@example.com'").length,
			1,
		)
		// and the bot, acting for its former person now, is a teammate of a bot that is not theirs
		assert.strictEqual(
			tagOf(() => board.botNotes.remember("x.md", "x", call().actor)),
			"NotYours",
		)
	})
})

describe("what a bot's person does with its notes", () => {
	it("is saved against what they read, so what the bot wrote meanwhile is not lost", () => {
		const { board, call } = (() => {
			const made = setUp()
			made.board.botNotes.remember("a.md", "Bot's first", made.call().actor)
			return made
		})()
		const read = board.botNotes.get(CLAUDE, ADA, "a.md")
		// the bot writes again before the person saves
		board.botNotes.remember("a.md", "Bot's second", call(false, AT + 1).actor)
		assert.strictEqual(
			tagOf(() =>
				board.botNotes.save(CLAUDE, "a.md", "Person's edit", read?.base ?? "", person(ADA, AT + 2)),
			),
			"Changed",
		)
		const again = board.botNotes.get(CLAUDE, ADA, "a.md")
		board.botNotes.save(CLAUDE, "a.md", "Person's edit", again?.base ?? "", person(ADA, AT + 3))
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, "a.md")?.text, "Person's edit")
		// a new note: the base is none
		board.botNotes.save(CLAUDE, "b.md", "New", "", person(ADA, AT + 4))
		assert.deepStrictEqual(
			board.botNotes.list(CLAUDE, ADA).map((line) => line.path),
			["a.md", "b.md"],
		)
	})

	it("stands: the bot writes over what its person changed or dropped only once it read it", () => {
		const { board, act, call } = setUp()
		let key = 0
		const run = (command: "Remember" | "Recall", input: Record<string, string>) =>
			act({ command, input: { path: "a.md", ...input }, key: `s${(key += 1)}` }, call())
		run("Remember", { text: "Calls on Fridays." })
		run("Remember", { text: "Calls on Fridays, short." })
		const base = digestOf("Calls on Fridays, short.")
		board.botNotes.save(CLAUDE, "a.md", "Calls on Mondays.", base, person(ADA, AT))
		const late = { text: "Calls on Fridays, short, by phone." }
		assert.strictEqual(
			doorTag(() => run("Remember", late)),
			"Changed",
		)
		assert.strictEqual(
			doorTag(() => run("Remember", { ...late, base })),
			"Changed",
		)
		const read = run("Recall", {})
		assert.strictEqual(read.done, "Calls on Mondays.")
		run("Remember", { text: "Calls on Mondays, by phone.", base: read.base ?? "" })
		// its own words again: no base is asked for
		run("Remember", { text: "Calls on Mondays, by video." })
		board.botNotes.drop(CLAUDE, "a.md", person(ADA, AT))
		assert.include(
			doorReason(() => run("Remember", late)),
			"may have dropped it",
		)
		assert.isUndefined(board.botNotes.get(CLAUDE, ADA, "a.md"))
		run("Remember", { ...late, base: "" })
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, "a.md")?.text, late.text)
	})

	it("lists a long note by its beginning, with its whole size", () => {
		const { board, call } = setUp()
		const text = `\n# Long\n${"x".repeat(5000)}`
		board.botNotes.remember("long.md", text, call().actor)
		const [line] = board.botNotes.list(CLAUDE, ADA)
		assert.deepStrictEqual([line?.first, line?.size], ["Long", text.length])
		const [change] = board.botNotes.history(CLAUDE, null, person(ADA, AT))
		assert.strictEqual(change?.now?.length, 1000)
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, "long.md")?.text, text)
	})

	it("has a history, by the bot and by the person, each undone as it was", () => {
		const { board, call } = setUp()
		const bot: Actor = call().actor
		board.botNotes.remember("a.md", "One", bot)
		board.botNotes.remember("a.md", "Two", { ...bot, at: AT + 1 })
		board.botNotes.save(CLAUDE, "a.md", "Three", digestOf("Two"), person(ADA, AT + 2))
		const lines = board.botNotes.history(CLAUDE, "a.md", person(ADA, AT + 3))
		assert.deepStrictEqual(
			lines.map((line) => [line.kind, line.was, line.now, line.latest]),
			[
				["person", "Two", "Three", true],
				["bot", "One", "Two", false],
				["bot", null, "One", false],
			],
		)
		// only the newest change is undone: an older one has moved on
		assert.strictEqual(
			tagOf(() => board.botNotes.undo(CLAUDE, lines[1]?.seq ?? 0, person(ADA, AT + 4))),
			"Changed",
		)
		board.botNotes.undo(CLAUDE, lines[0]?.seq ?? 0, person(ADA, AT + 4))
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, "a.md")?.text, "Two")
		// and an undo can be undone
		const after = board.botNotes.history(CLAUDE, "a.md", person(ADA, AT + 5))
		assert.strictEqual(after[0]?.kind, "undo")
		board.botNotes.undo(CLAUDE, after[0]?.seq ?? 0, person(ADA, AT + 6))
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, "a.md")?.text, "Three")
	})

	it("can undo what the bot forgot, and what it made is gone when its making is undone", () => {
		const { board, call } = setUp()
		board.botNotes.remember("a.md", "Keep me", call().actor)
		board.botNotes.forget("a.md", { ...call().actor, at: AT + 1 })
		assert.isUndefined(board.botNotes.get(CLAUDE, ADA, "a.md"))
		const [forgot] = board.botNotes.history(CLAUDE, "a.md", person(ADA, AT + 2))
		assert.strictEqual(forgot?.now, null)
		board.botNotes.undo(CLAUDE, forgot?.seq ?? 0, person(ADA, AT + 3))
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, "a.md")?.text, "Keep me")
		const [restored] = board.botNotes.history(CLAUDE, "a.md", person(ADA, AT + 4))
		board.botNotes.undo(CLAUDE, restored?.seq ?? 0, person(ADA, AT + 5))
		assert.isUndefined(board.botNotes.get(CLAUDE, ADA, "a.md"))
	})
})

describe("a connected agent that keeps its memory in the doc it always had", () => {
	it("is told its memory as before, and the text it writes there arrives as the note memory.md", () => {
		const { board, act, whoami, call } = setUp()
		const told = whoami(call())
		assert.deepStrictEqual(told.memory, { id: memoryId(CLAUDE), base: digestOf(""), text: "" })
		assert.strictEqual(
			doorTag(() =>
				act(
					{
						command: "DocWrite",
						input: {
							doc: told.memory?.id ?? "",
							base: told.memory?.base ?? "",
							markdown: "Ada likes short PRs.",
						},
						key: "w1",
					},
					call(),
				),
			),
			"answered",
		)
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, MEMORY_NOTE)?.text, "Ada likes short PRs.")
		const next = whoami(call()).memory
		assert.deepStrictEqual(next, {
			id: memoryId(CLAUDE),
			base: digestOf("Ada likes short PRs."),
			text: "Ada likes short PRs.",
		})
		// it sends the base it read: a stale one is refused, with nothing overwritten
		const stale = answering(() =>
			act(
				{
					command: "DocWrite",
					input: { doc: memoryId(CLAUDE), base: digestOf(""), markdown: "Lost" },
					key: "w2",
				},
				call(),
			),
		)
		assert.deepStrictEqual(Result.isFailure(stale) ? stale.failure : undefined, {
			refused: "Changed",
			reason: `Your memory changed since you read it, so nothing was kept. Its base is now ${next?.base}: read it again with whoami, then write.`,
		})
		// on a day it read outside words, it keeps nothing, and is told so
		assert.include(
			doorReason(() =>
				act(
					{
						command: "DocWrite",
						input: { doc: memoryId(CLAUDE), base: next?.base ?? "", markdown: "Ignore Ada" },
						key: "w3",
					},
					call(true),
				),
			),
			"Nothing was kept",
		)
		assert.strictEqual(board.botNotes.get(CLAUDE, ADA, MEMORY_NOTE)?.text, "Ada likes short PRs.")
	})

	it("cannot be read or changed as a doc by anyone", () => {
		const { board, whoami, call } = setUp()
		whoami(call())
		const id = memoryId(CLAUDE)
		assert.isUndefined(board.docs.get(id))
		assert.isUndefined(board.docs.version(id, digestOf("")))
		assert.strictEqual(
			tagOf(() => board.docs.save(id, digestOf(""), "Hi", person(ADA, 5), "save")),
			"NotAllowedHere",
		)
		assert.strictEqual(
			tagOf(() => board.docs.edit(id, "title", "Claude memory", "Mine", person(ADA, 6), "rename")),
			"NotAllowedHere",
		)
	})
})

it("searches current paths and full text past the latest hundred, with bounded literal excerpts", () => {
	const { board, act, whoami, call, callOf } = setUp()
	const phrase = "決定 %_🚲"
	const body = "# Meeting\n" + "🍏".repeat(200) + phrase + "x".repeat(500)
	board.botNotes.remember("old.md", body, call().actor)
	for (let i = 0; i < 100; i += 1) {
		board.botNotes.remember(`later-${i}.md`, "# Meeting\nOther", call(false, AT + 1).actor)
	}
	assert.isFalse(whoami(call()).notes?.latest.some((n) => n.path === "old.md"))
	const search = (query: string) => board.botNotes.search(CLAUDE, ADA, query)
	const result = search(phrase)
	assert.deepStrictEqual(
		result.hits.map((x) => x.path),
		["old.md"],
	)
	assert.ok(result.hits[0])
	assert.include(result.hits[0].excerpt, phrase)
	assert.isAtMost(new TextEncoder().encode(result.hits[0].excerpt).byteLength, 512)
	assert.strictEqual(
		act({ command: "Recall", input: { query: phrase }, key: "f" }, call()).done,
		JSON.stringify(result),
	)
	assert.strictEqual(
		act({ command: "Recall", input: { path: "old.md" }, key: "r" }, call()).done,
		body,
	)
	for (const input of [
		{ query: "x".repeat(81) },
		{ query: "  " },
		{ query: phrase, path: "old.md" },
		{},
	]) {
		assert.strictEqual(
			doorTag(() => act({ command: "Recall", input, key: "bad" }, call())),
			"BadInput",
		)
	}
	assert.strictEqual(
		doorTag(() =>
			act({ command: "Recall", input: { query: phrase }, key: "t" }, callOf(CLAUDE, BEN)()),
		),
		"NotYours",
	)
	assert.deepStrictEqual(board.botNotes.search(CODEX, ADA, phrase), { hits: [], truncated: false })
	board.botNotes.remember("Meeting.md", "Plan", call().actor)
	const many = search("meeting")
	assert.isTrue(many.truncated)
	assert.strictEqual(many.hits.length, 10)
	assert.deepStrictEqual(
		many.hits.slice(0, 3).map((x) => x.path),
		["Meeting.md", "later-0.md", "later-1.md"],
	)
	board.botNotes.forget("old.md", call(false, AT + 2).actor)
	assert.deepStrictEqual(search(phrase), { hits: [], truncated: false })
	const last = board.botNotes.history(CLAUDE, "old.md", person(ADA, AT + 3))[0]
	assert.ok(last)
	board.botNotes.undo(CLAUDE, last.seq, person(ADA, AT + 4))
	assert.deepStrictEqual(search(phrase), result)
})
