import { assert, describe, it } from "vitest"
import type { Cause, Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import type { RunFilter } from "../src/RunList.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The workspace's runs, narrowed and read a page at a time, and those that wait for the reader.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)

const morning: Definition = {
	trigger: { kind: "manual" },
	start: "post",
	steps: { post: { kind: "web", method: "POST", url: "https://example.com", next: null } },
	bot: BOT,
	budget: 100,
}

/** Two automations on, with no run yet. */
const two = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(1))
	made.bots.connect(BOT, "Claude", ada(2))
	for (const [id, title] of [
		["a1", "Triage"],
		["a2", "Digest"],
	] as const) {
		made.automations.create({ id, title }, ada(3), id)
		const saved = made.automations.saveDraft(id, 0, morning, ada(4), `d-${id}`)
		assert.deepStrictEqual(saved.problems, [])
		made.automations.turnOn(id, 1, saved.digest, {}, ada(5), `on-${id}`)
	}
	const admit = (automation: string, key: string, cause: Cause, at: number) =>
		made.automations.admit(automation, { key, cause, outside: false }, at)
	const list = (filter: RunFilter, take = 50, after?: string) =>
		made.automations.runsListed(filter, { take, after }, ada(100))
	const ids = (filter: RunFilter) => list(filter).entries.map((run) => run.id)
	return { ...made, admit, list, ids }
}

/** One run of each standing: going ones first as made, ended ones as they ended. */
const every = () => {
	const made = two()
	const hand: Cause = { kind: "manual" }
	made.admit("a1", "1", hand, 10)
	made.automations.ended("a1.1", "done", 0, 20)
	made.admit("a1", "2", { kind: "schedule", slot: 11 }, 11)
	made.automations.ended("a1.2", "failed", 0, 40)
	made.admit("a1", "3", { kind: "webhook" }, 12)
	made.automations.ended("a1.3", "over_budget", 0, 30)
	made.admit("a1", "4", hand, 13)
	made.automations.started("a1.4", "run_4", 14)
	made.automations.mirrored("a1.4", { waitingOn: "post__ask", spent: 3 }, 15)
	made.admit("a1", "5", hand, 16)
	made.admit("a2", "1", { kind: "run", run: "a1.1" }, 12)
	made.automations.started("a2.1", "run_5", 14)
	return made
}

describe("the runs list", () => {
	it("has those going first, the oldest first, then the ended ones, the newest first", () => {
		assert.deepStrictEqual(
			every()
				.list({})
				.entries.map((run) => [run.id, run.state, run.waitingOn, run.title]),
			[
				["a2.1", "running", null, "Digest"],
				["a1.4", "waiting", "post__ask", "Triage"],
				["a1.5", "queued", null, "Triage"],
				["a1.2", "ended", null, "Triage"],
				["a1.3", "ended", null, "Triage"],
				["a1.1", "ended", null, "Triage"],
			],
		)
	})

	it("keeps only what every part of a filter keeps", () => {
		const made = every()
		assert.deepStrictEqual(made.ids({ automation: "a2" }), ["a2.1"])
		assert.deepStrictEqual(made.ids({ standings: ["queued"] }), ["a1.5"])
		assert.deepStrictEqual(made.ids({ standings: ["running"] }), ["a2.1"])
		assert.deepStrictEqual(made.ids({ standings: ["waiting"] }), ["a1.4"])
		assert.deepStrictEqual(made.ids({ standings: ["done"] }), ["a1.1"])
		assert.deepStrictEqual(made.ids({ standings: ["failed", "over_budget"] }), ["a1.2", "a1.3"])
		assert.deepStrictEqual(made.ids({ standings: ["stopped"] }), [])
		assert.deepStrictEqual(made.ids({ standings: [] }).length, 6)
		assert.deepStrictEqual(made.ids({ cause: "schedule" }), ["a1.2"])
		assert.deepStrictEqual(made.ids({ cause: "run" }), ["a2.1"])
		// from a moment, and before one: the day after the last is left out
		assert.deepStrictEqual(made.ids({ from: 11, before: 13 }), ["a2.1", "a1.2", "a1.3"])
		assert.deepStrictEqual(made.ids({ cause: "manual", standings: ["done", "queued"] }), [
			"a1.5",
			"a1.1",
		])
	})

	it("keeps tests and tries alone, or leaves them out", () => {
		const made = two()
		made.automations.runNow("a1", ada(10), "real")
		made.automations.runNow("a1", ada(11), "try", { dry: true })
		assert.deepStrictEqual(made.ids({ tests: "only" }), ["a1.2"])
		assert.deepStrictEqual(made.ids({ tests: "hide" }), ["a1.1"])
	})

	it("reads every run once, whatever the page's size, one that ends between pages too", () => {
		const made = every()
		for (const take of [1, 2, 3, 6]) {
			const seen: Array<string> = []
			let after: string | null | undefined
			do {
				const page = made.list({}, take, after ?? undefined)
				assert.isAtMost(page.entries.length, take)
				seen.push(...page.entries.map((run) => run.id))
				after = page.cursor
			} while (after !== null)
			assert.deepStrictEqual(seen, ["a2.1", "a1.4", "a1.5", "a1.2", "a1.3", "a1.1"])
		}
		const first = made.list({}, 2)
		made.automations.ended("a2.1", "done", 0, 50)
		assert.deepStrictEqual(
			made.list({}, 9, first.cursor ?? undefined).entries.map((run) => run.id),
			["a1.5", "a2.1", "a1.2", "a1.3", "a1.1"],
		)
		// a cursor nobody gave starts the list over
		assert.strictEqual(made.list({}, 1, "nonsense").entries[0]?.id, "a1.4")
	})

	it("says which wait for the reader's own yes, and counts them, until it is given", () => {
		const made = every()
		const count = (who = ada) => made.automations.runsWaiting(who(60))
		// waiting on a person at the host is not yet a question here
		assert.strictEqual(count(), 0)
		made.automations.yesFor("a1.4", { node: "post__ask", visit: 1, message: "POST /x" }, 50)
		assert.strictEqual(count(), 1)
		assert.deepStrictEqual(made.ids({ waitingOnMe: true }), ["a1.4"])
		// it is asked of the run's person alone
		assert.strictEqual(count(ben), 0)
		assert.deepStrictEqual(
			made.automations.runsListed({ waitingOnMe: true }, { take: 9 }, ben(60)).entries,
			[],
		)
		made.automations.ended("a1.4", "stopped", 0, 61)
		assert.strictEqual(count(), 0)
	})

	// SEEN live on 2026-12-15: a run whose question stood in a branch said Waiting, and was in nobody's list
	it("counts a question that stands in one of its at-once branches", () => {
		const made = every()
		const ask = { node: "post__ask", visit: 1, message: "POST /x", branch: "wfbranch_1" }
		made.automations.yesFor("a1.4", ask, 50)
		assert.deepStrictEqual(made.ids({ waitingOnMe: true }), ["a1.4"])
		assert.strictEqual(made.automations.runsWaiting(ada(60)), 1)
		assert.strictEqual(made.automations.runsWaiting(ben(60)), 0)
	})
})
