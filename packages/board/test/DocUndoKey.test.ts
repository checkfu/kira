import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { Op } from "../src/DocBody.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"

const typed = (made: ReturnType<typeof makeBoard>, words: string, at: number, key: string) => {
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
	made.docs.editBody("d", read.seq, [op], person(ADA, at), key)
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
})
