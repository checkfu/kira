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

const board = () => {
	const made = makeBoard(memory())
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
