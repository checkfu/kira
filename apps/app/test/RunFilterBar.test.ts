import { assert, describe, it } from "vitest"
import {
	RunFilterMenu,
	runFilterOf,
	runPicked,
	runsChosenOf,
	runSearchOf,
	RUNS_VIEWS,
	runsViewOf,
	withoutField,
} from "../src/RunFilterBar.ts"
import type { RunSearch } from "../src/routes.ts"

// What the runs list is narrowed by lives in its address: read back as it was written, with what it
// cannot read left out.

const NOW = new Date(2026, 11, 14, 15, 30)
const at = (month: number, day: number) => new Date(2026, month - 1, day).getTime()
const asked = (search: RunSearch) => runFilterOf(runsChosenOf(search), NOW)

describe("the runs filter's address", () => {
	it("reads back as it was written, and leaves out what it cannot read", () => {
		const searches: ReadonlyArray<RunSearch> = [
			{},
			{ automation: "a1", state: "waiting,failed", cause: "webhook", started: "7d", tests: "hide" },
			{ started: "2026-12-01..2026-12-07" },
			{ started: "..2026-12-07" },
			{ started: "2026-12-01.." },
			{ started: ".." },
			{ waiting: "me" },
		]
		for (const search of searches) {
			assert.deepStrictEqual(runSearchOf(runsChosenOf(search)), search)
		}
		assert.deepStrictEqual(
			runSearchOf(
				runsChosenOf({
					state: "asleep,done",
					cause: "magic",
					started: "someday",
					tests: "maybe",
					waiting: "ben",
				}),
			),
			{ state: "done" },
		)
	})

	it("is the sidebar's Failed or Waiting on you only when it is narrowed by that alone", () => {
		assert.strictEqual(runsViewOf({}), "all")
		assert.strictEqual(runsViewOf(RUNS_VIEWS.failed), "failed")
		assert.strictEqual(runsViewOf(RUNS_VIEWS.waiting), "waiting")
		assert.strictEqual(runsViewOf({ ...RUNS_VIEWS.failed, tests: "hide" }), "all")
	})
})

describe("what the board is asked", () => {
	it("counts whole days in the reader's time zone, both ends in", () => {
		assert.deepStrictEqual(asked({}), {})
		assert.deepStrictEqual(asked({ started: "today" }), { from: at(12, 14) })
		assert.deepStrictEqual(asked({ started: "7d" }), { from: at(12, 8) })
		assert.deepStrictEqual(asked({ started: "2026-11-30..2026-12-01" }), {
			from: at(11, 30),
			before: at(12, 2),
		})
		assert.deepStrictEqual(asked({ started: ".." }), {})
	})
	it("asks for the rest as it is chosen", () => {
		assert.deepStrictEqual(asked({ state: "failed", cause: "run", tests: "only", waiting: "me" }), {
			standings: ["failed"],
			cause: "run",
			tests: "only",
			waitingOnMe: true,
		})
	})
})

describe("the filter's menu", () => {
	const values = (field: "state" | "cause" | "started") =>
		RunFilterMenu.Values({ field, query: "x" })

	it("opens a field, then takes its value and closes; the state takes several", () => {
		const none = runsChosenOf({})
		assert.deepStrictEqual(
			runPicked(RunFilterMenu.Fields({ query: "" }), none, "cause").menu,
			RunFilterMenu.Values({ field: "cause", query: "" }),
		)
		const caused = runPicked(values("cause"), none, "webhook")
		assert.deepStrictEqual(caused.menu, RunFilterMenu.Closed())
		assert.deepStrictEqual(runSearchOf(caused.chosen), { cause: "webhook" })
		// the one chosen, picked again, comes off
		assert.deepStrictEqual(
			runSearchOf(runPicked(values("cause"), caused.chosen, "webhook").chosen),
			{},
		)

		const failed = runPicked(values("state"), none, "failed")
		assert.strictEqual(failed.menu._tag, "Values")
		const both = runPicked(values("state"), failed.chosen, "done")
		assert.deepStrictEqual(runSearchOf(both.chosen), { state: "done,failed" })
		assert.deepStrictEqual(runSearchOf(runPicked(values("state"), both.chosen, "failed").chosen), {
			state: "done",
		})
	})

	it("starts two days with neither picked, and takes one field off alone", () => {
		const between = runPicked(values("started"), runsChosenOf({ tests: "hide" }), "between").chosen
		assert.deepStrictEqual(runSearchOf(between), { started: "..", tests: "hide" })
		assert.deepStrictEqual(runSearchOf(withoutField(between, "started")), { tests: "hide" })
	})
})
