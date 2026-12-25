import { assert, describe, it } from "vitest"
import { askedTogether, groupOf, isGroup, waitingIn } from "../src/ApprovalGroups.ts"
import type { Approval } from "../src/Approvals.ts"

const ask = (id: string, more: Partial<Approval> = {}): Approval => ({
	id,
	bot: "agent_a",
	client: "Claude",
	for: "bea@example.com",
	day: "2026-12-15",
	command: "PictureMake",
	why: "Its words may be from outside.",
	shown: "Costs: $0.20\n\nA fox",
	askedIn: null,
	state: "asked",
	askedAt: 1,
	answeredBy: null,
	answeredAt: null,
	result: null,
	...more,
})

const SESSION = { command: "CodeStart", shown: "Machine: laptop\n\nFix it" }

describe("requests read as one", () => {
	it("are one agent's for the same kind of thing: 14 of them are one, with what they ask for", () => {
		const [first, ...others] = Array.from({ length: 14 }, (_, at) => ask(`a${at}`))
		assert.isDefined(first)
		const waiting = waitingIn([first ?? ask("a0"), ...others])
		assert.lengthOf(waiting, 1)
		assert.lengthOf(waiting[0]?.approvals ?? [], 14)
		assert.isTrue(isGroup(waiting[0]?.id ?? ""))
		assert.strictEqual(askedTogether([first ?? ask("a0"), ...others]), "Make 14 pictures")
		// the id holds as they are answered, so the address of the open one does
		assert.strictEqual(groupOf(ask("a9")), waiting[0]?.id)
		assert.notInclude(waiting[0]?.id ?? "", "bea")
	})

	it("stay apart from another agent's, another person's, another message's and another kind's", () => {
		const apart = [
			ask("a"),
			ask("b", { bot: "agent_b" }),
			ask("c", { for: "ada@example.com" }),
			ask("d", { askedIn: "m1" }),
			ask("e", { command: "Handoff", shown: "To: Owl\n\nRead the notes." }),
		]
		// one alone keeps its own id
		assert.deepStrictEqual(
			waitingIn(apart).map((each) => each.id),
			["a", "b", "c", "d", "e"],
		)
		assert.strictEqual(askedTogether([ask("a")]), "Make a picture: \u201cA fox\u201d")
	})

	it("never hold a coding session, nor what is answered", () => {
		assert.isUndefined(groupOf(ask("a", SESSION)))
		assert.lengthOf(waitingIn([ask("a", SESSION), ask("b", SESSION)]), 2)
		assert.lengthOf(waitingIn([ask("a"), ask("b", { state: "used" })])[0]?.approvals ?? [], 1)
	})
})
