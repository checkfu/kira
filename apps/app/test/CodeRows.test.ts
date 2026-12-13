import type { CodeLife } from "@kira/board/CodeSessions"
import { assert, describe, it } from "vitest"
import { endedSentence, endedWord, lifeWords, mayMove, readingOf, rowOf } from "../src/CodeRows.ts"

// How a session reads in a list, for each place it can be in its life.

type Reading = ReturnType<typeof readingOf>

/**
 * Every state, with how a row and a chip say it and whether it may still move. Keyed by the
 * state's name, so a state added to the board does not compile here until it has all three.
 */
const STATES = {
	Starting: [{ _tag: "Starting" }, { status: "setup", activity: "Starting" }, "starting", true],
	NotStarted: [
		{ _tag: "NotStarted", why: "refused" },
		{ status: "stopped", activity: "Didn't start" },
		"didn't start",
		false,
	],
	// it has its run, and nothing has said yet how its agent stands
	Started: [{ _tag: "Started", run: "r1" }, { status: "idle" }, null, true],
	// how its agent stood when the server last saw
	Working: [{ _tag: "Working", run: "r1" }, { status: "running" }, "working", true],
	Waiting: [{ _tag: "Waiting", run: "r1" }, { status: "waiting" }, "needs its person", true],
	Idle: [{ _tag: "Idle", run: "r1" }, { status: "idle" }, "idle", true],
	Ended: [{ _tag: "Ended", run: "r1" }, { status: "stopped", activity: "Ended" }, "ended", false],
	// on a machine: the same marks and words as on the host
	Terminal: [
		{ _tag: "Terminal", terminal: "t7", standing: "waiting" },
		{ status: "waiting" },
		"needs its person",
		true,
	],
	Closed: [
		{ _tag: "Closed", terminal: "t7" },
		{ status: "stopped", activity: "Ended" },
		"ended",
		false,
	],
} as const satisfies {
	readonly [Tag in CodeLife["_tag"]]: readonly [
		Extract<CodeLife, { readonly _tag: Tag }>,
		Reading,
		string | null,
		boolean,
	]
}

describe("how a session reads", () => {
	it("says each state one way, in a row and in a chip, and whether it may still move", () => {
		for (const [name, [life, reading, words, moves]] of Object.entries(STATES)) {
			assert.strictEqual(life._tag, name)
			assert.deepStrictEqual(readingOf(life), reading)
			assert.strictEqual(lifeWords(life), words)
			assert.strictEqual(mayMove(life), moves)
		}
	})

	it("someone else's session that waits, waits on them: nothing there needs the reader", () => {
		assert.deepStrictEqual(readingOf({ _tag: "Waiting", run: "r1" }, "Ada"), {
			status: "idle",
			activity: "Waiting on Ada",
		})
	})

	it("a row of the reader's own names its tool or model; one of someone else's names them", () => {
		const session = {
			id: "code_1",
			owner: "ada@example.com",
			title: "",
			project: null,
			harness: "codex",
			model: null,
			machine: `machine_${"a".repeat(32)}`,
			life: { _tag: "Starting" },
			askedIn: null,
			issue: null,
			endedWhy: null,
			place: null,
			reviewed: false,
			waitsForSlot: false,
			archived: false,
			createdAt: 0,
			updatedAt: 0,
		} as const
		const mine = rowOf(session, 120_000)
		assert.deepStrictEqual(
			[mine.title, mine.branch, mine.href, mine.age],
			["Session", "Codex · a machine", "/code/code_1", "2m"],
		)
		// on a machine it names the machine too, once the machines are read
		assert.strictEqual(
			rowOf(session, null, undefined, [{ id: session.machine, name: "Studio" }]).branch,
			"Codex · Studio",
		)
		assert.strictEqual(rowOf(session, null, "Ada").branch, "Ada")
		// on the host it names the model that runs it, not the harness every such session shares
		const hosted = {
			...session,
			harness: "pi",
			model: "claude-sonnet-5-5",
			machine: null,
			life: { _tag: "Started", run: "r1" },
		} as const
		assert.strictEqual(rowOf(hosted, 120_000).branch, "Claude Sonnet 5.5")
		assert.strictEqual(rowOf({ ...hosted, model: null }, 120_000).branch, "Pi")
	})

	it("says a session waiting for one of its person's runs to end is queued, not starting", () => {
		const session = {
			id: "code_1",
			owner: "ada@example.com",
			title: "Go",
			project: null,
			harness: "pi",
			model: null,
			machine: null,
			life: { _tag: "Starting" },
			askedIn: null,
			issue: null,
			endedWhy: null,
			place: null,
			reviewed: false,
			waitsForSlot: false,
			archived: false,
			createdAt: 0,
			updatedAt: 0,
		} as const
		assert.deepStrictEqual(
			[rowOf(session, 0).status, rowOf(session, 0).activity],
			["setup", "Starting"],
		)
		assert.deepStrictEqual(
			[
				rowOf({ ...session, waitsForSlot: true }, 0).status,
				rowOf({ ...session, waitsForSlot: true }, 0).activity,
			],
			["setup", "Queued"],
		)
	})
})

describe("a session to look over", () => {
	it("is marked unread in your list once it ended, until you looked it over; never someone else's", () => {
		const base = {
			id: "code_1",
			owner: "ada@example.com",
			title: "Go",
			project: null,
			harness: "pi",
			model: null,
			machine: null,
			askedIn: null,
			issue: null,
			endedWhy: "finished",
			place: null,
			reviewed: false,
			waitsForSlot: false,
			archived: false,
			createdAt: 0,
			updatedAt: 0,
		} as const
		const over = {
			...base,
			life: { _tag: "Ended", run: "r1" },
		} as const
		assert.isTrue(rowOf(over, 0).unread)
		assert.isUndefined(rowOf({ ...over, reviewed: true }, 0).unread)
		assert.isUndefined(rowOf(over, 0, "Ada").unread)
		assert.isUndefined(rowOf({ ...base, life: { _tag: "Started", run: "r1" } }, 0).unread)
	})
})

describe("an ended session", () => {
	it("says why it ended, in its row, its chip and on its page; one from before says only that it ended", () => {
		const over = { _tag: "Ended", run: "r1" } as const
		assert.deepStrictEqual(readingOf(over, undefined, "stopped"), {
			status: "stopped",
			activity: "Stopped",
		})
		assert.strictEqual(lifeWords(over, "failed"), "failed")
		assert.strictEqual(lifeWords(over), "ended")
		assert.deepStrictEqual(
			(["finished", "failed", "stopped", "at_budget", "timed_out", "refused", null] as const).map(
				(why) => [endedWord(why), endedSentence(why)],
			),
			[
				["Finished", "This session finished."],
				["Failed", "This session failed: its run went away on the host."],
				["Stopped", "This session was stopped."],
				["Out of budget", "This session ran out of budget."],
				["Timed out", "This session ran out of time."],
				["Refused", "This session was refused."],
				["Ended", "This session has ended."],
			],
		)
	})
})
