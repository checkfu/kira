import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import type { PullCommentSeen } from "../src/PullComments.ts"
import { fixedIn, GITHUB } from "../src/PullRequests.ts"
import type { CheckSeen, PullRequestSeen } from "../src/PullRequests.ts"
import { isRefused } from "../src/Refused.ts"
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
const checksOn = (made: ReturnType<typeof board>) => made.pullRequests.fixing("i1")[0]?.checks

const move = (to: "in_review" | "todo") => ({ _tag: "Move" as const, to })

const tag = (work: () => void) => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "ran"
}

const ownKey = (letters: string) => letters.toUpperCase() === "KIR"

describe("pull requests from the code host", () => {
	it("reads the issues a body says it fixes, under the workspace's prefix only", () => {
		assert.deepStrictEqual(
			fixedIn(
				"Fixes KIR-1, closes kir-2. Resolves: KIR-3. Fixes ABC-4. KIR-5 alone. Fixed KIR-1",
				ownKey,
			),
			[1, 2, 3],
		)
		assert.deepStrictEqual(fixedIn("fixes KIRBY-1 and prefixes KIR-2", ownKey), [])
		// a prefix the workspace had still names its issues
		assert.deepStrictEqual(
			fixedIn("Fixes OLD-7 and fixes KIR-8, fixes NEW-9", (letters) =>
				["OLD", "KIR"].includes(letters.toUpperCase()),
			),
			[7, 8],
		)
	})

	// the code host promises no order: an edit from before the merge can come after it
	it("keeps a merged pull request merged when an older delivery comes late", () => {
		const made = board()
		made.rules.set("pr_merged", null, { _tag: "Move", to: "done" }, ada(5), "r0")
		made.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, ada(5), "r1")
		made.pullRequests.seen(pull({ told: 10 }), 100)
		made.pullRequests.seen(pull({ state: "merged", told: 30 }), 200)
		const stood = made.pullRequests.fixing("i1")
		const pulse = made.pulse()
		// older by its time, and one that says no time at all
		for (const late of [pull({ title: "Old", told: 20 }), pull({ title: "Old" })]) {
			assert.deepStrictEqual(made.pullRequests.seen(late, 300), [])
		}
		assert.deepStrictEqual(made.pullRequests.fixing("i1"), stood)
		// nothing was written, so nothing happened that an automation or a watch would hear
		assert.strictEqual(made.pulse(), pulse)
		assert.strictEqual(statusOf(made, "i1"), "done")
		// its title edited after the merge is still taken
		made.pullRequests.seen(pull({ state: "merged", title: "New", told: 40 }), 400)
		assert.strictEqual(made.pullRequests.fixing("i1")[0]?.title, "New")
	})

	it("keeps one closed when an older delivery comes late, and opens it when it is opened again", () => {
		const made = board()
		made.pullRequests.seen(pull({ told: 10 }), 100)
		made.pullRequests.seen(pull({ state: "closed", told: 30 }), 200)
		made.pullRequests.seen(pull({ told: 20 }), 300)
		assert.strictEqual(made.pullRequests.fixing("i1")[0]?.state, "closed")
		made.pullRequests.seen(pull({ told: 40 }), 400)
		assert.strictEqual(made.pullRequests.fixing("i1")[0]?.state, "open")
	})

	it("moves a fixed issue on to in progress when it opens and to done when it merges, as GitHub", () => {
		const made = board()
		made.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, ada(5), "r0")
		made.rules.set("pr_merged", null, { _tag: "Move", to: "done" }, ada(6), "r0m")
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
				checks: null,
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
		made.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, ada(5), "r0")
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
		made.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, ada(5), "r0")
		made.pullRequests.seen(pull(), 100)
		made.issues.edit("i1", "status", "in_progress", "todo", ada(150), "back")
		assert.deepStrictEqual(made.pullRequests.seen(pull({ state: "merged" }), 200), [])
		assert.strictEqual(statusOf(made, "i1"), "todo")
	})

	it("does as a person set the rules: for everywhere, and for one project in its place", () => {
		const made = board()
		made.rules.set("pr_opened", null, { _tag: "Off" }, ada(10), "r1")
		made.pullRequests.seen(pull(), 100)
		assert.strictEqual(statusOf(made, "i1"), "todo")
		made.rules.set("pr_opened", "p1", move("in_review"), ada(110), "r2")
		made.pullRequests.seen(pull(), 120)
		assert.strictEqual(statusOf(made, "i1"), "in_review")
		// back to what everywhere says, then everywhere back to the usual
		made.rules.set("pr_opened", "p1", null, ada(130), "r3")
		assert.deepStrictEqual(made.rules.does("pr_opened", "p1"), { _tag: "Off" })
		made.rules.set("pr_opened", null, null, ada(140), "r4")
		// the usual is off now: nothing moves unless a person sets it
		assert.deepStrictEqual(made.rules.does("pr_opened", "p1"), { _tag: "Off" })
	})

	it("moves an issue on when a draft asks for a review, only once that rule is set", () => {
		const made = board()
		made.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, ada(5), "r0")
		made.pullRequests.seen(pull(), 100)
		made.pullRequests.seen(pull({ ready: true }), 110)
		assert.strictEqual(statusOf(made, "i1"), "in_progress")
		made.rules.set("pr_ready", null, { _tag: "Move", to: "in_review" }, person(ADA, 115), "r1")
		made.pullRequests.seen(pull({ ready: true }), 120)
		assert.strictEqual(statusOf(made, "i1"), "in_review")
	})

	it("takes an issue back when its pull request closes unmerged, once set, and on again when it reopens", () => {
		const made = board()
		made.rules.set("pr_closed", null, { _tag: "Move", to: "todo" }, ada(10), "r1")
		made.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, ada(5), "r0")
		made.pullRequests.seen(pull(), 100)
		// another open one still fixes it: closing the first stops nothing
		made.pullRequests.seen(pull({ number: 8 }), 105)
		made.pullRequests.seen(pull({ state: "closed" }), 110)
		assert.strictEqual(statusOf(made, "i1"), "in_progress")
		made.pullRequests.seen(pull({ number: 8, state: "closed" }), 120)
		assert.strictEqual(statusOf(made, "i1"), "todo")
		// told again that it is closed, it moves nothing; opened again, it starts again
		made.pullRequests.seen(pull({ number: 8, state: "closed" }), 125)
		made.pullRequests.seen(pull({ number: 8 }), 130)
		assert.strictEqual(statusOf(made, "i1"), "in_progress")
		assert.strictEqual(made.history("issue", "i1").at(-1)?.by, GITHUB)
	})

	it("refuses a status a rule can't move to, and a project that isn't here", () => {
		const made = board()
		assert.strictEqual(
			tag(() => made.rules.set("pr_opened", null, { _tag: "Move", to: "canceled" }, ada(1), "a")),
			"BadInput",
		)
		assert.strictEqual(
			tag(() => made.rules.set("pr_opened", "gone", { _tag: "Off" }, ada(1), "b")),
			"NotFound",
		)
	})

	it("moves nothing twice when the same news comes again", () => {
		const made = board()
		made.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, ada(5), "r0")
		made.pullRequests.seen(pull(), 100)
		const before = made.history("issue", "i1").length
		made.pullRequests.seen(pull(), 110)
		made.pullRequests.seen(pull({ title: "Renamed" }), 120)
		assert.strictEqual(made.history("issue", "i1").length, before)
		assert.strictEqual(made.pullRequests.fixing("i1")[0]?.title, "Renamed")
	})

	it("puts each move back with one undo, as any change", () => {
		const made = board()
		made.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, ada(5), "r0")
		made.pullRequests.seen(pull(), 100)
		const line = made.history("issue", "i1").find((each) => each.by === GITHUB)
		assert.isDefined(line)
		made.undo(line?.seq ?? 0, ada(150), "undo")
		assert.strictEqual(statusOf(made, "i1"), "todo")
	})

	it("moves an issue once the last of the pull requests one session opened for it merges", () => {
		const made = board()
		made.rules.set("pr_merged", null, { _tag: "Move", to: "done" }, ada(5), "r0m")
		const session = made.code.host({ id: "s1", title: "Fix", prompt: "Fix it" }, ada(6), "s1")
		const ours = { branch: `kira/${session.id}` }
		made.pullRequests.seen(pull(ours), 100)
		made.pullRequests.seen(pull({ ...ours, number: 8 }), 100)
		// somebody else's, still open, holds nothing back
		made.pullRequests.seen(pull({ number: 9 }), 100)
		assert.deepStrictEqual(made.pullRequests.seen(pull({ ...ours, state: "merged" }), 200), [])
		assert.strictEqual(statusOf(made, "i1"), "todo")
		assert.deepStrictEqual(
			made.pullRequests.seen(pull({ ...ours, number: 8, state: "merged" }), 300),
			[{ issue: "i1", to: "done" }],
		)
	})

	it("goes by the one that merged, where the last of a session's pull requests closes without merging", () => {
		const made = board()
		made.rules.set("pr_merged", null, { _tag: "Move", to: "done" }, ada(5), "r0m")
		made.rules.set("pr_closed", null, { _tag: "Move", to: "backlog" }, ada(5), "r0c")
		const session = made.code.host({ id: "s1", title: "Fix", prompt: "Fix it" }, ada(6), "s1")
		const [api, web] = [7, 8].map((number) => ({ branch: `kira/${session.id}`, number }))
		made.pullRequests.seen(pull(api), 100)
		made.pullRequests.seen(pull(web), 100)
		assert.deepStrictEqual(made.pullRequests.seen(pull({ ...api, state: "merged" }), 200), [])
		assert.deepStrictEqual(made.pullRequests.seen(pull({ ...web, state: "closed" }), 300), [
			{ issue: "i1", to: "done" },
		])
	})

	it("waits for none on a repository that was taken off its project", () => {
		const made = board()
		made.rules.set("pr_merged", null, { _tag: "Move", to: "done" }, ada(5), "r0m")
		const more = "https://github.com/acme/api"
		made.projects.edit("p1", "more_repos", null, more, ada(5), "p1m")
		const session = made.code.host({ id: "s1", title: "Fix", prompt: "Fix it" }, ada(6), "s1")
		const branch = `kira/${session.id}`
		const api = { repo: "acme/api", url: "https://github.com/acme/api/pull/7" }
		made.pullRequests.seen(pull({ branch }), 100)
		made.pullRequests.seen(pull({ branch, ...api }), 100)
		made.projects.edit("p1", "more_repos", more, null, ada(150), "p1n")
		assert.deepStrictEqual(made.pullRequests.seen(pull({ branch, state: "merged" }), 200), [
			{ issue: "i1", to: "done" },
		])
	})

	it("takes an issue back where one closes that opened after the session's other had merged", () => {
		const made = board()
		made.rules.set("pr_closed", null, { _tag: "Move", to: "backlog" }, ada(5), "r0c")
		const session = made.code.host({ id: "s1", title: "Fix", prompt: "Fix it" }, ada(6), "s1")
		const branch = `kira/${session.id}`
		made.rules.set("pr_merged", null, { _tag: "Off" }, ada(7), "r0m")
		made.pullRequests.seen(pull({ branch, number: 7, state: "merged" }), 100)
		made.rules.set("pr_merged", null, { _tag: "Move", to: "done" }, ada(150), "r1m")
		made.pullRequests.seen(pull({ branch, number: 8 }), 200)
		assert.deepStrictEqual(
			made.pullRequests.seen(pull({ branch, number: 8, state: "closed" }), 300),
			[{ issue: "i1", to: "backlog" }],
		)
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
		made.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, ada(5), "r0")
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

	it("says each session's open pull request: its number, where it is, and how its checks stand", () => {
		const made = board()
		const HEAD = "a".repeat(40)
		const session = made.code.host({ id: "s1", title: "Fix", prompt: "Fix it" }, ada(5), "s1")
		// one from the session's branch, one from no session's, and one merged since
		made.pullRequests.seen(pull({ branch: `kira/${session.id}`, head: HEAD }), 100)
		made.pullRequests.seen(
			pull({ number: 8, url: "https://github.com/acme/web/pull/8", branch: "feature" }),
			200,
		)
		made.pullRequests.seen(
			pull({
				number: 9,
				url: "https://github.com/acme/web/pull/9",
				state: "merged",
				branch: `kira/${session.id}`,
			}),
			300,
		)
		assert.deepStrictEqual(made.pullRequests.sessionPulls(), [
			{ session: "s1", number: 7, url: "https://github.com/acme/web/pull/7", checks: null },
		])
		// its checks, once the code host has told of one
		made.pullRequests.checked(
			{
				repo: "acme/web",
				sha: HEAD,
				name: "test",
				status: "completed",
				conclusion: "failure",
				url: null,
			},
			310,
		)
		assert.deepStrictEqual(made.pullRequests.sessionPulls(), [
			{ session: "s1", number: 7, url: "https://github.com/acme/web/pull/7", checks: "failing" },
		])
	})

	describe("its checks", () => {
		const HEAD = "a".repeat(40)
		const NEXT = "b".repeat(40)
		const check = (over: Partial<CheckSeen> = {}): CheckSeen => ({
			repo: "acme/web",
			sha: HEAD,
			name: "test",
			status: "completed",
			conclusion: "success",
			url: "https://github.com/acme/web/runs/1",
			...over,
		})

		it("keeps a check run on the pull request whose head it ran on, and says how they stand together", () => {
			const made = board()
			made.pullRequests.seen(pull({ head: HEAD }), 100)
			assert.isNull(checksOn(made))
			assert.strictEqual(
				made.pullRequests.checked(check({ status: "in_progress", conclusion: null }), 110),
				1,
			)
			assert.strictEqual(checksOn(made)?.state, "running")
			made.pullRequests.checked(check({ name: "lint", conclusion: "failure" }), 120)
			assert.strictEqual(checksOn(made)?.state, "failing")
			made.pullRequests.checked(check({ name: "lint", conclusion: "success" }), 130)
			made.pullRequests.checked(check(), 140)
			assert.deepStrictEqual(checksOn(made), {
				state: "passing",
				runs: [
					{ name: "lint", state: "passed", url: "https://github.com/acme/web/runs/1" },
					{ name: "test", state: "passed", url: "https://github.com/acme/web/runs/1" },
				],
			})
		})

		it("keeps none on another commit, another repository, or a pull request it never heard of", () => {
			const made = board()
			made.pullRequests.seen(pull({ head: HEAD }), 100)
			assert.strictEqual(made.pullRequests.checked(check({ sha: NEXT }), 110), 0)
			assert.strictEqual(made.pullRequests.checked(check({ repo: "evil/web" }), 110), 0)
			assert.strictEqual(made.pullRequests.checked(check({ sha: "not a sha" }), 110), 0)
			assert.isNull(checksOn(made))
		})

		it("drops the checks of an old head once the pull request moves on", () => {
			const made = board()
			made.pullRequests.seen(pull({ head: HEAD }), 100)
			made.pullRequests.checked(check({ conclusion: "failure" }), 110)
			made.pullRequests.seen(pull({ head: NEXT }), 120)
			assert.isNull(checksOn(made))
			// a late word of the old head is not kept
			assert.strictEqual(made.pullRequests.checked(check(), 130), 0)
			made.pullRequests.checked(check({ sha: NEXT }), 140)
			assert.strictEqual(checksOn(made)?.state, "passing")
		})

		it("keeps the newest word of a check when words come out of order", () => {
			const made = board()
			made.pullRequests.seen(pull({ head: HEAD }), 100)
			made.pullRequests.checked(check({ conclusion: "failure" }), 200)
			made.pullRequests.checked(check({ status: "queued", conclusion: null }), 150)
			assert.strictEqual(checksOn(made)?.state, "failing")
		})

		it("shows a check's link only when it goes to GitHub", () => {
			const made = board()
			made.pullRequests.seen(pull({ head: HEAD }), 100)
			made.pullRequests.checked(check({ url: "https://evil.example/run" }), 110)
			assert.isNull(checksOn(made)?.runs[0]?.url)
		})

		it("tells a bot how a session's pull request's checks stand, and which failed", () => {
			const made = board()
			made.bots.connect(CLAUDE, "Claude", person(ADA, 1))
			const session = made.code.host(
				{ id: "s1", title: "Fix", prompt: "Fix it", issue: "i1" },
				ada(5),
				"s1",
			)
			made.pullRequests.seen(pull({ branch: `kira/${session.id}`, head: HEAD }), 100)
			made.pullRequests.checked(check({ name: "lint", conclusion: "failure" }), 110)
			made.pullRequests.checked(check(), 110)
			const call: DoorCall = {
				actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
				link: (path) => `https://app.example${path}`,
				newId: (type) => `${type}_x`,
			}
			const { get } = makeDoor(made, false)
			assert.deepStrictEqual(get({ code: session.id }, call).code?.pullRequests?.[0]?.checks, {
				state: "failing",
				failed: ["lint"],
			})
		})
	})

	it("keeps when it first heard a pull request merged, whatever it hears of it after", () => {
		const sql = memory()
		const kept = makeBoard(sql)
		kept.people.join(ADA, "Ada", person(ADA, 1))
		kept.projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
		kept.projects.edit("p1", "repo", null, REPO, ada(2), "p1r")
		kept.pullRequests.seen(pull(), 100)
		kept.pullRequests.seen(pull({ state: "merged" }), 200)
		kept.pullRequests.seen(pull({ state: "merged", title: "Renamed after" }), 300)
		assert.deepStrictEqual(sql.all("SELECT at, merged_at AS mergedAt FROM code_changes"), [
			{ at: 300, mergedAt: 200 },
		])
	})

	it("lists the open ones of every project, the last changed first, with their session and issues", () => {
		const made = board()
		made.projects.create({ id: "p3", title: "Api", code: true }, ada(2), "p3")
		made.projects.edit("p3", "repo", null, "https://github.com/acme/api", ada(2), "p3r")
		// two projects on one repository: only the one set up for Code can start a session
		made.projects.create({ id: "p4", title: "Web app", code: true }, ada(2), "p4")
		made.projects.edit("p4", "repo", null, REPO, ada(2), "p4r")
		made.issues.file({ id: "i5", title: "Five", project: "p1", status: "todo" }, ada(3), "i5")
		const session = made.code.host({ id: "s1", title: "Login", prompt: "Go" }, ada(4), "s1")
		const body = "Fixes KIR-5 and fixes KIR-1"
		made.pullRequests.seen(pull({ body, branch: `kira/${session.id}`, told: 900 }), 100)
		made.pullRequests.seen(pull({ number: 8, body: "", author: "bea", told: 100 }), 200)
		// one in another project's repository, whose branch the host gave no usable name for
		made.pullRequests.seen(pull({ repo: "acme/api", number: 2, body: "", branch: "-x" }), 300)
		made.pullRequests.seen(pull({ number: 9 }), 300)
		made.pullRequests.seen(pull({ number: 9, state: "merged" }), 400)
		const { open, more } = made.pullRequests.listed()
		assert.deepStrictEqual(
			open.map(({ pullRequest, author, changedAt, from, fixes, startsIn }) => [
				pullRequest.id,
				author,
				changedAt,
				from,
				fixes.map((issue) => issue.number),
				startsIn,
			]),
			[
				["acme/web#7", null, 900, { id: "s1", title: "Login", owner: ADA }, [1, 5], "p4"],
				["acme/api#2", null, 300, null, [], null],
				["acme/web#8", "bea", 100, null, [], "p4"],
			],
		)
		assert.isFalse(more)
		// the merged one is still counted among those the host told of
		assert.strictEqual(made.pullRequests.told(), 4)
		// an issue purged since is left out, not the pull request
		made.issues.edit("i5", "archived", false, true, ada(450), "archive")
		made.issues.purge("i5", ada(500), "gone")
		assert.deepStrictEqual(
			made.pullRequests.listed().open[0]?.fixes.map((issue) => issue.title),
			["One"],
		)
	})

	it("opens one by its id, merged or not, with how its project merges", () => {
		const made = board()
		made.pullRequests.seen(pull({ body: "Fixes KIR-1", author: "bea" }), 100)
		made.pullRequests.seen(pull({ state: "merged", author: "bea" }), 200)
		const one = made.pullRequests.one("Acme/Web#7")
		assert.strictEqual(one?.pullRequest.state, "merged")
		assert.strictEqual(one?.author, "bea")
		assert.isUndefined(made.pullRequests.one("acme/web#70"))
		assert.strictEqual(made.pullRequests.mergedBy("acme/web"), "squash")
		made.projects.edit("p1", "merge_method", null, "rebase", ada(300), "p1m")
		assert.strictEqual(made.pullRequests.mergedBy("acme/web"), "rebase")
	})

	it("takes what its members last said of it, and nobody else's word, for its review", () => {
		const made = board()
		made.pullRequests.seen(pull({ author: "bea" }), 100)
		const review = () => made.pullRequests.listed().open[0]?.review
		const said = (id: number, author: string, over: Partial<PullCommentSeen>) =>
			made.pullComments.heard(
				{
					repo: "acme/web",
					number: 7,
					id: `review:${id}`,
					author,
					writer: "member",
					verdict: "approved",
					body: "",
					path: null,
					line: null,
					url: null,
					did: "written",
					...over,
				},
				200 + id,
			)
		assert.isNull(review())
		said(1, "stranger", { writer: "other" })
		said(2, "checker[bot]", { writer: "bot" })
		said(3, "cy", { verdict: "commented", body: "Looking" })
		assert.isNull(review())
		said(4, "cy", {})
		assert.strictEqual(review(), "approved")
		said(5, "dee", { verdict: "changes_requested", body: "Not yet" })
		assert.strictEqual(review(), "changes_requested")
		// the one who asked is content now
		said(6, "dee", {})
		assert.strictEqual(review(), "approved")
		assert.lengthOf(made.pullComments.on("acme/web#7"), 6)
	})

	it("says there are more than the hundred it lists", () => {
		const made = board()
		for (let number = 1; number <= 101; number++) {
			made.pullRequests.seen(pull({ number, body: "" }), number)
		}
		const { open, more } = made.pullRequests.listed()
		assert.isTrue(more)
		assert.strictEqual(open.length, 100)
		assert.strictEqual(open[0]?.pullRequest.number, 101)
	})

	it("pages through tied changes even if a newer pull request arrives", () => {
		const made = board()
		for (let number = 1; number <= 103; number++) {
			made.pullRequests.seen(pull({ number, body: "" }), 200)
		}
		const call: DoorCall = {
			actor: ada(300),
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_x`,
		}
		const { get } = makeDoor(made, false)
		const first = get({ pulls: true }, call).pulls
		assert.isDefined(first)
		const after = first.cursor ?? assert.fail("Missing the next page of open pull requests")
		made.pullRequests.seen(pull({ number: 104, body: "" }), 300)
		const last = get({ pulls: true, after }, call).pulls
		assert.isDefined(last)
		assert.lengthOf(last.open, 3)
		assert.isFalse(last.more)
		assert.isUndefined(last.cursor)
		assert.sameMembers(
			[...first.open, ...last.open].map((row) => row.number),
			Array.from({ length: 103 }, (_, i) => i + 1),
		)
		assert.throws(() => get({ pulls: true, after: "not a cursor" }, call), /cursor/u)
	})

	it("lists them for a bot, whose session is then one that read words from outside", () => {
		const made = board()
		made.pullRequests.seen(pull({ author: "bea" }), 100)
		const call: DoorCall = {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_x`,
		}
		const marked = () => made.bots.marked(CLAUDE, call.actor.at) !== undefined
		assert.isFalse(marked())
		assert.deepStrictEqual(makeDoor(made, false).get({ pulls: true }, call).pulls, {
			open: [
				{
					number: 7,
					title: "Make login work",
					url: "https://github.com/acme/web/pull/7",
					state: "open",
					repo: "acme/web",
					author: "bea",
					fixes: ["KIR-1"],
				},
			],
			more: false,
			outside: true,
		})
		assert.isTrue(marked())
	})
})
