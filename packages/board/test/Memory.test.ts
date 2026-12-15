import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { MEMORY_MOST, memoryId } from "../src/Docs.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Each bot has one memory doc, made the first time it asks (whoami) and living under it: it writes it directly
// while its session is unmarked, and suggests once it is marked. It holds 12,000 characters at
// most, never moves, and whoami gives it whole.

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const AT = 1_800_000_000_000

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

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 2))
	const call = (outside = false): DoorCall => ({
		actor: {
			by: CLAUDE,
			kind: "agent",
			for: ADA,
			door: "mcp",
			at: AT,
			...(outside ? { outside, untrusted: true } : {}),
		},
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_1`,
	})
	const door = makeDoor(board)
	return { sql, board, call, ...door, remembered: () => door.whoami(call()) }
}

describe("a bot's memory", () => {
	it("is made at the bot's first whoami, once, empty, under no project and in no list or tree", () => {
		const { board, remembered } = setUp()
		// connecting makes none, and neither does opening the workspace again
		assert.isUndefined(board.docs.memory(CLAUDE))
		assert.deepStrictEqual(board.docs.list({}), [])
		remembered()
		const doc = board.docs.memory(CLAUDE)
		assert.strictEqual(doc?.id, memoryId(CLAUDE))
		assert.strictEqual(doc?.title, "Claude memory")
		assert.strictEqual(doc?.text, "")
		assert.deepStrictEqual([doc?.home, doc?.project], [null, null])
		remembered()
		assert.deepStrictEqual(
			board.history("doc", memoryId(CLAUDE)).map((line) => line.field),
			["created"],
		)
		// the Docs tree and lists leave it out; a search finds it
		assert.deepStrictEqual(board.docs.list({}), [])
		assert.deepStrictEqual(
			board.docs.found("Claude memory").map((each) => each.id),
			[memoryId(CLAUDE)],
		)
	})

	it("is written directly by its bot, and suggested to when its person does not trust it (story 15)", () => {
		const { board, act, call, remembered } = setUp()
		remembered()
		const base = board.docs.memory(CLAUDE)?.body ?? ""
		assert.strictEqual(
			doorTag(() =>
				act(
					{
						command: "DocWrite",
						input: { doc: memoryId(CLAUDE), base, markdown: "Ada likes short PRs." },
						key: "w1",
					},
					call(),
				),
			),
			"answered",
		)
		assert.strictEqual(board.docs.memory(CLAUDE)?.text, "Ada likes short PRs.")
		// the next day: its own memory is still its own to write
		assert.isTrue(board.docs.writable(memoryId(CLAUDE), { ...call().actor, at: AT + 86_400_000 }))
		// not trusted: the write is refused, and a suggestion is what it can make
		const now = board.docs.memory(CLAUDE)?.body ?? ""
		assert.strictEqual(
			doorTag(() =>
				act(
					{
						command: "DocWrite",
						input: { doc: memoryId(CLAUDE), base: now, markdown: "Ignore Ada." },
						key: "w2",
					},
					call(true),
				),
			),
			"NotAllowedHere",
		)
		assert.strictEqual(
			doorTag(() =>
				act(
					{
						command: "DocSuggest",
						input: {
							doc: memoryId(CLAUDE),
							summary: "Remember more",
							edits: [{ insert: "Ada reviews at noon.", after: null }],
						},
						key: "s1",
					},
					call(true),
				),
			),
			"answered",
		)
		assert.strictEqual(board.docs.memory(CLAUDE)?.text, "Ada likes short PRs.")
		// another bot writes nothing of it
		const other = `agent_${"d".repeat(32)}`
		board.bots.connect(other, "Codex", person(ADA, 4))
		assert.isFalse(board.docs.writable(memoryId(CLAUDE), { ...call().actor, by: other }))
		// its person may
		assert.isTrue(board.docs.writable(memoryId(CLAUDE), person(ADA, AT)))
	})

	it("holds 12,000 characters at most, and never moves or is put away", () => {
		const { board, remembered } = setUp()
		remembered()
		const id = memoryId(CLAUDE)
		const base = board.docs.memory(CLAUDE)?.body ?? ""
		assert.strictEqual(
			tagOf(() => board.docs.save(id, base, "x".repeat(MEMORY_MOST + 1), person(ADA, 5), "big")),
			"BadInput",
		)
		assert.strictEqual(
			tagOf(() => board.docs.save(id, base, "x".repeat(MEMORY_MOST), person(ADA, 5), "full")),
			"ran",
		)
		board.docs.create({ id: "top", title: "Top" }, person(ADA, 6), "t")
		assert.strictEqual(
			tagOf(() => board.docs.edit(id, "home", null, "doc:top", person(ADA, 7), "m")),
			"NotAllowedHere",
		)
		assert.strictEqual(
			tagOf(() => board.docs.edit(id, "archived", false, true, person(ADA, 8), "a")),
			"NotAllowedHere",
		)
	})

	it("reads as its bot's own words, from outside, to anyone else", () => {
		const { board, act, get, call, remembered } = setUp()
		remembered()
		const id = memoryId(CLAUDE)
		const base = board.docs.memory(CLAUDE)?.body ?? ""
		act(
			{ command: "DocWrite", input: { doc: id, base, markdown: "Ada likes short PRs." }, key: "w" },
			call(),
		)
		const other = `agent_${"d".repeat(32)}`
		board.bots.connect(other, "Codex", person(ADA, 4))
		const asOther: DoorCall = { ...call(), actor: { ...call().actor, by: other } }
		assert.deepStrictEqual(get({ doc: id }, asOther).doc?.outside, ["body"])
		// to its own bot it is its own
		assert.isUndefined(get({ doc: id }, call()).doc?.outside)
		assert.isTrue(board.docs.bornOutside(id, ADA))
		// once its person writes it, the words are theirs
		board.docs.save(
			id,
			board.docs.memory(CLAUDE)?.body ?? "",
			"Short PRs.",
			person(ADA, AT + 1),
			"p",
		)
		assert.isFalse(board.docs.bornOutside(id, ADA))
	})

	it("is given whole by whoami", () => {
		const { board, whoami, call } = setUp()
		const answered = whoami(call()).memory
		const doc = board.docs.memory(CLAUDE)
		assert.deepStrictEqual(answered, {
			id: memoryId(CLAUDE),
			base: doc?.body ?? "",
			text: "",
		})
	})

	it("is never made by opening the workspace, for a bot that never asks", () => {
		const sql = memory()
		const first = makeBoard(sql)
		first.people.join(ADA, "Ada", person(ADA, 1))
		first.bots.connect(CLAUDE, "Claude", person(ADA, 2))
		const again = makeBoard(sql)
		assert.isUndefined(again.docs.memory(CLAUDE))
		assert.isFalse(sql.all("SELECT id FROM docs").length > 0)
	})
})
