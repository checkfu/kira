import { assert, describe, it } from "vitest"
import { askedFirst, carriedFrom, carryOnOf, carryOnPreface } from "../src/CodeCarryOn.ts"
import type { CarryOnFacts } from "../src/CodeCarryOn.ts"

// Carrying a session on: who is offered it, what the new session is told of the earlier one,
// and how the new one's own first words say which session it carries on.

const session = (over: Partial<CarryOnFacts["session"]> = {}): CarryOnFacts["session"] => ({
	id: "code_one",
	owner: "bea@example.com",
	machine: null,
	prompt: "Fix the login bug",
	life: { _tag: "Ended" },
	...over,
})

describe("Carrying a session on", () => {
	it("is offered to its owner, for a session on the host that is over and was asked something: a row for each", () => {
		const rows: ReadonlyArray<readonly [string, CarryOnFacts, "Offered" | "None"]> = [
			["its owner, ended", { session: session(), me: "bea@example.com" }, "Offered"],
			[
				"its owner, its run closed",
				{ session: session({ life: { _tag: "Closed" } }), me: "bea@example.com" },
				"Offered",
			],
			["someone else", { session: session(), me: "ada@example.com" }, "None"],
			["nobody read yet", { session: session(), me: undefined }, "None"],
			[
				"still starting",
				{ session: session({ life: { _tag: "Starting" } }), me: "bea@example.com" },
				"None",
			],
			[
				"on a machine",
				{ session: session({ machine: "machine_1" }), me: "bea@example.com" },
				"None",
			],
			["asked nothing", { session: session({ prompt: null }), me: "bea@example.com" }, "None"],
		]
		for (const [name, facts, tag] of rows) {
			assert.strictEqual(carryOnOf(facts)._tag, tag, name)
		}
		assert.deepStrictEqual(carryOnOf({ session: session(), me: "bea@example.com" }), {
			_tag: "Offered",
			href: "/code/after/code_one",
		})
	})

	it("tells the new session which one it carries on, how that ended and where its work was", () => {
		assert.strictEqual(
			carryOnPreface({
				id: "code_one",
				title: "Fix the login bug",
				endedWhy: "timed_out",
				branch: "kira/code_one",
				pull: null,
			}),
			'\n\n---\nThis carries on from an earlier session, "Fix the login bug" (code_one), which ran out of time.\nIts work was on the branch kira/code_one. If that branch is on the repository, begin your own branch from it and go on from what is there. If it is not there, that work was never pushed and is gone: begin again from what is asked above.',
		)
		assert.match(
			carryOnPreface({
				id: "code_one",
				title: "Fix the login bug",
				endedWhy: "failed",
				branch: "kira/code_one",
				pull: { number: 7, url: "https://github.com/acme/web/pull/7" },
			}),
			/which failed before it finished\.\nIts work was on the branch kira\/code_one, in pull request #7 \(https:\/\/github\.com\/acme\/web\/pull\/7\)\. /u,
		)
		assert.match(
			carryOnPreface({
				id: "code_one",
				title: "Fix the login bug",
				endedWhy: "unanswered",
				branch: null,
				pull: null,
			}),
			/\(code_one\), which stopped waiting for approval that never came\.\n/u,
		)
		assert.match(
			carryOnPreface({
				id: "code_one",
				title: "Fix the login bug",
				endedWhy: null,
				branch: null,
				pull: null,
			}),
			/which ended\.\nIt had no repository, so nothing of its work was kept: begin again from what is asked above\.$/u,
		)
	})

	it("reads from a session's first words which one it carries on, and what was asked without that", () => {
		const preface = carryOnPreface({
			id: "code_one",
			title: 'Fix the "login" bug',
			endedWhy: "at_budget",
			branch: "kira/code_one",
			pull: null,
		})
		const prompt = `Fix the login bug\nand the logout one${preface}`
		assert.deepStrictEqual(carriedFrom(prompt), { id: "code_one", title: 'Fix the "login" bug' })
		assert.strictEqual(askedFirst(prompt), "Fix the login bug\nand the logout one")
		// one that carries nothing on
		assert.strictEqual(carriedFrom("Fix the login bug"), null)
		assert.strictEqual(carriedFrom(null), null)
		assert.strictEqual(askedFirst("Fix the login bug"), "Fix the login bug")
		// a second carrying on names the nearest one, and asks what was asked first
		const again = `${askedFirst(prompt)}${carryOnPreface({
			id: "code_two",
			title: "Fix the login bug",
			endedWhy: "failed",
			branch: "kira/code_two",
			pull: null,
		})}`
		assert.deepStrictEqual(carriedFrom(again), { id: "code_two", title: "Fix the login bug" })
		assert.strictEqual(askedFirst(again), "Fix the login bug\nand the logout one")
	})
})
