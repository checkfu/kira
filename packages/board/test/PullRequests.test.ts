import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { fixedIn, GITHUB } from "../src/PullRequests.ts"
import type { PullRequestSeen } from "../src/PullRequests.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Pull requests the code host tells of, and the issues they move: forward only,
// on the project's own repository, never past a person's word.

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const REPO = "https://github.com/acme/web"
const ada = (at: number) => person(ADA, at)

/** Ada; a project on acme/web with three issues, and one on no repository with a fourth. */
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
	made.projects.edit("p1", "repo", null, REPO, ada(2), "p1r")
	made.projects.create({ id: "p2", title: "Other" }, ada(2), "p2")
	made.issues.file({ id: "i1", title: "One", project: "p1", status: "todo" }, ada(3), "i1")
	made.issues.file({ id: "i2", title: "Two", project: "p1", status: "triage" }, ada(3), "i2")
	made.issues.file({ id: "i3", title: "Three", project: "p1", status: "canceled" }, ada(3), "i3")
	made.issues.file({ id: "i4", title: "Four", project: "p2", status: "todo" }, ada(3), "i4")
	return made
}

const pull = (over: Partial<PullRequestSeen> = {}): PullRequestSeen => ({
	repo: "acme/web",
	number: 7,
	title: "Make login work",
	url: "https://github.com/acme/web/pull/7",
	state: "open",
	body: "Fixes KIR-1",
	branch: "feature",
	...over,
})

const statusOf = (made: ReturnType<typeof board>, id: string) => made.issues.get(id)?.status

describe("pull requests from the code host", () => {
	it("reads the issues a body says it fixes, under the workspace's prefix only", () => {
		assert.deepStrictEqual(
			fixedIn(
				"Fixes KIR-1, closes kir-2. Resolves: KIR-3. Fixes ABC-4. KIR-5 alone. Fixed KIR-1",
				"KIR",
			),
			[1, 2, 3],
		)
		assert.deepStrictEqual(fixedIn("fixes KIRBY-1 and prefixes KIR-2", "KIR"), [])
	})

	it("moves a fixed issue on to in progress when it opens and to done when it merges, as GitHub", () => {
		const made = board()
		assert.deepStrictEqual(made.pullRequests.seen(pull(), 100), [
			{ issue: "i1", to: "in_progress" },
		])
		assert.strictEqual(statusOf(made, "i1"), "in_progress")
		assert.deepStrictEqual(made.pullRequests.seen(pull({ state: "merged" }), 200), [
			{ issue: "i1", to: "done" },
		])
		assert.strictEqual(statusOf(made, "i1"), "done")
		const moves = made.history("issue", "i1").filter((line) => line.field === "status")
		assert.deepStrictEqual(
			moves.map((line) => [line.was, line.now, line.by, line.kind, line.door]),
			[
				["todo", "in_progress", GITHUB, "system", "system"],
				["in_progress", "done", GITHUB, "system", "system"],
			],
		)
		// it is kept with only what it is called, where, and how it stands, marked as from outside
		assert.deepStrictEqual(made.pullRequests.fixing("i1"), [
			{
				id: "acme/web#7",
				repo: "acme/web",
				number: 7,
				title: "Make login work",
				url: "https://github.com/acme/web/pull/7",
				state: "merged",
				session: null,
				outside: true,
			},
		])
	})

	it("matches the repository exactly, case aside: a different one is not kept and moves nothing", () => {
		const made = board()
		assert.deepStrictEqual(made.pullRequests.seen(pull({ repo: "acme/web-old" }), 100), [])
		assert.deepStrictEqual(made.pullRequests.seen(pull({ repo: "evil/web" }), 100), [])
		assert.strictEqual(statusOf(made, "i1"), "todo")
		assert.deepStrictEqual(made.pullRequests.fixing("i1"), [])
		assert.deepStrictEqual(made.pullRequests.seen(pull({ repo: "ACME/Web" }), 100), [
			{ issue: "i1", to: "in_progress" },
		])
	})

	it("moves only issues in a project on that repository, and never out of triage or a finished issue", () => {
		const made = board()
		assert.deepStrictEqual(
			made.pullRequests.seen(pull({ body: "Fixes KIR-2, fixes KIR-3, fixes KIR-4" }), 100),
			[],
		)
		assert.deepStrictEqual(
			["i2", "i3", "i4"].map((id) => statusOf(made, id)),
			["triage", "canceled", "todo"],
		)
		// still listed on the issues of its project it names, though it moved none
		assert.strictEqual(made.pullRequests.fixing("i2").length, 1)
		assert.strictEqual(made.pullRequests.fixing("i4").length, 0)
		// a merge does not take a canceled issue to done
		assert.deepStrictEqual(
			made.pullRequests.seen(pull({ body: "Fixes KIR-3", state: "merged" }), 200),
			[],
		)
		assert.strictEqual(statusOf(made, "i3"), "canceled")
	})

	it("never moves back: an issue in review stays when a pull request opens, and a closed one moves nothing", () => {
		const made = board()
		made.issues.edit("i1", "status", "todo", "in_review", ada(50), "rev")
		assert.deepStrictEqual(made.pullRequests.seen(pull(), 100), [])
		assert.strictEqual(statusOf(made, "i1"), "in_review")
		assert.deepStrictEqual(made.pullRequests.seen(pull({ state: "closed" }), 200), [])
		assert.strictEqual(statusOf(made, "i1"), "in_review")
	})

	it("leaves an issue a person moved since the pull request opened as they put it", () => {
		const made = board()
		made.pullRequests.seen(pull(), 100)
		made.issues.edit("i1", "status", "in_progress", "todo", ada(150), "back")
		assert.deepStrictEqual(made.pullRequests.seen(pull({ state: "merged" }), 200), [])
		assert.strictEqual(statusOf(made, "i1"), "todo")
	})

	it("moves nothing twice when the same news comes again", () => {
		const made = board()
		made.pullRequests.seen(pull(), 100)
		const before = made.history("issue", "i1").length
		made.pullRequests.seen(pull(), 110)
		made.pullRequests.seen(pull({ title: "Renamed" }), 120)
		assert.strictEqual(made.history("issue", "i1").length, before)
		assert.strictEqual(made.pullRequests.fixing("i1")[0]?.title, "Renamed")
	})

	it("puts each move back with one undo, as any change", () => {
		const made = board()
		made.pullRequests.seen(pull(), 100)
		const line = made.history("issue", "i1").find((each) => each.by === GITHUB)
		assert.isDefined(line)
		made.undo(line?.seq ?? 0, ada(150), "undo")
		assert.strictEqual(statusOf(made, "i1"), "todo")
	})

	it("ties a pull request from a session's own branch to that session, and no other", () => {
		const made = board()
		const session = made.code.host(
			{ id: "s1", title: "Fix", prompt: "Fix it", issue: "i1" },
			ada(5),
			"s1",
		)
		made.pullRequests.seen(pull({ branch: `kira/${session.id}`, body: "" }), 100)
		made.pullRequests.seen(pull({ number: 8, branch: "kira/code_nosuch", body: "" }), 100)
		assert.deepStrictEqual(
			made.pullRequests.ofSession(session.id).map((each) => each.number),
			[7],
		)
	})

	it("is named GitHub in the door's history, never a person or a bot", () => {
		const made = board()
		made.bots.connect(CLAUDE, "Claude", person(ADA, 1))
		made.pullRequests.seen(pull(), 100)
		const call: DoorCall = {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_x`,
		}
		const { get } = makeDoor(made, false)
		const activity = get({ key: "KIR-1" }, call).issue?.activity ?? []
		assert.deepStrictEqual(
			activity.filter((line) => line.did === "set the status").map((line) => [line.by, line.to]),
			[["GitHub", "in_progress"]],
		)
	})

	it("shows a bot a session's issue and the pull requests from its branch, as from outside", () => {
		const made = board()
		made.bots.connect(CLAUDE, "Claude", person(ADA, 1))
		const session = made.code.host(
			{ id: "s1", title: "Fix", prompt: "Fix it", issue: "i1" },
			ada(5),
			"s1",
		)
		const call: DoorCall = {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_x`,
		}
		const { get } = makeDoor(made, false)
		const before = get({ code: session.id }, call).code
		assert.strictEqual(before?.issue, "KIR-1")
		assert.isUndefined(before?.pullRequests)
		made.pullRequests.seen(pull({ branch: `kira/${session.id}`, body: "" }), 100)
		const after = get({ code: session.id }, call).code
		assert.deepStrictEqual(after?.pullRequests, [
			{
				number: 7,
				title: "Make login work",
				url: "https://github.com/acme/web/pull/7",
				state: "open",
			},
		])
		assert.isTrue(after?.outside)
	})
})
