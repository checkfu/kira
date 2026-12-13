import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { CodeLife, isLive, isOver, runIn, standingIn, stateIn } from "../src/CodeSessions.ts"

// A session's life is one variant per state. What travels between a page and a server is the
// older shape, so the two read each other whatever their ages: each state is shown to go out as
// that shape and come back as itself.

const decode = Schema.decodeUnknownSync(CodeLife)
const encode = Schema.encodeSync(CodeLife)

/** Every state, with what it is on the wire. */
const STATES: ReadonlyArray<readonly [CodeLife, unknown]> = [
	[{ _tag: "Starting" }, { _tag: "Starting" }],
	[
		{ _tag: "NotStarted", why: "refused" },
		{ _tag: "NotStarted", why: "refused" },
	],
	[
		{ _tag: "Started", run: "run_1" },
		{ _tag: "Hosted", run: "run_1", ended: false, standing: null },
	],
	[
		{ _tag: "Working", run: "run_1" },
		{ _tag: "Hosted", run: "run_1", ended: false, standing: "working" },
	],
	[
		{ _tag: "Waiting", run: "run_1" },
		{ _tag: "Hosted", run: "run_1", ended: false, standing: "waiting" },
	],
	[
		{ _tag: "Idle", run: "run_1" },
		{ _tag: "Hosted", run: "run_1", ended: false, standing: "idle" },
	],
	[
		{ _tag: "Ended", run: "run_1" },
		{ _tag: "Hosted", run: "run_1", ended: true, standing: null },
	],
	[
		{ _tag: "Retired", terminal: "t1" },
		{ _tag: "Ended", terminal: "t1" },
	],
]

describe("a session's life", () => {
	it("goes out as the shape answers have always had, and comes back as itself", () => {
		for (const [life, wire] of STATES) {
			assert.deepStrictEqual(encode(life), wire)
			assert.deepStrictEqual(decode(wire), life)
		}
	})

	it("reads what an older server sends: an ended run that still names a standing, and a machine's terminal", () => {
		assert.deepStrictEqual(
			decode({ _tag: "Hosted", run: "run_1", ended: true, standing: "working" }),
			{ _tag: "Ended", run: "run_1" },
		)
		assert.deepStrictEqual(decode({ _tag: "Running", terminal: "t1", standing: "working" }), {
			_tag: "Retired",
			terminal: "t1",
		})
		assert.deepStrictEqual(decode({ _tag: "Running", terminal: "t1", standing: null }), {
			_tag: "Retired",
			terminal: "t1",
		})
	})

	it("says a machine's session that never had a terminal as one that didn't start: the wire has no other word", () => {
		assert.deepStrictEqual(encode({ _tag: "Retired", terminal: null }), {
			_tag: "NotStarted",
			why: "other",
		})
	})

	it("refuses a shape that is neither", () => {
		assert.throws(() => decode({ _tag: "Working", run: "run_1" }))
		assert.throws(() => decode({ _tag: "Hosted", run: "run_1" }))
	})

	it("answers each question of a state in one place", () => {
		const facts = STATES.map(([life]) => [
			life._tag,
			runIn(life),
			standingIn(life),
			isLive(life),
			isOver(life),
			stateIn(life),
		])
		assert.deepStrictEqual(facts, [
			["Starting", null, null, false, false, null],
			["NotStarted", null, null, false, false, "ended"],
			["Started", "run_1", null, true, false, null],
			["Working", "run_1", "working", true, false, "working"],
			["Waiting", "run_1", "waiting", true, false, "waiting"],
			["Idle", "run_1", "idle", true, false, "idle"],
			["Ended", "run_1", null, false, true, "ended"],
			["Retired", null, null, false, true, "ended"],
		])
	})
})
