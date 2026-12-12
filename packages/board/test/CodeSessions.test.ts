import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Agents.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const ada = (at = 10) => person(ADA, at)
const claude = actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 20)
const bob = person(BOB, 30)
const NEW = {
	id: "s1",
	title: "Fix login",
	prompt: "Fix the login page",
	harness: "pi",
	model: "m",
} as const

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
	made.people.invite(BOB, person("ada@example.com", 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	return made
}

describe("code sessions", () => {
	it("starts once for its person, keeping the prompt, and a retry answers the same session", () => {
		const { code } = board()
		const started = code.start(NEW, claude, "k1")
		assert.strictEqual(started.owner, ADA)
		assert.strictEqual(started.prompt, "Fix the login page")
		assert.deepStrictEqual(code.start(NEW, ada(), "k2"), started)
		refused("NotYours", () => code.start(NEW, bob, "k3"))
		refused("BadInput", () => code.start({ ...NEW, id: "s2", title: " " }, ada(), "k4"))
	})

	it("only its owner renames, moves, archives or undoes it", () => {
		const { code, projects, undo, history } = board()
		code.start(NEW, ada(), "k1")
		projects.create({ id: "p", title: "Plan" }, ada(), "k2")
		refused("NotYours", () => code.edit("s1", "title", "Fix login", "Mine", bob, "k3"))
		code.edit("s1", "project", null, "p", claude, "k4")
		const renamed = code.edit("s1", "title", "Fix login", "Fix sign-in", ada(), "k5")
		assert.strictEqual(renamed.title, "Fix sign-in")
		const [, , rename] = history("code_session", "s1")
		refused("NotYours", () => undo(rename?.seq ?? 0, bob, "k6"))
		undo(rename?.seq ?? 0, ada(), "k7")
		assert.strictEqual(code.get("s1")?.title, "Fix login")
		code.edit("s1", "archived", false, true, ada(), "k8")
		refused("Archived", () => code.edit("s1", "title", "Fix login", "Again", ada(), "k9"))
		refused("HasChildren", () => {
			projects.edit("p", "archived", false, true, ada(), "k10")
			projects.purge("p", ada(), "k11")
		})
	})

	it("records its run once; a failed start may attach later, and neither is undone", () => {
		const { code, history, undo, pulse } = board()
		code.start(NEW, ada(), "k1")
		const before = pulse()
		assert.strictEqual(code.fail("s1", "unreachable", ada(), "k2").failure, "unreachable")
		assert.isAbove(pulse(), before)
		const attached = code.attach("s1", "cf_1", ada(), "k3")
		assert.deepStrictEqual([attached.checkfu, attached.failure], ["cf_1", null])
		assert.strictEqual(code.attach("s1", "cf_1", ada(), "k4").checkfu, "cf_1")
		refused("IdTaken", () => code.attach("s1", "cf_2", ada(), "k5"))
		refused("IdTaken", () => code.fail("s1", "refused", ada(), "k6"))
		refused("NotYours", () => code.attach("s1", "cf_1", bob, "k7"))
		const line = history("code_session", "s1").find((each) => each.field === "checkfu")
		refused("CannotUndo", () => undo(line?.seq ?? 0, ada(), "k8"))
	})

	it("lists a person's sessions, newest first, a page at a time", () => {
		const { code } = board()
		code.start(NEW, ada(10), "k1")
		code.start({ ...NEW, id: "s2" }, ada(20), "k2")
		code.start({ ...NEW, id: "s3" }, bob, "k3")
		const first = code.list(ADA, {}, { take: 1 })
		assert.deepStrictEqual(
			first.entries.map((each) => each.id),
			["s2"],
		)
		const second = code.list(ADA, {}, { take: 1, after: first.cursor ?? "" })
		assert.deepStrictEqual([second.entries.map((each) => each.id), second.cursor], [["s1"], null])
	})

	it("its owner may start it again only after a failed start", () => {
		const { code } = board()
		code.start(NEW, ada(), "k1")
		refused("BadInput", () => code.retry("s1", ada()))
		code.fail("s1", "unreachable", ada(), "k2")
		refused("NotYours", () => code.retry("s1", bob))
		assert.strictEqual(code.retry("s1", claude).failure, "unreachable")
		code.attach("s1", "cf_1", ada(), "k3")
		refused("IdTaken", () => code.retry("s1", ada()))
	})

	describe("on a machine", () => {
		const MINI = { id: `machine_${"a".repeat(32)}`, name: "Studio Mac mini" } as const
		const LAPTOP = { id: `machine_${"b".repeat(32)}`, name: "Laptop" } as const
		const ON_MINI = {
			id: "m1",
			title: "Fix login",
			machine: MINI.id,
			harness: "claude-code",
		} as const
		const withMachines = () => {
			const made = board()
			made.machines.connect(MINI, ada())
			made.machines.connect(LAPTOP, bob)
			return made
		}

		it("opens on the person's own machine, with no prompt, model or run, and only for a person", () => {
			const { code } = withMachines()
			const opened = code.open(ON_MINI, ada(), "k1")
			assert.deepStrictEqual(
				[
					opened.owner,
					opened.machine,
					opened.terminal,
					opened.model,
					opened.prompt,
					opened.checkfu,
				],
				[ADA, MINI.id, null, null, null, null],
			)
			assert.deepStrictEqual(code.open(ON_MINI, ada(), "k2"), opened)
			// with the first thing to ask, when the person wrote one in Kira
			const asked = code.open({ ...ON_MINI, id: "m9", prompt: "Fix the login bug" }, ada(), "k9")
			assert.strictEqual(asked.prompt, "Fix the login bug")
			assert.strictEqual(
				code.onMachine(MINI.id).find((each) => each.id === "m9")?.prompt,
				asked.prompt,
			)
			// an agent opens one only for its person, on that person's machine; the session is theirs.
			// The door holds an agent's start for that person's yes: see Door.test.ts.
			assert.strictEqual(code.open({ ...ON_MINI, id: "m2" }, claude, "k3").owner, ADA)
			refused("NotYours", () =>
				code.open(
					{ ...ON_MINI, id: "m5" },
					actorOf(BOB, `agent_${"d".repeat(32)}`, "mcp", 21),
					"k6",
				),
			)
			refused("NotYours", () => code.open({ ...ON_MINI, id: "m3" }, bob, "k4"))
			refused("BadInput", () => code.open({ ...ON_MINI, id: "m4", title: " " }, ada(), "k5"))
		})

		it("takes its terminal once, from its owner's machine", () => {
			const { code } = withMachines()
			code.open(ON_MINI, ada(), "k1")
			refused("NotYours", () => code.placed("m1", "t7", bob, "k2"))
			refused("BadInput", () => code.placed("m1", "not a terminal", ada(), "k3"))
			assert.strictEqual(code.placed("m1", "t7", ada(), "k4").terminal, "t7")
			assert.strictEqual(code.placed("m1", "t7", ada(), "k5").terminal, "t7")
			refused("IdTaken", () => code.placed("m1", "t8", ada(), "k6"))
			// a session on Checkfu has no terminal to take
			code.start(NEW, ada(), "k7")
			refused("BadInput", () => code.placed("s1", "t9", ada(), "k8"))
		})

		it("is the only way to a terminal: anyone watches, only its owner types", () => {
			const { code } = withMachines()
			code.open(ON_MINI, ada(), "k1")
			refused("Unavailable", () => code.terminalOf("m1", ada()))
			code.placed("m1", "t7", ada(), "k2")
			assert.deepStrictEqual(code.terminalOf("m1", ada()), {
				machine: MINI.id,
				terminal: "t7",
				steer: true,
			})
			assert.deepStrictEqual(code.terminalOf("m1", bob), {
				machine: MINI.id,
				terminal: "t7",
				steer: false,
			})
			refused("PeopleOnly", () => code.terminalOf("m1", claude))
			// no session, no way in: a terminal is never asked for by its name
			refused("NotFound", () => code.terminalOf("t7", ada()))
			refused("NotFound", () => code.terminalOf("missing", bob))
			// a session on Checkfu has no terminal
			code.start(NEW, ada(), "k3")
			refused("NotFound", () => code.terminalOf("s1", ada()))
		})

		it("is closed to everyone once its machine is revoked", () => {
			const { code, machines } = withMachines()
			code.open(ON_MINI, ada(), "k1")
			code.placed("m1", "t7", ada(), "k2")
			machines.revoke(MINI.id, ada())
			refused("NotFound", () => code.terminalOf("m1", ada()))
			refused("NotFound", () => code.terminalOf("m1", bob))
			refused("NotFound", () => code.open({ ...ON_MINI, id: "m2" }, ada(), "k3"))
		})

		it("keeps how a session stands as its machine says, and ended stays ended", () => {
			const { code, history, backup } = withMachines()
			code.open(ON_MINI, ada(), "k1")
			// nothing to say of a session with no terminal
			refused("BadInput", () => code.told("m1", "working", ada(), 5))
			// a start that failed on the machine ends the session, with no terminal ever
			code.open({ ...ON_MINI, id: "m7" }, ada(), "k7")
			const failed = code.told("m7", "ended", ada(), 5, "tool_missing")
			assert.deepStrictEqual(
				[failed.state, failed.terminal, failed.startFailed],
				["ended", null, "tool_missing"],
			)
			// said again with another word, the first stands: it ended once
			assert.strictEqual(code.told("m7", "ended", ada(), 6, "other").startFailed, "tool_missing")
			// a machine that gives no word, as an older connector does, means "other"
			code.open({ ...ON_MINI, id: "m8" }, ada(), "k8")
			assert.strictEqual(code.told("m8", "ended", ada(), 5).startFailed, "other")
			code.placed("m1", "t7", ada(), "k2")
			assert.strictEqual(code.get("m1")?.state, null)
			assert.strictEqual(code.told("m1", "waiting", ada(), 6).state, "waiting")
			// the session's own person only
			refused("NotYours", () => code.told("m1", "idle", bob, 7))
			// one that had its terminal and ended did not fail to start, whatever is said
			const ended = code.told("m1", "ended", ada(), 8, "other")
			assert.deepStrictEqual([ended.state, ended.startFailed], ["ended", null])
			assert.strictEqual(code.told("m1", "working", ada(), 9).state, "ended")
			// it goes with a backup, and a backup from before it was kept still restores
			const taken = backup()
			const copy = makeBoard(memory())
			copy.restore(taken)
			assert.strictEqual(copy.code.get("m1")?.state, "ended")
			const older = makeBoard(memory())
			older.restore({
				...taken,
				tables: {
					...taken.tables,
					code_sessions: (taken.tables["code_sessions"] ?? []).map(
						({ state: _, start_failed: __, ...row }) => row,
					),
				},
			})
			assert.strictEqual(older.code.get("m1")?.state, null)
			assert.strictEqual(copy.code.get("m7")?.startFailed, "tool_missing")
			assert.strictEqual(older.code.get("m7")?.startFailed, null)
			// a reading, not a change: no history line
			assert.ok(!history("code_session", "m1").some((line) => line.field === "state"))
		})

		it("tells a machine its live sessions, and the server every live session", () => {
			const { code, machines } = withMachines()
			code.open(ON_MINI, ada(), "k1")
			code.open({ ...ON_MINI, id: "m2", title: "Second" }, ada(), "k2")
			code.open({ id: "m3", title: "Bob's", machine: LAPTOP.id, harness: "codex" }, bob, "k3")
			code.placed("m1", "t7", ada(), "k4")
			code.edit("m2", "archived", false, true, ada(), "k5")
			assert.deepStrictEqual(
				code.onMachine(MINI.id).map((each) => [each.id, each.terminal]),
				[["m1", "t7"]],
			)
			// live: not archived, on a machine that stands, with its terminal once it has one
			assert.deepStrictEqual(code.live(), [
				{ session: "m1", machine: MINI.id, terminal: "t7" },
				{ session: "m3", machine: LAPTOP.id, terminal: null },
			])
			code.placed("m3", "t1", bob, "k6")
			machines.revoke(MINI.id, ada())
			assert.deepStrictEqual(code.live(), [{ session: "m3", machine: LAPTOP.id, terminal: "t1" }])
			// and an archived session's terminal is nobody's to look at
			code.edit("m3", "archived", false, true, bob, "k7")
			refused("NotFound", () => code.terminalOf("m3", bob))
		})

		it("lists everyone's sessions when asked, and a person's own otherwise", () => {
			const { code } = withMachines()
			code.open(ON_MINI, ada(), "k1")
			code.open({ id: "m2", title: "Bob's", machine: LAPTOP.id, harness: "codex" }, bob, "k2")
			assert.deepStrictEqual(
				code.list(ADA, {}, { take: 10 }).entries.map((each) => each.id),
				["m1"],
			)
			assert.deepStrictEqual(
				code.list(null, {}, { take: 10 }).entries.map((each) => [each.id, each.owner]),
				[
					["m2", BOB],
					["m1", ADA],
				],
			)
		})
	})
})
