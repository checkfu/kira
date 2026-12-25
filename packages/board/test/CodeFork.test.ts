import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { runIn } from "../src/CodeSessions.ts"
import type { CodeSession, LeewayWhileGoing, NewHostedSession } from "../src/CodeSessions.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { event } from "./events.ts"
import { memory } from "./sqlite.ts"

// A session made from a turn of another (CODE-26): its project, issue and limits are the first's, the
// first is left as it is, and it waits for a slot and starts as any session does.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at = 10) => person(ADA, at)

/** Ada's session on an issue, with a run on the host; Ben a member too. */
const started = (over: Partial<NewHostedSession> = {}) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, ada(1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.projects.create({ id: "p", title: "Launch" }, ada(1), "p1")
	board.issues.file({ id: "t", title: "Write the page", project: "p" }, ada(1), "t1")
	board.code.host(
		{ id: "s1", title: "Go", prompt: "Build it", project: "p", issue: "t", model: "m", ...over },
		ada(2),
		"k1",
	)
	board.code.attach("s1", "cf_1", ada(3), "k2")
	return board
}
const forkOf = (from: string, id = "f1") => ({
	id,
	title: "Try tabs",
	prompt: "Try tabs instead",
	from: { session: from, at: 7 },
})
const MINI = `machine_${"b".repeat(32)}`
/** Ada's session on her machine: a turn that ended at 7, and one begun at 8. */
const onMini = () => {
	const board = started()
	board.machines.connect({ id: MINI, name: "Studio" }, ada(1))
	board.machines.saidAcp(MINI, true)
	board.code.start(
		{ id: "m1", title: "Go", machine: MINI, harness: "acp", issue: "t", agent: "helper" },
		ada(2),
		"m1",
	)
	board.code.placed("m1", "t1", ada(3), "m1p")
	const events = [
		event(4, "user.message", "Fix it"),
		event(5, "agent.tool_use", "", "src/a.ts"),
		event(6, "agent.message", "Fixed."),
		event(7, "session.status_idle", "end_turn"),
		event(8, "user.message", "Now the docs"),
	]
	board.code.said("m1", events, ada(4))
	return { board, said: 8 }
}
const refusal = (act: () => CodeSession): string => {
	try {
		act()
		return "none"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("a fork of a session", () => {
	it("has the first one's project, issue and model, and says which turn it was made from", () => {
		const { code, history } = started()
		const before = code.get("s1")
		const fork = code.fork(forkOf("s1"), ada(), "k3")
		assert.deepStrictEqual(
			[fork.owner, fork.project, fork.issue, fork.model, fork.prompt, fork.forked],
			[ADA, "p", "t", "m", "Try tabs instead", { session: "s1", at: 7 }],
		)
		assert.isNull(runIn(fork.life))
		// the first is as it was, and is no fork itself
		assert.deepStrictEqual(code.get("s1"), before)
		assert.isNull(before?.forked)
		// recorded as Ada's, and put away like any other
		const [made] = history("code_session", "f1")
		assert.strictEqual(made?.by, ADA)
		assert.isTrue(code.edit("f1", "archived", false, true, ada(11), "k4").archived)
	})

	it("sent twice is one fork", () => {
		const { code } = started()
		code.fork(forkOf("s1"), ada(), "k3")
		code.fork(forkOf("s1"), ada(), "k3")
		code.fork(forkOf("s1"), ada(), "k3 again")
		assert.strictEqual(code.unstarted(10).filter(({ forked }) => forked !== null).length, 1)
	})

	it("keeps the first one's limits: plan first, Ask, what it asks, and someone else's code", () => {
		assert.strictEqual(
			started({ planFirst: true }).code.fork(forkOf("s1"), ada(), "k").mode,
			"plans_first",
		)
		assert.strictEqual(
			started({ askOnly: true }).code.fork(forkOf("s1"), ada(), "k").mode,
			"only_asks",
		)
		assert.strictEqual(
			started({ asks: "commands_and_files" }).code.fork(forkOf("s1"), ada(), "k").asks,
			"commands_and_files",
		)
		// where it started from is copied as it was kept, a pull request of a fork among them
		const board = started({ base: { kind: "branch", name: "next" } })
		assert.deepStrictEqual(
			board.code.fork(forkOf("s1"), ada(), "k").base,
			board.code.get("s1")?.base,
		)
		assert.isNotNull(board.code.get("s1")?.base)
	})

	it("may do what its person last chose for the first one, though a turn there still runs", () => {
		const stands = ({ mode, asks }: CodeSession) => [mode, asks]
		const forkedAfter = (next: LeewayWhileGoing) => {
			const { code } = started()
			code.moveNext("s1", next)
			return stands(code.fork(forkOf("s1"), ada(), "k3"))
		}
		assert.deepStrictEqual(forkedAfter("plans_first"), ["plans_first", "never"])
		assert.deepStrictEqual(forkedAfter("asks_first"), ["works", "commands_and_files"])
		const { code } = started({ planFirst: true })
		code.moveNext("s1", "works")
		assert.deepStrictEqual(stands(code.fork(forkOf("s1"), ada(), "k3")), ["works", "never"])
	})

	it("waits for a slot as every session of its person does", () => {
		const { code } = started()
		for (const id of ["s2", "s3"]) {
			code.host({ id, title: id, prompt: id, model: "m" }, ada(4), `h${id}`)
			code.attach(id, `cf_${id}`, ada(5), `a${id}`)
		}
		code.fork(forkOf("s1"), ada(), "k3")
		assert.deepStrictEqual(code.unstarted(10), [])
		code.finished("s2", 20, "finished")
		assert.deepStrictEqual(
			code.unstarted(10).map(({ id }) => id),
			["f1"],
		)
	})

	it("is its owner's alone to make, themselves, of one on the host that has run", () => {
		const board = started()
		const { code } = board
		assert.strictEqual(
			refusal(() => code.fork(forkOf("s1"), person(BEN, 9), "k")),
			"NotYours",
		)
		assert.strictEqual(
			refusal(() =>
				code.fork(
					forkOf("s1"),
					{ kind: "agent", by: "agent_x", for: ADA, door: "mcp", at: 9 },
					"k",
				),
			),
			"PeopleOnly",
		)
		assert.strictEqual(
			refusal(() => code.fork(forkOf("none"), ada(), "k")),
			"NotFound",
		)
		code.host({ id: "s2", title: "New", prompt: "New", model: "m" }, ada(4), "h2")
		assert.strictEqual(
			refusal(() => code.fork(forkOf("s2"), ada(), "k")),
			"BadInput",
		)
		code.edit("s1", "archived", false, true, ada(6), "k4")
		assert.strictEqual(
			refusal(() => code.fork(forkOf("s1"), ada(), "k")),
			"Archived",
		)
		assert.isUndefined(code.get("f1"))
	})

	it("on a machine runs there by the same agent, and is told what was said until then", () => {
		const { board, said } = onMini()
		const fork = board.code.fork(forkOf("m1"), ada(), "k3")
		assert.deepStrictEqual(
			[fork.machine, fork.harness, fork.issue, fork.prompt, fork.forked],
			[MINI, "acp", "t", "Try tabs instead", { session: "m1", at: 7 }],
		)
		assert.strictEqual(board.code.agentOf("f1"), "helper")
		assert.strictEqual(board.code.turnAfter("m1", 7), 8)
		assert.isNull(board.code.turnAfter("m1", said))
		const told = board.code.soFar("m1", 7)
		assert.strictEqual(told, "Person: Fix it\n\nAgent: Fixed.\n\nFiles changed: src/a.ts")
		// a session that has said nothing has no turn to be made from
		board.code.start({ id: "m2", title: "New", machine: MINI, harness: "acp" }, ada(2), "m2")
		assert.strictEqual(
			refusal(() => board.code.fork(forkOf("m2", "f2"), ada(), "k4")),
			"BadInput",
		)
		assert.strictEqual(
			refusal(() => board.code.fork(forkOf("m1", "f3"), person(BEN, 9), "k5")),
			"NotYours",
		)
	})

	it("holds outside words when the first one does", () => {
		const board = started()
		board.code.host(
			{ id: "s2", title: "Told", prompt: "Told", model: "m" },
			{ ...ada(4), outside: true },
			"h2",
		)
		board.code.attach("s2", "cf_2", ada(5), "a2")
		board.code.fork(forkOf("s2", "f2"), ada(), "k2f")
		board.code.fork(forkOf("s1", "f1"), ada(), "k1f")
		assert.deepStrictEqual([...board.outsideAmong("code_session", ["f1", "f2"])], ["f2"])
	})
})
