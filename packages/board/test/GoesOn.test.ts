import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { event } from "./events.ts"
import { memory } from "./sqlite.ts"

// A session that goes on from another: with another agent, or in another place (C13).

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at = 10) => person(ADA, at)
const MINI = `machine_${"b".repeat(32)}`
const WIDE = `machine_${"c".repeat(32)}`
const worktree = (id: string) =>
	({
		_tag: "Worktree",
		path: `/w/${id}`,
		branch: "kira/m1",
		base: "a".repeat(40),
	}) as const

/** Ada's session at rest on one of her two machines, with a turn done and a folder of its own. */
const resting = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, ada(1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.projects.create(
		{ id: "p", title: "Launch", repo: "https://github.com/acme/site" },
		ada(1),
		"p1",
	)
	for (const [id, name] of [
		[MINI, "Studio"],
		[WIDE, "Tower"],
	] as const) {
		board.machines.connect({ id, name }, ada(1))
		board.machines.saidAcp(id, true)
	}
	board.code.start(
		{ id: "m1", title: "Fix", prompt: "Fix it", project: "p", machine: MINI, harness: "acp" },
		ada(2),
		"m1",
	)
	board.code.placed("m1", "t1", ada(3), "m1p")
	board.code.housed("m1", worktree("m1"), ada(3))
	board.code.said(
		"m1",
		[
			event(1, "user.message", "Fix it"),
			event(2, "agent.tool_use", "", "src/a.ts"),
			event(3, "agent.message", "Fixed."),
			event(4, "session.status_idle", "end_turn"),
		],
		ada(4),
	)
	board.code.told("m1", "idle", ada(5), 5)
	return board
}
type Board = ReturnType<typeof resting>
const goOn = (board: Board, id: string, after: string, machine = MINI, actor: Actor = ada(20)) =>
	board.code.start(
		{
			id,
			title: "Then",
			prompt: "Now the tests",
			project: "p",
			machine,
			harness: "acp",
			agent: "other",
			after,
		},
		actor,
		`go:${id}`,
	)
const refused = (act: () => unknown): string => {
	try {
		act()
		return "none"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("a session that goes on from another", () => {
	it("on the same machine takes its folder and its pull request, and ends it", () => {
		const board = resting()
		board.pullRequests.seen(
			{
				repo: "acme/site",
				number: 7,
				title: "Fix",
				body: "",
				url: "https://github.com/acme/site/pull/7",
				state: "open",
				branch: "kira/m1",
			},
			6,
		)
		const next = goOn(board, "m2", "m1")
		assert.deepStrictEqual(next.goesOn, { session: "m1", here: true })
		assert.isNotNull(board.code.get("m1")?.endAskedAt)
		assert.deepStrictEqual(board.code.wentOnIn("m1"), { id: "m2", title: "Then", here: true })
		const told = board.code.toldOf("m2") ?? ""
		assert.include(told, "Person: Fix it")
		assert.include(told, "Agent: Fixed.")
		assert.include(told, "Files changed: src/a.ts")
		assert.deepStrictEqual(
			board.pullRequests.ofSession("m2").map(({ number }) => number),
			[7],
		)
		assert.deepStrictEqual(board.pullRequests.ofSession("m1"), [])
		// one opened later from that branch is the newer session's too
		assert.strictEqual(board.code.branchHeldBy("m1"), "m2")

		// its machine says the folder is the new one's: the first has none
		board.code.housed("m2", { ...worktree("m1") }, ada(21))
		assert.isNull(board.code.get("m1")?.place)

		// asked for again it is the one there is, and nothing else goes on from the first
		assert.strictEqual(goOn(board, "m2", "m1").id, "m2")
		assert.strictEqual(
			refused(() => goOn(board, "m3", "m1", WIDE)),
			"BadInput",
		)
	})

	it("keeps the pull request of a branch named for a session deleted since", () => {
		const board = resting()
		const pull = (title: string, at: number) =>
			board.pullRequests.seen(
				{
					repo: "acme/site",
					number: 7,
					title,
					body: "",
					url: "https://github.com/acme/site/pull/7",
					state: "open",
					branch: "kira/m1",
				},
				at,
			)
		const numbers = (id: string) => board.pullRequests.ofSession(id).map(({ number }) => number)
		const gone = (id: string, at: number) => {
			board.code.told(id, "ended", ada(at), at)
			board.code.edit(id, "archived", false, true, ada(at), `a:${id}`)
			board.code.purge(id, ada(at), `x:${id}`)
		}
		pull("Fix", 6)
		goOn(board, "m2", "m1")
		board.code.placed("m2", "t2", ada(21), "m2p")
		board.code.told("m2", "idle", ada(22), 22)
		goOn(board, "m3", "m2")

		gone("m1", 30)
		pull("Fix it", 31)
		assert.deepStrictEqual(numbers("m3"), [7])

		gone("m2", 32)
		pull("Fix it all", 33)
		assert.deepStrictEqual(numbers("m3"), [7])
	})

	it("elsewhere leaves it as it was, and is told its branch and all that was said before it", () => {
		const board = resting()
		const next = goOn(board, "m2", "m1", WIDE)
		assert.deepStrictEqual(next.goesOn, { session: "m1", here: false })
		assert.isNull(board.code.get("m1")?.endAskedAt)
		assert.include(board.code.toldOf("m2") ?? "", "kira/m1")
		board.code.told("m2", "ended", ada(22), 22)

		// and on to the agent service: the conversation of both comes along
		const cloud = board.code.host(
			{ id: "h1", title: "On", prompt: "And the docs", project: "p", model: "m", after: "m2" },
			ada(30),
			"h1",
		)
		assert.deepStrictEqual(cloud.goesOn, { session: "m2", here: false })
		const told = board.code.toldOf("h1") ?? ""
		assert.isBelow(told.indexOf("Person: Fix it"), told.indexOf("Person: Now the tests"))
		assert.include(told, "Person: Fix it")
	})

	it("is told what the agent service holds of one there, as the server read it", () => {
		const board = resting()
		board.code.host({ id: "h1", title: "Go", prompt: "Build", project: "p" }, ada(3), "h1")
		board.code.attach("h1", "cf_1", ada(4), "h1a")
		board.code.stood("h1", "idle", 5)
		board.code.start(
			{
				id: "m2",
				title: "Then",
				prompt: "Go",
				project: "p",
				machine: MINI,
				harness: "acp",
				after: "h1",
			},
			ada(9),
			"m2",
			null,
			"Person: Build\n\nAgent: Built.",
		)
		const told = board.code.toldOf("m2") ?? ""
		assert.include(told, "Agent: Built.")
		assert.include(told, "kira/h1")
	})

	it("is only its own person's to start, and only from one at rest", () => {
		const board = resting()
		board.machines.connect({ id: `machine_${"d".repeat(32)}`, name: "Ben's" }, person(BEN, 1))
		board.machines.saidAcp(`machine_${"d".repeat(32)}`, true)
		assert.strictEqual(
			refused(() => goOn(board, "b1", "m1", `machine_${"d".repeat(32)}`, person(BEN, 20))),
			"NotYours",
		)
		const bot = { kind: "agent", by: "agent_x", for: ADA, door: "mcp", at: 9 } as const
		assert.strictEqual(
			refused(() => goOn(board, "m2", "m1", MINI, bot)),
			"PeopleOnly",
		)
		board.code.told("m1", "working", ada(6), 6)
		assert.strictEqual(
			refused(() => goOn(board, "m2", "m1")),
			"BadInput",
		)
		assert.isUndefined(board.code.get("m2"))
		assert.isNull(board.code.get("m1")?.endAskedAt)
	})

	it("keeps someone else's code apart from the project's access", () => {
		const board = resting()
		board.pullRequests.seen(
			{
				repo: "acme/site",
				number: 3,
				title: "Theirs",
				body: "",
				url: "https://github.com/acme/site/pull/3",
				state: "open",
				branch: "theirs",
				fork: true,
			},
			2,
		)
		board.code.host(
			{
				id: "h1",
				title: "Read",
				prompt: "Read it",
				project: "p",
				base: { kind: "pull", number: 3 },
			},
			ada(3),
			"h1",
		)
		board.code.attach("h1", "cf_1", ada(4), "h1a")
		board.code.stood("h1", "idle", 5)
		const next = board.code.host(
			{
				id: "h2",
				title: "On",
				prompt: "Go on",
				project: "p",
				base: { kind: "branch", name: "main" },
				after: "h1",
			},
			ada(9),
			"h2",
			null,
			"",
		)
		assert.deepStrictEqual(next.base, board.code.get("h1")?.base)
	})
})
