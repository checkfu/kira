import { assert, describe, it } from "vitest"
import { namedApart } from "../src/MachineNames.ts"

describe("machines to pick from", () => {
	it("say when each was connected where two have one name, and only there", () => {
		const day = (date: number) => new Date(2026, 11, date, 9).getTime()
		const names = namedApart([
			{ name: "Desk", connectedAt: day(3) },
			{ name: "Attic", connectedAt: day(4) },
			{ name: "Desk", connectedAt: day(26) },
		]).map(({ name }) => name)
		assert.match(names[0] ?? "", /^Desk \(connected .*3.*\)$/u)
		assert.strictEqual(names[1], "Attic")
		assert.match(names[2] ?? "", /^Desk \(connected .*26.*\)$/u)
	})
})
