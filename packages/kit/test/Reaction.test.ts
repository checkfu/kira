import { expect, it } from "@effect/vitest"
import * as Schema from "effect/Schema"
import { reactionCommandId, Shard, SHARDS, shardOf } from "../src/Reaction.ts"
import { importedBy, onTheClock, personOnScreen } from "../src/Stamp.ts"

it("an id falls in the same one of 16 shards every time", () => {
	const ids = Array.from({ length: 400 }, (_, i) => `task_${i}`)
	const shards = new Set(ids.map(shardOf))
	expect(shards.size).toBe(SHARDS)
	for (const id of ids) {
		expect(Schema.is(Shard)(shardOf(id))).toBe(true)
		expect(shardOf(id)).toBe(shardOf(id))
	}
})

it("a reaction's command id is what it is for and the event that caused it", () => {
	const trigger = {
		event: { stamp: personOnScreen("ada@example.com") },
		envelope: { stream: "Task/task_1", seq: 2 },
	}
	expect(reactionCommandId(trigger, "assign:ada@example.com")).toBe(
		"assign:ada@example.com:Task/task_1:2",
	)
})

it("the import and the clock have their own doors", () => {
	expect(importedBy("ada@example.com")).toMatchObject({
		by: "ada@example.com",
		kind: "person",
		for: "ada@example.com",
		door: "import",
	})
	expect(onTheClock).toMatchObject({ by: "system", kind: "system", for: null, door: "system" })
})
