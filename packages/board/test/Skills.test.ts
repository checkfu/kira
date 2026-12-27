import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { A_BOT_MOST, FROM_OUTSIDE } from "../src/Skills.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// How a job is done, written once and given to any bot: any member writes and changes one, with
// history and Undo; what a bot writes is a draft, given to no bot until a person saves it.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const DAY = Date.UTC(2026, 11, 14, 8, 0)
const REPORT = {
	name: "weekly-report",
	when: "When someone asks for the weekly report",
	text: "# Weekly report\n1. Read what closed.",
}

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
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt", keyDigest: "d" }, 3)
	let ids = 0
	const call = (over: Partial<DoorCall["actor"]> = {}): DoorCall => ({
		actor: { by: MAX, kind: "agent", for: ADA, door: "mcp", at: DAY, ...over },
		link: (path) => path,
		newId: (type) => `${type}_${(ids += 1)}`,
	})
	const give = (was: ReadonlyArray<string>, to: ReadonlyArray<string>, key: string) =>
		board.skills.give(MAX, was, to, person(ADA, 10), key)
	/** The host heard everything, as it stands now. */
	const hear = () => {
		for (const work of board.hosted.work()) {
			board.hosted.heard(work.bot.id, work.asOf)
		}
	}
	return { board, call, give, hear }
}

describe("the workspace's skills", () => {
	it("are written by one member and changed by another, each change a line that can be undone", () => {
		const { board } = world()
		const made = board.skills.make({ id: "s1", ...REPORT }, person(ADA, 5), "k1")
		assert.strictEqual(made.saved, ADA)
		assert.strictEqual(made.by, ADA)
		const to = { ...REPORT, text: "# Weekly report\n1. Ask first." }
		board.skills.save({ id: "s1", was: REPORT, to }, person(BEN, 6), "k2")
		// sent again, it is the same change, not a second
		board.skills.save({ id: "s1", was: REPORT, to }, person(BEN, 6), "k2")
		const lines = board.history("skill", "s1")
		assert.deepStrictEqual(lines.map((line) => line.field).sort(), ["created", "text"])
		const edited = lines.find((line) => line.field === "text")
		assert.strictEqual(edited?.by, BEN)
		board.undo(edited?.seq ?? 0, person(ADA, 7), "u1")
		assert.strictEqual(board.skills.get("s1")?.text, REPORT.text)
	})

	it("refuse an edit of words that changed since they were read, whole", () => {
		const { board } = world()
		board.skills.make({ id: "s1", ...REPORT }, person(ADA, 5), "k1")
		board.skills.save(
			{ id: "s1", was: REPORT, to: { ...REPORT, when: "On Fridays" } },
			person(BEN, 6),
			"k2",
		)
		assert.strictEqual(
			tag(() =>
				board.skills.save(
					{ id: "s1", was: REPORT, to: { ...REPORT, name: "report", text: "Other" } },
					person(ADA, 7),
					"k3",
				),
			),
			"Changed",
		)
		assert.strictEqual(board.skills.get("s1")?.name, "weekly-report")
	})

	it("share no name while in use, whatever is brought back", () => {
		const { board } = world()
		board.skills.make({ id: "s1", ...REPORT }, person(ADA, 5), "k1")
		assert.strictEqual(
			tag(() => board.skills.make({ id: "s2", ...REPORT }, person(ADA, 5), "k2")),
			"BadInput",
		)
		board.skills.archive("s1", true, person(ADA, 6), "k3")
		board.skills.make({ id: "s2", ...REPORT }, person(ADA, 7), "k4")
		assert.strictEqual(
			tag(() => board.skills.archive("s1", false, person(ADA, 8), "k5")),
			"BadInput",
		)
	})
})

describe("a skill a bot writes", () => {
	it("shows a draft's line of history to its person and the bot that wrote it, to others once saved", () => {
		const { board, call } = world()
		board.skills.propose({ id: "s_draft", ...REPORT }, undefined, call().actor, "d1")
		const lines = (reader: string) =>
			board.changesSince(0, 50, reader).filter((line) => line.type === "skill").length
		const group = { by: MAX, from: 0, until: DAY * 2 }
		const toUndo = (who: string) => board.undoGroups.changes(group, person(who, DAY + 1)).length
		assert.deepStrictEqual([lines(ADA), lines(MAX), lines(BEN)], [1, 1, 0])
		assert.deepStrictEqual([toUndo(ADA), toUndo(BEN)], [1, 0])
		const [draft] = board.skills.list(false, ADA)
		board.skills.save({ id: draft?.id ?? "", was: REPORT, to: REPORT }, person(ADA, DAY + 1), "k1")
		assert.deepStrictEqual([lines(BEN), toUndo(BEN)], [2, 1])
	})

	it("is a draft that says where its words came from, and no bot has it until a person saves it", () => {
		const { board, call, give } = world()
		board.skills.propose(
			{ id: "s_draft", ...REPORT },
			"https://example.com/how",
			call().actor,
			"d1",
		)
		const [draft] = board.skills.list(false, ADA)
		const id = draft?.id ?? ""
		assert.strictEqual(draft?.saved, null)
		assert.strictEqual(draft?.source, "https://example.com/how")
		assert.strictEqual(draft?.by, MAX)
		assert.strictEqual(
			tag(() => give([], [id], "g1")),
			"BadInput",
		)
		assert.deepStrictEqual(board.skills.given([id]), [])

		// a draft is its person's: another member has none, to list, to read or to save
		assert.deepStrictEqual(board.skills.list(false, BEN), [])
		assert.isUndefined(board.skills.seenBy(id, BEN))
		assert.strictEqual(
			tag(() => board.skills.save({ id, was: REPORT, to: REPORT }, person(BEN, DAY + 1), "kb")),
			"NotFound",
		)
		board.skills.save({ id, was: REPORT, to: REPORT }, person(ADA, DAY + 1), "k1")
		assert.strictEqual(board.skills.get(id)?.saved, ADA)
		// saved, it is the workspace's: everyone lists it
		assert.deepStrictEqual(
			board.skills.list(false, BEN).map((line) => line.id),
			[id],
		)
		give([], [id], "g2")
		assert.deepStrictEqual(
			board.skills.given(board.hosted.get(MAX)?.skills ?? []).map((skill) => skill.name),
			["weekly-report"],
		)
		// the save undone, it is a draft again and the bot is without it
		const saved = board.history("skill", id).find((line) => line.field === "saved")
		board.undo(saved?.seq ?? 0, person(ADA, DAY + 2), "u1")
		assert.deepStrictEqual(board.skills.given([id]), [])
	})

	it("is not another member's to put away, by its id or by undoing its first line", () => {
		const { board, call } = world()
		board.skills.propose({ id: "s_draft", ...REPORT }, undefined, call().actor, "d1")
		const id = board.skills.list(false, ADA)[0]?.id ?? ""
		assert.strictEqual(
			tag(() => board.skills.archive(id, true, person(BEN, DAY + 1), "ka")),
			"NotFound",
		)
		assert.isFalse(board.skills.get(id)?.archived)
		const created = board.history("skill", id).find((line) => line.field === "created")
		assert.strictEqual(
			tag(() => board.undo(created?.seq ?? 0, person(BEN, DAY + 2), "u2")),
			"NotFound",
		)
		assert.isFalse(board.skills.get(id)?.archived)
		// its person may put it away
		board.skills.archive(id, true, person(ADA, DAY + 3), "kp")
		assert.isTrue(board.skills.get(id)?.archived)
	})

	it("keeps its words out of its first line of history, so that no one else reads them there", () => {
		const { board, call } = world()
		board.skills.propose({ id: "s1", ...REPORT }, undefined, call().actor, "d1")
		const created = board.history("skill", "s1").find((line) => line.field === "created")
		assert.notInclude(JSON.stringify(created), "Read what closed")
		// a saved skill's first line has them, as any skill's does
		board.skills.make({ id: "s2", ...REPORT, name: "other-report" }, person(ADA, DAY + 3), "k9")
		const made = board.history("skill", "s2").find((line) => line.field === "created")
		assert.include(JSON.stringify(made), "Read what closed")
	})

	it("says it is from outside when its writer had read outside words and named no place", () => {
		const { board, call } = world()
		board.skills.propose({ id: "s1", ...REPORT }, undefined, call({ outside: true }).actor, "d1")
		assert.strictEqual(board.skills.get("s1")?.source, FROM_OUTSIDE)
	})

	it("is neither saved nor changed by a bot", () => {
		const { board, call } = world()
		board.skills.propose({ id: "s1", ...REPORT }, undefined, call().actor, "d1")
		assert.strictEqual(
			tag(() => board.skills.save({ id: "s1", was: REPORT, to: REPORT }, call().actor, "k1")),
			"PeopleOnly",
		)
	})
})

describe("a bot's skills", () => {
	it("are its person's to set, with a line of history, and the bot is told again", () => {
		const { board, give, hear } = world()
		board.skills.make({ id: "s1", ...REPORT }, person(BEN, 5), "k1")
		hear()
		give([], ["s1"], "g1")
		assert.deepStrictEqual(board.hosted.get(MAX)?.skills, ["s1"])
		assert.isTrue(board.hosted.get(MAX)?.behind)
		assert.strictEqual(
			tag(() => board.skills.give(MAX, ["s1"], [], person(BEN, 11), "g2")),
			"NotYours",
		)
		const line = board.history("hosted_bot", MAX).find((each) => each.field === "skills")
		board.undo(line?.seq ?? 0, person(ADA, 12), "u1")
		assert.deepStrictEqual(board.hosted.get(MAX)?.skills, [])
	})

	it("changed while the bot is being told, leave it to be told again", () => {
		const { board, give, hear } = world()
		board.skills.make({ id: "s1", ...REPORT }, person(ADA, 5), "k1")
		give([], ["s1"], "g1")
		const [work] = board.hosted.work()
		board.skills.save(
			{ id: "s1", was: REPORT, to: { ...REPORT, text: "Other" } },
			person(BEN, 10),
			"k2",
		)
		board.hosted.heard(MAX, work?.asOf ?? 0)
		assert.isTrue(board.hosted.get(MAX)?.behind)
		hear()
		assert.isFalse(board.hosted.get(MAX)?.behind)
	})

	it(`are ${A_BOT_MOST} at most`, () => {
		const { board, give } = world()
		const ids = Array.from({ length: A_BOT_MOST + 1 }, (_, index) => `s${index}`)
		for (const id of ids) {
			board.skills.make({ id, ...REPORT, name: `skill-${id}` }, person(ADA, 5), `k-${id}`)
		}
		assert.strictEqual(
			tag(() => give([], ids, "g1")),
			"BadInput",
		)
		assert.strictEqual(
			tag(() => give([], ids.slice(1), "g2")),
			"ran",
		)
	})
})

describe("a skill a bot proposes at the door", () => {
	const propose = (made: ReturnType<typeof world>, text: string, key: string) =>
		makeDoor(made.board).act(
			{ command: "SkillPropose", input: { ...REPORT, text }, key },
			made.call(),
		)

	it("is a draft of its person's: its bot has no more skills than before", () => {
		const made = world()
		const { done } = propose(made, REPORT.text, "p1")
		assert.include(done, "Drafted the skill weekly-report.")
		const [draft] = made.board.skills.list(false, ADA)
		assert.isNull(draft?.saved ?? null)
		assert.deepStrictEqual(made.board.hosted.get(MAX)?.skills, [])
		assert.deepStrictEqual(made.board.skills.list(false, BEN), [])
		// one draft of a name waits at a time
		assert.strictEqual(
			tag(() => propose(made, "Something else.", "p2")),
			"BadInput",
		)
	})

	it("keeps no name from anyone while it is a draft, and is refused one another skill was saved with since", () => {
		const made = world()
		const { board } = made
		propose(made, REPORT.text, "p1")
		const id = board.skills.list(false, ADA)[0]?.id ?? ""
		const other = { ...REPORT, name: "other" }
		board.skills.make({ id: "s1", ...other }, person(BEN, DAY + 1), "k1")
		assert.strictEqual(
			tag(() => board.skills.save({ id, was: REPORT, to: other }, person(ADA, DAY + 2), "k2")),
			"BadInput",
		)
		// Ben may use the name of a draft Ben can't see
		board.skills.make({ id: "s2", ...REPORT }, person(BEN, DAY + 3), "k3")
		assert.isNull(board.skills.get(id)?.saved ?? null)
	})

	it("of a saved skill's name is a change to it: saved, the skill says the new words and the draft is put away", () => {
		const made = world()
		const { board } = made
		const saved = board.skills.make({ id: "s1", ...REPORT }, person(ADA, 5), "k1")
		assert.include(propose(made, "Read what closed, then what slipped.", "p1").done, "a change to")
		const draft = board.skills.list(false, ADA).find((skill) => skill.saved === null)
		const id = draft?.id ?? ""
		const read = board.skills.get(id)
		assert.isDefined(read)
		if (read === undefined) {
			return
		}
		assert.strictEqual(board.skills.over(read)?.id, "s1")
		const words = { ...REPORT, text: read.text }
		// its reader has to have read the skill it goes over, as it is now
		for (const over of [undefined, { ...saved, text: "Old." }, { ...saved, id: "other" }]) {
			assert.strictEqual(
				tag(() =>
					board.skills.save(
						{ id, was: words, to: words, ...(over === undefined ? {} : { over }) },
						person(ADA, DAY + 1),
						`no ${over?.text}`,
					),
				),
				"Changed",
			)
		}
		const after = board.skills.save(
			{ id, was: words, to: words, over: saved },
			person(ADA, DAY + 1),
			"k2",
		)
		assert.deepStrictEqual([after.id, after.text], [saved.id, words.text])
		assert.isTrue(board.skills.get(id)?.archived)
		const line = board.history("skill", "s1").find((each) => each.field === "text")
		board.undo(line?.seq ?? 0, person(ADA, DAY + 2), "u1")
		assert.strictEqual(board.skills.get("s1")?.text, REPORT.text)
	})
})
