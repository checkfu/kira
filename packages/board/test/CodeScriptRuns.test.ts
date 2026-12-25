import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RunState } from "../src/RunWords.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A project's run script, in a session on its owner's machine.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"a".repeat(32)}`
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)
const can = true
const GOING = { _tag: "Going", port: 20_000 } satisfies RunState
const OVER: RunState = { _tag: "Over", why: "exited", code: 1, output: "no such file /home/ada/x" }

/** Ada's session at work in t1 on her machine, filed under a project, with Ben in the workspace. */
const board = (script: string | null = "bun dev") => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(1))
	made.machines.connect({ id: MINI, name: "Studio" }, ada(2))
	made.machines.saidAcp(MINI, true)
	made.projects.create({ id: "p1", title: "Kiosk" }, ada(2), "k0")
	made.projects.edit("p1", "run_script", null, script, ada(2), "k01")
	made.code.start(
		{ id: "s1", title: "Fix login", machine: MINI, harness: "acp", project: "p1" },
		ada(3),
		"k1",
	)
	made.code.placed("s1", "t1", ada(4), "k2")
	made.code.told("s1", "working", ada(5), 5)
	return { made, runs: made.codeScriptRuns }
}
const refusedAs = (work: () => void) => {
	try {
		work()
		return "done"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("a project's run in a session", () => {
	it("is its machine's owner's alone to start and to stop", () => {
		const { runs } = board()
		const start = (actor = ada(6)) => refusedAs(() => runs.start("s1", "r1", actor, 6, can))
		assert.strictEqual(start(ben(6)), "NotYours")
		assert.strictEqual(start({ ...ada(6), kind: "agent", by: "agent_x", for: ADA }), "PeopleOnly")
		assert.isNull(runs.wanted("s1"))
		assert.strictEqual(start(), "done")
		assert.strictEqual(
			refusedAs(() => runs.stop("s1", "r1", ben(7), 7)),
			"NotYours",
		)
		assert.deepStrictEqual(runs.wanted("s1"), {
			id: "r1",
			script: "bun dev",
			alone: false,
			stopping: false,
			state: { _tag: "Sent" },
		})
	})

	it("is one at a time, and the next takes the place of one that is over", () => {
		const { runs } = board()
		runs.start("s1", "r1", ada(6), 6, can)
		// the same press sent twice is one run
		assert.strictEqual(
			refusedAs(() => runs.start("s1", "r1", ada(6), 6, can)),
			"done",
		)
		assert.strictEqual(
			refusedAs(() => runs.start("s1", "r2", ada(7), 7, can)),
			"Changed",
		)
		runs.told("s1", "r1", OVER)
		runs.start("s1", "r2", ada(8), 8, can)
		// a late word of the one before says nothing of this one, and stopping that one doesn't stop this
		runs.told("s1", "r1", GOING)
		runs.stop("s1", "r1", ada(9), 9)
		assert.deepStrictEqual(runs.shown("s1", ada(9), false).run, {
			id: "r2",
			stopping: false,
			shared: false,
			state: { _tag: "Sent" },
		})
	})

	it("is not started without a script, or on a machine that knows of no runs", () => {
		assert.strictEqual(
			refusedAs(() => board(null).runs.start("s1", "r1", ada(6), 6, can)),
			"NotAllowedHere",
		)
		const { runs } = board()
		assert.strictEqual(
			refusedAs(() => runs.start("s1", "r1", ada(6), 6, false)),
			"Unavailable",
		)
		assert.isNull(runs.wanted("s1"))
	})

	it("waits for its machine to stop it, and is gone once it has", () => {
		const { runs } = board()
		runs.start("s1", "r1", ada(6), 6, can)
		runs.told("s1", "r1", GOING)
		runs.stop("s1", "r1", ada(7), 7)
		assert.isTrue(runs.wanted("s1")?.stopping)
		runs.told("s1", "r1", { _tag: "Over", why: "stopped", code: null, output: "" })
		assert.isNull(runs.wanted("s1"))
	})

	it("shows what a run that ended wrote to its machine's owner alone, until they put it away", () => {
		const { runs } = board()
		runs.start("s1", "r1", ada(6), 6, can)
		runs.told("s1", "r1", OVER)
		assert.deepStrictEqual(runs.shown("s1", ada(7), false).run?.state, OVER)
		assert.deepStrictEqual(runs.shown("s1", ben(7), false), {
			script: "bun dev",
			run: { id: "r1", stopping: false, shared: false, state: { ...OVER, output: "" } },
			instead: null,
			yours: false,
			away: false,
		})
		runs.stop("s1", "r1", ada(8), 8)
		assert.isNull(runs.shown("s1", ada(8), false).run)
	})

	for (const [became, change] of [
		["made a viewer", (made) => made.setRole(ADA, "viewer", ben(10))],
		["removed", (made) => made.removePerson(ADA, ben(10), "gone")],
	] satisfies ReadonlyArray<readonly [string, (made: ReturnType<typeof makeBoard>) => unknown]>) {
		it(`is shared with members no more once whoever runs it is ${became}`, () => {
			const { made, runs } = board()
			made.setRole(BEN, "owner", ada(6))
			runs.start("s1", "r1", ada(7), 7, can)
			runs.told("s1", "r1", GOING)
			runs.share("s1", "r1", true, ada(8))
			const opened = () => runs.viewable("s1", "r1", { port: GOING.port, picked: false }, ben(11))
			assert.strictEqual(opened(), MINI)
			change(made)
			assert.strictEqual(refusedAs(opened), "NotYours")
			assert.deepStrictEqual(runs.sharing(), [{ id: "r1", machine: MINI, shared: 0 }])
		})
	}

	it("keeps an archived session with its machine until what it ran is stopped there", () => {
		const { made, runs } = board()
		runs.start("s1", "r1", ada(6), 6, can)
		runs.told("s1", "r1", GOING)
		made.code.told("s1", "ended", ada(7), 7)
		made.code.edit("s1", "archived", false, true, ada(8), "k3")
		const there = () => made.code.onMachine(MINI).map(({ id }) => id)
		assert.deepStrictEqual(there(), ["s1"])
		runs.told("s1", "r1", { _tag: "Over", why: "stopped", code: null, output: "" })
		assert.deepStrictEqual(there(), [])
	})

	it("says which session has it, where its project has one at a time on a machine", () => {
		const { made, runs } = board()
		made.code.start(
			{ id: "s2", title: "Sign-up", machine: MINI, harness: "acp", project: "p1" },
			ada(6),
			"k4",
		)
		made.code.placed("s2", "t9", ada(6), "k5")
		const instead = () => runs.shown("s2", ada(9), false).instead
		runs.start("s1", "r1", ada(6), 6, can)
		assert.isNull(instead())
		made.projects.edit("p1", "run_alone", null, "yes", ada(7), "k6")
		assert.deepStrictEqual(instead(), { id: "s1", title: "Fix login" })
		assert.isNull(runs.shown("s1", ada(9), false).instead)
		runs.told("s1", "r1", { _tag: "Over", why: "replaced", code: null, output: "" })
		assert.isNull(instead())
	})
})
