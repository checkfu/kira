import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINUTE = 60_000
const WINDOW = 10 * MINUTE
const claude = (at: number, more: Partial<Actor> = {}): Actor => ({
	by: "agent_claude",
	kind: "agent",
	for: ADA,
	door: "mcp",
	at,
	...more,
})

const board = (sql = memory()) => {
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BEN, person(ADA, 1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.issues.file({ id: "t", title: "Fix", description: "Start." }, person(ADA, 2), "file")
	return made
}
const lines = (made: ReturnType<typeof board>) =>
	made.history("issue", "t").filter((line) => line.field === "description")
const now = (made: ReturnType<typeof board>) => made.issues.get("t")?.description
const tagOf = (work: () => void) => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

const stranger = (at: number) => claude(at, { outside: true })

describe("words put back", () => {
	it("come back with the mark they had, in an issue and its comments", () => {
		const made = board()
		made.issues.edit("t", "title", "Fix", "Do this", stranger(3), "a")
		made.issues.edit("t", "title", "Do this", "Fix it", person(ADA, 4), "b")
		assert.deepStrictEqual(made.outside("issue", "t"), [])
		const last = () => made.history("issue", "t").at(-1)?.seq ?? 0
		made.undo(last(), person(ADA, 5), "c")
		assert.strictEqual(made.issues.get("t")?.title, "Do this")
		assert.deepStrictEqual(made.outside("issue", "t"), ["title"])
		// the undo undone: the person's words again, and theirs
		made.undo(last(), person(ADA, 6), "d")
		assert.deepStrictEqual(made.outside("issue", "t"), [])
		// nobody is held from writing over either
		made.issues.edit("t", "title", "Fix it", "Fix", claude(7), "e")

		made.messages.post(
			{ id: "m", homeType: "issue", home: "t", body: "Do that" },
			{ ...person(ADA, 8), outside: true },
			"m",
		)
		made.messages.edit("m", "body", "Do that", "Thanks", person(ADA, 9), "m2")
		assert.notInclude(made.outside("message", "m"), "body")
		const [edited] = made.history("message", "m").slice(-1)
		made.undo(edited?.seq ?? 0, person(ADA, 10), "m3")
		assert.include(made.outside("message", "m"), "body")
	})

	it("go back to an earlier version with its mark", () => {
		const made = board()
		made.issues.edit("t", "description", "Start.", "Do this.", stranger(3), "a")
		const then = made.activity("issue", "t").at(-1)?.seq ?? 0
		made.issues.edit("t", "description", "Do this.", "Ours.", person(ADA, 4), "b")
		made.goBack.run(
			"issue",
			"t",
			made.goBack.plan("issue", "t", then, person(ADA, 5)).reviewed,
			person(ADA, 5),
			"c",
		)
		assert.strictEqual(made.issues.get("t")?.description, "Do this.")
		assert.deepStrictEqual(made.outside("issue", "t"), ["description"])
	})

	it("come back in a doc, by undo and by bringing a version back", () => {
		const made = board()
		made.docs.create({ id: "d", title: "Plan", text: "One.\n\nTwo.\n" }, person(ADA, 3), "d")
		const body = made.docs.get("d")?.body ?? ""
		made.docs.save("d", body, "Do this.\n\nTwo.\n", { ...person(ADA, 4), outside: true }, "d1")
		made.docs.save("d", made.docs.get("d")?.body ?? "", "One.\n\nTwo.\n", person(ADA, WINDOW), "d2")
		assert.deepStrictEqual(made.outside("doc", "d"), [])
		const [last] = made.history("doc", "d").slice(-1)
		made.undo(last?.seq ?? 0, person(ADA, 2 * WINDOW), "d3")
		assert.match(made.docs.get("d")?.text ?? "", /Do this/u)
		assert.deepStrictEqual(made.outside("doc", "d"), ["body"])
		// a person's version brought back is theirs, and the other's is not
		const here = () => made.docs.get("d")?.body ?? ""
		const back = (text: string, at: number) =>
			made.docs.save("d", here(), text, person(ADA, at), `b${at}`, true)
		back("One.\n\nTwo.\n", 3 * WINDOW)
		assert.deepStrictEqual(made.outside("doc", "d"), [])
		back("Do this.\n\nTwo.\n", 4 * WINDOW)
		assert.deepStrictEqual(made.outside("doc", "d"), ["body"])
	})
})

describe("an undo after its project was put away", () => {
	it("puts an issue and a doc back in the archived project they were taken out of", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch" }, person(ADA, 3), "p")
		made.issues.edit("t", "project", null, "p", person(ADA, 4), "in")
		made.docs.create({ id: "d", title: "Plan", text: "", project: "p" }, person(ADA, 5), "d")
		made.projects.edit("p", "archived", false, true, person(ADA, 6), "away")
		made.issues.edit("t", "project", "p", null, person(ADA, 7), "out")
		made.docs.edit("d", "project", "p", null, person(ADA, 8), "d-out")
		// chosen afresh it is refused, as archived (KIR-1086)
		assert.strictEqual(
			tagOf(() => made.issues.edit("t", "project", null, "p", person(ADA, 9), "again")),
			"Archived",
		)
		const last = (type: "issue" | "doc", id: string) => made.history(type, id).at(-1)?.seq ?? 0
		made.undo(last("issue", "t"), person(ADA, 10), "u1")
		made.undo(last("doc", "d"), person(ADA, 11), "u2")
		assert.strictEqual(made.issues.get("t")?.project, "p")
		assert.strictEqual(made.docs.get("d")?.project, "p")
	})
})

describe("a field no type has", () => {
	it("is refused as one, though every object has something by its name", () => {
		const { records } = board()
		for (const field of ["constructor", "toString", "nothing"]) {
			assert.strictEqual(
				tagOf(() => records.edit("issue", "t", field, null, "x", person(ADA, 9), field)),
				"BadInput",
			)
		}
	})
})

describe("Records.amend", () => {
	it("folds a caller's run of changes to a field into one line, from before the run to now", () => {
		const made = board()
		const { records } = made
		assert.isNull(
			records.amend(
				"issue",
				"t",
				"description",
				"Start.",
				"One.",
				person(ADA, MINUTE),
				"a",
				WINDOW,
			),
		)
		assert.strictEqual(
			records.amend(
				"issue",
				"t",
				"description",
				"One.",
				"Two.",
				person(ADA, 2 * MINUTE),
				"b",
				WINDOW,
			),
			"a",
		)
		assert.strictEqual(
			records.amend(
				"issue",
				"t",
				"description",
				"Two.",
				"Three.",
				person(ADA, 9 * MINUTE),
				"c",
				WINDOW,
			),
			"b",
		)
		assert.deepStrictEqual(
			lines(made).map((line) => [line.was, line.now]),
			[["Start.", "Three."]],
		)
		// one undo puts back the whole run
		made.undo(lines(made)[0]?.seq ?? 0, person(ADA, 10 * MINUTE), "u")
		assert.strictEqual(now(made), "Start.")
	})

	it("a replaced line's key still answers, until the field's next run begins", () => {
		const made = board()
		const { records } = made
		records.amend("issue", "t", "description", "Start.", "One.", person(ADA, MINUTE), "a", WINDOW)
		records.amend("issue", "t", "description", "One.", "Two.", person(ADA, 2 * MINUTE), "b", WINDOW)
		assert.deepStrictEqual(records.ran("a"), { type: "issue", record: "t" })
		assert.deepStrictEqual(records.ran("b"), { type: "issue", record: "t" })
		// `once` runs nothing for either
		assert.strictEqual(
			records.once("a", () => {
				throw new Error("ran again")
			}),
			"t",
		)
		// a new run, past the window: the old run's replaced keys are let go
		records.amend(
			"issue",
			"t",
			"description",
			"Two.",
			"Later.",
			person(ADA, 30 * MINUTE),
			"c",
			WINDOW,
		)
		assert.isUndefined(records.ran("a"))
		assert.strictEqual(lines(made).length, 2)
	})

	it("never folds across callers, doors or the outside mark, past the window, or into an undo or an undone line", () => {
		const made = board()
		const { records } = made
		const amend = (was: string, to: string, actor: Actor, key: string) =>
			records.amend("issue", "t", "description", was, to, actor, key, WINDOW)
		amend("Start.", "A.", person(ADA, MINUTE), "1")
		// someone else
		assert.isNull(amend("A.", "B.", person(BEN, 2 * MINUTE), "2"))
		// a bot for the same person, then the same bot with the outside mark
		assert.isNull(amend("B.", "C.", claude(3 * MINUTE), "3"))
		assert.isNull(amend("C.", "D.", claude(4 * MINUTE, { outside: true }), "4"))
		// the same person through another door
		assert.isNull(amend("D.", "E.", person(ADA, 5 * MINUTE, "mcp"), "5"))
		assert.isNull(amend("E.", "F.", person(ADA, 6 * MINUTE), "6"))
		// past the window
		assert.isNull(amend("F.", "G.", person(ADA, 17 * MINUTE), "7"))
		// an undone line is not folded into, and neither is the undo
		const last = lines(made).at(-1)?.seq ?? 0
		made.undo(last, person(ADA, 18 * MINUTE), "u")
		assert.isNull(amend("F.", "H.", person(ADA, 19 * MINUTE), "8"))
		assert.strictEqual(lines(made).length, 9)
		// only what the caller saw is changed
		assert.strictEqual(
			tagOf(() => amend("Stale.", "I.", person(ADA, 20 * MINUTE), "9")),
			"Changed",
		)
		assert.strictEqual(now(made), "H.")
	})

	it("a run that ends where it began leaves no line, and its key still answers", () => {
		const made = board()
		const { records } = made
		records.amend("issue", "t", "description", "Start.", "Other.", person(ADA, MINUTE), "a", WINDOW)
		assert.strictEqual(
			records.amend(
				"issue",
				"t",
				"description",
				"Other.",
				"Start.",
				person(ADA, 2 * MINUTE),
				"b",
				WINDOW,
			),
			"a",
		)
		assert.strictEqual(lines(made).length, 0)
		assert.strictEqual(now(made), "Start.")
		assert.deepStrictEqual(records.ran("b"), { type: "issue", record: "t" })
	})

	it("erasing the record forgets its replaced keys", () => {
		const made = board()
		const { records } = made
		records.amend("issue", "t", "description", "Start.", "One.", person(ADA, MINUTE), "a", WINDOW)
		records.amend("issue", "t", "description", "One.", "Two.", person(ADA, 2 * MINUTE), "b", WINDOW)
		made.issues.edit("t", "archived", false, true, person(ADA, 3 * MINUTE), "ar")
		made.issues.purge("t", person(ADA, 4 * MINUTE), "p")
		assert.isUndefined(records.ran("a"))
	})
})

describe("Records.undo on a field with no parts", () => {
	it("checks whose message it is before saying the edit was undone already", () => {
		const made = board()
		made.messages.post({ id: "m", homeType: "issue", home: "t", body: "One" }, person(ADA, 3), "m")
		made.messages.edit("m", "body", "One", "Two", person(ADA, 4), "edit")
		const edit = made.lastLine()
		made.undo(edit, person(ADA, 5), "undo")
		assert.strictEqual(
			tagOf(() => made.undo(edit, person(BEN, 6), "other")),
			"NotYours",
		)
	})

	it("keeps another person's edit to the same value when an old undo is repeated", () => {
		const sql = memory()
		const made = board(sql)
		made.issues.edit("t", "status", "backlog", "todo", person(ADA, 3), "edit")
		const change = made.lastLine()
		const first = made.undo(change, person(ADA, 4), "undo")
		made.issues.edit("t", "status", "backlog", "todo", person(BEN, 5), "later")
		const reopened = makeBoard(sql)
		const after = reopened.lastLine()
		assert.strictEqual(reopened.undo(change, person(ADA, 6), "undo").line, first.line)
		assert.strictEqual(
			tagOf(() => reopened.undo(change, person(ADA, 7), "again")),
			"Changed",
		)
		assert.strictEqual(reopened.issues.get("t")?.status, "todo")
		assert.strictEqual(reopened.lastLine(), after)

		reopened.undo(after, person(BEN, 8), "undo-later")
		reopened.undo(first.line ?? 0, person(ADA, 9), "redo")
		assert.strictEqual(reopened.issues.get("t")?.status, "todo")
		reopened.undo(change, person(ADA, 10), "again")
		assert.strictEqual(reopened.issues.get("t")?.status, "backlog")
	})

	it("keeps the whole value in the line, puts it back whole, and refuses as Changed once it moved", () => {
		const made = board()
		made.issues.edit("t", "title", "Fix", "Fix the door", person(ADA, 3), "e1")
		const [line] = made.history("issue", "t").filter((each) => each.field === "title")
		assert.deepStrictEqual([line?.was, line?.now, line?.undoes], ["Fix", "Fix the door", null])
		made.undo(line?.seq ?? 0, person(ADA, 4), "u1")
		const undo = made.history("issue", "t").at(-1)
		assert.deepStrictEqual(
			[undo?.field, undo?.was, undo?.now, undo?.undoes],
			["title", "Fix the door", "Fix", line?.seq],
		)
		assert.strictEqual(made.issues.get("t")?.title, "Fix")
		// a later change stands over the line: its undo is refused, and nothing moves
		made.issues.edit("t", "title", "Fix", "Fix it", person(BEN, 5), "e2")
		assert.strictEqual(
			tagOf(() => made.undo(undo?.seq ?? 0, person(ADA, 6), "u2")),
			"Changed",
		)
		assert.strictEqual(made.issues.get("t")?.title, "Fix it")
	})
})

describe("an undo after a redo", () => {
	/** A board whose issue Ada renamed twice on her screen: "Fix", "One", "Two". */
	const renamed = () => {
		const made = board()
		made.issues.edit("t", "title", "Fix", "One", person(ADA, 3), "e1")
		made.issues.edit("t", "title", "One", "Two", person(ADA, 4), "e2")
		return made
	}
	const title = (made: ReturnType<typeof board>) => made.issues.get("t")?.title
	const newest = (made: ReturnType<typeof board>) => made.history("issue", "t").at(-1)?.seq ?? 0

	it("takes the change that was redone, not an older one, however often it goes back and forth", () => {
		const made = renamed()
		for (let round = 0; round < 3; round++) {
			made.undoLast(person(ADA, 10 + round), 0, `u${round}`)
			assert.strictEqual(title(made), "One", `round ${round}`)
			// the redo is the undo of the line the undo wrote
			made.undo(newest(made), person(ADA, 10 + round), `r${round}`)
			assert.strictEqual(title(made), "Two", `round ${round}`)
		}
		made.undoLast(person(ADA, 20), 0, "u-a")
		made.undoLast(person(ADA, 21), 0, "u-b")
		assert.strictEqual(title(made), "Fix")
	})

	it("walks past a change whose redo was itself taken back", () => {
		const made = renamed()
		made.undoLast(person(ADA, 10), 0, "u")
		made.undo(newest(made), person(ADA, 11), "r")
		// from the activity: the redo's own line is undone, so the change is undone again
		made.undo(newest(made), person(ADA, 12), "ur")
		assert.strictEqual(title(made), "One")
		made.undoLast(person(ADA, 13), 0, "next")
		assert.strictEqual(title(made), "Fix")
	})

	it("is offered and done for what a bot changed as for its person, by every way of asking", () => {
		const made = board()
		const bot = `agent_${"c".repeat(32)}`
		made.bots.connect(bot, "Claude", person(ADA, 2))
		made.issues.edit("t", "title", "Fix", "Theirs", claude(3, { by: bot }), "e1")
		const group = { by: bot, from: 0, until: 50 }
		const line = newest(made)
		const standing = () => ({
			shown: made.timeline
				.of({ bot, kind: "changes", take: 10 }, person(ADA, 50))
				.did.flatMap((each) => (each._tag === "Changed" ? [each.line.standing] : [])),
			planned: made.undoGroups.plan(group, person(ADA, 50)).run.undone,
		})
		const stood = { shown: [true], planned: 1 }
		const gone = { shown: [false], planned: 0 }
		assert.deepStrictEqual(standing(), stood)
		for (let round = 0; round < 3; round++) {
			made.undo(line, person(ADA, 10 + round), `u${round}`)
			assert.deepStrictEqual(standing(), gone, `undone, round ${round}`)
			made.undo(newest(made), person(ADA, 10 + round), `r${round}`)
			assert.deepStrictEqual(standing(), stood, `redone, round ${round}`)
		}
		const { undone } = made.undoGroups.run(
			made.undoGroups.plan(group, person(ADA, 50)),
			person(ADA, 50),
			"all",
		)
		assert.strictEqual(undone, 1)
		assert.strictEqual(title(made), "Fix")
	})
})
