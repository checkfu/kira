import { assert, describe, it } from "vitest"
import {
	askedTogether,
	batchRan,
	cameOf,
	groupOf,
	isGroup,
	isOneAnswer,
	namesIn,
	waitingIn,
	whyTogether,
} from "../src/ApprovalGroups.ts"
import type { Approval } from "../src/Approvals.ts"

const ask = (id: string, more: Partial<Approval> = {}): Approval => ({
	id,
	bot: "agent_a",
	client: "Claude",
	for: "bea@example.com",
	day: "2026-12-15",
	command: "act_many",
	why: "Past the day's allowance.",
	shown: files(6),
	askedIn: null,
	state: "asked",
	askedAt: 1,
	answeredBy: null,
	answeredAt: null,
	result: null,
	...more,
})

/** A batch's card: this many issues, in this project. */
function files(count: number, project = "Alpha Launch"): string {
	return Array.from(
		{ length: count },
		(_, at) => `IssueFile\ntitle: Issue ${at + 1}\nproject: ${project}`,
	).join("\n\n")
}
const SESSION = { command: "CodeStart", shown: "Machine: laptop\n\nFix it" }

describe("requests read as one", () => {
	it("are one agent's for the same kind of thing: 14 of them are one, with what they ask for", () => {
		const fourteen = Array.from({ length: 14 }, (_, at) =>
			ask(`a${at}`, { shown: files(at === 13 ? 10 : 6) }),
		)
		const waiting = waitingIn(fourteen)
		assert.lengthOf(waiting, 1)
		assert.lengthOf(waiting[0]?.approvals ?? [], 14)
		assert.isTrue(isGroup(waiting[0]?.id ?? ""))
		assert.strictEqual(askedTogether(fourteen), "File 88 issues in Alpha Launch")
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
			ask("e", { command: "IssueArchive", shown: "IssueArchive\nissue: KIR-1" }),
		]
		assert.lengthOf(waitingIn(apart), 5)
		// one alone keeps its own id
		assert.deepStrictEqual(
			waitingIn(apart).map((each) => each.id),
			["a", "b", "c", "d", "e"],
		)
	})

	it("never hold what is answered on its own: sessions, and a batch of several kinds", () => {
		assert.isUndefined(groupOf(ask("a", SESSION)))
		assert.lengthOf(waitingIn([ask("a", SESSION), ask("b", SESSION)]), 2)
		const mixed = `${files(2)}\n\nProjectArchive\nproject: Alpha Launch`
		assert.isUndefined(groupOf(ask("c", { shown: mixed })))
		const more = `${files(2)}\n\nIssueRename\nissue: KIR-1\ntitle: New`
		assert.isUndefined(groupOf(ask("d", { shown: more })))
	})

	it("are one row for what costs or reaches out too, though each has its own answer", () => {
		const picture = { command: "PictureMake", shown: "Costs: $0.20\n\nA fox" }
		const five = Array.from({ length: 5 }, (_, at) => ask(`p${at}`, picture))
		assert.lengthOf(waitingIn(five), 1)
		assert.strictEqual(askedTogether(five), "Make 5 pictures")
		assert.isFalse(isOneAnswer(ask("p", picture)))
		assert.isTrue(isOneAnswer(ask("a")))
		assert.strictEqual(askedTogether([ask("p", picture)]), "Make a picture: \u201cA fox\u201d")
	})

	it("leave out what is answered, and a project that isn't the same for all", () => {
		assert.lengthOf(waitingIn([ask("a"), ask("b", { state: "used" })])[0]?.approvals ?? [], 1)
		assert.strictEqual(
			askedTogether([ask("a"), ask("b", { shown: files(2, "Beta") })]),
			"File 8 issues in 2 projects",
		)
		const alone = { command: "IssueFile", shown: "IssueFile\ntitle: One" }
		assert.strictEqual(askedTogether([ask("a"), ask("b", alone)]), "File 7 issues")
		assert.deepStrictEqual(namesIn(ask("a", { shown: files(2) })), ["Issue 1", "Issue 2"])
		assert.deepStrictEqual(namesIn(ask("b", alone)), [])
	})
})

const used = (count: number, result: string) => ({ count, state: "used" as const, result })

const why = (more: number) =>
	`Claude has made or archived 18 issues and projects today, and this would make or archive ${more} more. More than 20 in a day waits for a yes.`

describe("why they wait", () => {
	it("is said once, with the count of them all", () => {
		assert.deepStrictEqual(
			whyTogether([
				ask("a", { why: why(6) }),
				ask("b", { why: why(2), shown: files(2) }),
				ask("c", { why: why(6) }),
			]),
			[why(14)],
		)
		assert.deepStrictEqual(whyTogether([ask("a"), ask("b")]), ["Past the day's allowance."])
	})
})

describe("what came of them", () => {
	it("counts what ran and what was refused, inside a batch too, and says why", () => {
		assert.strictEqual(
			cameOf("IssueFile", [
				used(6, batchRan(6, [])),
				used(6, batchRan(5, ["There is no such project."])),
			]),
			"11 filed, 1 refused: There is no such project.",
		)
		assert.strictEqual(cameOf("IssueFile", [used(6, "Ran 6 of 6 commands.")]), "6 filed.")
		assert.strictEqual(
			cameOf("IssueFile", [
				used(1, "Filed KIR-9."),
				{ count: 6, state: "not answered", result: "This was already used." },
			]),
			"1 filed, 6 not answered: This was already used.",
		)
		assert.strictEqual(
			cameOf("IssueArchive", [{ count: 3, state: "denied", result: null }]),
			"3 denied.",
		)
	})
})
