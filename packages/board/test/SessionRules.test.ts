import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { ASLEEP_AFTER, DEADLINES, HOSTED_SLOTS, isAsleep } from "../src/CodeSessions.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A session's rules, each by its name, on the board's sessions. One session a seat is
// proven at the door, where a bot is asked in a thread (Door.test.ts, "holds one session a seat").

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const ada = (at = 10) => person(ADA, at)

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	return made
}

/** Ada's session on the host, its run started at `at`. */
const running = (code: ReturnType<typeof board>["code"], id: string, at = 2) => {
	code.host({ id, title: id, prompt: "Go" }, ada(at), `h${id}`)
	return code.attach(id, `run_${id}`, ada(at), `a${id}`)
}

describe("a session's rules", () => {
	it("SessionFollowsStates: asked, starting, then working and waiting and idle, then ended", () => {
		const { code } = board()
		const asked = code.host({ id: "s", title: "s", prompt: "Go" }, ada(2), "h")
		assert.strictEqual(asked.life._tag, "Starting")
		const started = code.attach("s", "run_s", ada(3), "a")
		// running, before the host first says how it stands
		assert.deepStrictEqual(started.life, { _tag: "Started", run: "run_s" })
		for (const [standing, state] of [
			["waiting", "Waiting"],
			["working", "Working"],
			["idle", "Idle"],
		] as const) {
			assert.deepStrictEqual(code.stood("s", standing, 4).life, { _tag: state, run: "run_s" })
		}
		const ended = code.finished("s", 5, "finished")
		assert.deepStrictEqual(ended.life, { _tag: "Ended", run: "run_s" })
		// no state is skipped into: a session that never started cannot be said to have ended
		code.host({ id: "t", title: "t", prompt: "Go" }, ada(6), "ht")
		refused("BadInput", () => code.finished("t", 7, "finished"))
		refused("BadInput", () => code.stood("t", "working", 7))
	})

	it("EndedIsFinal: an ended session stands no other way, keeps why it ended, and is not started again", () => {
		const { code } = board()
		running(code, "s")
		code.finished("s", 5, "stopped")
		refused("BadInput", () => code.stood("s", "working", 6))
		code.finished("s", 7, "finished")
		assert.strictEqual(code.get("s")?.endedWhy, "stopped")
		refused("IdTaken", () => code.retry("s", ada(8), "r"))
		refused("BadInput", () => code.say("s", { id: "say_1", text: "More" }, ada(8), "y"))
	})

	it("FactsNeverChange: who it is for, its run, why it ended and where it was asked stay as they were", () => {
		const { code, records } = board()
		running(code, "s")
		code.finished("s", 5, "finished")
		for (const [field, was, to] of [
			["checkfu", "run_s", "run_other"],
			["ended_why", "finished", "failed"],
			["asked_by", null, "agent_x"],
			["thread", null, "message_x"],
		] as const) {
			// a fact is no field anyone edits: not even the session's own person
			refused("BadInput", () =>
				records.edit("code_session", "s", field, was, to, ada(9), `e${field}`),
			)
		}
		assert.deepStrictEqual([code.get("s")?.owner, code.get("s")?.endedWhy], [ADA, "finished"])
		// nor does another take it over
		refused("NotYours", () => code.edit("s", "title", "s", "Mine", person(BOB, 9), "eb"))
	})

	it("ActiveHasADeadline: every run going on the host has one, by how it stands; an ended one has none", () => {
		const { code } = board()
		assert.isNull(code.nextDeadline())
		running(code, "w", 100)
		running(code, "q", 200)
		code.stood("q", "waiting", 200)
		assert.strictEqual(code.nextDeadline(), 100 + DEADLINES.working.after)
		assert.deepStrictEqual(
			code.overdue(200 + DEADLINES.waiting.after, 10).map((each) => each.id),
			["w", "q"],
		)
		code.finished("w", 300, "finished")
		code.finished("q", 300, "finished")
		assert.isNull(code.nextDeadline())
		assert.deepStrictEqual(code.overdue(Number.MAX_SAFE_INTEGER, 10), [])
	})

	it("EverySessionEnds: one past its deadline is due for the clock, whatever it stood at", () => {
		const { code } = board()
		for (const [id, standing] of [
			["a", "working"],
			["b", "waiting"],
			["c", "idle"],
		] as const) {
			running(code, id, 10)
			code.stood(id, standing, 10)
		}
		const latest = Math.max(...Object.values(DEADLINES).map((each) => each.after))
		assert.deepStrictEqual(
			code
				.overdue(10 + latest, 10)
				.map((each) => each.id)
				.sort(),
			["a", "b", "c"],
		)
	})

	it("ReviewedOnlyOnceEnded: looked over only once it ran and ended", () => {
		const { code } = board()
		running(code, "s")
		refused("BadInput", () => code.edit("s", "reviewed", false, true, ada(4), "r1"))
		code.finished("s", 5, "finished")
		assert.isTrue(code.edit("s", "reviewed", false, true, ada(6), "r2").reviewed)
	})

	it("NobodySteersAnothersSession: only its person says more to it", () => {
		const { code } = board()
		running(code, "s")
		refused("NotYours", () => code.say("s", { id: "say_b", text: "Stop" }, person(BOB, 4), "yb"))
		assert.isTrue(code.say("s", { id: "say_a", text: "Go on" }, ada(4), "ya").id === "s")
	})

	it("EndingFreesSlotAndSeat (the slot): an ended run gives its slot to the oldest waiting", () => {
		const { code } = board()
		for (let n = 0; n < HOSTED_SLOTS; n++) {
			running(code, `r${n}`, n + 1)
		}
		code.host({ id: "next", title: "next", prompt: "Go" }, ada(10), "hn")
		assert.deepStrictEqual(code.unstarted(5), [])
		code.finished("r1", 11, "timed_out")
		assert.strictEqual(code.slotsTaken(ADA), HOSTED_SLOTS - 1)
		assert.deepStrictEqual(
			code.unstarted(5).map((each) => each.id),
			["next"],
		)
	})

	// CODE-03: an idle hosted run is kept (its files too), asleep after an hour, until a message
	// wakes it, and ended after 14 days
	it("IdleSleeps: an idle run is kept for 14 days, and is not due before", () => {
		const { code } = board()
		const day = 24 * ASLEEP_AFTER
		assert.strictEqual(DEADLINES.idle.after, 14 * day)
		running(code, "i", 100)
		code.stood("i", "idle", 100)
		assert.strictEqual(code.nextDeadline(), 100 + 14 * day)
		assert.deepStrictEqual(code.overdue(100 + ASLEEP_AFTER + 1, 10), [])
		assert.deepStrictEqual(code.overdue(100 + 14 * day - 1, 10), [])
		assert.deepStrictEqual(
			code.overdue(100 + 14 * day, 10).map((each) => each.id),
			["i"],
		)
		// a message wakes it: working again, its deadline counts from then
		code.stood("i", "working", 100 + 3 * day)
		assert.strictEqual(code.nextDeadline(), 100 + 3 * day + DEADLINES.working.after)
	})

	it("AsleepTakesNoSlot: a run idle for an hour gives its slot to a new session; one just idle keeps it", () => {
		const { code } = board()
		for (let n = 0; n < HOSTED_SLOTS; n++) {
			running(code, `r${n}`, n + 1)
		}
		code.stood("r0", "idle", 10)
		code.host({ id: "next", title: "next", prompt: "Go" }, ada(20), "hn")
		assert.isFalse(isAsleep("idle", 10, 10 + ASLEEP_AFTER - 1))
		assert.isTrue(isAsleep("idle", 10, 10 + ASLEEP_AFTER))
		assert.isFalse(isAsleep("working", 10, 10 + 5 * ASLEEP_AFTER))
		// just idle: the slot is held
		assert.deepStrictEqual(code.unstarted(5, 10 + ASLEEP_AFTER - 1), [])
		assert.strictEqual(code.slotsTaken(ADA, 10 + ASLEEP_AFTER - 1), HOSTED_SLOTS)
		assert.isTrue(code.waitsForSlot("next", 10 + ASLEEP_AFTER - 1))
		// asleep: it is not
		assert.strictEqual(code.slotsTaken(ADA, 10 + ASLEEP_AFTER), HOSTED_SLOTS - 1)
		assert.isFalse(code.waitsForSlot("next", 10 + ASLEEP_AFTER))
		assert.deepStrictEqual(
			code.unstarted(5, 10 + ASLEEP_AFTER).map((each) => each.id),
			["next"],
		)
		// woken by a message, it takes its slot back: a wake is never queued
		code.stood("r0", "working", 10 + 2 * ASLEEP_AFTER)
		assert.strictEqual(code.slotsTaken(ADA, 10 + 2 * ASLEEP_AFTER), HOSTED_SLOTS)
	})
})
