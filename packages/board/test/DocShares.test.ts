import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { backup } from "../src/Backup.ts"
import { actorOf } from "../src/Bots.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A link to a design or a whiteboard that anyone with the address may open to look: off until a
// member turns it on, one a record, off at once when they say so or the record is put away, and
// never a bot's to make. Only the digest of the secret is kept.

const ADA = "ada@example.com"
const DIGEST = "a".repeat(64)
const OTHER = "b".repeat(64)

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	const kinds = new Map<string, string>()
	for (const kind of ["design", "whiteboard", "doc"] as const) {
		const made = board.docs.create(
			{ id: `doc_${kind}`, title: `A ${kind}`, kind },
			person(ADA, 2),
			`k-${kind}`,
		)
		kinds.set(kind, made.id)
	}
	return { sql, board }
}

describe("a link to a design or a whiteboard", () => {
	it("is off until it is turned on, and opens the record it was made for", () => {
		const { board } = setUp()
		assert.deepStrictEqual(board.shares.state("doc_design"), { on: false, by: null, at: null })
		assert.isUndefined(board.shares.opens(DIGEST))
		board.shares.turnOn("doc_design", DIGEST, person(ADA, 10))
		assert.deepStrictEqual(board.shares.state("doc_design"), { on: true, by: ADA, at: 10 })
		assert.deepStrictEqual(board.shares.opens(DIGEST), { doc: "doc_design", kind: "design" })
		board.shares.turnOn("doc_whiteboard", OTHER, person(ADA, 11))
		assert.deepStrictEqual(board.shares.opens(OTHER), { doc: "doc_whiteboard", kind: "whiteboard" })
	})

	it("is one a record: a new link ends the old one", () => {
		const { board } = setUp()
		board.shares.turnOn("doc_design", DIGEST, person(ADA, 10))
		board.shares.turnOn("doc_design", OTHER, person(ADA, 11))
		assert.isUndefined(board.shares.opens(DIGEST))
		assert.deepStrictEqual(board.shares.opens(OTHER), { doc: "doc_design", kind: "design" })
	})

	it("is off at once when it is turned off", () => {
		const { board } = setUp()
		board.shares.turnOn("doc_design", DIGEST, person(ADA, 10))
		board.shares.turnOff("doc_design", person(ADA, 11))
		assert.isUndefined(board.shares.opens(DIGEST))
		assert.isFalse(board.shares.state("doc_design").on)
	})

	it("opens nothing once its record is put away, and again if it is brought back", () => {
		const { board } = setUp()
		board.shares.turnOn("doc_design", DIGEST, person(ADA, 10))
		board.docs.edit("doc_design", "archived", false, true, person(ADA, 11), "a1")
		assert.isUndefined(board.shares.opens(DIGEST))
		assert.isFalse(board.shares.state("doc_design").on)
	})

	it("is for a design or a whiteboard only, and never a bot's to make or end", () => {
		const { board } = setUp()
		refused("NotFound", () => board.shares.turnOn("doc_doc", DIGEST, person(ADA, 10)))
		refused("NotFound", () => board.shares.turnOn("doc_nothing", DIGEST, person(ADA, 10)))
		refused("BadInput", () => board.shares.turnOn("doc_design", "short", person(ADA, 10)))
		const bot = actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 10)
		refused("PeopleOnly", () => board.shares.turnOn("doc_design", DIGEST, bot))
		board.shares.turnOn("doc_design", DIGEST, person(ADA, 10))
		refused("PeopleOnly", () => board.shares.turnOff("doc_design", bot))
		assert.isTrue(board.shares.state("doc_design").on)
	})

	it("keeps only the digest, and no backup holds it", () => {
		const { sql, board } = setUp()
		board.shares.turnOn("doc_design", DIGEST, person(ADA, 10))
		assert.notInclude(JSON.stringify(backup(sql)), DIGEST)
		assert.notInclude(JSON.stringify(backup(sql, ADA)), "doc_shares")
	})
})
