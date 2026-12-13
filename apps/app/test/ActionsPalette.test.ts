import { assert, describe, it } from "vitest"
import { labelsAfter, openPalette, paletteEntries } from "../src/ActionsPalette.ts"
import type { Label } from "../src/Kira.ts"

// What the actions palette offers for the issues it acts on: the list's picked rows, or the
// open issue from ⌘K.

const label = (id: string, name: string, archived = false): Label => ({
	id,
	name,
	color: "red",
	archived,
	createdAt: 0,
})

const LABELS = [label("l_bug", "Bug"), label("l_ui", "UI"), label("l_old", "Old", true)]

const picked = (...issues: ReadonlyArray<{ labels: ReadonlyArray<string>; archived?: boolean }>) =>
	issues.map((issue) => ({ assignee: null, archived: false, ...issue }))

const offered = (step: "commands" | "labels", issues: ReturnType<typeof picked>) =>
	paletteEntries(
		{ ...openPalette(issues.map((_, i) => `i${i}`)), step },
		issues,
		[],
		undefined,
		[],
		LABELS,
	).map((entry) => `${entry.label}${entry.checked === true ? " ✓" : ""}`)

describe("the actions palette", () => {
	it("offers copying only for one issue, and archives as many as are picked", () => {
		const one = offered("commands", picked({ labels: [] }))
		const two = offered("commands", picked({ labels: [] }, { labels: [] }))
		assert.includeMembers(one, ["Add label…", "Copy issue link", "Copy issue ID", "Archive issue"])
		assert.includeMembers(two, ["Add label…", "Archive 2 issues"])
		assert.notInclude(two, "Copy issue link")
	})

	it("restores what is all archived", () => {
		assert.include(offered("commands", picked({ labels: [], archived: true })), "Restore issue")
	})

	it("checks a label only every picked issue has; an archived one shows only where held", () => {
		assert.deepStrictEqual(
			offered("labels", picked({ labels: ["l_bug", "l_ui"] }, { labels: ["l_bug"] })),
			["Bug ✓", "UI"],
		)
		assert.deepStrictEqual(offered("labels", picked({ labels: ["l_old"] })), ["Bug", "UI", "Old ✓"])
	})

	it("puts a label on every issue, or takes it off every one when all have it", () => {
		const some = labelsAfter([{ labels: ["l_bug"] }, { labels: [] }], "l_bug")
		assert.deepStrictEqual([some(["l_bug"]), some([])], [["l_bug"], ["l_bug"]])
		const all = labelsAfter([{ labels: ["l_bug"] }, { labels: ["l_bug", "l_ui"] }], "l_bug")
		assert.deepStrictEqual([all(["l_bug"]), all(["l_bug", "l_ui"])], [[], ["l_ui"]])
	})
})
