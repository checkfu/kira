import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { stateIn } from "../src/CodeSessions.ts"
import { TERMINALS_A_SESSION } from "../src/CodeTerminals.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The terminals a session on a machine has besides its agent's.

const ADA = "ada@example.com"
const MINI = `machine_${"a".repeat(32)}`
const BEN = "ben@example.com"
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)

/** Ada's session at work in t1 on her machine, with Ben in the workspace. */
const board = () => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(1))
	made.machines.connect({ id: MINI, name: "Studio" }, ada(2))
	made.machines.saidAcp(MINI, true)
	made.code.start({ id: "s1", title: "Fix login", machine: MINI, harness: "acp" }, ada(3), "k1")
	return { made, sql, terminals: made.codeTerminals }
}
const placed = () => {
	const on = board()
	on.made.code.placed("s1", "t1", ada(4), "k2")
	on.made.code.told("s1", "working", ada(5), 5)
	return on
}
const refusedAs = (work: () => void) => {
	try {
		work()
		return "done"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}
const SHELL = { id: "x1", tool: null } as const

describe("a session's other terminals", () => {
	it("are opened by its owner alone, once its agent's is open and until the session ends", () => {
		const { made, terminals } = board()
		assert.strictEqual(
			refusedAs(() => terminals.add(SHELL, "s1", ada(4), 4)),
			"Unavailable",
		)
		made.code.placed("s1", "t1", ada(4), "k2")
		assert.strictEqual(
			refusedAs(() => terminals.add(SHELL, "s1", ben(5), 5)),
			"NotYours",
		)
		assert.strictEqual(
			refusedAs(() => terminals.add(SHELL, "s1", { ...ada(5), kind: "agent" }, 5)),
			"PeopleOnly",
		)
		assert.strictEqual(terminals.add(SHELL, "s1", ada(6), 6), MINI)
		// asked for twice, it is one
		terminals.add(SHELL, "s1", ada(7), 7)
		assert.deepStrictEqual(terminals.of("s1"), [
			{ id: "x1", tool: null, title: "Terminal", terminal: null, state: null, closing: false },
		])
		assert.strictEqual(
			refusedAs(() => terminals.close("x1", "s1", ben(8), 8)),
			"NotYours",
		)
		made.code.told("s1", "ended", ada(9), 9)
		assert.strictEqual(
			refusedAs(() => terminals.add({ ...SHELL, id: "x2" }, "s1", ada(9), 9)),
			"NotAllowedHere",
		)
	})

	it("are called by what they run, numbered, and are no more than a few", () => {
		const { terminals } = placed()
		const tools = [null, null, "claude-code", "codex", "codex"] as const
		tools.forEach((tool, at) => terminals.add({ id: `x${at}`, tool }, "s1", ada(6), 6 + at))
		assert.deepStrictEqual(
			terminals.of("s1").map((each) => each.title),
			["Terminal", "Terminal 2", "Claude Code 2", "Codex", "Codex 2"],
		)
		for (let at = tools.length; at < TERMINALS_A_SESSION; at += 1) {
			terminals.add({ id: `x${at}`, tool: null }, "s1", ada(20), 20 + at)
		}
		assert.strictEqual(
			refusedAs(() => terminals.add({ id: "more", tool: null }, "s1", ada(40), 40)),
			"TooMany",
		)
		assert.strictEqual(terminals.counts(["s1", "s2"]).get("s1"), TERMINALS_A_SESSION)
		assert.strictEqual(terminals.counts(["s2"]).size, 0)
	})

	it("go when they are over, and leave the session as it stands", () => {
		const { made, terminals } = placed()
		terminals.add(SHELL, "s1", ada(6), 6)
		terminals.told("x1", "s1", "t2", "idle", 7)
		assert.deepInclude(terminals.of("s1")[0], { terminal: "t2", state: "idle" })
		terminals.close("x1", "s1", ada(8), 8)
		assert.deepInclude(terminals.of("s1")[0], { terminal: "t2", closing: true })
		terminals.told("x1", "s1", "t2", "ended", 9)
		assert.deepStrictEqual(terminals.of("s1"), [])
		// said again of one that is gone: nothing comes back
		terminals.told("x1", "s1", "t2", "idle", 10)
		assert.deepStrictEqual(terminals.of("s1"), [])
		const life = made.code.get("s1")?.life
		assert.strictEqual(life === undefined ? null : stateIn(life), "working")
		// one that could not start has nothing to close on the machine
		terminals.add({ id: "x2", tool: "codex" }, "s1", ada(11), 11)
		terminals.told("x2", "s1", null, "failed", 12)
		terminals.close("x2", "s1", ada(13), 13)
		assert.deepStrictEqual(terminals.of("s1"), [])
	})

	it("are opened by whoever may open the session's own, typed in by its owner alone", () => {
		const { made, terminals } = placed()
		terminals.add(SHELL, "s1", ada(6), 6)
		assert.strictEqual(
			refusedAs(() => terminals.reach("x1", "s1", ada(7))),
			"Unavailable",
		)
		terminals.told("x1", "s1", "t2", "idle", 7)
		assert.deepStrictEqual(terminals.reach("x1", "s1", ada(8)), {
			machine: MINI,
			terminal: "t2",
			steer: true,
		})
		assert.strictEqual(terminals.reach("x1", "s1", ben(8)).steer, false)
		assert.strictEqual(
			refusedAs(() => terminals.reach("none", "s1", ada(8))),
			"NotFound",
		)
		// by its own session alone
		assert.strictEqual(
			refusedAs(() => terminals.reach("x1", "s2", ada(8))),
			"NotFound",
		)
		made.code.edit("s1", "archived", false, true, ada(9), "k3")
		assert.strictEqual(
			refusedAs(() => terminals.reach("x1", "s1", ada(10))),
			"NotFound",
		)
	})

	it("are closed with their session's when it is archived: its machine hears of it until they are", () => {
		const { made, terminals } = placed()
		const heard = () => made.code.onMachine(MINI).map((each) => [each.id, each.endAskedAt !== null])
		terminals.add(SHELL, "s1", ada(6), 6)
		terminals.told("x1", "s1", "t2", "idle", 7)
		assert.deepStrictEqual(heard(), [["s1", false]])
		made.code.edit("s1", "archived", false, true, ada(8), "k3")
		assert.deepStrictEqual(heard(), [["s1", true]])
		// ended by its owner's own hand, so they are not told of it
		made.code.told("s1", "ended", ada(9), 9)
		assert.strictEqual(made.code.get("s1")?.endedWhy, "stopped")
		assert.strictEqual(made.notices.inbox(ADA).entries.length, 0)
		assert.deepStrictEqual(heard(), [["s1", true]])
		terminals.told("x1", "s1", "t2", "ended", 10)
		assert.deepStrictEqual(heard(), [])
	})

	it("of a session archived before its terminals were closed with it stay as they were", () => {
		const { made, sql } = placed()
		sql.run("UPDATE code_sessions SET archived = 1 WHERE id = 's1'")
		assert.deepStrictEqual(made.code.onMachine(MINI), [])
	})

	it("are in no backup", () => {
		const { sql, terminals } = placed()
		terminals.add(SHELL, "s1", ada(6), 6)
		assert.notProperty(backup(sql).tables, "code_terminals")
	})
})
