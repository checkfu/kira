import { assert, describe, it } from "vitest"
import {
	isRepair,
	isUnseen,
	layerOf,
	LOG_FORMAT,
	parseLog,
	reopenedOf,
	report,
	topClass,
	weekOf,
	weeksOf,
} from "../../../tools/escaped.ts"
import type { Commit } from "../../../tools/escaped.ts"

// The weekly count of what escaped the checks: repairs on main, changes merged unseen, and error
// groups that opened again. The commits here are made up.

const DAY = 86_400
// a Monday, the first of its ISO week
const MONDAY = Date.UTC(2026, 11, 14) / 1000

const commit = (subject: string, body = "", at = MONDAY): Commit => ({
	sha: `${subject.length}${at}`,
	at,
	subject,
	body,
})

describe("what counts as escaped", () => {
	it("is a repair when a commit puts right what broke main, by its words", () => {
		assert.isTrue(isRepair(commit("Fix main's types: a missing import")))
		assert.isTrue(isRepair(commit("Revert the table view")))
		assert.isTrue(
			isRepair(commit("Show the cloud sheet", "It turned main red, so this is the fix.")),
		)
		assert.isTrue(isRepair(commit("Group test", "Fixing forward the provider.")))
		assert.isFalse(isRepair(commit("A project's page gives its secrets")))
		// a fix of a feature is not a repair of main
		assert.isFalse(isRepair(commit("Fixes a bug in the table's order")))
	})

	it("is unseen when a commit says it was not seen in a browser", () => {
		assert.isTrue(isUnseen(commit("Drag a card", "Not seen in a browser: the drag is by scene.")))
		assert.isTrue(isUnseen(commit("Drag a card", "It has not been seen in a browser.")))
		assert.isFalse(isUnseen(commit("Drag a card", "Seen in a browser at 390 and 1440.")))
	})

	it("is caught by the layer its words name: a type, a lint rule, the format check, else a test", () => {
		assert.strictEqual(layerOf(commit("Fix main's types")), "type")
		assert.strictEqual(layerOf(commit("Fix main", "error TS2345 in the server")), "type")
		assert.strictEqual(layerOf(commit("Fix main: lint finds")), "lint")
		assert.strictEqual(layerOf(commit("Fix main: oxfmt")), "format")
		assert.strictEqual(layerOf(commit("Revert a flaky scene")), "test")
	})

	it("counts error groups that opened again", () => {
		assert.strictEqual(reopenedOf([{ opened: 1 }, { opened: 2 }, { opened: 5 }]), 2)
		assert.strictEqual(reopenedOf([]), 0)
	})
})

describe("the weeks", () => {
	it("are ISO weeks of the commit's UTC day, the latest first", () => {
		assert.strictEqual(weekOf(MONDAY), "2026-W51")
		assert.strictEqual(weekOf(MONDAY - 1), "2026-W50")
		// a Sunday belongs to the week before the Monday
		assert.strictEqual(weekOf(MONDAY + 6 * DAY), "2026-W51")
		// the first days of a year may belong to the last week of the one before
		assert.strictEqual(weekOf(Date.UTC(2027, 0, 1) / 1000), "2026-W53")
		const weeks = weeksOf([
			commit("one", "", MONDAY - 7 * DAY),
			commit("Fix main's types", "", MONDAY),
			commit("two", "Not seen in a browser", MONDAY + DAY),
		])
		assert.deepStrictEqual(
			weeks.map((week) => [week.week, week.commits, week.repairs.length, week.unseen.length]),
			[
				["2026-W51", 2, 1, 1],
				["2026-W50", 1, 0, 0],
			],
		)
	})

	it("are read from the log as git prints it", () => {
		const log = [
			`aaa\u001F${MONDAY}\u001FFix main's types\u001Fbody one\u001E`,
			`\nbbb\u001F${MONDAY + 1}\u001FA change\u001FNot seen in a browser\u001E`,
		].join("")
		assert.deepStrictEqual(
			parseLog(log).map((each) => [each.sha, each.subject]),
			[
				["aaa", "Fix main's types"],
				["bbb", "A change"],
			],
		)
		assert.include(LOG_FORMAT, "%ct")
		assert.deepStrictEqual(parseLog(""), [])
	})
})

describe("the report", () => {
	const weeks = weeksOf([
		commit("Fix main's types", "", MONDAY),
		commit("Fix main: types again", "", MONDAY + 1),
		commit("Fix main: lint", "", MONDAY + 2),
		commit("A", "Not seen in a browser", MONDAY + 3),
	])

	it("names the class that escaped most by the layer that should catch it, as the title of an issue", () => {
		const top = topClass(weeks, null)
		assert.deepStrictEqual([top?.layer, top?.count], ["type", 2])
		assert.match(
			top?.title ?? "",
			/^type: 2 failures put right on main were of a kind a type should catch$/u,
		)
		// the error groups that opened again weigh on tests, and can make them the top class
		assert.strictEqual(topClass(weeks, 5)?.layer, "test")
		assert.isUndefined(topClass(weeksOf([commit("A change")]), null))
	})

	it("lists each week and ends with the issue to file", () => {
		const text = report(weeks, 0)
		assert.include(text, "| 2026-W51 | 4 | 3 | 1 |")
		assert.include(text, "Error groups that opened again: 0.")
		assert.include(text, "Issue to file: type: 2 failures")
		assert.include(report(weeks, null), "not counted")
		assert.include(report(weeksOf([commit("A change")]), null), "Nothing escaped")
	})
})
