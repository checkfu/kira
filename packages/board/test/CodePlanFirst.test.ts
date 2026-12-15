import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { modeOf } from "../src/CodeSessions.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a session may do (CODE-24, CODE-33): it works, it plans first until its person approves the
// plan (the one thing that clears it), or it only asks, for the whole session. One state, never both.

const ADA = "ada@example.com"
const ada = (at = 10) => person(ADA, at)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	return made
}

describe("what a session may do", () => {
	it("is read from the two columns in one place, the stricter if ever both were set", () => {
		assert.strictEqual(modeOf(false, false), "works")
		assert.strictEqual(modeOf(true, false), "plans_first")
		assert.strictEqual(modeOf(false, true), "only_asks")
		assert.strictEqual(modeOf(true, true), "only_asks")
	})

	it("plans first from its start, and an ordinary session works", () => {
		const { code } = board()
		assert.strictEqual(
			code.host({ id: "p1", title: "Go", prompt: "Plan it", planFirst: true }, ada(), "k1").mode,
			"plans_first",
		)
		assert.strictEqual(
			code.host({ id: "p2", title: "Go", prompt: "Do it" }, ada(), "k2").mode,
			"works",
		)
		assert.strictEqual(code.get("p2")?.mode, "works")
		assert.strictEqual(code.get("p1")?.mode, "plans_first")
	})

	it("only asks, for the whole session, and is refused when it is also to plan first (CODE-33)", () => {
		const { code } = board()
		const asked = code.host({ id: "a1", title: "Q", prompt: "How?", askOnly: true }, ada(), "k1")
		assert.strictEqual(asked.mode, "only_asks")
		let refusal: string | undefined
		try {
			code.host(
				{ id: "a3", title: "Both", prompt: "x", askOnly: true, planFirst: true },
				ada(),
				"k3",
			)
		} catch (error) {
			refusal = isRefused(error) ? error.tag : String(error)
		}
		assert.strictEqual(refusal, "BadInput")
		assert.isUndefined(code.get("a3"))
		// nothing moves a session that only asks: not an approval, not a turned-down plan
		code.attach("a1", "cf_1", ada(11), "k2")
		assert.strictEqual(code.planApproved("a1", 20).mode, "only_asks")
		assert.strictEqual(code.planTurnedDown("a1", 21).mode, "only_asks")
	})

	it("stops planning only when its plan is approved, once, and plans again if it is turned down after", () => {
		const { code } = board()
		code.host({ id: "p1", title: "Go", prompt: "Plan it", planFirst: true }, ada(), "k1")
		// nothing but an approval clears it: its row's other moves leave it as it is
		code.attach("p1", "cf_1", ada(11), "k2")
		code.stood("p1", "waiting", 12)
		code.stood("p1", "idle", 13)
		assert.strictEqual(code.get("p1")?.mode, "plans_first")
		assert.strictEqual(code.planApproved("p1", 20).mode, "works")
		// approved again changes nothing
		assert.strictEqual(code.planApproved("p1", 21).mode, "works")
		// an approval whose answer did not go, then a no: planning again
		assert.strictEqual(code.planTurnedDown("p1", 22).mode, "plans_first")
		assert.strictEqual(code.planTurnedDown("p1", 23).mode, "plans_first")
	})
})
