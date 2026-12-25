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
	harness: "acp",
} as const

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.machines.connect(MINI, person(ADA, 2))
	made.machines.saidAcp(MINI.id, true)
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
	it("rest is no inbox news; what needs them is, with its title, in words, opening the session", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "idle", 200)
		// it came to rest: its page says so, and no inbox row does
		assert.deepStrictEqual(toldTo(made), [])
		// it waits on them: the one row of its own, opening the session
		made.code.stood("h1", "working", 300)
		made.code.stood("h1", "waiting", 400)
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
				TOLD_WORDS.needs_you,
				"/code/h1",
				"unread",
				"code",
				400,
			],
		)
		assert.strictEqual(made.notices.inbox(ADA).unread.all, 1)
		// said again it changes nothing, and tells nothing
		made.code.stood("h1", "waiting", 500)
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.needs_you, 1, "unread"]])
		// nobody else hears of it
		assert.deepStrictEqual(toldTo(made, BOB), [])
	})

	it("not again when the wait it was told of ends and the session finishes", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "waiting", 200)
		made.code.finished("h1", 4000, "finished")
		// still one notice, unread, and it says how the session stands now
		assert.deepStrictEqual(toldTo(made), [["h1", STANDS_NOW.ended, 1, "unread"]])
		made.code.finished("h1", 5000, "finished")
		assert.deepStrictEqual(toldTo(made), [["h1", STANDS_NOW.ended, 1, "unread"]])
	})

	// CODE-03: it falls asleep an hour after it came to rest, which tells nothing more. SEEN: a message
	// woke it, and the inbox went on saying it needed them while it worked
	it("nothing more when the wait it was told of rests, and gone once it works again", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "waiting", 200)
		assert.strictEqual(toldTo(made).length, 1)
		// from waiting to rest it is the same rest: nothing more is written
		made.code.stood("h1", "idle", 200 + 3 * 60 * 60 * 1000)
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.needs_you, 1, "unread"]])
		// a message wakes it: it works, and what said it needs them is withdrawn
		made.code.stood("h1", "working", 200 + 4 * 60 * 60 * 1000)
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

	it("when it rests before anything saw it work: no inbox row", () => {
		const made = hosted()
		made.code.stood("h1", "idle", 200)
		assert.deepStrictEqual(toldTo(made), [])
	})

	it("nothing in the inbox when it finishes, fails, runs out of time or of budget while going", () => {
		for (const why of ["finished", "failed", "timed_out", "at_budget"] as const) {
			const made = hosted()
			made.code.stood("h1", "working", 100)
			made.code.finished("h1", 200, why)
			assert.deepStrictEqual(toldTo(made), [])
			// said again it stays ended, and tells nothing more
			made.code.finished("h1", 300, why)
			assert.deepStrictEqual(toldTo(made), [])
		}
	})

	it("nothing in the inbox of a failure after it came to rest", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "idle", 200)
		made.code.finished("h1", 300, "failed")
		assert.deepStrictEqual(toldTo(made), [])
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

	it("when its run could not start: the words its page says it, and no inbox row", () => {
		const made = board()
		made.code.host(HOSTED, ada(1), "k1")
		made.code.fail("h1", "unreachable", ada(5), "k2")
		const on = { tool: "Pi", machine: "its machine" }
		const unreachable = `${TOLD_WORDS.not_started} ${startFailedWords("unreachable", on)}`
		// the words are kira's sentences, said whole
		assert.strictEqual(
			unreachable,
			"Didn't start. The agent service could not be reached. Try again in a moment.",
		)
		assert.deepStrictEqual(toldTo(made), [])
		// the same word for the same attempt tells once
		made.code.fail("h1", "unreachable", ada(5), "k2")
		assert.deepStrictEqual(toldTo(made), [])
		made.code.retry("h1", ada(6), "k3")
		made.code.fail("h1", "settings", ada(7), "k4")
		assert.deepStrictEqual(toldTo(made), [])
	})

	it("on a machine: needing them is told; rest, ends and a bare terminal at its prompt are not", () => {
		const made = board()
		made.code.start(ON_MINI, ada(3), "k1")
		made.code.placed("m1", "t7", ada(4), "k2")
		made.code.told("m1", "idle", ada(5), 5)
		// a bare terminal at its prompt: nothing to read, no row
		assert.deepStrictEqual(toldTo(made), [])
		made.code.told("m1", "working", ada(6), 6)
		made.code.told("m1", "waiting", ada(7), 7)
		assert.deepStrictEqual(toldTo(made), [["m1", TOLD_WORDS.needs_you, 1, "unread"]])
		made.code.told("m1", "working", ada(8), 8)
		made.code.told("m1", "idle", ada(9), 9)
		// it came to rest, and its terminal closed at that rest: none of it is inbox news
		made.code.told("m1", "ended", ada(10), 10)
		assert.deepStrictEqual(toldTo(made), [])
	})

	it("never says it waits on them once it does not", () => {
		// on a machine its terminal closed while it waited: what said it waits is withdrawn,
		// and the close itself is no inbox row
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
		assert.deepStrictEqual(toldTo(made), [])
		// its turn ended there with nobody's answer: the ask went with it
		const over = board()
		over.code.start(ON_MINI, ada(3), "k1")
		over.code.placed("m1", "t7", ada(4), "k2")
		over.code.told("m1", "working", ada(5), 5)
		over.code.told("m1", "waiting", ada(6), 6)
		assert.deepStrictEqual(toldTo(over), [["m1", TOLD_WORDS.needs_you, 1, "unread"]])
		over.code.told("m1", "idle", ada(7), 7)
		assert.deepStrictEqual(toldTo(over), [])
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
		// one that rested and was ended by its person: no row of that either
		const rested = hosted()
		rested.code.stood("h1", "working", 100)
		rested.code.stood("h1", "idle", 200)
		rested.code.finished("h1", 300, "stopped")
		assert.deepStrictEqual(toldTo(rested), [])
		// nobody answered, and it ended at that rest: the row says it ended, and waits on them no more
		assert.deepStrictEqual(toldTo(endedAs("unanswered")), [["h1", STANDS_NOW.ended, 1, "unread"]])
		// the words say it rested only while it has not ended: SEEN, "Ready for you" 35 minutes
		// after the session was ended and looked over
		assert.strictEqual(TOLD_WORDS.ready, "Ready for you: it came to rest, with something to read.")
	})

	it("on a machine: its terminal closing while it works, and a start that could not, are no inbox rows", () => {
		const made = board()
		made.code.start(ON_MINI, ada(3), "k1")
		made.code.placed("m1", "t7", ada(4), "k2")
		made.code.told("m1", "working", ada(5), 5)
		made.code.told("m1", "ended", ada(6), 6)
		assert.deepStrictEqual(toldTo(made), [])
		made.code.start({ ...ON_MINI, id: "m2" }, ada(7), "k3")
		made.code.told("m2", "ended", ada(8), 8, "tool_missing")
		// which tool, on which machine, as its page says it
		assert.strictEqual(
			startFailedWords("tool_missing", { tool: "Claude Code", machine: MINI.name }),
			`Claude Code is not installed on ${MINI.name}, or the connector there cannot find it. The kira connector's output on that machine says more. Fix it there, then start a new session.`,
		)
		assert.deepStrictEqual(toldTo(made), [])
	})

	it("says how it stands now once it has ended, and once it was looked over", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "waiting", 200)
		assert.deepStrictEqual(toldTo(made), [["h1", TOLD_WORDS.needs_you, 1, "unread"]])
		// it ended waiting on them: what they were told says the session ended now
		made.code.finished("h1", 300, "finished")
		assert.deepStrictEqual(toldTo(made), [["h1", STANDS_NOW.ended, 1, "unread"]])
		// looked over: it is read, and still says how the session stands
		made.code.edit("h1", "reviewed", false, true, ada(400), "k5")
		assert.deepStrictEqual(toldTo(made), [["h1", STANDS_NOW.ended, 0, "read"]])
		// looked over and taken back: it stands as ended still
		made.code.edit("h1", "reviewed", true, false, ada(500), "k6")
		assert.deepStrictEqual(toldTo(made)[0]?.[1], STANDS_NOW.ended)
	})

	it("takes back that it did not start once it is tried again, before anyone knows how that goes", () => {
		const made = board()
		made.code.host(HOSTED, ada(1), "k1")
		made.code.fail("h1", "unreachable", ada(5), "k2")
		// a start that failed lists nothing, and retrying it withdraws what was said
		assert.deepStrictEqual(toldTo(made), [])
		made.code.retry("h1", ada(6), "k3")
		assert.deepStrictEqual(toldTo(made), [])
	})

	it("until it is archived, and is read once they have looked it over", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "waiting", 200)
		made.code.finished("h1", 300, "finished")
		// it ended waiting on them: the row says the session ended, and is unread still
		assert.deepStrictEqual(toldTo(made), [["h1", STANDS_NOW.ended, 1, "unread"]])
		made.code.edit("h1", "reviewed", false, true, ada(400), "k3")
		assert.deepStrictEqual(toldTo(made), [["h1", STANDS_NOW.ended, 0, "read"]])
		// looked over and over: nothing more happens in it, and nothing more is told
		made.code.finished("h1", 500, "finished")
		assert.deepStrictEqual(toldTo(made), [["h1", STANDS_NOW.ended, 0, "read"]])
		made.code.edit("h1", "archived", false, true, ada(600), "k4")
		assert.deepStrictEqual(toldTo(made), [])
	})
})
