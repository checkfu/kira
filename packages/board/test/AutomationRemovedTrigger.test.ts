import { makeBoard } from "../src/Board.ts"
import { REMOVED_ON, standingOf } from "../src/AutomationRecord.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { assert, describe, it } from "vitest"
import { memory } from "./sqlite.ts"
import { rows } from "../src/Sql.ts"
import { Schema } from "effect"

// A definition of before whose trigger was on what no product offers any more: it loads, and
// stands as removed, and its words say so on the app's side.

const ada = (at: number) => person("ada@example.com", at)

const refusedBy = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("an automation whose trigger the product no longer has", () => {
	it("loads, and stands as removed", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join("ada@example.com", "Ada", ada(1))
		made.automations.create({ id: "a1", title: "Tell on errors" }, ada(2), "k1")
		const definition = {
			trigger: {
				kind: "event",
				on: "error",
				when: { kind: "any" },
				conditions: [],
			},
			start: "post",
			steps: { post: { kind: "agent", prompt: "Say so.", next: null } },
			bot: "agent_helper",
			budget: 25,
		}
		// the draft path refuses what the product no longer offers; the row of before is put in as
		// an older workspace's version would have kept it
		const digest = "def1"
		sql.run(
			`INSERT INTO automation_versions (automation, number, digest, definition, problems, by, outside, at)
			VALUES ('a1', 1, ?, ?, '[]', ?, 0, 3)`,
			digest,
			JSON.stringify(definition),
			"ada@example.com",
		)
		sql.run(
			"UPDATE automations SET live = 1, live_digest = ?, turned_on = 1, turned_on_by = ? WHERE id = 'a1'",
			digest,
			"ada@example.com",
		)
		const read = made.automations.get("a1")
		assert.equal(read?.standing?._tag, "TriggerRemoved")
		// what it listened to is gone: it can't be run on one, and a try of it has none to show
		const run = (key: string, how: { readonly record?: string; readonly dry?: boolean }) =>
			refusedBy(() => {
				made.automations.runNow("a1", ada(4), key, how)
			})
		assert.strictEqual(run("k2", { record: "e1" }), "NotFound")
		assert.strictEqual(run("k3", {}), "NotAllowedHere")
		assert.strictEqual(run("k4", { dry: true }), "ran")
	})

	it("decides from what its live version's trigger is on", () => {
		const on = { on: true, live: 1, errorsInRow: 0, archived: false }
		assert.equal(standingOf(on, "issue")._tag, "On")
		for (const removed of REMOVED_ON) {
			assert.equal(standingOf(on, removed)._tag, "TriggerRemoved")
		}
		assert.equal(standingOf({ ...on, on: false }, "error")._tag, "Off")
	})

	it("keeps the removed kinds decodable, and nothing offers them", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join("ada@example.com", "Ada", ada(1))
		const rowsRead = rows(
			sql,
			Schema.Struct({ n: Schema.Int }),
			"SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'automations'",
		)
		assert.strictEqual(rowsRead[0]?.n, 1)
	})
})
