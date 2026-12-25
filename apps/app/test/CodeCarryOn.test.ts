import { assert, describe, it } from "vitest"
import { askedAgain, askedFirst, carriedFrom, carryOnOf } from "../src/CodeCarryOn.ts"
import type { CarryOnFacts } from "../src/CodeCarryOn.ts"

// Going on from a session: who is offered it, what the new one's field starts with, and how one begun
// before kira kept which session it goes on from is still read.

const BEA = "bea@example.com"
const facts = (
	session: Partial<CarryOnFacts["session"]> = {},
	over: Partial<CarryOnFacts> = {},
): CarryOnFacts => ({
	session: {
		id: "code_one",
		owner: BEA,
		archived: false,
		life: { _tag: "Ended", run: "cf_1" },
		...session,
	},
	me: BEA,
	wentOnIn: null,
	...over,
})

describe("Going on from a session", () => {
	it("is offered to its owner while no agent is at work in it: a row for each", () => {
		const rows: ReadonlyArray<readonly [string, CarryOnFacts, "Offered" | "None"]> = [
			["ended", facts(), "Offered"],
			["at rest on the host", facts({ life: { _tag: "Idle", run: "cf_1" } }), "Offered"],
			[
				"at rest on a machine",
				facts({ life: { _tag: "Terminal", terminal: "t1", standing: "idle" } }),
				"Offered",
			],
			["over on a machine", facts({ life: { _tag: "Closed", terminal: "t1" } }), "Offered"],
			["at work", facts({ life: { _tag: "Working", run: "cf_1" } }), "None"],
			["still starting", facts({ life: { _tag: "Starting" } }), "None"],
			["archived", facts({ archived: true }), "None"],
			["someone else", facts({}, { me: "ada@example.com" }), "None"],
			["nobody read yet", facts({}, { me: undefined }), "None"],
			["gone on from elsewhere", facts({}, { wentOnIn: { here: false } }), "Offered"],
			["its folder is another's", facts({}, { wentOnIn: { here: true } }), "None"],
		]
		for (const [name, each, tag] of rows) {
			assert.strictEqual(carryOnOf(each)._tag, tag, name)
		}
		assert.deepStrictEqual(carryOnOf(facts()), { _tag: "Offered", href: "/code/after/code_one" })
	})

	it("asks again what never got done, and leaves what comes next to its person", () => {
		const asked = (endedWhy: "failed" | "finished" | "stopped" | null) =>
			askedAgain({ life: { _tag: "Ended", run: "cf_1" }, endedWhy, prompt: "Fix it" })
		assert.strictEqual(asked("failed"), "Fix it")
		assert.strictEqual(asked("finished"), "")
		assert.strictEqual(asked("stopped"), "")
		assert.strictEqual(asked(null), "")
	})

	it("reads from an older session's first words which one it carried on, and what was asked without that", () => {
		const told = (id: string, title: string) =>
			`\n\n---\nThis carries on from an earlier session, "${title}" (${id}), which ran out of budget.\nIts work was on the branch kira/${id}. If it is not there, begin again.`
		const prompt = `Fix the login bug\nand the logout one${told("code_one", 'Fix the "login" bug')}`
		assert.deepStrictEqual(carriedFrom(prompt), { id: "code_one", title: 'Fix the "login" bug' })
		assert.strictEqual(askedFirst(prompt), "Fix the login bug\nand the logout one")
		assert.strictEqual(carriedFrom("Fix the login bug"), null)
		assert.strictEqual(carriedFrom(null), null)
		assert.strictEqual(askedFirst("Fix the login bug"), "Fix the login bug")
	})
})
