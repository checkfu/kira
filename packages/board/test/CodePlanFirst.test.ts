import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A session started to plan first (CODE-24) is planning until its person approves the plan: the one
// thing that clears it. A turned-down plan after an approval whose answer did not go sets it again.

const ADA = "ada@example.com"
const ada = (at = 10) => person(ADA, at)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	return made
}

describe("a session started to plan first", () => {
	it("is planning from its start, and an ordinary session never is", () => {
		const { code } = board()
		assert.isTrue(
			code.host({ id: "p1", title: "Go", prompt: "Plan it", planFirst: true }, ada(), "k1")
				.planning,
		)
		assert.isFalse(code.host({ id: "p2", title: "Go", prompt: "Do it" }, ada(), "k2").planning)
		assert.isFalse(code.get("p2")?.planning)
		assert.isTrue(code.get("p1")?.planning)
	})

	it("stops planning only when its plan is approved, once, and is planning again if it is turned down after", () => {
		const { code } = board()
		code.host({ id: "p1", title: "Go", prompt: "Plan it", planFirst: true }, ada(), "k1")
		// nothing but an approval clears it: its row's other moves leave it as it is
		code.attach("p1", "cf_1", ada(11), "k2")
		code.stood("p1", "waiting", 12)
		code.stood("p1", "idle", 13)
		assert.isTrue(code.get("p1")?.planning)
		assert.isFalse(code.planApproved("p1", 20).planning)
		// approved again changes nothing
		assert.isFalse(code.planApproved("p1", 21).planning)
		// an approval whose answer did not go, then a no: planning again
		assert.isTrue(code.planTurnedDown("p1", 22).planning)
		assert.isTrue(code.planTurnedDown("p1", 23).planning)
	})
})
