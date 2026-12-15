import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { START_FILES_KEPT, START_FILES_MOST } from "../src/CodeSessions.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Files a person gives a session before it begins (CODE-32): held for the id the page chose, used
// only by the person who started the session, never for an id that belongs to a session already, and
// removed a day later when the session never began.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const ada = (at = 10) => person(ADA, at)
const claude = actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 20)
const MINI = { id: `machine_${"a".repeat(32)}`, name: "Mini" } as const

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.machines.connect(MINI, ada(2))
	return made
}

const held = (file: string, path = `x/${file}.txt`) => ({
	session: "code_s1",
	file,
	path,
	name: `${file}.txt`,
	kept: "host" as const,
})

describe("files given to a session before it begins", () => {
	it("are held for the person who gave them, in order, and read back for that person alone", () => {
		const { code } = board()
		code.holdFile(held("f1"), ada(10))
		code.holdFile({ ...held("f2"), picture: 70 }, ada(11))
		assert.deepStrictEqual(
			code.heldFiles("code_s1", ADA, "host").map(({ file, picture }) => [file, picture]),
			[
				["f1", null],
				["f2", 70],
			],
		)
		// the id is the page's choice: a teammate who starts a session of that id is no one these files are for
		assert.deepStrictEqual(code.heldFiles("code_s1", BOB, "host"), [])
	})

	it("are a person's to give, never a bot's, once, and not without limit", () => {
		const { code } = board()
		refused("PeopleOnly", () => code.holdFile(held("f1"), claude))
		code.holdFile(held("f1"), ada(10))
		refused("BadInput", () => code.holdFile({ ...held("f1"), session: "code_s2" }, ada(11)))
		for (let n = 2; n <= START_FILES_MOST; n += 1) {
			code.holdFile(held(`g${n}`), ada(12))
		}
		refused("BadInput", () => code.holdFile(held("one-too-many"), ada(13)))
	})

	it("are not taken for an id that belongs to a session already", () => {
		const { code } = board()
		code.start(
			{ id: "code_s1", title: "Fix", prompt: "Go", machine: MINI.id, harness: "claude-code" },
			ada(5),
			"k1",
		)
		refused("BadInput", () => code.holdFile(held("f1"), ada(10)))
		assert.deepStrictEqual(code.heldFiles("code_s1", ADA, "host"), [])
	})

	it("go a day after they were given when the session never began, and stay with one that did", () => {
		const { code } = board()
		code.holdFile(held("f1"), ada(1000))
		code.holdFile({ ...held("f2"), session: "code_s2" }, ada(2000))
		code.start(
			{ id: "code_s2", title: "Fix", prompt: "Go", machine: MINI.id, harness: "claude-code" },
			ada(3000),
			"k1",
		)
		// f2's session began after its file was given: it is not swept with the unbegun
		assert.strictEqual(code.nextHeldDue(), 1000 + START_FILES_KEPT)
		assert.deepStrictEqual(code.staleHeldFiles(1000 + START_FILES_KEPT - 1), [])
		assert.deepStrictEqual(code.staleHeldFiles(2000 + START_FILES_KEPT), [
			{ file: "f1", kept: "host" },
		])
		code.forgetHeld("f1")
		assert.isNull(code.nextHeldDue())
		assert.deepStrictEqual(
			code.heldFiles("code_s2", ADA, "host").map((each) => each.file),
			["f2"],
		)
	})

	it("in Kira's bucket are read for their machine alone, and go a day later once it has begun or could not", () => {
		const { code } = board()
		const start = (id: string) =>
			code.start(
				{ id, title: "Fix", prompt: "Go", machine: MINI.id, harness: "claude-code" },
				ada(3000),
				id,
			)
		for (const n of [1, 2, 3]) {
			code.holdFile({ ...held(`k${n}`), session: `code_m${n}`, kept: "kira" }, ada(1000))
			start(`code_m${n}`)
		}
		const late = 1000 + 2 * START_FILES_KEPT
		assert.deepStrictEqual(code.heldFiles("code_m1", ADA, "host"), [])
		assert.strictEqual(code.heldFiles("code_m1", ADA, "kira").length, 1)
		// their sessions wait for their machine, however long: none goes, and nothing is due
		assert.isNull(code.nextHeldDue())
		assert.deepStrictEqual(code.staleHeldFiles(late), [])
		code.placed("code_m1", "t1", ada(4000), "p1")
		code.told("code_m2", "ended", ada(4000), 4000, "other")
		assert.strictEqual(code.nextHeldDue(), 1000 + START_FILES_KEPT)
		assert.deepStrictEqual(code.staleHeldFiles(late), [
			{ file: "k1", kept: "kira" },
			{ file: "k2", kept: "kira" },
		])
	})
})
