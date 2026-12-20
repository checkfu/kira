import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// SEEN 2026-12-19 (KIR-1366): a name taken in another case was refused naming what was typed
// ("There's already a channel named ROADS.") where the channel is roads.

const ADA = "ada@example.com"
const ada = (at = 10) => person(ADA, at)

const said = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? `${error.tag}: ${error.message}` : String(error)
	}
	return "done"
}

describe("a name taken in another case", () => {
	it("is refused naming the one there, as it is written", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", ada(1))
		made.channels.create({ id: "c1", title: "roads" }, ada(), "c1")
		made.labels.create({ id: "l1", name: "Defect" }, ada(), "l1")
		made.issueTemplates.save({ id: "t1", name: "Scratch tpl" }, ada(), "t1")

		assert.strictEqual(
			said(() => made.channels.create({ id: "c2", title: "ROADS" }, ada(), "c2")),
			"NameTaken: There's already a channel named roads (names ignore case).",
		)
		assert.strictEqual(
			said(() => made.labels.create({ id: "l2", name: "defect" }, ada(), "l2")),
			"NameTaken: There's already a label named Defect (names ignore case).",
		)
		assert.strictEqual(
			said(() => made.issueTemplates.save({ id: "t2", name: "scratch TPL" }, ada(), "t2")),
			"NameTaken: There's already a template named Scratch tpl (names ignore case). Use it, or pick another name.",
		)
		// the same words as there: no word about case
		assert.strictEqual(
			said(() => made.labels.create({ id: "l3", name: "Defect" }, ada(), "l3")),
			"NameTaken: There's already a label named Defect.",
		)
	})
})
