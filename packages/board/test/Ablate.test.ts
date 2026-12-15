import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"
import {
	errorsIn,
	projectOf,
	promptOf,
	readTasks,
	sizeOf,
	table,
	verdict,
	withChecks,
} from "../../../tools/ablate/ablate.ts"
import type { Result } from "../../../tools/ablate/ablate.ts"

// The harness that asks whether a prose rule changes what an agent produces: the tasks it holds,
// what the agent is told, how a run is measured, and the call made on a rule from many runs.

const TASKS = new URL("../../../tools/ablate/tasks.json", import.meta.url)

const run = (more: Partial<Result>): Result => ({
	task: "a",
	rule: "principles",
	arm: "with",
	files: [],
	format: true,
	lint: true,
	types: true,
	checks: true,
	diff: 10,
	testLines: 5,
	testsPassed: true,
	testsRun: 3,
	testsFailed: 0,
	...more,
})

describe("the tasks", () => {
	it("are merged pull requests, each with its parent, its issue and its own tests", () => {
		const tasks = readTasks(readFileSync(TASKS, "utf8"))
		assert.isAtLeast(tasks.length, 2)
		for (const task of tasks) {
			assert.match(task.parent, /^[0-9a-f]{40}$/u, task.id)
			assert.match(task.merged, /^[0-9a-f]{40}$/u, task.id)
			assert.notStrictEqual(task.parent, task.merged)
			assert.isAbove(task.issue.length, 100, task.id)
			assert.isAbove(task.tests.length, 0, task.id)
			// the tests are not shown to the agent: the issue names where and what, not them
			for (const test of task.tests) {
				assert.notInclude(task.issue, test)
			}
		}
		assert.strictEqual(new Set(tasks.map((task) => task.id)).size, tasks.length)
	})

	it("are refused when one lacks a field", () => {
		assert.throws(() => readTasks('[{"id":"x"}]'), /lacks a field/u)
		assert.throws(() => readTasks("{}"), /list of tasks/u)
	})
})

describe("what the agent is told", () => {
	const [task] = readTasks(readFileSync(TASKS, "utf8"))
	it("is the issue and how to work, and the rule only for the run that has it", () => {
		assert.isDefined(task)
		if (task === undefined) {
			return
		}
		const without = promptOf(task, null)
		const withRule = promptOf(task, "## A rule\n\nDo it so.\n")
		assert.include(without, task.issue)
		assert.include(without, "do not commit")
		assert.notInclude(without, "A rule")
		assert.include(withRule, "## A rule")
		// nothing else differs: the two runs are asked the same
		assert.strictEqual(withRule.replace("\n## A rule\n\nDo it so.\n", ""), without)
	})
})

describe("what is measured", () => {
	it("counts a change's lines apart from its tests", () => {
		const numstat =
			"10\t2\tapps/app/src/A.ts\n5\t0\tapps/app/test/A.test.ts\n3\t1\tpackages/board/src/B.ts\n-\t-\tlogo.png"
		assert.deepStrictEqual(sizeOf(numstat), { diff: 16, testLines: 5 })
	})

	it("takes from a tool's output only the errors in the files the agent changed", () => {
		const output = [
			"apps/app/src/A.ts(3,4): error TS2345: wrong",
			"apps/app/src/Other.ts(1,1): error TS2322: not the agent's",
			"apps/app/src/A.ts:9:1: warning: a lint finding",
			"apps/app/src/A.ts is fine in this line",
		].join("\n")
		assert.deepStrictEqual(errorsIn(output, ["apps/app/src/A.ts"]), [
			"apps/app/src/A.ts(3,4): error TS2345: wrong",
			"apps/app/src/A.ts:9:1: warning: a lint finding",
		])
	})

	it("checks a file with its package's project", () => {
		assert.strictEqual(projectOf("apps/app/src/A.ts"), "apps/app")
		assert.strictEqual(projectOf("packages/board/test/B.test.ts"), "packages/board")
		assert.strictEqual(projectOf("tools/escaped.ts"), ".")
	})
})

describe("the call on a rule", () => {
	it("is undecided below two tasks, because one task shows nothing", () => {
		const one = [run({ task: "a" }), run({ task: "a", arm: "without" })]
		assert.strictEqual(verdict(one, "principles").call, "undecided")
	})

	it("keeps a rule whose runs did better and were not much larger", () => {
		const results = [
			run({ task: "a", checks: true }),
			run({ task: "a", arm: "without", checks: false }),
			run({ task: "b", checks: true }),
			run({ task: "b", arm: "without", checks: true }),
		]
		assert.strictEqual(verdict(results, "principles").call, "keep")
	})

	it("deletes a rule whose runs did no better, or did better only by being over a third larger", () => {
		const same = [
			run({ task: "a" }),
			run({ task: "a", arm: "without" }),
			run({ task: "b" }),
			run({ task: "b", arm: "without" }),
		]
		assert.strictEqual(verdict(same, "principles").call, "delete")
		const bigger = [
			run({ task: "a", diff: 100 }),
			run({ task: "a", arm: "without", checks: false, diff: 10 }),
			run({ task: "b", diff: 100 }),
			run({ task: "b", arm: "without", checks: false, diff: 10 }),
		]
		assert.strictEqual(verdict(bigger, "principles").call, "delete")
	})

	it("counts a check not known as neither passed nor failed, and fills it in from what CI said", () => {
		const unknown = withChecks(run({ lint: null, types: null, checks: null }))
		assert.strictEqual(unknown.checks, null)
		assert.strictEqual(withChecks({ ...unknown, types: false }).checks, false)
		assert.strictEqual(withChecks({ ...unknown, lint: true, types: true }).checks, true)
		// two tasks, the checks known only for the runs without the rule: the rate is read from those
		const results = [
			run({ task: "a", lint: null, types: null, checks: null, testsPassed: true }),
			run({ task: "a", arm: "without", testsPassed: false }),
			run({ task: "b", lint: null, types: null, checks: null, testsPassed: true }),
			run({ task: "b", arm: "without", testsPassed: false }),
		]
		assert.strictEqual(verdict(results, "principles").call, "keep")
		assert.include(table(results), "| a | principles | with | ? | yes | ? | ? |")
	})

	it("is printed with every run, and the call under it", () => {
		const text = table([
			run({ task: "a" }),
			run({ task: "a", arm: "without", testsPassed: false, testsFailed: 2 }),
		])
		assert.include(text, "| a | principles | with | yes |")
		assert.include(text, "fail (2/3)")
		assert.include(text, "Rule `principles`: **undecided**")
	})
})
