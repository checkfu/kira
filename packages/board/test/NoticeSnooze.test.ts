import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// KIR-666: a notice snoozed leaves the counts until its time, or until something new happens on
// its record. Waking is read at the time of asking, not done by anything running.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at = 1000) => person(ADA, at)
const ben = (at = 1000) => person(BEN, at)

const setUp = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BEN, person(ADA, 1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.issues.file({ id: "i1", title: "Crash", status: "todo" }, ada(10), "f1")
	return made
}
let keys = 0
const mention = (made: ReturnType<typeof setUp>, at: number) =>
	made.messages.post(
		{ id: `m${++keys}`, homeType: "issue", home: "i1", body: `@${BEN} look` },
		ada(at),
		`k${keys}`,
	)
const entryOf = (made: ReturnType<typeof setUp>, now: number) =>
	made.notices.inbox(BEN, BEN, now).entries[0]

describe("a snoozed notice", () => {
	it("leaves the unread counts until its time, then counts again", () => {
		const made = setUp()
		mention(made, 100)
		const id = entryOf(made, 200)?.id ?? 0
		assert.strictEqual(made.notices.inbox(BEN, BEN, 200).unread.all, 1)
		made.notices.mark(id, "unread", ben(210), 5000)
		const asleep = made.notices.inbox(BEN, BEN, 300)
		assert.deepStrictEqual(
			[asleep.unread.all, asleep.unread.mention, asleep.entries[0]?.snoozedUntil],
			[0, 0, 5000],
		)
		// the time passes: nothing ran, it is asked again
		assert.strictEqual(made.notices.inbox(BEN, BEN, 5000).unread.all, 1)
	})

	it("is woken by something new on its record", () => {
		const made = setUp()
		mention(made, 100)
		const id = entryOf(made, 200)?.id ?? 0
		made.notices.mark(id, "unread", ben(210), 5000)
		mention(made, 300)
		const woken = made.notices.inbox(BEN, BEN, 400)
		assert.deepStrictEqual([woken.unread.all, woken.entries[0]?.snoozedUntil], [1, null])
	})

	it("can be woken by hand, and a mark with no time leaves a snooze as it is", () => {
		const made = setUp()
		mention(made, 100)
		const id = entryOf(made, 200)?.id ?? 0
		made.notices.mark(id, "unread", ben(210), 5000)
		// a page from before sends no time with its mark
		made.notices.mark(id, "unread", ben(220))
		assert.strictEqual(entryOf(made, 300)?.snoozedUntil, 5000)
		made.notices.mark(id, "unread", ben(230), null)
		assert.deepStrictEqual(
			[entryOf(made, 300)?.snoozedUntil, made.notices.inbox(BEN, BEN, 300).unread.all],
			[null, 1],
		)
	})

	// SEEN by a tester: a row marked read, then snoozed, showed unread in the Snoozed tab
	it("keeps its read state through the sleep, and wakes unread", () => {
		const made = setUp()
		mention(made, 100)
		const id = entryOf(made, 200)?.id ?? 0
		made.notices.mark(id, "read", ben(210))
		made.notices.mark(id, "read", ben(220), 5000)
		const asleep = entryOf(made, 300)
		assert.deepStrictEqual([asleep?.state, asleep?.snoozedUntil], ["read", 5000])
		assert.strictEqual(made.notices.inbox(BEN, BEN, 300).unread.all, 0)
		// its time passes: it is back, and it is new
		const woken = made.notices.inbox(BEN, BEN, 5000)
		assert.deepStrictEqual([woken.entries[0]?.state, woken.unread.all], ["unread", 1])
		// read again, it is read and no longer asleep
		made.notices.mark(id, "read", ben(5100))
		const read = entryOf(made, 5200)
		assert.deepStrictEqual(
			[read?.state, read?.snoozedUntil, made.notices.inbox(BEN, BEN, 5200).unread.all],
			["read", null, 0],
		)
		// one read while it still sleeps goes on sleeping
		made.notices.mark(id, "read", ben(5300), 9000)
		made.notices.mark(id, "read", ben(5400))
		assert.strictEqual(entryOf(made, 5500)?.snoozedUntil, 9000)
	})

	it("is somebody's own: another cannot snooze it", () => {
		const made = setUp()
		mention(made, 100)
		const id = entryOf(made, 200)?.id ?? 0
		assert.throws(() => made.notices.mark(id, "unread", ada(210), 5000))
	})
})
