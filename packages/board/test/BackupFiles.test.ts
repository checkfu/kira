import { compareFiles } from "../tools/backup-files.ts"
import { assert, it } from "@effect/vitest"
import { Effect } from "effect"
import { makeBoard } from "../src/Board.ts"
import { rehearse } from "../src/Rehearse.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ada = person("ada@example.com", 1)
const bob = person("bob@example.com", 2)
const one = { key: "files/public", size: 5 }
const two = { key: "files/private", size: 7 }
const inventory = { complete: true, asOf: 100, objects: [one] }

const workspace = () => {
	const board = makeBoard(memory())
	board.people.join("ada@example.com", "Ada", ada)
	board.people.invite("bob@example.com", ada)
	board.people.join("bob@example.com", "Bob", bob)
	board.issues.file({ id: "issue", title: "Launch" }, ada, "issue")
	board.channels.start({ id: "notes", with: ["ada@example.com"] }, ada, "notes")
	board.messages.post(
		{ id: "message", homeType: "channel", home: "notes", body: "Private text" },
		ada,
		"message",
	)
	for (const { key, size } of [one, two, { key: "files/temp", size: 3 }]) {
		board.files.begin(
			{ id: key.slice(6), name: "Secret.png", kind: "image/png", size, digest: "a".repeat(64) },
			key,
			ada,
		)
	}
	board.files.attach("public", "issue", "issue", ada, "attach")
	board.files.attach("private", "message", "message", ada, "private")
	board.files.edit("private", false, true, ada, "archive")
	return board
}

it.effect("a database rehearsal succeeds with only one of two attachments in storage", () =>
	Effect.gen(function* () {
		const sql = memory()
		const result = yield* rehearse(sql, workspace().backup(), 100)
		assert.deepStrictEqual(result.findings, [])
		assert.strictEqual(sql.all("SELECT blob FROM files WHERE home IS NOT NULL").length, 2)
		assert.lengthOf(inventory.objects, 1)
	}),
)

it("compares only attached keys, including archived attachments, without disclosing them", () => {
	const sql = memory()
	makeBoard(sql).restore(workspace().backup())
	const expected = { referenced: 2, matchingSize: 1, missing: 1, mismatched: 0, unknown: 0 }
	assert.deepStrictEqual(compareFiles(sql, inventory, 100), expected)
	const check = (objects: typeof inventory.objects) =>
		compareFiles(sql, { ...inventory, objects }, 100)
	assert.deepStrictEqual(check([one, two, one]), { ...expected, matchingSize: 2, missing: 0 })
	assert.deepStrictEqual(check([one, { ...two, size: 3 }]), {
		...expected,
		missing: 0,
		mismatched: 1,
	})
	assert.deepStrictEqual(check([one, two, { ...two, size: 3 }, two]), {
		...expected,
		missing: 0,
		unknown: 1,
	})
	assert.deepStrictEqual(check([one, { ...two, key: "private" }]), expected)
	const unknown = { ...expected, missing: 0, matchingSize: 0, unknown: 2 }
	assert.deepStrictEqual(compareFiles(sql, { ...inventory, complete: false }, 100), unknown)
	assert.deepStrictEqual(compareFiles(sql, inventory, 101), unknown)
})
it("counts only references in the reader's own backup", () => {
	const sql = memory()
	makeBoard(sql).restore(workspace().backup("bob@example.com"))
	assert.deepStrictEqual(compareFiles(sql, inventory, 100), {
		referenced: 1,
		matchingSize: 1,
		missing: 0,
		mismatched: 0,
		unknown: 0,
	})
})
