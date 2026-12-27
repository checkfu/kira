import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { branchOf, HOSTED_SLOTS } from "../src/CodeSessions.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Delegating an issue to a bot that lives in kira starts a coding session on it; a session
// that ends without a pull request that fixes the issue leaves the issue without its bot.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const REX = `agent_${"b".repeat(32)}`
const OUTSIDE = `agent_${"c".repeat(32)}`
const REPO = "https://github.com/acme/web"
const HOST = { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d".repeat(64) }
const ada = (at: number) => person(ADA, at)

/** Ada and Ben; a project on a repository with an issue assigned to Ben; Ada's bots Max and Rex, made. */
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
	made.projects.edit("p1", "repo", null, REPO, ada(2), "p1r")
	made.issues.file(
		{ id: "i1", title: "Make login work", project: "p1", status: "todo", assignee: BEN },
		ada(3),
		"i1",
	)
	made.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "Small pull requests." },
		ada(4),
		null,
	)
	made.hosted.made(MAX, HOST, 5)
	made.hosted.make({ id: REX, name: "Rex", emoji: "🐕", instructions: "" }, ada(4), null)
	made.hosted.made(REX, { ...HOST, agent: "agent_host_2", keyDigest: "e".repeat(64) }, 5)
	return made
}
type Made = ReturnType<typeof board>
const delegate = (made: Made, to: string | null, at: number, issue = "i1") =>
	made.issues.edit(
		issue,
		"delegate",
		made.issues.get(issue)?.delegate ?? null,
		to,
		ada(at),
		`d${at}`,
	)
const sessionsOn = (made: Made, issue = "i1") =>
	made.code
		.list(null, { issue }, { take: 20 })
		.entries.flatMap((each) => made.code.get(each.id) ?? [])
/** The session's run starts and the host says it is over. */
const runs = (made: Made, session: string, at: number) => {
	made.code.attach(session, `run_${session}`, ada(at), `a${at}`)
	return made.code.finished(session, at + 1, "finished")
}

describe("delegating an issue to a bot that lives in kira", () => {
	it("starts one session on the issue for the person who delegated, told the bot's instructions", () => {
		const made = board()
		delegate(made, MAX, 10)
		const [session, ...more] = sessionsOn(made)
		assert.deepStrictEqual(more, [])
		assert.deepStrictEqual(
			[session?.owner, session?.issue, session?.project, session?.title],
			[ADA, "i1", "p1", "Make login work"],
		)
		assert.include(session?.prompt ?? "", "Fixes KIR-1")
		assert.deepStrictEqual(session?.sentWith, {
			kira: { kind: "delegated", line: "KIR-1 was given to Max" },
		})
		assert.include(
			session?.prompt ?? "",
			"Max's instructions from its person:\nSmall pull requests.",
		)
		// the issue moves on as it does for a session started by hand, and keeps its people
		const issue = made.issues.get("i1")
		assert.deepStrictEqual(
			[issue?.status, issue?.assignee, issue?.delegate],
			["in_progress", BEN, MAX],
		)
		// sent again with the same key, it starts no second
		made.issues.edit("i1", "delegate", null, MAX, ada(10), "d10")
		assert.strictEqual(sessionsOn(made).length, 1)
	})

	it("starts none for a bot signed in from outside, nor when a bot delegates at the door", () => {
		const made = board()
		made.bots.connect(OUTSIDE, "Outside", ada(6))
		delegate(made, OUTSIDE, 10)
		assert.deepStrictEqual([made.issues.get("i1")?.delegate, sessionsOn(made).length], [OUTSIDE, 0])
		// a bot hands it to Max at the door: named on the issue, and no session
		const door = makeDoor(made, true)
		const call: DoorCall = {
			actor: made.bots.admit(ADA, OUTSIDE, "mcp", 20),
			link: (path) => path,
			newId: (type) => `${type}_1`,
		}
		const result = door.act(
			{ command: "IssueDelegate", input: { issue: "KIR-1", agent: "Max" }, key: "k" },
			call,
		)
		assert.include(result.done, "No run was started")
		assert.deepStrictEqual([made.issues.get("i1")?.delegate, sessionsOn(made).length], [MAX, 0])
	})

	it("starts no session on an issue with no repository to work in: the delegation stands, and the bot is woken in a chat instead", () => {
		const made = board()
		made.issues.file({ id: "i2", title: "Loose", status: "todo" }, ada(3), "i2")
		delegate(made, MAX, 10, "i2")
		assert.deepStrictEqual(
			[made.issues.get("i2")?.delegate, sessionsOn(made, "i2").length],
			[MAX, 0],
		)
		// no notice that nothing started: something did
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
		assert.strictEqual(made.delegations.wake(11).length, 1)
	})

	it("queues past a person's slots as a session started by hand does", () => {
		const made = board()
		for (let n = 0; n < HOSTED_SLOTS; n += 1) {
			made.code.host({ id: `s${n}`, title: "Go", prompt: "Build", model: "m" }, ada(6), `s${n}`)
			made.code.attach(`s${n}`, `run_s${n}`, ada(7), `a${n}`)
		}
		delegate(made, MAX, 10)
		assert.strictEqual(sessionsOn(made).length, 1)
		// it is there, and not handed out to start while her slots are taken
		assert.deepStrictEqual(made.code.unstarted(10), [])
	})
})

describe("a session a person starts from an issue", () => {
	const started = (made: Made, id: string, at: number, issue = "i1") =>
		made.code.host({ id, title: "Mine", prompt: "KIR-1", model: "m", issue }, ada(at), id)

	it("is listed on the issue, and leaves its status, assignee and delegate as they are", () => {
		const made = board()
		started(made, "code_mine", 10)
		assert.deepStrictEqual(
			made.code.list(null, { issue: "i1" }, { take: 20 }).entries.map((each) => each.id),
			["code_mine"],
		)
		const issue = made.issues.get("i1")
		assert.deepStrictEqual([issue?.status, issue?.assignee, issue?.delegate], ["todo", BEN, null])
	})

	it("holds back no bot the issue is given to, and its end takes the issue from none", () => {
		const made = board()
		started(made, "code_mine", 10)
		delegate(made, MAX, 11)
		assert.strictEqual(sessionsOn(made).length, 2)
		started(made, "code_after", 12)
		runs(made, "code_after", 20)
		assert.strictEqual(made.issues.get("i1")?.delegate, MAX)
	})

	it("works on an issue that stands: one that is archived or gone is refused, and a start sent again is not", () => {
		const made = board()
		started(made, "code_mine", 10)
		made.issues.edit("i1", "archived", false, true, ada(11), "x")
		assert.throws(() => started(made, "code_late", 12), /archived or gone/u)
		assert.throws(() => started(made, "code_none", 13, "nope"), /archived or gone/u)
		assert.strictEqual(started(made, "code_mine", 10).id, "code_mine")
	})
})

describe("a delegated session that ends", () => {
	it("without a pull request that fixes the issue: the bot no longer has it, and no inbox row says so", () => {
		const made = board()
		delegate(made, MAX, 10)
		const [session] = sessionsOn(made)
		runs(made, session?.id ?? "", 20)
		assert.strictEqual(made.issues.get("i1")?.delegate, null)
		// Ben, who has the issue, hears nothing of the ending: his row is his assignment alone
		assert.deepStrictEqual(
			made.notices
				.inbox(BEN)
				.entries.filter((each) => each.subject === "i1")
				.map((each) => [each.reasons, each.count, each.excerpt]),
			[[["assigned"], 1, null]],
		)
		// said over again by the host, nothing more is told
		made.code.finished(session?.id ?? "", 30, "finished")
		assert.deepStrictEqual(
			made.notices
				.inbox(BEN)
				.entries.filter((each) => each.subject === "i1")
				.map((each) => [each.reasons, each.count]),
			[[["assigned"], 1]],
		)
		const [clear] = made
			.history("issue", "i1")
			.filter((line) => line.field === "delegate" && line.now === null)
		assert.deepStrictEqual([clear?.was, clear?.kind], [MAX, "system"])
	})

	it("tells nobody in the inbox when it ends: not its owner, not the issue's assignee", () => {
		const made = board()
		delegate(made, MAX, 10)
		const [session] = sessionsOn(made)
		runs(made, session?.id ?? "", 20)
		// Ada started it by delegating; the session's finish is no inbox row of hers
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
		// Ben has the issue: his row there is his assignment, and nothing of the ending
		assert.deepStrictEqual(
			made.notices.inbox(BEN).entries.map((each) => [each.subjectType, each.subject, each.reasons]),
			[["issue", "i1", ["assigned"]]],
		)
	})

	it("lists nothing that its bot let it go, whoever has it after", () => {
		const rowOf = (made: ReturnType<typeof board>) =>
			made.notices.inbox(BEN).entries.map((each) => [each.reasons, each.excerpt])
		const letGo = () => {
			const made = board()
			delegate(made, MAX, 10)
			const [session] = sessionsOn(made)
			runs(made, session?.id ?? "", 20)
			assert.deepStrictEqual(rowOf(made), [[["assigned"], null]])
			return made
		}
		const again = letGo()
		delegate(again, MAX, 30)
		assert.deepStrictEqual(rowOf(again), [[["assigned"], null]])
		const moved = letGo()
		moved.issues.edit("i1", "assignee", BEN, ADA, ada(30), "moved")
		// it is Ada's now: Ben's assignment is no news any more
		assert.deepStrictEqual(moved.notices.inbox(BEN).entries, [])
	})

	it("lists nothing when the session and the issue are both theirs, said over again or not", () => {
		const made = board()
		made.issues.file(
			{ id: "i2", title: "Make logout work", project: "p1", status: "todo", assignee: ADA },
			ada(6),
			"i2",
		)
		delegate(made, MAX, 10, "i2")
		const [session] = sessionsOn(made, "i2")
		runs(made, session?.id ?? "", 20)
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
		// said over again by the host, still nothing
		made.code.finished(session?.id ?? "", 30, "finished")
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
	})

	it("with one: the bot keeps it and nothing is told", () => {
		const made = board()
		delegate(made, MAX, 10)
		const [session] = sessionsOn(made)
		made.pullRequests.seen(
			{
				repo: "acme/web",
				number: 7,
				title: "Make login work",
				url: "https://github.com/acme/web/pull/7",
				state: "open",
				body: "Fixes KIR-1",
				branch: branchOf(session?.id ?? ""),
			},
			15,
		)
		runs(made, session?.id ?? "", 20)
		assert.strictEqual(made.issues.get("i1")?.delegate, MAX)
		assert.deepStrictEqual(
			made.notices.inbox(BEN).entries.filter((each) => each.reason === "unassigned"),
			[],
		)
	})

	it("after a person gave it to another bot: the newer delegation is kept", () => {
		const made = board()
		delegate(made, MAX, 10)
		const [first] = sessionsOn(made)
		made.code.attach(first?.id ?? "", "run_first", ada(11), "a11")
		// Ada changes her mind while Max's session runs: no second session while one is going
		delegate(made, REX, 12)
		assert.strictEqual(sessionsOn(made).length, 1)
		made.code.finished(first?.id ?? "", 20, "finished")
		// Rex was named after that session began: a newer word, which stays, and nobody is told
		assert.strictEqual(made.issues.get("i1")?.delegate, REX)
		assert.deepStrictEqual(
			made.notices
				.inbox(BEN)
				.entries.filter((each) => (each.excerpt ?? "").includes("no longer has it")),
			[],
		)
	})
})
