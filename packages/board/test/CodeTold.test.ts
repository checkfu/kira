import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { startFailedWords } from "../src/CodeSessions.ts"
import { SETTLED, standOf, STANDS, STANDS_NOW, TOLD_WORDS, toldOf } from "../src/CodeTold.ts"
import type { Doer, Heard, Stand } from "../src/CodeTold.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const ada = (at = 10) => person(ADA, at)
const MINI = { id: `machine_${"a".repeat(32)}`, name: "Studio Mac mini" } as const
const HOSTED = { id: "h1", title: "Fix login", prompt: "Fix the login bug", model: "sonnet" }
const ON_MINI = {
	id: "m1",
	title: "Tidy the tests",
	machine: MINI.id,
	harness: "claude-code",
} as const

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.machines.connect(MINI, person(ADA, 2))
	return made
}
/** A hosted session of Ada's with its run, not yet seen to stand any way. */
const hosted = () => {
	const made = board()
	made.code.host(HOSTED, ada(1), "k1")
	made.code.attach("h1", "run_1", ada(2), "k2")
	return made
}
/** What Ada's inbox says of her sessions: each one's words, how many times, and whether unread. */
const toldTo = (made: ReturnType<typeof board>, who = ADA) =>
	made.notices
		.inbox(who)
		.entries.filter((entry) => entry.subjectType === "code_session")
		.map((entry) => [entry.subject, entry.excerpt, entry.count, entry.state])

type Tells = Readonly<Record<Stand, Partial<Record<Stand, NonNullable<Heard>>>>>

/**
 * Every way a session can come to stand, with each way it stood before that tells its person
 * and what it tells them, when the change was the host's or a machine's doing. `SETTLED` is
 * a pair that tells nothing new but makes what they were told before untrue, so that is withdrawn.
 * Every pair not here tells nobody.
 */
const TELLS: Tells = {
	starting: {},
	not_started: { starting: "not_started" },
	started: {},
	opened: {},
	// what it waited on came: it no longer needs them
	working: { waiting: SETTLED, at_limit: SETTLED, no_price: SETTLED },
	waiting: {
		started: "needs_you",
		opened: "needs_you",
		working: "needs_you",
		idle: "needs_you",
		at_limit: "needs_you",
		no_price: "needs_you",
	},
	// its limit no longer stops it: what said so is withdrawn
	idle: { started: "ready", working: "ready", at_limit: SETTLED, no_price: SETTLED },
	// told once: from one of the two to the other says nothing more
	at_limit: {
		started: "at_limit",
		opened: "at_limit",
		working: "at_limit",
		waiting: "at_limit",
		idle: "at_limit",
	},
	no_price: {
		started: "no_price",
		opened: "no_price",
		working: "no_price",
		waiting: "no_price",
		idle: "no_price",
	},
	finished: { started: "finished", working: "finished", waiting: "finished" },
	failed: {
		started: "failed",
		opened: "failed",
		working: "failed",
		waiting: "failed",
		idle: "failed",
		at_limit: "failed",
		no_price: "failed",
	},
	// its person ended it: what it said of resting or waiting is over with
	stopped: { waiting: SETTLED, idle: SETTLED, at_limit: SETTLED, no_price: SETTLED },
	at_budget: {
		started: "at_budget",
		opened: "at_budget",
		working: "at_budget",
		waiting: "at_budget",
		idle: "at_budget",
		at_limit: "at_budget",
		no_price: "at_budget",
	},
	timed_out: {
		started: "timed_out",
		opened: "timed_out",
		working: "timed_out",
		waiting: "timed_out",
		idle: "timed_out",
		at_limit: "timed_out",
		no_price: "timed_out",
	},
	refused: {
		started: "refused",
		opened: "refused",
		working: "refused",
		waiting: "refused",
		idle: "refused",
		at_limit: "refused",
		no_price: "refused",
	},
	closed: { working: "closed", waiting: "closed_waiting" },
}

/** What every pair tells, when the change was this one's doing. */
const said = (by: Doer) =>
	STANDS.flatMap((now) => STANDS.map((was) => [was, now, toldOf(was, now, by)] as const))

/** A hosted session that asked for a yes, sat idle, and ended for `why`. */
const endedAs = (why: "finished" | "unanswered") => {
	const made = hosted()
	made.code.stood("h1", "working", 100)
	made.code.stood("h1", "waiting", 200)
	made.code.stood("h1", "idle", 300)
	made.code.finished("h1", 4000, why)
	return made
}

describe("when a session's person is told of it", () => {
	it("says, for every way it stood and every way it came to stand, what they are told", () => {
		assert.strictEqual(said("host").length, STANDS.length * STANDS.length)
		assert.deepStrictEqual(
			said("host"),
			STANDS.flatMap((now) => STANDS.map((was) => [was, now, TELLS[now][was] ?? null] as const)),
		)
		// what its own person did on its page is the same, but for the rest they brought about
		assert.deepStrictEqual(
			said("owner"),
			STANDS.flatMap((now) =>
				STANDS.map(
					(was) =>
						[
							was,
							now,
							// stopping one that waited on them: it no longer does
							now === "idle"
								? was === "waiting" || was === "at_limit" || was === "no_price"
									? SETTLED
									: null
								: (TELLS[now][was] ?? null),
						] as const,
				),
			),
		)
	})

	it("tells nobody of a session that stands as it stood", () => {
		for (const stand of STANDS) {
			assert.strictEqual(toldOf(stand, stand), null)
		}
	})

	it("reads a life and why it ended as one word", () => {
		assert.deepStrictEqual(
			[
				standOf({ _tag: "Starting" }, null),
				standOf({ _tag: "NotStarted", why: "unreachable" }, null),
				standOf({ _tag: "Started", run: "r" }, null),
				standOf({ _tag: "Working", run: "r" }, null),
				standOf({ _tag: "Waiting", run: "r" }, null),
				standOf({ _tag: "Idle", run: "r" }, null),
				standOf({ _tag: "Ended", run: "r" }, "at_budget"),
				// ended before why was kept
				standOf({ _tag: "Ended", run: "r" }, null),
				// ended waiting on a yes that never came: over at rest, told as one that finished
				standOf({ _tag: "Ended", run: "r" }, "unanswered"),
				standOf({ _tag: "Terminal", terminal: "t1", standing: null }, null),
				standOf({ _tag: "Terminal", terminal: "t1", standing: "waiting" }, null),
				standOf({ _tag: "Closed", terminal: "t1" }, null),
			],
			[
				"starting",
				"not_started",
				"started",
				"working",
				"waiting",
				"idle",
				"at_budget",
				"finished",
				"finished",
				"opened",
				"waiting",
				"closed",
			],
		)
	})
})

describe("a session tells its person", () => {
	it("once when it comes to rest after working, with its title, in words, opening the session", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		assert.deepStrictEqual(toldTo(made), [])
		made.code.stood("h1", "idle", 200)
		const [notice] = made.notices.inbox(ADA).entries
		assert.deepStrictEqual(
			[
				notice?.subjectType,
				notice?.subject,
				notice?.title,
				notice?.reason,
				notice?.excerpt,
				notice?.path,
				notice?.state,
				notice?.by,
				notice?.at,
			],
			[
				"code_session",
				"h1",
				"Fix login",
				"session",
				TOLD_WORDS.ready,
				"/code/h1",
				"unread",
				"code",
				200,
			],
		)
		assert.strictEqual(made.notices.inbox(ADA).unread.all, 1)
		// said again it changes nothing, and tells nothing
		made.code.stood("h1", "idle", 300)
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.ready, 1, "unread"]])
		// nobody else hears of it
		assert.deepStrictEqual(toldTo(made, BOB), [])
	})

	it("not again when the rest it was told of runs out and the session finishes", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "idle", 200)
		made.code.finished("h1", 4000, "finished")
		// still one notice, unread, and it says how the session stands now
		assert.deepStrictEqual(toldTo(made), [["h1", STANDS_NOW.ended, 1, "unread"]])
	})

	// CODE-03: it falls asleep an hour after it came to rest, which tells nothing more. SEEN: a message
	// woke it, and the inbox went on saying it was ready for them while it worked
	it("nothing more when the rest it was told of becomes sleep, and takes it back when a message wakes it", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "idle", 200)
		assert.strictEqual(toldTo(made).length, 1)
		// asleep is idle for an hour: nothing is written. A message wakes it
		made.code.stood("h1", "working", 200 + 3 * 60 * 60 * 1000)
		assert.deepStrictEqual(toldTo(made), [])
	})

	it("of one that ended waiting on a yes that never came, as it is of one that finished", () => {
		const unanswered = endedAs("unanswered")
		assert.strictEqual(unanswered.code.get("h1")?.endedWhy, "unanswered")
		assert.deepStrictEqual(toldTo(unanswered), toldTo(endedAs("finished")))
	})

	it("each time it rests anew, in the newest words alone: it went on since the rest before", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "idle", 200)
		made.code.stood("h1", "working", 300)
		made.code.stood("h1", "waiting", 400)
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.needs_you, 1, "unread"]])
		// from waiting to rest it is the same rest: they were told
		made.code.stood("h1", "idle", 500)
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.needs_you, 1, "unread"]])
	})

	it("when it rests before anything saw it work: it was asked something, and answered", () => {
		const made = hosted()
		made.code.stood("h1", "idle", 200)
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.ready, 1, "unread"]])
	})

	it("when it finishes, fails, runs out of time or of budget while going", () => {
		for (const why of ["finished", "failed", "timed_out", "at_budget"] as const) {
			const made = hosted()
			made.code.stood("h1", "working", 100)
			made.code.finished("h1", 200, why)
			assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS[why], 1, "unread"]])
			// said again it stays ended, and tells nothing more
			made.code.finished("h1", 300, why)
			assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS[why], 1, "unread"]])
		}
	})

	it("of a failure after it was told it is ready: that is news", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "idle", 200)
		made.code.finished("h1", 300, "failed")
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.failed, 2, "unread"]])
	})

	it("nothing of what they did themselves: ending it, or stopping it on its page", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "idle", 200, "owner")
		assert.deepStrictEqual(toldTo(made), [])
		// the host saying the same after is no change
		made.code.stood("h1", "idle", 210)
		made.code.finished("h1", 300, "stopped")
		assert.deepStrictEqual(toldTo(made), [])
	})

	it("when its run could not start, with why in the words its page says it, and again when a second try could not", () => {
		const made = board()
		made.code.host(HOSTED, ada(1), "k1")
		made.code.fail("h1", "unreachable", ada(5), "k2")
		const on = { tool: "Pi", machine: "its machine" }
		const unreachable = `${TOLD_WORDS.not_started} ${startFailedWords("unreachable", on)}`
		assert.strictEqual(
			unreachable,
			"Didn't start. The agent service could not be reached. Try again in a moment.",
		)
		assert.deepStrictEqual(toldTo(made), [["h1", unreachable, 1, "unread"]])
		// the same word for the same attempt tells once
		made.code.fail("h1", "unreachable", ada(5), "k2")
		assert.deepStrictEqual(toldTo(made), [["h1", unreachable, 1, "unread"]])
		made.code.retry("h1", ada(6), "k3")
		made.code.fail("h1", "settings", ada(7), "k4")
		// the longest of them is said whole: these are Kira's sentences, not a person's to cut
		assert.deepStrictEqual(toldTo(made), [
			["h1", `${TOLD_WORDS.not_started} ${startFailedWords("settings", on)}`, 1, "unread"],
		])
	})

	it("on a machine: when it rests after working or needs them, never for a bare terminal at its prompt", () => {
		const made = board()
		made.code.start(ON_MINI, ada(3), "k1")
		made.code.placed("m1", "t7", ada(4), "k2")
		made.code.told("m1", "idle", ada(5), 5)
		assert.deepStrictEqual(toldTo(made), [])
		made.code.told("m1", "working", ada(6), 6)
		made.code.told("m1", "waiting", ada(7), 7)
		assert.deepStrictEqual(toldTo(made), [["m1", TOLD_WORDS.needs_you, 1, "unread"]])
		made.code.told("m1", "working", ada(8), 8)
		made.code.told("m1", "idle", ada(9), 9)
		assert.deepStrictEqual(toldTo(made), [["m1", TOLD_WORDS.ready, 1, "unread"]])
		// its terminal closing at rest is theirs, or already told
		made.code.told("m1", "ended", ada(10), 10)
		assert.deepStrictEqual(toldTo(made), [["m1", STANDS_NOW.ended, 1, "unread"]])
	})

	it("never says it waits on them once it does not", () => {
		// on a machine its terminal closed while it waited: told that, not left saying it waits
		const made = board()
		made.code.start(ON_MINI, ada(3), "k1")
		made.code.placed("m1", "t7", ada(4), "k2")
		made.code.told("m1", "working", ada(5), 5)
		made.code.told("m1", "waiting", ada(6), 6)
		made.code.told("m1", "ended", ada(7), 7)
		assert.strictEqual(
			TOLD_WORDS.closed_waiting,
			"Ended: its terminal closed while it waited on you.",
		)
		assert.deepStrictEqual(toldTo(made), [["m1", TOLD_WORDS.closed_waiting, 1, "unread"]])
		// they answered it: it works again, and what said it needs them is withdrawn
		const answered = hosted()
		answered.code.stood("h1", "working", 100)
		answered.code.stood("h1", "waiting", 200)
		answered.code.stood("h1", "working", 300)
		assert.deepStrictEqual(toldTo(answered), [])
		// they stopped it on its page while it waited, or ended it: the same
		const stopped = hosted()
		stopped.code.stood("h1", "working", 100)
		stopped.code.stood("h1", "waiting", 200)
		stopped.code.stood("h1", "idle", 300, "owner")
		assert.deepStrictEqual(toldTo(stopped), [])
		const ended = hosted()
		ended.code.stood("h1", "working", 100)
		ended.code.stood("h1", "waiting", 200)
		ended.code.finished("h1", 300, "stopped")
		assert.deepStrictEqual(toldTo(ended), [])
		// one that rested and was ended by its person: read too
		const rested = hosted()
		rested.code.stood("h1", "working", 100)
		rested.code.stood("h1", "idle", 200)
		rested.code.finished("h1", 300, "stopped")
		assert.deepStrictEqual(toldTo(rested), [["h1", STANDS_NOW.ended, 1, "read"]])
		// nobody answered, and it ended at that rest: it says so, and waits on them no more
		assert.deepStrictEqual(toldTo(endedAs("unanswered")), [["h1", STANDS_NOW.ended, 1, "unread"]])
		// the words say it rested only while it has not ended: SEEN, "Ready for you" 35 minutes
		// after the session was ended and looked over
		assert.strictEqual(TOLD_WORDS.ready, "Ready for you: it came to rest, with something to read.")
	})

	it("on a machine: when its terminal closes while it works, and when it could not start", () => {
		const made = board()
		made.code.start(ON_MINI, ada(3), "k1")
		made.code.placed("m1", "t7", ada(4), "k2")
		made.code.told("m1", "working", ada(5), 5)
		made.code.told("m1", "ended", ada(6), 6)
		assert.deepStrictEqual(toldTo(made), [["m1", TOLD_WORDS.closed, 1, "unread"]])
		made.code.start({ ...ON_MINI, id: "m2" }, ada(7), "k3")
		made.code.told("m2", "ended", ada(8), 8, "tool_missing")
		// which tool, on which machine, as its page says it
		assert.deepStrictEqual(
			toldTo(made).find(([session]) => session === "m2"),
			[
				"m2",
				`${TOLD_WORDS.not_started} ${startFailedWords("tool_missing", { tool: "Claude Code", machine: MINI.name })}`,
				1,
				"unread",
			],
		)
	})

	it("says how it stands now once it has ended, and once it was looked over", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "idle", 200)
		// at rest: ready for them, as told
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.ready, 1, "unread"]])
		// ended by its person: what they were told is read, and says it ended
		made.code.finished("h1", 300, "stopped")
		assert.deepStrictEqual(toldTo(made), [["h1", STANDS_NOW.ended, 1, "read"]])
		made.code.edit("h1", "reviewed", false, true, ada(400), "k5")
		assert.deepStrictEqual(toldTo(made), [["h1", STANDS_NOW.reviewed, 1, "read"]])
		// looked over and taken back: it stands as ended again, not as ready
		made.code.edit("h1", "reviewed", true, false, ada(500), "k6")
		assert.deepStrictEqual(toldTo(made)[0]?.[1], STANDS_NOW.ended)
	})

	it("takes back that it did not start once it is tried again, before anyone knows how that goes", () => {
		const made = board()
		made.code.host(HOSTED, ada(1), "k1")
		made.code.fail("h1", "unreachable", ada(5), "k2")
		assert.strictEqual(toldTo(made).length, 1)
		made.code.retry("h1", ada(6), "k3")
		assert.deepStrictEqual(toldTo(made), [])
	})

	it("until it is archived, and is read once they have looked it over", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.finished("h1", 200, "finished")
		made.code.edit("h1", "reviewed", false, true, ada(300), "k3")
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.finished, 1, "read"]])
		// looked over and over: nothing more happens in it, and nothing more is told
		made.code.finished("h1", 400, "failed")
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.finished, 1, "read"]])
		made.code.edit("h1", "archived", false, true, ada(500), "k4")
		assert.deepStrictEqual(toldTo(made), [])
	})
})
