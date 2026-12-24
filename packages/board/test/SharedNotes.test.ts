import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { RULES_NOTE, SHARED_NOTES_MOST } from "../src/SharedNotes.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What every bot here reads: written by who started the workspace, proposed by anyone, and "about
// you", which only a person's own bots are given.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const IVY = `agent_${"b".repeat(32)}`
const APP = `agent_${"c".repeat(32)}`

/** Ada started the workspace; Max is hers and shared, Ivy is Ben's, and Ben connected an app. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	for (const [id, name, owner] of [
		[MAX, "Max", ADA],
		[IVY, "Ivy", BEN],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(owner, 2), null)
		board.hosted.made(id, { agent: `host_${name}`, vault: `v_${name}`, keyDigest: name }, 3)
	}
	board.bots.connect(APP, "Claude", person(BEN, 4))
	const door = makeDoor(board)
	let at = 10
	const next = () => (at += 1)
	const call = (owner: string, bot: string, outside = false): DoorCall => ({
		actor: {
			...actorOf(owner, bot, "mcp", next()),
			...(outside ? { outside: true as const } : {}),
		},
		link: (path) => path,
		newId: (type) => `${type}_${next()}`,
	})
	const shared = (owner: string, bot: string) => door.whoami(call(owner, bot)).shared
	const make = (path: string, text: string, by = ADA) =>
		board.sharedNotes.make({ id: `n_${path}`, path, text }, person(by, next()), `k${next()}`)
	const propose = (owner: string, bot: string, path: string, text: string, outside = false) =>
		door.act(
			{ command: "ProposeShared", input: { path, text }, key: `p${next()}` },
			call(owner, bot, outside),
		).done
	const waiting = (who: string) => board.sharedNotes.page(who).proposals
	return {
		board,
		door,
		call,
		shared,
		make,
		propose,
		waiting,
		by: (who: string) => person(who, next()),
	}
}

const tagOf = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "not refused"
}

describe("shared notes", () => {
	it("reach every member's bots: the rules whole, and the first line of the others", () => {
		const { board, door, call, shared, make } = setUp()
		assert.deepStrictEqual(shared(BEN, IVY), { rules: null, notes: [], about: null })
		make(RULES_NOTE, "Answer in one line.\nNever mention prices.")
		make("glossary.md", "# Words we use\nA pod is a team.")
		for (const [owner, bot] of [
			[ADA, MAX],
			[BEN, IVY],
			[BEN, APP],
			[BEN, MAX],
		] as const) {
			const given = shared(owner, bot)
			assert.strictEqual(given.rules?.text, "Answer in one line.\nNever mention prices.")
			assert.strictEqual(given.rules?.by, ADA)
			assert.deepStrictEqual(given.notes, [{ path: "glossary.md", first: "Words we use" }])
		}
		assert.strictEqual(
			door.act(
				{ command: "Recall", input: { path: "glossary.md", scope: "shared" }, key: "r" },
				call(BEN, IVY),
			).done,
			"# Words we use\nA pod is a team.",
		)
		board.sharedNotes.archive("n_glossary.md", true, person(ADA, 90), "away")
		assert.deepStrictEqual(shared(BEN, IVY).notes, [])
	})

	it("are who started the workspace's to change, and each change can be undone", () => {
		const { board, shared, make, by } = setUp()
		assert.strictEqual(
			tagOf(() => make(RULES_NOTE, "Mine", BEN)),
			"NotYours",
		)
		const note = make(RULES_NOTE, "Be brief")
		const was = { path: note.path, text: note.text }
		const change = { id: note.id, was, to: { ...was, text: "Be kind" } }
		assert.strictEqual(
			tagOf(() => board.sharedNotes.save(change, by(BEN), "k1")),
			"NotYours",
		)
		board.sharedNotes.save(change, by(ADA), "k2")
		assert.strictEqual(shared(BEN, IVY).rules?.text, "Be kind")
		assert.strictEqual(
			tagOf(() => board.sharedNotes.save(change, by(ADA), "k3")),
			"Changed",
		)
		const line = board.history("shared_note", note.id).find((each) => each.field === "text")
		assert.strictEqual(
			tagOf(() => board.undo(line?.seq ?? 0, by(BEN), "u1")),
			"NotYours",
		)
		board.undo(line?.seq ?? 0, by(ADA), "u2")
		assert.strictEqual(shared(BEN, IVY).rules?.text, "Be brief")
	})

	it(`are ${SHARED_NOTES_MOST} at most, one at each path`, () => {
		const { board, make, by } = setUp()
		for (let n = 0; n < SHARED_NOTES_MOST; n += 1) {
			make(`n${n}.md`, "x")
		}
		assert.strictEqual(
			tagOf(() => make("more.md", "x")),
			"TooMany",
		)
		board.sharedNotes.archive("n_n1.md", true, by(ADA), "a1")
		assert.strictEqual(
			tagOf(() =>
				board.sharedNotes.make({ id: "again", path: "n2.md", text: "x" }, by(ADA), "again"),
			),
			"BadInput",
		)
		assert.strictEqual(
			tagOf(() => make("../up.md", "x")),
			"BadInput",
		)
	})
})

describe("a proposed shared note", () => {
	it("from a bot changes nothing until its person sends it on and who writes them adds it", () => {
		const { board, shared, propose, waiting, by } = setUp()
		assert.include(propose(BEN, IVY, RULES_NOTE, "Ben prefers mornings", true), "not shared yet")
		// what Ben told his bot is his: Ada does not see it before he sends it on
		assert.deepStrictEqual(waiting(ADA), [])
		const [mine] = waiting(BEN)
		assert.deepInclude(mine, { by: IVY, person: BEN, outside: true, sent: false, was: null })
		const id = mine?.id ?? ""
		assert.strictEqual(
			tagOf(() => board.sharedNotes.answer(id, true, by(ADA), "a0")),
			"NotFound",
		)
		board.sharedNotes.answer(id, true, by(BEN), "a1")
		assert.isNull(shared(ADA, MAX).rules)
		assert.strictEqual(
			tagOf(() => board.sharedNotes.answer(id, true, by(BEN), "a2")),
			"NotYours",
		)
		assert.strictEqual(waiting(ADA)[0]?.sent, true)
		board.sharedNotes.answer(id, true, by(ADA), "a3")
		assert.deepInclude(shared(ADA, MAX).rules, { text: "Ben prefers mornings", by: ADA })
		assert.deepStrictEqual([...waiting(ADA), ...waiting(BEN)], [])
	})

	it("from the bot of who writes them waits for one yes, and a no drops it", () => {
		const { board, shared, make, propose, waiting, by } = setUp()
		make(RULES_NOTE, "Be brief")
		propose(ADA, MAX, RULES_NOTE, "Be brief.\nBe kind.", true)
		assert.strictEqual(shared(ADA, MAX).rules?.text, "Be brief")
		assert.strictEqual(waiting(ADA)[0]?.was, "Be brief")
		board.sharedNotes.answer(waiting(ADA)[0]?.id ?? "", false, by(ADA), "a1")
		assert.deepStrictEqual(waiting(ADA), [])
		propose(ADA, MAX, RULES_NOTE, "Be brief.\nBe kind.")
		board.sharedNotes.answer(waiting(ADA)[0]?.id ?? "", true, by(ADA), "a2")
		assert.strictEqual(shared(BEN, IVY).rules?.text, "Be brief.\nBe kind.")
	})

	it("from a member waits for who writes them, and is refused once the note moved on", () => {
		const { board, make, waiting, by, shared } = setUp()
		const note = make(RULES_NOTE, "Be brief")
		board.sharedNotes.propose({ id: "p1", path: RULES_NOTE, text: "Be long" }, by(BEN))
		assert.deepInclude(waiting(ADA)[0], { by: BEN, sent: true })
		const was = { path: note.path, text: note.text }
		board.sharedNotes.save({ id: note.id, was, to: { ...was, text: "Be kind" } }, by(ADA), "k")
		assert.strictEqual(
			tagOf(() => board.sharedNotes.answer("p1", true, by(ADA), "a1")),
			"Changed",
		)
		assert.strictEqual(shared(ADA, MAX).rules?.text, "Be kind")
		// its writer can take it back
		board.sharedNotes.answer("p1", false, by(BEN), "a2")
		assert.deepStrictEqual(waiting(ADA), [])
	})
})

describe("what a person says of themselves", () => {
	it("is given to their own bots in kira, and never in a teammate's chat or to anyone else's", () => {
		const { board, shared, by } = setUp()
		board.sharedNotes.aboutSave("I am in Lisbon", "", by(ADA))
		assert.strictEqual(shared(ADA, MAX).about, "I am in Lisbon")
		assert.isNull(shared(BEN, MAX).about)
		assert.isNull(shared(BEN, IVY).about)
		assert.strictEqual(board.sharedNotes.page(BEN).about.text, "")
		board.sharedNotes.aboutSave("I am in Porto", "", by(BEN))
		assert.isNull(shared(BEN, APP).about)
		assert.strictEqual(shared(BEN, IVY).about, "I am in Porto")
	})

	it("keeps the text before, and refuses one written over a newer one", () => {
		const { board, by } = setUp()
		board.sharedNotes.aboutSave("One", "", by(ADA))
		assert.deepStrictEqual(board.sharedNotes.aboutSave("Two", "One", by(ADA)), {
			text: "Two",
			before: "One",
		})
		assert.strictEqual(
			tagOf(() => board.sharedNotes.aboutSave("Three", "One", by(ADA))),
			"Changed",
		)
	})
})
