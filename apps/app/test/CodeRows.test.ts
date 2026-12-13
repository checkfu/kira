import type { CodeLife } from "@kira/board/CodeSessions"
import { assert, describe, it } from "vitest"
import { endedSentence, endedWord, lifeWords, mayMove, readingOf, rowOf } from "../src/CodeRows.ts"

// How a session reads in a list, for each place it can be in its life.

const RUNNING = { _tag: "Running", terminal: "t7" } as const
const lives: ReadonlyArray<
	readonly [CodeLife, ReturnType<typeof readingOf>, string | null, boolean]
> = [
	[{ _tag: "Starting" }, { status: "setup", activity: "Starting" }, "starting", true],
	[
		{ _tag: "NotStarted", why: "tool_missing" },
		{ status: "stopped", activity: "Didn't start" },
		"didn't start",
		false,
	],
	[{ ...RUNNING, standing: null }, { status: "idle" }, null, true],
	[{ ...RUNNING, standing: "working" }, { status: "running" }, "working", true],
	[{ ...RUNNING, standing: "waiting" }, { status: "waiting" }, "needs its person", true],
	[{ ...RUNNING, standing: "idle" }, { status: "idle" }, "idle", true],
	[{ _tag: "Ended", terminal: "t7" }, { status: "stopped", activity: "Ended" }, "ended", false],
	// on the host, how its agent stood when the server last saw, as a machine's says it
	[{ _tag: "Hosted", run: "r1", ended: false, standing: null }, { status: "idle" }, null, true],
	[
		{ _tag: "Hosted", run: "r1", ended: false, standing: "working" },
		{ status: "running" },
		"working",
		true,
	],
	[
		{ _tag: "Hosted", run: "r1", ended: false, standing: "waiting" },
		{ status: "waiting" },
		"needs its person",
		true,
	],
	[
		{ _tag: "Hosted", run: "r1", ended: true, standing: null },
		{ status: "stopped", activity: "Ended" },
		"ended",
		false,
	],
]

describe("how a session reads", () => {
	it("says each place in its life one way, in a row and in a chip", () => {
		for (const [life, reading, words, moves] of lives) {
			assert.deepStrictEqual(readingOf(life), reading)
			assert.strictEqual(lifeWords(life), words)
			assert.strictEqual(mayMove(life), moves)
		}
	})

	it("someone else's session that waits, waits on them: nothing there needs the reader", () => {
		assert.deepStrictEqual(readingOf({ ...RUNNING, standing: "waiting" }, "Ada"), {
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
			reviewed: false,
			waitsForSlot: false,
			archived: false,
			createdAt: 0,
			updatedAt: 0,
		} as const
		const mine = rowOf(session, 120_000)
		assert.deepStrictEqual(
			[mine.title, mine.branch, mine.href, mine.age],
			["Session", "Codex", "/code/code_1", "2m"],
		)
		assert.strictEqual(rowOf(session, null, "Ada").branch, "Ada")
		// on the host it names the model that runs it, not the harness every such session shares
		const hosted = {
			...session,
			harness: "pi",
			model: "claude-sonnet-5-5",
			machine: null,
			life: { _tag: "Hosted", run: "r1", ended: false, standing: null },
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
			reviewed: false,
			waitsForSlot: false,
			archived: false,
			createdAt: 0,
			updatedAt: 0,
		} as const
		const over = {
			...base,
			life: { _tag: "Hosted", run: "r1", ended: true, standing: null },
		} as const
		assert.isTrue(rowOf(over, 0).unread)
		assert.isUndefined(rowOf({ ...over, reviewed: true }, 0).unread)
		assert.isUndefined(rowOf(over, 0, "Ada").unread)
		assert.isUndefined(
			rowOf({ ...base, life: { _tag: "Hosted", run: "r1", ended: false, standing: null } }, 0)
				.unread,
		)
	})
})

describe("an ended session", () => {
	it("says why it ended, in its row, its chip and on its page; one from before says only that it ended", () => {
		const over = { _tag: "Hosted", run: "r1", ended: true, standing: null } as const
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
