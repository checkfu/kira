import { assert, describe, it } from "vitest"
import { namedApart } from "../src/MachineNames.ts"

describe("machines to pick from", () => {
	it("say when each was connected where two have one name, and only there", () => {
		const day = (date: number) => new Date(2026, 11, date, 9).getTime()
		const names = namedApart([
			{ id: "a", name: "Desk", connectedAt: day(3) },
			{ id: "b", name: "Attic", connectedAt: day(4) },
			{ id: "c", name: "Desk", connectedAt: day(26) },
		]).map(({ label }) => label)
		assert.match(names[0] ?? "", /^Desk \(connected .*3.*\)$/u)
		assert.strictEqual(names[1], "Attic")
		assert.match(names[2] ?? "", /^Desk \(connected .*26.*\)$/u)
	})

	it("distinguishes machines connected in the same minute even when the list changes order", () => {
		const connectedAt = new Date(2026, 11, 3, 9).getTime()
		const machines = [
			{ id: "machine_aaaaaaaaaaaaaaaaaaaaaaaaaaaabbbb", name: "Desk", connectedAt },
			{
				id: "machine_ccccccccccccccccccccccccccccbbbb",
				name: "Desk",
				connectedAt: connectedAt + 500,
			},
		]
		const names = namedApart(machines)
		assert.notStrictEqual(names[0]?.label, names[1]?.label)
		assert.deepStrictEqual(namedApart(machines.toReversed()), names.toReversed())
	})
})
