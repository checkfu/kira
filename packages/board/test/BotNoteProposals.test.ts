import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a shared bot learns from a teammate's conversation is proposed, not kept: the teammate says
// yes to its whole text first, then its person reads where it came from and adds it or not. A shared
// bot's edit of its instructions is a draft until it is published.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const DAY = Date.UTC(2026, 11, 14, 8, 0)

const tag = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

const world = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "Be brief." },
		person(ADA, 2),
		null,
	)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt", keyDigest: "d" }, 3)
	board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
	const door = makeDoor(board, true)
	let ids = 0
	const forBen: DoorCall = {
		actor: { by: MAX, kind: "agent", for: BEN, door: "mcp", at: DAY },
		link: (path) => path,
		newId: (type) => `${type}_${(ids += 1)}`,
	}
	return { board, door, forBen }
}

describe("a note a shared bot proposes from a teammate's conversation", () => {
	const note = {
		path: "how-we-review.md",
		text: "# How we review\nTwo people look at every change.",
	}

	it("waits for the teammate's yes to its whole text, then for the bot's person, who sees where it came from", () => {
		const { board, door, forBen } = world()
		assert.strictEqual(
			tag(() => door.act({ command: "Propose", input: note, key: "p1" }, forBen)),
			"NeedsApproval",
		)
		// nothing yet for Ada: it is the teammate's until they press
		assert.deepStrictEqual(board.noteProposals.of(MAX, person(ADA, DAY)), [])
		const [asked] = board.approvals.open(DAY)
		assert.strictEqual(asked?.for, BEN)
		assert.include(asked?.shown ?? "", "Two people look at every change.")
		assert.include(asked?.shown ?? "", "Read by: Ada")
		// only Ben's yes: the bot itself can't give it
		assert.strictEqual(
			tag(() => door.answer(asked?.id ?? "", true, forBen.actor)),
			"PeopleOnly",
		)
		door.answer(asked?.id ?? "", true, person(BEN, DAY + 1))
		const [proposed] = board.noteProposals.of(MAX, person(ADA, DAY + 2))
		assert.deepStrictEqual(
			[proposed?.path, proposed?.text, proposed?.from],
			[note.path, note.text, BEN],
		)
		// sent again as its answer was lost: Ben is not asked twice
		assert.include(
			door.act({ command: "Propose", input: note, key: "p1" }, forBen).done,
			"ran before",
		)
		assert.lengthOf(board.approvals.open(DAY + 2), 0)
		// not Ben's to read, nor a note yet
		assert.strictEqual(
			tag(() => board.noteProposals.of(MAX, person(BEN, DAY + 2))),
			"NotFound",
		)
		assert.deepStrictEqual(board.botNotes.list(MAX, ADA), [])
		// Ada adds it: a note of her bot's, the proposal gone; or beside one she has already
		board.noteProposals.answer(proposed?.id ?? "", true, person(ADA, DAY + 3))
		assert.deepStrictEqual(
			board.botNotes.list(MAX, ADA).map((each) => each.path),
			[note.path],
		)
		assert.deepStrictEqual(board.noteProposals.of(MAX, person(ADA, DAY + 4)), [])
		assert.strictEqual(
			tag(() => board.noteProposals.answer(proposed?.id ?? "", true, person(ADA, DAY + 5))),
			"NotFound",
		)
	})

	it("tells open pages of each note written, proposed or dismissed", () => {
		const { board } = world()
		const max = { by: MAX, kind: "agent", for: ADA, door: "mcp", at: DAY } as const
		const told = (work: () => void) => {
			board.moved()
			work()
			return board.moved() !== null
		}
		assert.isTrue(told(() => board.botNotes.remember("a.md", "One", max)))
		assert.isTrue(told(() => board.botNotes.forget("a.md", max)))
		assert.isTrue(
			told(() => board.noteProposals.propose({ id: "n1", bot: MAX, ...note }, BEN, DAY)),
		)
		assert.isTrue(told(() => board.noteProposals.answer("n1", false, person(ADA, DAY + 1))))
	})

	it("is dismissed without a trace in the notes, and never kept beside a note of the person's own", () => {
		const { board, door, forBen } = world()
		const propose = (key: string, text: string) => {
			tag(() => door.act({ command: "Propose", input: { path: note.path, text }, key }, forBen))
			const [asked] = board.approvals.open(DAY)
			door.answer(asked?.id ?? "", true, person(BEN, DAY + 1))
			return board.noteProposals.of(MAX, person(ADA, DAY + 2)).at(-1)
		}
		const first = propose("p1", "One")
		board.noteProposals.answer(first?.id ?? "", false, person(ADA, DAY + 3))
		assert.deepStrictEqual(board.botNotes.list(MAX, ADA), [])
		// Ada already has a note there: the proposal is added beside it, not over it
		board.botNotes.save(MAX, note.path, "Ada's own", "", person(ADA, DAY + 4))
		const second = propose("p2", "Two")
		const kept = board.noteProposals.answer(second?.id ?? "", true, person(ADA, DAY + 5))
		assert.strictEqual(kept.path, "how-we-review-2.md")
		assert.strictEqual(board.botNotes.get(MAX, ADA, note.path)?.text, "Ada's own")
	})

	it("is made only in a teammate's conversation: in its person's own, a note is kept", () => {
		const { door } = world()
		const own: DoorCall = {
			actor: { by: MAX, kind: "agent", for: ADA, door: "mcp", at: DAY },
			link: (path) => path,
			newId: (type) => `${type}_x`,
		}
		assert.strictEqual(
			tag(() => door.act({ command: "Propose", input: note, key: "p" }, own)),
			"BadInput",
		)
	})
})

describe("a shared bot's instructions and what it is for", () => {
	it("can discard or publish a draft that clears the instructions", () => {
		const { board } = world()
		const clear = { instructions: "" }
		assert.strictEqual(board.hosted.edit(MAX, clear, person(ADA, 5)).draft, "")
		const kept = board.hosted.edit(MAX, { discard: "" }, person(ADA, 6))
		assert.deepStrictEqual([kept.instructions, kept.draft], ["Be brief.", null])
		board.hosted.edit(MAX, clear, person(ADA, 7))
		const cleared = board.hosted.edit(MAX, { publish: "" }, person(ADA, 8))
		assert.deepStrictEqual([cleared.instructions, cleared.draft], ["", null])
	})

	it("are a draft until published, and a bot that is not shared changes at once", () => {
		const { board } = world()
		const edit = (change: Parameters<typeof board.hosted.edit>[1], at: number) =>
			board.hosted.edit(MAX, change, person(ADA, at))
		const drafted = edit({ instructions: "Be brief, and kind." }, 5)
		assert.deepStrictEqual(
			[drafted.instructions, drafted.draft],
			["Be brief.", "Be brief, and kind."],
		)
		// teammates still get what was published
		assert.strictEqual(board.hosted.get(MAX)?.instructions, "Be brief.")
		const published = edit({ publish: "Be brief, and kind." }, 6)
		assert.deepStrictEqual([published.instructions, published.draft], ["Be brief, and kind.", null])
		// a draft let go of changes nothing
		edit({ instructions: "Something else." }, 7)
		assert.strictEqual(edit({ discard: "Something else." }, 8).draft, null)
		assert.strictEqual(board.hosted.get(MAX)?.instructions, "Be brief, and kind.")
		// not shared: at once
		edit({ shared: false }, 9)
		assert.strictEqual(edit({ instructions: "Now." }, 10).instructions, "Now.")
	})

	it("say in a line what a shared bot is for", () => {
		const { board } = world()
		const set = board.hosted.edit(
			MAX,
			{ purpose: "Reviews pull requests for the web team." },
			person(ADA, 5),
		)
		assert.strictEqual(set.purpose, "Reviews pull requests for the web team.")
		assert.strictEqual(
			board.hosted.sharedWith(BEN)[0]?.purpose,
			"Reviews pull requests for the web team.",
		)
		assert.strictEqual(
			tag(() => board.hosted.edit(MAX, { purpose: "x".repeat(141) }, person(ADA, 6))),
			"BadInput",
		)
	})
})
