import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { NewCodeSession } from "../src/CodeSessions.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { event } from "./events.ts"
import { memory } from "./sqlite.ts"

// A conversation a person had with an agent on their own machine, gone on from in kira (C26). It is
// theirs alone until they bring it here, so who may do that is what these hold.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at = 10) => person(ADA, at)
const MINI = `machine_${"b".repeat(32)}`

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, ada(1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.projects.create(
		{ id: "p", title: "Launch", repo: "https://github.com/acme/site" },
		ada(1),
		"p1",
	)
	board.machines.connect({ id: MINI, name: "Studio" }, ada(1))
	board.machines.saidAcp(MINI, true)
	const open = (id: string, more: Partial<NewCodeSession> = {}, actor: Actor = ada(20)) =>
		board.code.start(
			{
				id,
				title: "Fix the login",
				project: "p",
				machine: MINI,
				harness: "acp",
				agent: "codex",
				agentName: "Codex",
				conversation: "one",
				...more,
			},
			actor,
			`open:${id}:${actor.at}`,
		)
	return { board, open }
}
const refused = (act: () => unknown): string => {
	try {
		act()
		return "none"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}
/** The words of a refusal; "" where there was none. */
const refusedWith = (act: () => unknown): string => {
	try {
		act()
		return ""
	} catch (error) {
		return isRefused(error) ? error.message : String(error)
	}
}

describe("a conversation from before kira", () => {
	it("is opened in the project's own folder, and beginning from no branch", () => {
		const { board, open } = setUp()
		const session = open("s1")
		assert.strictEqual(session.title, "Fix the login")
		assert.isNull(session.prompt)
		assert.isNull(session.base)
		assert.deepStrictEqual(board.code.openedIn("s1"), { conversation: "one", inPlace: true })
	})

	it("is brought here by the person whose machine it is on, and nobody else", () => {
		const { board, open } = setUp()
		assert.strictEqual(
			refused(() => open("s1", {}, person(BEN, 20))),
			"NotYours",
		)
		assert.strictEqual(
			refused(() =>
				open("s1", {}, { by: "agent_a", kind: "agent", for: ADA, door: "mcp", at: 20 }),
			),
			"PeopleOnly",
		)
		assert.isUndefined(board.code.get("s1"))
	})

	it("needs its agent and its project, and takes no other place to begin from", () => {
		const { open } = setUp()
		for (const more of [
			{ project: null },
			{ base: { kind: "branch", name: "next" } },
		] satisfies ReadonlyArray<Partial<NewCodeSession>>) {
			assert.strictEqual(
				refused(() => open("s1", more)),
				"BadInput",
			)
		}
	})

	it("is one session while that is not over: opened again, it is that one", () => {
		const { board, open } = setUp()
		open("s1")
		assert.strictEqual(open("s2").id, "s1")
		assert.isUndefined(board.code.get("s2"))
		// another agent's by the same name is another conversation
		assert.strictEqual(open("s3", { agent: "claude" }).id, "s3")
		board.code.placed("s1", "t1", ada(21), "s1p")
		board.code.told("s1", "ended", ada(22), 22)
		assert.strictEqual(open("s4", {}, ada(23)).id, "s4")
	})

	it("is gone on with in the session that was archived before its machine began it", () => {
		const { board, open } = setUp()
		open("s1")
		board.code.edit("s1", "archived", false, true, ada(21), "s1a")
		// its machine is never told of it, so nothing would ever end it
		assert.deepStrictEqual(board.code.onMachine(MINI), [])
		const why = refusedWith(() => open("s2", {}, ada(22)))
		assert.include(why, "Fix the login")
		assert.include(why, "Restore")
		board.code.edit("s1", "archived", true, false, ada(23), "s1r")
		assert.strictEqual(open("s3", {}, ada(24)).id, "s1")
	})

	it("is not opened a second time while the first session is still ending", () => {
		const { board, open } = setUp()
		open("s1")
		board.code.placed("s1", "t1", ada(21), "s1p")
		board.code.said("s1", [event(1, "user.message", "Fix it")], ada(21))
		board.code.told("s1", "idle", ada(22), 22)
		// one that goes on from it there takes its place, in the same folder, and it is asked to end
		board.code.start(
			{
				id: "s2",
				title: "Then",
				prompt: "Now the tests",
				project: "p",
				machine: MINI,
				harness: "acp",
				agent: "claude",
				after: "s1",
			},
			ada(23),
			"s2",
		)
		assert.deepStrictEqual(board.code.openedIn("s2"), { conversation: null, inPlace: true })
		assert.strictEqual(
			refused(() => open("s3", {}, ada(24))),
			"BadInput",
		)
	})
})
