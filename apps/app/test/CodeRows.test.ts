import { CodeSessionListed } from "@kira/board/CodeSessions"
import type { CodeLife, EndedWhy } from "@kira/board/CodeSessions"
import type { SessionPull } from "@kira/board/PullRequests"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import {
	endedAs,
	endedSentence,
	endedWord,
	groupOf,
	lifeWords,
	mayMove,
	pullsBySession,
	rowOf,
	SHOWN,
	shownAs,
	sidebarRowOf,
	STANDINGS,
	standingOf,
	waitsOnReader,
	wordsOf,
	worksIn,
} from "../src/CodeRows.ts"
import type { Standing, StatusGroup } from "../src/CodeRows.ts"
import { statusTone } from "../src/ui/uicontext/components/WorkspaceList.ts"
import type { StatusTone, WorkspaceStatus } from "../src/ui/uicontext/components/WorkspaceList.ts"
import { sessionRow } from "./codeSessionRow.ts"

// How a session reads in a list, for each place it can be in its life.

/**
 * Every way a list says a session stands, with its mark, its tone and its words. Keyed by the
 * standing, so one added to the list does not compile here until it has all three.
 */
const MARKS: Readonly<Record<Standing, readonly [WorkspaceStatus, StatusTone, string]>> = {
	queued: ["queued", "plain", "Queued"],
	starting: ["setup", "plain", "Starting"],
	not_started: ["failed", "bad", "Didn't start"],
	working: ["running", "plain", "Working"],
	needs_you: ["waiting", "needs", "Needs you"],
	waits_on_them: ["idle", "plain", "Waiting on its person"],
	asks_permission: ["waiting", "needs", "Approve a command"],
	has_question: ["waiting", "needs", "Answer its question"],
	asks_sign_in: ["waiting", "needs", "Sign in for it"],
	waits_for_plan: ["queued", "plain", "Waits until its limit resets"],
	awaits_permission: ["idle", "plain", "Waiting for a permission"],
	awaits_answer: ["idle", "plain", "Waiting for an answer"],
	awaits_sign_in: ["idle", "plain", "Waiting for a sign-in"],
	turn_done: ["rested", "news", "Finished its turn"],
	turn_over: ["idle", "plain", "Finished its turn"],
	hit_error: ["failed", "bad", "Hit an error"],
	runs: ["idle", "plain", "Running"],
	ready_for_you: ["rested", "news", "Ready for you"],
	at_rest: ["idle", "plain", "Idle"],
	asleep: ["rested", "news", "Ready for you, asleep"],
	asleep_theirs: ["idle", "plain", "Idle, asleep"],
	terminal_open: ["idle", "plain", "Terminal open"],
	finished: ["done", "plain", "Finished"],
	failed: ["failed", "bad", "Failed"],
	timed_out: ["failed", "bad", "Timed out"],
	at_budget: ["failed", "bad", "Out of budget"],
	refused: ["failed", "bad", "Refused"],
	stopped: ["stopped", "plain", "Stopped"],
	unanswered: ["stopped", "plain", "Stopped waiting for approval"],
	ended: ["stopped", "plain", "Ended"],
	pull_request: ["ready", "good", "Pull request open"],
	checks_passed: ["ready", "good", "Checks passed"],
	checks_running: ["checks", "plain", "Checks running"],
	checks_failed: ["failed", "bad", "Checks failed"],
}

/**
 * The status group each standing is listed under when the list groups by status, and so what
 * needs its reader. Keyed by the standing, so one added to the list does not compile here until
 * it has its group.
 */
const GROUPS: Readonly<Record<Standing, StatusGroup>> = {
	queued: "working",
	starting: "working",
	not_started: "needs",
	working: "working",
	needs_you: "needs",
	waits_on_them: "team",
	asks_permission: "needs",
	has_question: "needs",
	asks_sign_in: "needs",
	waits_for_plan: "working",
	awaits_permission: "team",
	awaits_answer: "team",
	awaits_sign_in: "team",
	turn_done: "review",
	turn_over: "team",
	hit_error: "needs",
	runs: "working",
	ready_for_you: "review",
	at_rest: "team",
	asleep: "asleep",
	asleep_theirs: "asleep",
	terminal_open: "working",
	finished: "done",
	failed: "done",
	timed_out: "done",
	at_budget: "done",
	refused: "done",
	stopped: "done",
	unanswered: "done",
	ended: "done",
	pull_request: "review",
	checks_passed: "review",
	checks_running: "working",
	checks_failed: "needs",
}

/**
 * Every state of a session's life, with how it stands in the reader's own list and in someone
 * else's, how a chip says it and whether it may still move. Keyed by the state's name, so a
 * state added to the board does not compile here until it has all four.
 */
const STATES = {
	Starting: [{ _tag: "Starting" }, "starting", "starting", "starting", true],
	NotStarted: [
		{ _tag: "NotStarted", why: "refused" },
		"not_started",
		"not_started",
		"didn't start",
		false,
	],
	// it has its run, and nothing has said yet how its agent stands: a run just started works
	Started: [{ _tag: "Started", run: "r1" }, "working", "working", "working", true],
	// how its agent stood when the server last saw
	Working: [{ _tag: "Working", run: "r1" }, "working", "working", "working", true],
	Waiting: [
		{ _tag: "Waiting", run: "r1" },
		"needs_you",
		"waits_on_them",
		"waiting on its person",
		true,
	],
	Idle: [{ _tag: "Idle", run: "r1" }, "ready_for_you", "at_rest", "idle", true],
	Ended: [{ _tag: "Ended", run: "r1" }, "ended", "ended", "ended", false],
	// on a machine: the same marks and words as on the host
	Terminal: [
		{ _tag: "Terminal", terminal: "t7", standing: "waiting" },
		"needs_you",
		"waits_on_them",
		"waiting on its person",
		true,
	],
	Closed: [{ _tag: "Closed", terminal: "t7" }, "ended", "ended", "ended", false],
} as const satisfies {
	readonly [Tag in CodeLife["_tag"]]: readonly [
		Extract<CodeLife, { readonly _tag: Tag }>,
		Standing,
		Standing,
		string,
		boolean,
	]
}

const stands = (life: CodeLife, endedWhy: EndedWhy | null = null) => ({ life, endedWhy })
/** How a standing looks: its mark and its tone. */
const looks = (standing: Standing) =>
	`${SHOWN[standing].status}/${statusTone[SHOWN[standing].status]}`
/** How a session on a machine stands, by what its machine last said. */
const terminal = (standing: "working" | "waiting" | "idle" | null) =>
	standingOf(stands({ _tag: "Terminal", terminal: "t7", standing }))
/** An open pull request whose checks stand this way. */
const checks = (state: "passing" | "failing" | "running") => ({ checks: { state, runs: [] } })
/** A pull request of a session's branch, as SessionPulls answers it. */
const listed = (session: string, state: "passing" | "failing"): SessionPull => ({
	session,
	number: 7,
	url: "https://github.com/acme/web/pull/7",
	checks: state,
})

/** A session on the host that ended and finished, as the list answers it. */
const endedRow = sessionRow({
	life: { _tag: "Ended", run: "run_1" },
	endedWhy: "finished",
	reviewed: true,
})

describe("how a session reads", () => {
	it("marks a sidebar row with the table's own mark: a turn that ended is calm, only what needs the reader is amber", () => {
		const session = sessionRow({})
		assert.strictEqual(sidebarRowOf(session, "ready_for_you").status, "rested")
		assert.strictEqual(sidebarRowOf(session, "turn_done").status, "rested")
		assert.strictEqual(sidebarRowOf(session, "has_question").status, "waiting")
		assert.strictEqual(sidebarRowOf(session, "hit_error").status, "failed")
		assert.strictEqual(sidebarRowOf(session, "not_started").activity, "Didn't start")
		assert.strictEqual(sidebarRowOf(session, "timed_out").activity, "Timed out")
		assert.strictEqual(sidebarRowOf(session, "checks_failed").activity, "Checks failed")
		assert.strictEqual(sidebarRowOf(session, "working").status, "running")
	})

	it("gives every standing its own mark, tone and words", () => {
		assert.deepStrictEqual(Object.keys(MARKS), [...STANDINGS])
		for (const standing of STANDINGS) {
			const { status, activity } = shownAs(standing)
			assert.deepStrictEqual([status, statusTone[status], activity], [...MARKS[standing]], standing)
		}
		// no two standings a person must tell apart share a mark and a tone: what is going, what
		// needs them, what is theirs to read, what finished, what went wrong, what was stopped,
		// what is queued, and a pull request each look their own way
		const apart = [
			"queued",
			"working",
			"needs_you",
			"ready_for_you",
			"finished",
			"failed",
			"stopped",
			"pull_request",
		] as const
		assert.strictEqual(new Set(apart.map(looks)).size, apart.length)
	})

	it("says each state of a life one way: in your list, in someone else's, in a chip", () => {
		for (const [name, [life, mine, theirs, words, moves]] of Object.entries(STATES)) {
			assert.strictEqual(life._tag, name)
			assert.strictEqual(standingOf(stands(life)), mine, name)
			assert.strictEqual(standingOf(stands(life), true), theirs, name)
			assert.strictEqual(lifeWords(life), words)
			assert.strictEqual(mayMove(life), moves)
		}
	})

	// CODE-06: one place says what needs the reader, and the list, the home page and the sidebar read it
	it("puts each standing in one status group, and what waits on the reader is exactly those groups", () => {
		for (const standing of STANDINGS) {
			assert.strictEqual(groupOf(standing), GROUPS[standing], standing)
			const mine =
				groupOf(standing) === "needs" || groupOf(standing) === "review" || standing === "asleep"
			assert.strictEqual(waitsOnReader(standing), mine, standing)
		}
		// someone else's open pull request or failed checks are not the reader's to deal with
		for (const standing of ["pull_request", "checks_passed", "checks_failed"] as const) {
			assert.strictEqual(groupOf(standing, true), "team", standing)
		}
		// one still working is working whoever's it is
		assert.strictEqual(groupOf("working", true), "working")
	})

	it("needs its person before it starts, while its setup waits for their yes or failed", () => {
		const starting = stands({ _tag: "Starting" })
		for (const setupWaits of ["asks", "failed"] as const) {
			const standing = standingOf({ ...starting, setupWaits })
			assert.deepStrictEqual([standing, groupOf(standing)], ["needs_you", "needs"])
			assert.strictEqual(standingOf({ ...starting, setupWaits }, true), "waits_on_them")
		}
		assert.strictEqual(standingOf({ ...starting, setupWaits: null }), "starting")
	})

	// CODE-03: idle for an hour, a hosted session is asleep, and a message wakes it. It sits in the list
	// and its counts as an idle one does: nothing but the word changes
	it("says a hosted session idle for an hour is asleep, as idle does for the list's groups and counts", () => {
		const HOUR = 60 * 60 * 1000
		const idle = (updatedAt: number): CodeSessionListed => ({
			...endedRow,
			life: { _tag: "Idle", run: "run_1" },
			endedWhy: null,
			updatedAt,
		})
		const now = 10 * HOUR
		assert.strictEqual(standingOf(idle(now - HOUR + 1), false, undefined, now), "ready_for_you")
		assert.strictEqual(standingOf(idle(now - HOUR), false, undefined, now), "asleep")
		assert.strictEqual(standingOf(idle(now - HOUR), true, undefined, now), "asleep_theirs")
		// no time known: as before
		assert.strictEqual(standingOf(idle(0), false), "ready_for_you")
		assert.strictEqual(standingOf(idle(0), false, undefined, null), "ready_for_you")
		// one that is at work is not asleep, whatever its time
		assert.strictEqual(
			standingOf({ ...idle(0), life: { _tag: "Working", run: "run_1" } }, false, undefined, now),
			"working",
		)
		// it waits on its reader as an idle one does, and says so in the same mark
		assert.isTrue(waitsOnReader("asleep"))
		assert.isFalse(waitsOnReader("asleep_theirs"))
		assert.strictEqual(wordsOf("asleep"), "ready for you, asleep")
		// an open pull request still says how that stands, as it does of a session at rest
		assert.strictEqual(
			standingOf(idle(0), false, { checks: { state: "passing" } }, now),
			"checks_passed",
		)
	})

	it("says how a machine's agent stands as it says the host's, and an open terminal before any word", () => {
		assert.deepStrictEqual(
			[terminal(null), terminal("working"), terminal("waiting"), terminal("idle")],
			["terminal_open", "working", "needs_you", "ready_for_you"],
		)
	})

	it("a session that ran in a terminal on a machine is over, whatever its machine last said", () => {
		const machine = `machine_${"a".repeat(32)}`
		for (const standing of ["working", "waiting", "idle", null] as const) {
			const legacy = {
				...endedRow,
				harness: "codex",
				machine,
				life: { _tag: "Terminal", terminal: "t7", standing },
				endedWhy: null,
			} as const
			assert.strictEqual(standingOf(legacy), "ended", `${standing}`)
			// its row says so and does not ask its person for anything
			const { status } = rowOf(legacy, 0)
			assert.strictEqual(status, SHOWN.ended.status, `${standing} row`)
		}
		// an agent on a machine still stands by what its machine said
		assert.strictEqual(
			standingOf({
				...endedRow,
				harness: "acp",
				machine,
				life: { _tag: "Terminal", terminal: "t7", standing: "idle" },
				endedWhy: null,
			}),
			terminal("idle"),
		)
	})

	it("says what an agent on a machine waits for or how it came to rest, to its person and to others", () => {
		const row = (
			standing: "waiting" | "idle",
			kind: NonNullable<CodeSessionListed["doing"]>["kind"],
			message: string | null,
			whose?: string,
		) => {
			const { status, activity } = rowOf(
				{
					...endedRow,
					// an agent on a machine: one that ran in a terminal is over, see below
					harness: "acp",
					machine: `machine_${"a".repeat(32)}`,
					life: { _tag: "Terminal", terminal: "t7", standing },
					endedWhy: null,
					doing: { kind, since: 5, message },
				},
				0,
				whose,
			)
			return [status, activity]
		}
		assert.deepStrictEqual(
			[
				row("waiting", "permission", "npm test"),
				row("waiting", "question", "Which one?"),
				row("waiting", "sign_in", null),
				row("waiting", "answer", "Go on?"),
				row("idle", "done", null),
				row("idle", "error", null),
				row("idle", "unknown", null),
			],
			[
				["waiting", "Approve a command: npm test"],
				["waiting", "Answer its question: Which one?"],
				["waiting", "Sign in for it"],
				["waiting", "Needs you: Go on?"],
				["rested", "Finished its turn"],
				["failed", "Hit an error"],
				["idle", "Running"],
			],
		)
		// a teammate's: the board answers no message, and were there one it is not said
		assert.deepStrictEqual(
			[
				row("waiting", "permission", "npm test", "Bob"),
				row("waiting", "question", null, "Bob"),
				row("waiting", "sign_in", null, "Bob"),
				row("waiting", "answer", "Go on?", "Bob"),
				row("idle", "done", null, "Bob"),
			],
			[
				["idle", "Waiting for a permission"],
				["idle", "Waiting for an answer"],
				["idle", "Waiting for a sign-in"],
				["idle", "Waiting on Bob"],
				["idle", "Finished its turn"],
			],
		)
	})

	it("says why a session ended, each its own way", () => {
		const over = { _tag: "Ended", run: "r1" } as const
		assert.deepStrictEqual(
			(["finished", "failed", "stopped", "at_budget", "timed_out", "refused", null] as const).map(
				(why) => standingOf(stands(over, why)),
			),
			["finished", "failed", "stopped", "at_budget", "timed_out", "refused", "ended"],
		)
	})

	// SEEN on a dev stage: a session whose agent asked for a yes that never came read "Finished",
	// as the server keeps one that ended at rest. Where its turns are read, it says what it did.
	it("says a session whose last turn waited on a yes that never came stopped waiting for it, not that it finished", () => {
		const over = { _tag: "Ended", run: "r1" } as const
		const unanswered = { state: "unanswered" } as const
		assert.deepStrictEqual(
			(["finished", null, "stopped", "failed", "timed_out"] as const).map((why) =>
				endedAs(why, unanswered),
			),
			["unanswered", "unanswered", "stopped", "failed", "timed_out"],
		)
		// a last turn that did anything else, or none read: as the server kept it
		assert.strictEqual(endedAs("finished", { state: "done" }), "finished")
		assert.strictEqual(endedAs("finished", { state: "stopped" }), "finished")
		assert.strictEqual(endedAs("finished", undefined), "finished")
		const standing = standingOf(stands(over, endedAs("finished", unanswered)))
		assert.strictEqual(standing, "unanswered")
		// nor does an open pull request from its branch hide it
		assert.strictEqual(
			standingOf(stands(over, endedAs("finished", unanswered)), false, checks("passing")),
			"unanswered",
		)
		assert.deepStrictEqual(shownAs(standing), {
			status: "stopped",
			activity: "Stopped waiting for approval",
		})
		assert.strictEqual(lifeWords(over, "unanswered"), "stopped waiting for approval")
		assert.deepStrictEqual(
			[endedWord("unanswered"), endedSentence("unanswered")],
			[
				"Stopped waiting for approval",
				"This session stopped waiting for approval that never came.",
			],
		)
	})

	it("a row says when a team chat app started the session, beside what runs it or whose it is", () => {
		const own = sessionRow({ fromApp: true })
		assert.include(rowOf(own, 0).branch ?? "", " · From the chat app")
		assert.include(rowOf(own, 0, "Ben").branch ?? "", "Ben · From the chat app")
		assert.notInclude(rowOf(sessionRow(), 0).branch ?? "", "chat app")
	})

	it("a row says how far its agent's plan is after how it stands, while the session is not over", () => {
		const running = Schema.decodeSync(CodeSessionListed)({
			...Schema.encodeSync(CodeSessionListed)(endedRow),
			life: { _tag: "Hosted", run: "cf_1", ended: false, standing: "working" },
			endedWhy: null,
			planDone: 3,
			planAll: 7,
		})
		assert.strictEqual(
			rowOf(running, 0).activity,
			`${rowOf({ ...running, planDone: null, planAll: null }, 0).activity} · 3 of 7`,
		)
		// no plan, or an empty one, or a session that is over: the words as they were
		assert.notInclude(
			rowOf({ ...running, planDone: null, planAll: null }, 0).activity ?? "",
			" of ",
		)
		assert.notInclude(rowOf({ ...running, planDone: 0, planAll: 0 }, 0).activity ?? "", " of ")
		assert.notInclude(rowOf({ ...endedRow, planDone: 3, planAll: 7 }, 0).activity ?? "", " of ")
	})

	it("a session started to Ask says so beside what runs it, and one that works does not", () => {
		assert.notInclude(rowOf(endedRow, 0).branch ?? "", "Ask")
		assert.match(rowOf({ ...endedRow, mode: "only_asks" }, 0).branch ?? "", / · Ask$/u)
		// someone else's row says whose it is, as before
		assert.strictEqual(rowOf({ ...endedRow, mode: "only_asks" }, 0, "Bea").branch, "Bea")
	})

	// SEEN on a dev stage: such a session's row in the sidebar and on Code's home still read
	// "Finished", as a row has no turns to read. The server now keeps why it ended.
	it("a row of a session the server kept as ended waiting on a yes says it stopped waiting, whatever its last turn", () => {
		const session = Schema.decodeSync(CodeSessionListed)({
			...Schema.encodeSync(CodeSessionListed)(endedRow),
			endedWhy: "unanswered",
		})
		assert.deepStrictEqual(
			[rowOf(session, 0).status, rowOf(session, 0).activity],
			["stopped", "Stopped waiting for approval"],
		)
		// the stored reason comes first: a page reading its turns says the same, however they read
		for (const last of [undefined, { state: "done" }, { state: "unanswered" }] as const) {
			assert.strictEqual(endedAs("unanswered", last), "unanswered")
		}
	})

	it("a session whose reason this page does not know yet reads as ended, and the list it is in still reads", () => {
		const page = Schema.decodeUnknownSync(Schema.Array(CodeSessionListed))([
			{ ...Schema.encodeSync(CodeSessionListed)(endedRow), endedWhy: "a_reason_from_later" },
			Schema.encodeSync(CodeSessionListed)(endedRow),
		])
		assert.deepStrictEqual(
			page.map((session) => [session.endedWhy, rowOf(session, 0).activity]),
			[
				[null, "Ended"],
				["finished", "Finished"],
			],
		)
	})

	it("someone else's session that waits, waits on them: nothing there needs the reader", () => {
		assert.deepStrictEqual(
			shownAs(standingOf(stands({ _tag: "Waiting", run: "r1" }), true), "Ada"),
			{
				status: "idle",
				activity: "Waiting on Ada",
			},
		)
	})

	it("says how its open pull request stands once it rests or is over, never over work, a question or a failure", () => {
		const open = { checks: null }
		const idle = stands({ _tag: "Idle", run: "r1" })
		assert.deepStrictEqual(
			[
				standingOf(idle, false, open),
				standingOf(idle, false, checks("passing")),
				standingOf(idle, false, checks("running")),
				standingOf(idle, false, checks("failing")),
				standingOf(stands({ _tag: "Ended", run: "r1" }, "finished"), false, open),
				standingOf(stands({ _tag: "Ended", run: "r1" }, "stopped"), true, open),
				standingOf(stands({ _tag: "Closed", terminal: "t7" }), false, open),
			],
			[
				"pull_request",
				"checks_passed",
				"checks_running",
				"checks_failed",
				"pull_request",
				"pull_request",
				"pull_request",
			],
		)
		assert.deepStrictEqual(
			[
				standingOf(stands({ _tag: "Working", run: "r1" }), false, open),
				standingOf(stands({ _tag: "Waiting", run: "r1" }), false, open),
				standingOf(stands({ _tag: "Starting" }), false, open),
				standingOf(stands({ _tag: "Ended", run: "r1" }, "failed"), false, open),
				standingOf(stands({ _tag: "Ended", run: "r1" }, "timed_out"), false, open),
			],
			["working", "needs_you", "starting", "failed", "timed_out"],
		)
	})

	it("finds each session's open pull request, the newest when its branch has two", () => {
		const pulls = pullsBySession([
			listed("code_1", "failing"),
			listed("code_2", "passing"),
			listed("code_1", "passing"),
		])
		assert.deepStrictEqual([...pulls.keys()], ["code_1", "code_2"])
		assert.strictEqual(pulls.get("code_1")?.checks?.state, "failing")
	})

	it("takes the one most in the way, of a session with one in each of several repositories", () => {
		const of = (repo: string, checks: SessionPull["checks"]) => ({
			...listed("code_1", "passing"),
			checks,
			url: `https://github.com/acme/${repo}/pull/7`,
		})
		const stands = (...pulls: ReadonlyArray<SessionPull>) =>
			pullsBySession(pulls).get("code_1")?.checks?.state ?? null
		assert.strictEqual(stands(of("web", "passing"), of("api", "failing")), "failing")
		assert.isNull(stands(of("web", "passing"), of("api", null)))
		assert.strictEqual(stands(of("web", "passing"), of("api", "passing")), "passing")
		// an older one of the same repository says nothing
		assert.strictEqual(stands(of("web", "passing"), of("web", "failing")), "passing")
	})

	it("a row of the reader's own names its tool or model; one of someone else's names them", () => {
		const machine = `machine_${"a".repeat(32)}` as const
		const session = sessionRow({ title: "", harness: "codex", machine })
		const mine = rowOf(session, 120_000)
		assert.deepStrictEqual(
			[mine.title, mine.branch, mine.href, mine.age],
			["Session", "Codex · a machine", "/code/code_1", "2m"],
		)
		// on a machine it names the machine too, once the machines are read
		assert.strictEqual(
			rowOf(session, null, undefined, [{ id: machine, name: "Studio" }]).branch,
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
		const session = sessionRow()
		assert.deepStrictEqual(
			[rowOf(session, 0).status, rowOf(session, 0).activity],
			["setup", "Starting"],
		)
		assert.deepStrictEqual(
			[
				rowOf({ ...session, waitsForSlot: true }, 0).status,
				rowOf({ ...session, waitsForSlot: true }, 0).activity,
			],
			// its own mark: a spinner would say something is happening, and nothing is yet
			["queued", "Queued"],
		)
	})
})

describe("a session to look over", () => {
	it("is marked unread in your list once it ended, until you looked it over; never someone else's", () => {
		const base = sessionRow({ endedWhy: "finished" })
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
		assert.deepStrictEqual(shownAs(standingOf({ life: over, endedWhy: "stopped" })), {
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
				[
					"Failed",
					"This session failed: it stopped running on the agent service before it finished.",
				],
				["Stopped", "This session was stopped."],
				["Out of budget", "This session ran out of budget."],
				["Timed out", "This session ran out of time."],
				["Refused", "This session was refused."],
				["Ended", "This session has ended."],
			],
		)
	})
})

it("says each repository a session in the cloud works in, and none on a machine", () => {
	const at = (name: string) => `https://github.com/acme/${name}`
	const session = { id: "code_one", machine: null }
	const branch = "kira/code_one"
	assert.deepStrictEqual(worksIn(session, at("web")), [
		{ repo: "acme/web", branch, href: at("web") },
	])
	const repos = ["web", "api"].map((name) => ({ repo: at(name), name, base: null }))
	assert.deepStrictEqual(worksIn({ ...session, repos }, at("web")), [
		{ repo: "acme/web", branch, href: at("web") },
		{ repo: "acme/api", branch, href: at("api") },
	])
	assert.isEmpty(worksIn(session, null))
	assert.isEmpty(worksIn({ ...session, machine: "machine_1", repos }, at("web")))
})
