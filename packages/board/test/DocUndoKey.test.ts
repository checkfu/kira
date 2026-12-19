import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { Op } from "../src/Body.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"

const typed = (
	made: ReturnType<typeof makeBoard>,
	words: string,
	at: number,
	key: string,
	opened?: number,
) => {
	const read = made.docs.editBody("d", 0, [], person(ADA, at), `${key}:read`)
	const item = read.items.find((each) => each.deleted === "")
	const op: Op = {
		id: key,
		item: item?.id ?? "",
		action: "set",
		slot: "content",
		before: item?.content ?? "",
		after: words,
	}
	made.docs.editBody("d", read.seq, [op], person(ADA, at), key, opened)
}

// KIR-1067: after typing in a doc, the undo key pressed outside its text said "Nothing of yours to
// undo here" and the typing stayed: the typing was folded into a sitting begun before the page
// opened, whose line is dated when the sitting began.
describe("the undo key on a doc's page", () => {
	it("takes back typing done since the page opened, in a sitting begun before", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.docs.create({ id: "d", title: "Plan", text: "One.\n" }, person(ADA, 10), "create")
		typed(made, "One. A", 1000, "e1")
		const opened = 2000
		typed(made, "One. A XYZ", 3000, "e2")
		assert.include(made.docs.get("d")?.text, "XYZ")
		made.undoLast(person(ADA, 4000), opened, "u", { type: "doc", id: "d" })
		assert.notInclude(made.docs.get("d")?.text, "XYZ")
	})

	// KIR-1088: the line of a sitting begun on an earlier page took the later page's typing in,
	// and the undo key took back both.
	it("takes back only what this page typed, not a sitting begun on an earlier page", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.docs.create({ id: "d", title: "Plan", text: "One.\n" }, person(ADA, 10), "create")
		typed(made, "One. first", 1000, "e1")
		const opened = 60_000
		const page = made.docs.editBody("d", 0, [], person(ADA, opened), "page:read")
		typed(made, "One. first second", 61_000, "e2", page.seq)
		made.undoLast(person(ADA, 62_000), opened, "u", { type: "doc", id: "d" })
		assert.include(made.docs.get("d")?.text, "One. first")
		assert.notInclude(made.docs.get("d")?.text, "second")
	})

	// KIR-1243: a comment posted or resolved on the doc's page was not found by its undo key, which
	// kept to the doc's own changes: "Nothing of yours to undo here", right after posting.
	it("takes back a comment resolved there, then the comment posted", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.docs.create({ id: "d", title: "Plan", text: "One.\n" }, person(ADA, 10), "create")
		const opened = 1000
		made.messages.post(
			{ id: "m", homeType: "doc", home: "d", body: "Doc comment to undo" },
			person(ADA, 2000),
			"post",
		)
		made.messages.edit("m", "resolved", false, true, person(ADA, 3000), "resolve")
		const inside = { type: "doc", id: "d" } as const
		made.undoLast(person(ADA, 4000), opened, "u1", inside)
		assert.isFalse(made.messages.thread("doc", "d")[0]?.resolved)
		made.undoLast(person(ADA, 5000), opened, "u2", inside)
		assert.deepStrictEqual(
			made.messages.thread("doc", "d").map((each) => [each.id, each.archived]),
			[["m", true]],
		)
	})

	it("leaves a comment on another doc alone", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.docs.create({ id: "d", title: "Plan", text: "One.\n" }, person(ADA, 10), "create")
		made.docs.create({ id: "e", title: "Other", text: "Two.\n" }, person(ADA, 11), "create2")
		made.messages.post(
			{ id: "m", homeType: "doc", home: "e", body: "Elsewhere" },
			person(ADA, 2000),
			"post",
		)
		assert.throws(
			() => made.undoLast(person(ADA, 3000), 1000, "u1", { type: "doc", id: "d" }),
			/Nothing of yours to undo here/u,
		)
	})
})
