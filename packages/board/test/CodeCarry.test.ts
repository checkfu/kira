import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Carrying on a session on its owner's machine, where its agent left it.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"a".repeat(32)}`
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)
const AGAIN = { id: "c1", how: { _tag: "Continue" } } as const
const PLACE = {
	_tag: "Worktree",
	path: "/Users/ada/.config/kira/worktrees/shop-s1",
	branch: "kira/s1",
	base: "0123456789abcdef0123456789abcdef01234567",
} as const
const SILENT = { kind: "unknown", since: null, message: null } as const

/** Ada's session at work in t1 on her machine, in a worktree of its own, with Ben in the workspace. */
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(1))
	made.machines.connect({ id: MINI, name: "Studio" }, ada(2))
	made.machines.saidAcp(MINI, true)
	made.code.start({ id: "s1", title: "Fix login", machine: MINI, harness: "acp" }, ada(3), "k1")
	made.code.placed("s1", "t1", ada(4), "k2")
	made.code.housed("s1", PLACE, ada(4))
	made.code.told("s1", "working", ada(5), 5)
	const life = () => made.code.get("s1")?.life
	return { made, carry: made.codeCarry, life }
}
const ended = () => {
	const on = board()
	on.made.code.askEnd("s1", 6)
	on.made.code.told("s1", "ended", ada(6), 6)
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

describe("a session carried on where its agent left it", () => {
	it("goes from ended to live on the same row, once its machine has the new terminal", () => {
		const { made, carry, life } = ended()
		made.code.edit("s1", "reviewed", false, true, ada(7), "k3")
		assert.strictEqual(carry.shown("s1", ada(7)).offered, "ended")
		assert.strictEqual(carry.ask("s1", AGAIN, ada(7), true), MINI)
		// until then it is as it was
		assert.deepStrictEqual(life(), { _tag: "Closed", terminal: "t1" })
		assert.deepStrictEqual(carry.wanted("s1"), AGAIN)
		assert.isTrue(carry.started("s1", "c1", "t2", ada(8)))
		assert.deepStrictEqual(life(), { _tag: "Terminal", terminal: "t2", standing: null })
		const session = made.code.get("s1")
		assert.deepStrictEqual(
			[session?.endAskedAt, session?.endedWhy, session?.reviewed, session?.place],
			[null, null, false, PLACE],
		)
		assert.isNull(carry.wanted("s1"))
		// its machine may say so twice, and it stands and ends again like any
		assert.isTrue(carry.started("s1", "c1", "t2", ada(9)))
		made.code.told("s1", "idle", ada(9), 9)
		made.code.told("s1", "ended", ada(10), 10)
		assert.strictEqual(carry.shown("s1", ada(10)).offered, "ended")
		assert.strictEqual(made.code.onMachine(MINI).length, 1)
	})

	it("is its machine's owner's alone to ask for, on a machine that can", () => {
		const { carry } = ended()
		const ask = (actor = ada(7), can = true) => refusedAs(() => carry.ask("s1", AGAIN, actor, can))
		assert.strictEqual(ask(ben(7)), "NotYours")
		assert.strictEqual(ask({ ...ada(7), kind: "agent", by: "agent_x", for: ADA }), "PeopleOnly")
		assert.strictEqual(ask(ada(7), false), "Unavailable")
		assert.isNull(carry.wanted("s1"))
		assert.isFalse(carry.shown("s1", ben(7)).yours)
		assert.strictEqual(ask(), "done")
		assert.strictEqual(ask(), "done")
		assert.strictEqual(
			refusedAs(() => carry.ask("s1", { ...AGAIN, id: "c2" }, ada(8), true)),
			"Changed",
		)
	})

	it("stays as it was when it could not be, with why, and may be asked for again", () => {
		const { carry, life } = ended()
		carry.ask("s1", AGAIN, ada(7), true)
		carry.failed("s1", "another", "other")
		assert.isTrue(carry.shown("s1", ada(7)).asked)
		carry.failed("s1", "c1", "worktree_missing")
		assert.deepStrictEqual(carry.shown("s1", ada(8)), {
			offered: "ended",
			asked: false,
			failed: "worktree_missing",
			yours: true,
		})
		assert.strictEqual(life()?._tag, "Closed")
		carry.ask("s1", { ...AGAIN, id: "c2" }, ada(9), true)
		assert.isNull(carry.shown("s1", ada(9)).failed)
	})

	it("is not put back to live for an ask that was taken back, or of an archived session", () => {
		const { made, carry, life } = ended()
		carry.ask("s1", AGAIN, ada(7), true)
		carry.takeBack("s1", ada(7))
		assert.isFalse(carry.started("s1", "c1", "t2", ada(8)))
		carry.ask("s1", { ...AGAIN, id: "c2" }, ada(8), true)
		made.code.edit("s1", "archived", false, true, ada(9), "k3")
		assert.isFalse(carry.started("s1", "c2", "t3", ada(9)))
		assert.deepStrictEqual(life(), { _tag: "Closed", terminal: "t1" })
	})

	it("is offered where work is kept, and where only a shell is left of its agent", () => {
		const gone = ended()
		gone.made.code.housed("s1", { _tag: "Cleared", branch: "kira/s1" }, ada(7))
		assert.isNull(gone.carry.shown("s1", ada(7)).offered)
		const { carry } = board()
		// a tool that never says how it stands is no shell
		carry.heard("s1", "idle", SILENT, false)
		assert.isNull(carry.shown("s1", ada(7)).offered)
		assert.strictEqual(
			refusedAs(() => carry.ask("s1", AGAIN, ada(7), true)),
			"Unavailable",
		)
		carry.heard("s1", "idle", SILENT, true)
		assert.strictEqual(carry.shown("s1", ada(7)).offered, "agent_lost")
		carry.heard("s1", "idle", SILENT, false)
		assert.strictEqual(carry.shown("s1", ada(7)).offered, "agent_lost")
		// its agent speaks: it was taken up again by itself
		carry.heard("s1", "working", undefined, false)
		assert.isNull(carry.shown("s1", ada(7)).offered)
	})
})
