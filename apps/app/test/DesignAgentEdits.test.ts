import { frameChanges } from "../src/design/FrameChanges.ts"
import { seeded } from "./designFile.ts"
import { assert, describe, it } from "vitest"
import { Ask, begun, ended } from "../src/design/AgentEdits.ts"

// What was last asked of the board from the list of bots' changes: every state, and each move.

describe("an ask from the bots' changes", () => {
	it("starts from nothing out, and from a refusal, clearing it", () => {
		assert.deepStrictEqual(begun(Ask.Idle()), Ask.Busy())
		assert.deepStrictEqual(begun(Ask.Failed({ error: "It was already undone." })), Ask.Busy())
	})

	it("is dropped while one is out", () => {
		assert.strictEqual(begun(Ask.Busy()), null)
	})

	it("ends with nothing out, or refused and why", () => {
		assert.deepStrictEqual(ended(null), Ask.Idle())
		assert.deepStrictEqual(
			ended("It was already undone."),
			Ask.Failed({ error: "It was already undone." }),
		)
	})
})

it("compares expanded frames with aliases, additions and removals", () => {
	const { board } = seeded()
	const first = board.designs.canvas("f")
	const card = first.layers.get("card")
	if (!card) {
		throw new Error("Missing card")
	}
	const home = { ...card, component: true, styles: new Map([["color", "var(--accent)"]]) }
	const checkout = { ...card, id: "checkout", master: home.id, styles: new Map<string, string>() }
	const settings = { ...card, id: "settings" }
	const canvas = (brand: string, extra: string, label = "Title") => ({
		...first,
		tokens: new Map([
			["brand", { name: "brand", value: brand, deleted: false }],
			["accent", { name: "accent", value: "var(--brand)", deleted: false }],
		]),
		layers: new Map(
			[
				home,
				checkout,
				settings,
				{ ...settings, id: extra },
				...[...first.layers.values()].flatMap((layer) =>
					layer.parent === home.id ? [{ ...layer, content: label }] : [],
				),
			].map((each) => [each.id, each] as const),
		),
	})
	const before = canvas("red", "old")
	const changed = frameChanges(before, canvas("blue", "new"))
	assert.deepStrictEqual(changed.tokens, ["brand"])
	assert.deepStrictEqual(
		changed.frames.map((each) => [each.id, each.change]),
		[
			["card", "Changed"],
			["checkout", "Changed"],
			["old", "Removed"],
			["new", "Added"],
		],
	)
	assert.deepStrictEqual(
		frameChanges(before, canvas("red", "old", "Edited")).frames.map((each) => each.id),
		["card", "checkout"],
	)
	assert.isEmpty(frameChanges(before, before).frames)
})

it("compares a renamed frame under the name it had on each side", () => {
	const { board } = seeded()
	const before = board.designs.canvas("f")
	const card = before.layers.get("card")
	if (!card) {
		throw new Error("Missing card")
	}
	const layers = new Map(before.layers).set(card.id, { ...card, name: "Draft 300" })
	assert.deepStrictEqual(frameChanges(before, { ...before, layers }).frames, [
		{ id: "card", renamedFrom: "Card", name: "Draft 300", change: "Changed" },
	])
})
