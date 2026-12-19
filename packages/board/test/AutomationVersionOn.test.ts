import { assert, describe, it } from "vitest"
import { versionOn } from "../src/AutomationRecord.ts"
import type { Standing } from "../src/AutomationRecord.ts"

// KIR-1091: which version is on is read from an automation's standing, one case each.
describe("the version on, by standing", () => {
	it("is the running one, or the removed trigger's, and none while off or archived", () => {
		const cases: ReadonlyArray<readonly [Standing, number | null]> = [
			[{ _tag: "Archived" }, null],
			[{ _tag: "Off" }, null],
			[{ _tag: "On", version: 2 }, 2],
			[{ _tag: "Failing", version: 2, inRow: 3 }, 2],
			[{ _tag: "TriggerRemoved" }, 4],
		]
		assert.deepStrictEqual(
			cases.map(([standing]) => versionOn(standing, 4)),
			cases.map(([, on]) => on),
		)
	})
})
