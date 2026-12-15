import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { EVENT_CATALOG } from "../src/AutomationEvents.ts"
import type { Definition, EventCondition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { happensOf, STANDS } from "../src/CodeTold.ts"
import type { CheckSeen, PullRequestSeen } from "../src/PullRequests.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What happens in Code and starts an automation: coding sessions, pull requests and their checks,
// errors and deploys, each told once by the board as it comes about.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const HEAD = "a".repeat(40)
const ada = (at: number) => person(ADA, at)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
	made.projects.edit("p1", "repo", null, "https://github.com/acme/web", ada(2), "p1r")
	made.projects.create({ id: "p2", title: "Other" }, ada(2), "p2")
	made.issues.file({ id: "i1", title: "One", project: "p1", status: "todo" }, ada(3), "i1")
	return made
}

/** A board with one automation on, started by this event. */
const listening = (
	id: string,
	more: { readonly project?: string; readonly conditions?: ReadonlyArray<EventCondition> } = {},
) => {
	const event = EVENT_CATALOG.find((each) => each.id === id)
	if (event === undefined) {
		return assert.fail(`no event ${id}`)
	}
	const definition: Definition = {
		trigger: {
			kind: "event",
			on: event.on,
			when: event.when,
			...(more.project === undefined ? {} : { project: more.project }),
			conditions: [...event.implied, ...(more.conditions ?? [])],
		},
		start: "look",
		steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
		bot: BOT,
		budget: 25,
	}
	const made = board()
	made.automations.create({ id: "a1", title: "Listens" }, ada(4), "a1")
	const saved = made.automations.saveDraft("a1", 0, definition, ada(5), "d1")
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(6), "on")
	made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
	return made
}

type Made = ReturnType<typeof board>
const started = (made: Made) => made.automations.runs("a1").length
const input = (made: Made): Schema.Json =>
	Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(
		made.automations.work().start[0]?.input,
	)

const session = (made: Made) => {
	made.code.host(
		{ id: "h1", title: "Fix login", prompt: "Fix it", model: "sonnet", project: "p1", issue: "i1" },
		ada(10),
		"k1",
	)
	made.code.attach("h1", "run_1", ada(11), "k2")
}

const pull = (more: Partial<PullRequestSeen> = {}): PullRequestSeen => ({
	repo: "acme/web",
	number: 7,
	title: "Make login work",
	url: "https://github.com/acme/web/pull/7",
	state: "open",
	body: "Fixes KIR-1",
	branch: "feature",
	head: HEAD,
	...more,
})

const check = (more: Partial<CheckSeen> = {}): CheckSeen => ({
	repo: "acme/web",
	sha: HEAD,
	name: "test",
	status: "completed",
	conclusion: "failure",
	url: "https://github.com/acme/web/runs/1",
	...more,
})

describe("what happens in Code and starts an automation", () => {
	it("tells of a session's end once, whichever way it stood and ended", () => {
		const over = STANDS.filter((now) => happensOf("working", now).includes("ended"))
		assert.deepStrictEqual(over, [
			"finished",
			"failed",
			"stopped",
			"at_budget",
			"timed_out",
			"refused",
			"closed",
		])
		for (const was of over) {
			for (const now of STANDS) {
				assert.deepStrictEqual(happensOf(was, now), [], `${was} to ${now}`)
			}
		}
		assert.deepStrictEqual(happensOf("starting", "not_started"), ["failed"])
	})

	it("starts one run when a coding session ends, given its issue's key and why it ended", () => {
		const made = listening("code_session.ended", { project: "p1" })
		session(made)
		made.code.stood("h1", "working", 20)
		made.code.stood("h1", "idle", 30)
		assert.strictEqual(started(made), 0)
		made.code.finished("h1", 40, "finished")
		made.code.finished("h1", 50, "finished")
		assert.strictEqual(started(made), 1)
		assert.deepInclude(input(made), {
			type: "code_session",
			change: "ended",
			title: "Fix login",
			ended_why: "finished",
			issue_key: "KIR-1",
			link: "/code/h1",
		})
	})

	it("starts when a session waits on its person, and not for one in another project", () => {
		const made = listening("code_session.asked")
		session(made)
		made.code.stood("h1", "working", 20)
		made.code.stood("h1", "waiting", 30)
		assert.strictEqual(started(made), 1)
		const other = listening("code_session.asked", { project: "p2" })
		session(other)
		other.code.stood("h1", "waiting", 30)
		assert.strictEqual(started(other), 0)
	})

	it("starts one run when a pull request's check fails, marked outside, naming the check", () => {
		const made = listening("pull_request.check_failed", {
			project: "p1",
			conditions: [{ field: "check", is: "test" }],
		})
		made.pullRequests.seen(pull(), 20)
		made.pullRequests.checked(check({ name: "lint" }), 30)
		made.pullRequests.checked(check({ status: "in_progress", conclusion: null }), 31)
		assert.strictEqual(started(made), 0)
		made.pullRequests.checked(check(), 40)
		// sent again, and one the host said before it: the same failure
		made.pullRequests.checked(check(), 41)
		made.pullRequests.checked(check({ conclusion: "success" }), 35)
		assert.strictEqual(started(made), 1)
		assert.strictEqual(made.automations.runs("a1")[0]?.outside, true)
		assert.deepInclude(input(made), {
			type: "pull_request",
			change: "check_failed",
			check: "test",
			number: 7,
			issue_key: "KIR-1",
			fixes: ["KIR-1"],
			link: "https://github.com/acme/web/pull/7",
		})
		// run again and failing again is another failure
		made.pullRequests.checked(check({ status: "in_progress", conclusion: null }), 50)
		made.pullRequests.checked(check(), 60)
		assert.strictEqual(started(made), 2)
	})

	it("starts once as a pull request opens, merges or closes, however often the host says so", () => {
		for (const [id, state] of [
			["pull_request.opened", "open"],
			["pull_request.merged", "merged"],
			["pull_request.closed", "closed"],
		] as const) {
			const made = listening(id)
			made.pullRequests.seen(pull(), 20)
			made.pullRequests.seen(pull({ title: "Renamed" }), 21)
			made.pullRequests.seen(pull({ state }), 30)
			made.pullRequests.seen(pull({ state }), 31)
			assert.strictEqual(started(made), 1, id)
		}
		// one on a repository no project has is not kept, and starts nothing
		const made = listening("pull_request.opened")
		made.pullRequests.seen(pull({ repo: "acme/other" }), 20)
		assert.strictEqual(started(made), 0)
	})

	it("starts from a new deploy, and from a new kind of error", () => {
		const deployed = listening("deploy.created")
		deployed.deploys.seen([
			{ worker: "api", version: "v1", tag: "", message: "", at: 20 },
			{ worker: "api", version: "v1", tag: "", message: "", at: 21 },
		])
		assert.strictEqual(started(deployed), 1)
		assert.deepInclude(input(deployed), { type: "deploy", worker: "api", version: "v1" })

		const broken = listening("error.created")
		const seen = { source: "api", release: "v1", name: "TypeError", message: "no", text: "" }
		broken.errors.seen([
			{ ...seen, stack: "at a (a.js:1:1)", at: 20 },
			{ ...seen, stack: "at a (a.js:1:1)", at: 21 },
		])
		assert.strictEqual(started(broken), 1)
	})

	it("can't be turned on to wait for what never happens to a thing", () => {
		const made = board()
		made.automations.create({ id: "a1", title: "Listens" }, ada(4), "a1")
		const steps = {
			start: "look",
			steps: { look: { kind: "agent", prompt: "Look.", next: null } },
			bot: BOT,
			budget: 25,
		} as const
		const merged = made.automations.saveDraft(
			"a1",
			0,
			{
				...steps,
				trigger: { kind: "event", on: "issue", when: { kind: "happens", event: "merged" } },
			},
			ada(5),
			"d1",
		)
		assert.strictEqual(merged.problems.length, 1)
		const changed = made.automations.saveDraft(
			"a1",
			1,
			{ ...steps, trigger: { kind: "event", on: "pull_request", when: { kind: "any" } } },
			ada(6),
			"d2",
		)
		assert.strictEqual(changed.problems.length, 1)
	})
})
