import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { listFields, projectField } from "../src/fields.ts"
import { choicesOf } from "../src/ui/uicontext/components/domain/RecordQuery.ts"
import { BEA } from "./world.ts"

// SEEN 2026-12-19 (KIR-1308): the list's Project picker offered archived projects, and picking one was
// refused. The list still names an archived project as an issue's value; no picker offers it.

describe("a list's Project picker", () => {
	it("offers the live projects only, and the filter still knows the archived one", () => {
		const board = makeBoard(memory())
		const bea = person(BEA, 1)
		board.projects.create({ id: "p1", title: "Launch" }, bea, "k1")
		board.projects.create({ id: "p2", title: "Old plans" }, bea, "k2")
		board.projects.edit("p2", "archived", false, true, bea, "k3")
		const { entries: projects } = board.projects.list({ archived: true }, { take: 50 })
		const field = listFields([], projects).find((each) => each.key === "project")
		assert.deepStrictEqual(field === undefined ? [] : choicesOf(field).map((each) => each.label), [
			"Launch",
		])
		assert.deepStrictEqual(field?.options?.map((each) => each.label).toSorted(), [
			"Launch",
			"Old plans",
		])
		assert.deepStrictEqual(
			choicesOf(projectField(projects))
				.map((each) => each.label)
				.toSorted(),
			["Launch", "Old plans"],
		)
	})
})
