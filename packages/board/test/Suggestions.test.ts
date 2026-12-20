import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { HUNKS_LIMIT } from "../src/Suggestions.ts"
import type { Proposed } from "../src/Suggestions.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at = 1000): Actor => person(ADA, at)
const ben = (at = 1000): Actor => person(BEN, at)
const bot = (by: string, at: number): Actor => ({ by, kind: "agent", for: ADA, door: "mcp", at })
const claude = (at: number) => bot("agent_claude", at)
const TEXT = "# Plan\n\nShip the list first.\n\nThen the board.\n"

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BEN, person(ADA, 1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.docs.create({ id: "d", title: "Plan", text: TEXT }, ada(), "kd")
	return made
}
type Made = ReturnType<typeof board>
const idAt = (made: Made, index: number) => made.docs.blocks("d")[index]?.id ?? ""
const tagOf = <A>(work: () => A) => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}
/** Three changes: the second block reworded, a block put under the last, the heading removed. */
const three = (made: Made): ReadonlyArray<Proposed> => [
	{ _tag: "Replace", block: idAt(made, 1), markdown: "Ship the board first." },
	{ _tag: "Insert", markdown: "Then the docs.", after: idAt(made, 2) },
	{ _tag: "Delete", block: idAt(made, 0) },
]
const suggested = (made: Made, id = "s1") =>
	made.suggestions.suggest({ id, doc: "d", summary: "Reorder", edits: three(made) }, claude(2000))
const seeded = (seed: number) => {
	let state = seed
	return () => {
		state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
		return state / 2_147_483_648
	}
}

describe("suggestions", () => {
	it("suggesting never changes the doc, and keeps what each block read then", () => {
		const made = board()
		const lines = made.records.history("doc", "d").length
		const suggestion = suggested(made)
		assert.strictEqual(made.docs.get("d")?.text, TEXT)
		// the doc itself has no new line of history
		assert.strictEqual(made.records.history("doc", "d").length, lines)
		assert.deepStrictEqual(
			[suggestion.by, suggestion.author, suggestion.state, suggestion.summary],
			["agent_claude", ADA, "open", "Reorder"],
		)
		assert.deepStrictEqual(
			suggestion.hunks.map((hunk) => [hunk.i, hunk.action, hunk.was, hunk.markdown, hunk.state]),
			[
				[0, "replace", "Ship the list first.", "Ship the board first.", "open"],
				[1, "insert", null, "Then the docs.", "open"],
				[2, "delete", "# Plan", null, "open"],
			],
		)
		// the same id again from its maker answers the one there is; from another it is taken
		assert.deepStrictEqual(suggested(made), suggestion)
		assert.strictEqual(
			tagOf(() =>
				made.suggestions.suggest(
					{ id: "s1", doc: "d", summary: "Mine", edits: three(made) },
					bot("agent_other", 2500),
				),
			),
			"IdTaken",
		)
		assert.deepStrictEqual(made.suggestions.forDoc("d"), [suggestion])
	})

	// SEEN 2026-12-19 (KIR-1371): an add placed after a block the same suggestion removes was taken,
	// and once the removal was accepted the add could only be rejected
	it("refuses an add placed after a block it also removes, saying how to send it instead", () => {
		const made = board()
		const last = idAt(made, 2)
		let said = ""
		try {
			made.suggestions.suggest(
				{
					id: "s",
					doc: "d",
					summary: "Close it",
					edits: [
						{ _tag: "Delete", block: last },
						{ _tag: "Insert", markdown: "A new closing line.", after: last },
					],
				},
				claude(2000),
			)
		} catch (error) {
			said = isRefused(error) ? `${error.tag}: ${error.message}` : String(error)
		}
		assert.strictEqual(
			said,
			`BadInput: Change 2 of 2 adds after block ${last}, which change 1 removes. Replace that block with the new words instead, or add them after another block. Nothing was suggested.`,
		)
		assert.deepStrictEqual(made.suggestions.forDoc("d"), [])
	})

	it("refuses one with no change, too many, a change that changes nothing, a block not there, an archived doc", () => {
		const made = board()
		const suggest = (edits: ReadonlyArray<Proposed>, doc = "d") =>
			tagOf(() => made.suggestions.suggest({ id: "s", doc, summary: "x", edits }, claude(2000)))
		assert.strictEqual(suggest([]), "BadInput")
		assert.strictEqual(
			suggest(
				Array.from({ length: HUNKS_LIMIT + 1 }, (): Proposed => ({
					_tag: "Insert",
					markdown: "More.",
					after: null,
				})),
			),
			"TooMany",
		)
		assert.strictEqual(
			suggest([{ _tag: "Replace", block: idAt(made, 1), markdown: "Ship the list first." }]),
			"BadInput",
		)
		assert.strictEqual(suggest([{ _tag: "Delete", block: "nope" }]), "NotFound")
		assert.strictEqual(
			suggest([{ _tag: "Delete", block: idAt(made, 1), was: "Something else." }]),
			"Changed",
		)
		assert.strictEqual(
			suggest([{ _tag: "Insert", markdown: "x", after: null }], "nope"),
			"NotFound",
		)
		assert.deepStrictEqual(made.suggestions.forDoc("d"), [])
		made.docs.edit("d", "archived", false, true, ada(3000), "ka")
		assert.strictEqual(suggest([{ _tag: "Insert", markdown: "x", after: null }]), "Archived")
	})

	// SEEN of a bot's limit: the inbox went on saying what had long been settled
	it("asks for a decision in the inbox until every change is decided, or it is withdrawn", () => {
		const asked = (made: Made) =>
			made.notices.inbox(ADA).entries.filter((entry) => entry.reasons.includes("suggested")).length
		const made = board()
		suggested(made)
		assert.strictEqual(asked(made), 1)
		made.suggestions.accept("s1", 0, false, ben(3000), "a1")
		made.suggestions.reject("s1", 1, ben(3001))
		assert.strictEqual(asked(made), 1)
		made.suggestions.reject("s1", 2, ben(3002))
		assert.strictEqual(asked(made), 0)
		const back = board()
		suggested(back)
		back.suggestions.withdraw("s1", claude(3000))
		assert.strictEqual(asked(back), 0)
		// undoing its making takes it back, and undoing that asks again
		const undone = board()
		suggested(undone)
		const line = undone.records.history("suggestion", "s1").at(-1)
		undone.undo(line?.seq ?? 0, ben(3000), "u1")
		assert.strictEqual(asked(undone), 0)
		undone.undo(undone.records.history("suggestion", "s1").at(-1)?.seq ?? 0, ben(3001), "u2")
		assert.strictEqual(asked(undone), 1)
	})

	it("only a person accepts; an accepted hunk is the person's next line of the doc's history", () => {
		const made = board()
		suggested(made)
		assert.strictEqual(
			tagOf(() => made.suggestions.accept("s1", 0, false, claude(3000), "a0")),
			"PeopleOnly",
		)
		const lines = made.activity("doc", "d").length
		const after = made.suggestions.accept("s1", 0, false, ben(4000), "a1")
		assert.strictEqual(
			made.docs.get("d")?.text,
			"# Plan\n\nShip the board first.\n\nThen the board.\n",
		)
		assert.deepStrictEqual(
			[after.state, after.hunks[0]?.state, after.hunks[0]?.decidedBy, after.hunks[0]?.decidedAt],
			["open", "accepted", BEN, 4000],
		)
		const line = made.activity("doc", "d").at(-1)
		assert.strictEqual(made.activity("doc", "d").length, lines + 1)
		assert.deepStrictEqual([line?.by, line?.kind], [BEN, "person"])
		// accepting it again does nothing; another person finds it decided
		assert.deepStrictEqual(made.suggestions.accept("s1", 0, false, ben(4500), "a2"), after)
		assert.strictEqual(
			tagOf(() => made.suggestions.accept("s1", 0, false, ada(4600), "a3")),
			"NotAllowedHere",
		)
		assert.strictEqual(
			tagOf(() => made.suggestions.reject("s1", 0, ada(4700))),
			"NotAllowedHere",
		)
		// undoing the person's line puts the words back and opens the hunk again
		made.undo(line?.seq ?? 0, ben(5000), "u1")
		assert.strictEqual(made.docs.get("d")?.text, TEXT)
		assert.strictEqual(made.suggestions.get("s1")?.hunks[0]?.state, "open")
	})

	// KIR-1165: an Accept undone took its words out of the doc, and the hunk stayed accepted
	it("an accept undone opens its hunk and asks again; redone, it is accepted again", () => {
		const asked = (made: Made) =>
			made.notices.inbox(ADA).entries.filter((entry) => entry.reasons.includes("suggested")).length
		const made = board()
		suggested(made)
		made.suggestions.reject("s1", 1, ben(3000))
		made.suggestions.reject("s1", 2, ben(3001))
		made.suggestions.accept("s1", 0, false, ben(4000), "a1")
		const accepted = made.suggestions.get("s1")
		assert.strictEqual(accepted?.state, "settled")
		assert.strictEqual(asked(made), 0)
		const line = made.undoLast(ben(5000), 0, "u1")
		assert.strictEqual(made.docs.get("d")?.text, TEXT)
		const undone = made.suggestions.get("s1")
		assert.deepStrictEqual(
			[undone?.state, undone?.hunks[0]?.state, undone?.hunks[0]?.decidedBy],
			["open", "open", null],
		)
		assert.strictEqual(asked(made), 1)
		made.undo(line.line ?? 0, ben(6000), "r1")
		assert.strictEqual(
			made.docs.get("d")?.text,
			"# Plan\n\nShip the board first.\n\nThen the board.\n",
		)
		assert.deepStrictEqual(made.suggestions.get("s1"), accepted)
		assert.strictEqual(asked(made), 0)
	})

	it("a block changed since is refused unless forced, and one that is gone can only be rejected", () => {
		const made = board()
		suggested(made)
		made.docs.editBlocks(
			"d",
			[{ _tag: "Replace", block: idAt(made, 1), markdown: "Ship the list first, on Friday." }],
			ada(3000),
			"e1",
		)
		assert.strictEqual(
			tagOf(() => made.suggestions.accept("s1", 0, false, ada(4000), "a1")),
			"Changed",
		)
		assert.strictEqual(made.suggestions.get("s1")?.hunks[0]?.state, "open")
		made.suggestions.accept("s1", 0, true, ada(4100), "a2")
		assert.include(made.docs.get("d")?.text ?? "", "Ship the board first.")
		// the heading is deleted by hand: the hunk that deletes it has no block to act on
		made.docs.editBlocks("d", [{ _tag: "Delete", block: idAt(made, 0) }], ada(5000), "e2")
		assert.strictEqual(
			tagOf(() => made.suggestions.accept("s1", 2, true, ada(5100), "a3")),
			"NotFound",
		)
		assert.strictEqual(made.suggestions.reject("s1", 2, ada(5200)).hunks[2]?.state, "rejected")
	})

	it("a person or its maker rejects; only its maker withdraws; settled once every hunk is decided", () => {
		const made = board()
		suggested(made)
		// two more, made while the doc still reads as it did
		suggested(made, "s2")
		suggested(made, "s3")
		assert.strictEqual(
			tagOf(() => made.suggestions.reject("s1", 0, bot("agent_other", 3000))),
			"NotYours",
		)
		assert.strictEqual(made.suggestions.reject("s1", 0, claude(3100)).hunks[0]?.state, "rejected")
		assert.strictEqual(made.suggestions.reject("s1", 1, ben(3200)).state, "open")
		assert.strictEqual(made.suggestions.accept("s1", 2, false, ben(3300), "a").state, "settled")
		assert.strictEqual(
			tagOf(() => made.suggestions.withdraw("s1", claude(3400))),
			"NotAllowedHere",
		)
		// one still open: a person cannot withdraw it, its maker can, and then nothing of it is decided
		assert.strictEqual(
			tagOf(() => made.suggestions.withdraw("s2", ada(4000))),
			"NotYours",
		)
		assert.strictEqual(made.suggestions.withdraw("s2", claude(4100)).state, "withdrawn")
		assert.strictEqual(
			tagOf(() => made.suggestions.accept("s2", 0, false, ada(4200), "b")),
			"NotAllowedHere",
		)
		// a person takes one back for its maker; another bot may not
		assert.strictEqual(
			tagOf(() =>
				made.undo(
					made.records.history("suggestion", "s3")[0]?.seq ?? 0,
					bot("agent_other", 5000),
					"u0",
				),
			),
			"NotYours",
		)
		made.undo(made.records.history("suggestion", "s3")[0]?.seq ?? 0, ben(5100), "u1")
		assert.deepStrictEqual(
			made.suggestions.forDoc("d").map((each) => [each.id, each.state]),
			[
				["s1", "settled"],
				["s2", "withdrawn"],
				["s3", "withdrawn"],
			],
		)
	})

	it("nothing is accepted into an archived doc, and a purged doc takes its suggestions", () => {
		const made = board()
		suggested(made)
		made.docs.edit("d", "archived", false, true, ada(3000), "ka")
		assert.strictEqual(
			tagOf(() => made.suggestions.accept("s1", 0, false, ada(4000), "a")),
			"Archived",
		)
		assert.strictEqual(made.suggestions.get("s1")?.hunks[0]?.state, "open")
		made.docs.purge("d", ada(5000), "kp")
		assert.isUndefined(made.suggestions.get("s1"))
	})

	it("goes with a backup, and a backup from before suggestions restores with none", () => {
		const made = board()
		const suggestion = suggested(made)
		made.suggestions.reject("s1", 1, ada(3000))
		const taken = made.backup()
		const copy = makeBoard(memory())
		copy.restore(taken)
		assert.deepStrictEqual(copy.suggestions.forDoc("d"), made.suggestions.forDoc("d"))
		assert.strictEqual(copy.suggestions.get("s1")?.hunks.length, suggestion.hunks.length)
		const { suggestions: _, suggestion_hunks: __, ...older } = taken.tables
		const before = makeBoard(memory())
		before.restore({ version: 1, tables: older })
		assert.deepStrictEqual(before.suggestions.forDoc("d"), [])
	})

	it("on generated decisions: proposed never changes, a hunk is decided once, settled counts every hunk", () => {
		for (let seed = 1; seed <= 60; seed += 1) {
			const next = seeded(seed)
			const made = board()
			const proposed = suggested(made).hunks.map(({ action, block, was, markdown }) => [
				action,
				block,
				was,
				markdown,
			])
			const decided = new Map<number, string>()
			for (let step = 0; step < 8; step += 1) {
				const i = Math.floor(next() * 3)
				const accept = next() < 0.5
				const ran = tagOf(() =>
					accept
						? made.suggestions.accept("s1", i, true, ada(3000 + step), `k${seed}:${step}`)
						: made.suggestions.reject("s1", i, ben(3000 + step)),
				)
				const want = accept ? "accepted" : "rejected"
				if (!decided.has(i)) {
					assert.strictEqual(ran, "ran", `seed ${seed} step ${step}`)
					decided.set(i, want)
				} else if (decided.get(i) !== want) {
					assert.strictEqual(ran, "NotAllowedHere", `seed ${seed} step ${step}`)
				}
				const now = made.suggestions.get("s1")
				assert.deepStrictEqual(
					now?.hunks.map(({ action, block, was, markdown }) => [action, block, was, markdown]),
					proposed,
					`seed ${seed} step ${step}`,
				)
				assert.deepStrictEqual(
					now?.hunks.map((hunk) => hunk.state),
					[0, 1, 2].map((at) => decided.get(at) ?? "open"),
					`seed ${seed} step ${step}`,
				)
				assert.strictEqual(now?.state, decided.size === 3 ? "settled" : "open", `seed ${seed}`)
			}
		}
	})

	it("its making is a line of history: the bot's person alone hears of it", () => {
		const made = board()
		// both follow the doc; Ada's bot suggests
		made.notices.follow("doc", "d", true, ben(1500))
		made.notices.follow("doc", "d", true, ada(1500))
		suggested(made)
		const line = made.activity("doc", "d").at(-1)
		assert.deepStrictEqual(
			[line?.type, line?.record, line?.field, line?.by, line?.kind],
			["suggestion", "s1", "created", "agent_claude", "agent"],
		)
		// the decider, the bot's person, hears of it; a doc follower hears nothing
		assert.deepStrictEqual(
			made.notices
				.inbox(ADA)
				.entries.map((entry) => [entry.subjectType, entry.subject, entry.reason, entry.excerpt]),
			[["doc", "d", "suggested", "Reorder"]],
		)
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
		// undoing the line withdraws the suggestion, as a session's undo does for each
		made.undo(line?.seq ?? 0, ada(5000), "u1")
		assert.strictEqual(made.suggestions.get("s1")?.state, "withdrawn")
		assert.strictEqual(
			tagOf(() => made.suggestions.accept("s1", 0, false, ada(5100), "a")),
			"NotAllowedHere",
		)
		// a person's own suggestion tells nobody: its author is no bot's person
		made.suggestions.suggest(
			{
				id: "s9",
				doc: "d",
				summary: "Mine",
				edits: [{ _tag: "Insert", markdown: "x", after: null }],
			},
			ben(6000),
		)
		// and what was taken back waits on nobody
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
		// a purged doc takes the lines with it
		made.docs.edit("d", "archived", false, true, ada(7000), "ka")
		made.docs.purge("d", ada(8000), "kp")
		// the line stays, saying who suggested and when, with nothing of what; the rows are gone
		assert.deepStrictEqual(
			made.records.history("suggestion", "s1").map((each) => [each.field, each.now]),
			[
				["created", null],
				["archived", null],
			],
		)
		const tables = made.backup().tables
		assert.deepStrictEqual([tables["suggestions"], tables["suggestion_hunks"]], [[], []])
	})
})
