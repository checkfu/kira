import { AsyncResult } from "effect/reactivity"
import { assert, describe, it } from "vitest"
import { saidOf } from "../src/ActivityFeed.ts"
import type { ActivityLine } from "../src/Issue.ts"
import { actorsOf, nameOf } from "../src/kira.ts"

// Who a screen says wrote something an import or a bridge brought in: someone outside the team,
// kept as a contact. Their name is read from the contacts; never the id they are kept under.

const NOBODY = AsyncResult.success([])

describe("the name of someone from outside", () => {
	it("is their contact's name, wherever a screen names who wrote something", () => {
		const actors = actorsOf(
			NOBODY,
			NOBODY,
			NOBODY,
			AsyncResult.success([{ id: "github:octo", name: "Octo Cat" }]),
		)
		assert.strictEqual(nameOf(actors, "github:octo"), "Octo Cat")
	})

	it("is what follows the source when the contact is not among those read, never the source's prefix", () => {
		const actors = actorsOf(NOBODY, NOBODY, NOBODY, AsyncResult.success([]))
		assert.strictEqual(nameOf(actors, "github:mona"), "mona")
		// a member not known by name still reads as their address's first part
		assert.strictEqual(nameOf(actors, "ada@example.com"), "ada")
	})
})

const line = (door: ActivityLine["door"]): ActivityLine => ({
	seq: 1,
	type: "issue",
	record: "i1",
	field: "created",
	was: null,
	now: null,
	at: 1,
	by: "bea@example.com",
	kind: "person",
	for: null,
	door,
	undoes: null,
	outside: door === "import",
	along: null,
	run: null,
})

describe("the first line of a record an import brought in", () => {
	const issue = { what: "issue", fields: [] }

	it("says the importing person brought it in, not that they created it", () => {
		assert.strictEqual(saidOf(line("import"), issue, []), "brought in the issue as filed")
		assert.strictEqual(saidOf(line("screen"), issue, []), "created the issue")
	})
})
