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
})

describe("files given to a session before it begins", () => {
	it("are held for the person who gave them, in order, and read back for that person alone", () => {
		const { code } = board()
		code.holdFile(held("f1"), ada(10))
		code.holdFile(held("f2"), ada(11))
		assert.deepStrictEqual(
			code.heldFiles("code_s1", ADA).map((each) => each.file),
			["f1", "f2"],
		)
		// the id is the page's choice: a teammate who starts a session of that id is no one these files are for
		assert.deepStrictEqual(code.heldFiles("code_s1", BOB), [])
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
		assert.deepStrictEqual(code.heldFiles("code_s1", ADA), [])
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
		assert.deepStrictEqual(code.staleHeldFiles(2000 + START_FILES_KEPT), ["f1"])
		code.forgetHeld("f1")
		assert.isNull(code.nextHeldDue())
		assert.deepStrictEqual(
			code.heldFiles("code_s2", ADA).map((each) => each.file),
			["f2"],
		)
	})
})
