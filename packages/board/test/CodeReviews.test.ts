import { Option } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { commentsMessage } from "../src/CodeComments.ts"
import type { Found } from "../src/CodeComments.ts"
import { findingsIn, FINDINGS_MOST } from "../src/CodeReviews.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A review of a session's changes: a second session, whose findings become comments on the first's.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)
const STUDIO = `machine_${"a".repeat(32)}`

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(1))
	made.projects.create({ id: "p1", title: "Login" }, ada(2), "p")
	made.code.host({ id: "code_1", title: "Fix it", prompt: "Fix it", project: "p1" }, ada(2), "s1")
	made.code.attach("code_1", "run_1", ada(3), "a1")
	return made
}

const found = (more: Partial<Found> = {}): Found => ({
	path: "/workspace/app/src/a.ts",
	at: { _tag: "Line", side: "after", line: 3, quoted: "const a = 1" },
	text: "This is never read",
	...more,
})

const refusedAs = (work: () => void) => {
	try {
		work()
		return "done"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

const standsOf = (made: ReturnType<typeof board>) =>
	made.codeReviews.of("code_1").map((review) => review.stands)

describe("a review of a session's changes", () => {
	it("is a session of whoever asked, told what the project looks for, one at a time", () => {
		const made = board()
		made.projects.edit("p1", "review_looks", null, "Anything that logs a password", ada(4), "l")
		const review = made.codeReviews.ask("code_1", "code_r", ben(5), "r1")
		assert.deepStrictEqual(
			[review.owner, review.title, review.reviews, review.project],
			[BEN, "Review: Fix it", "code_1", "p1"],
		)
		assert.include(review.prompt ?? "", "Anything that logs a password")
		assert.deepStrictEqual(standsOf(made), [{ _tag: "Working" }])
		// the same press again is the same review, and another waits for it
		assert.strictEqual(made.codeReviews.ask("code_1", "code_r", ben(5), "r1").id, "code_r")
		assert.strictEqual(
			refusedAs(() => made.codeReviews.ask("code_1", "code_s", ada(6), "r2")),
			"Changed",
		)
		assert.strictEqual(
			refusedAs(() => made.codeReviews.ask("code_r", "code_s", ada(6), "r3")),
			"BadInput",
		)
	})

	it("is never of a session on a person's machine, whose files are theirs alone to read", () => {
		const made = board()
		made.machines.connect({ id: STUDIO, name: "Studio" }, ada(4))
		made.code.start({ id: "code_m", title: "Mine", machine: STUDIO, harness: "codex" }, ada(5), "m")
		assert.strictEqual(
			refusedAs(() => made.codeReviews.ask("code_m", "code_r", ada(6), "r1")),
			"BadInput",
		)
	})

	it("leaves its findings as comments of the reviewer's, once for each answer it gives", () => {
		const made = board()
		made.codeReviews.ask("code_1", "code_r", ben(5), "r1")
		const given = [found(), found({ at: { _tag: "File" } }), found({ path: "/workspace/app/.env" })]
		assert.deepStrictEqual(made.codeComments.found("code_r", given, "sevt_1", 6), { kept: 2 })
		assert.deepStrictEqual(made.codeComments.found("code_r", given, "sevt_1", 7), { kept: 2 })
		const { comments } = made.codeComments.of("code_1", ada(8))
		assert.deepStrictEqual(
			comments.map(({ by, on, review, state }) => [by, on, review, state._tag]),
			[
				["reviewer", "lines", "code_r", "Draft"],
				["reviewer", "file", "code_r", "Draft"],
			],
		)
		assert.deepStrictEqual(standsOf(made), [{ _tag: "Found", count: 2 }])
		// the agent is told it is a review's word, not its person's
		const told = commentsMessage(comments)
		assert.include(told, "found by a review")
		// one on the file has no line and no code
		assert.include(told, "2. /workspace/app/src/a.ts (found by a review")
		// a person sends one or dismisses it, which is undone like any; its words stay as they were given
		const [first] = comments
		assert.strictEqual(
			refusedAs(() =>
				made.codeComments.edit(first?.id ?? "", "text", first?.text ?? "", "Mine", ada(9), "e1"),
			),
			"NotYours",
		)
		made.codeComments.edit(first?.id ?? "", "archived", false, true, ada(9), "e2")
		assert.strictEqual(made.codeComments.of("code_1", ada(9)).comments.length, 1)
		made.undo(made.history("code_comment", first?.id ?? "").at(-1)?.seq ?? 0, ada(10), "e3")
		assert.strictEqual(made.codeComments.of("code_1", ada(10)).comments.length, 2)
	})

	it("keeps what its reviewer was given, and says which files it was not", () => {
		const made = board()
		made.codeReviews.ask("code_1", "code_r", ben(5), "r1")
		assert.deepStrictEqual(made.codeReviews.of("code_1")[0]?.unseen, { files: [], more: 0 })
		const unseen = { files: [{ path: "big.ts", why: "no_room" as const }], more: 2 }
		const from = { _tag: "Session" as const, run: "turn_1" }
		made.codeReviews.give("code_r", { from, unseen })
		assert.deepStrictEqual(made.codeReviews.of("code_1")[0]?.unseen, unseen)
		assert.deepStrictEqual(made.codeReviews.given("code_r")?.from, from)
	})

	it("may find nothing, and says so apart from one that stopped without an answer", () => {
		const made = board()
		made.codeReviews.ask("code_1", "code_r", ben(5), "r1")
		made.code.attach("code_r", "run_r", ben(6), "a2")
		made.code.stood("code_r", "idle", 7)
		assert.deepStrictEqual(standsOf(made), [{ _tag: "Silent" }])
		made.codeComments.found("code_r", [], "sevt_1", 8)
		assert.deepStrictEqual(standsOf(made), [{ _tag: "Found", count: 0 }])
	})

	it("reads an answer by its shape: what is not a finding is counted, not guessed at", () => {
		const finding = { path: "a.ts", line: 1, comment: " Wrong " }
		assert.deepStrictEqual(
			Option.getOrNull(
				findingsIn({ findings: [finding, { path: "a.ts" }, { ...finding, line: 0 }] }),
			),
			{ findings: [{ ...finding, comment: "Wrong" }], unread: 2 },
		)
		assert.isTrue(Option.isNone(findingsIn({ notes: "all good" })))
		const many = Option.getOrNull(
			findingsIn({ findings: Array.from({ length: FINDINGS_MOST + 2 }, () => finding) }),
		)
		assert.deepStrictEqual([many?.findings.length, many?.unread], [FINDINGS_MOST, 2])
	})
})
