import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import {
	FILED_A_DAY,
	groupIdOf,
	issueIdOf,
	KEPT,
	NEW_A_MINUTE,
	SAMPLES_A_RELEASE,
	WINDOW,
} from "../src/Errors.ts"
import type { Seen } from "../src/Errors.ts"
import { fingerprintOf } from "../src/ErrorPrints.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const T0 = 1_800_000_000_000

const board = () => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", person(ADA, 1))
	return { ...made, sql }
}

const STACK =
	"TypeError: x\n    at loadUser (src/users.ts:41:12)\n    at handle (src/routes.ts:8:5)"

const seen = (more: Partial<Seen> = {}): Seen => ({
	source: "api",
	release: "v1",
	name: "TypeError",
	message: "Cannot read 'id' of user ada@example.com",
	stack: STACK,
	text: "GET https://api.test/users?token=abc123",
	at: T0,
	...more,
})

const idOf = (more: Partial<Seen> = {}) => {
	const error = seen(more)
	return groupIdOf(error.source, fingerprintOf(error))
}

const tagOf = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

/** Ten in the window that starts then. */
const ten = (at: number, more: Partial<Seen> = {}) =>
	Array.from({ length: 10 }, (_, index) => seen({ at: at + index, ...more }))

describe("errors from the team's own Worker", () => {
	it("group by kind, titled by name and function, opened by the board itself", () => {
		const { errors, history } = board()
		errors.seen([seen(), seen({ at: T0 + 1, stack: STACK.replace(":41:12", ":50:1") })])
		const group = errors.get(idOf())
		assert.strictEqual(group?.title, "TypeError in loadUser")
		assert.strictEqual(group?.state, "open")
		assert.deepStrictEqual(
			errors.list().map((each) => each.id),
			[idOf()],
		)
		const [line] = history("error", idOf())
		assert.deepStrictEqual(
			[line?.field, line?.by, line?.kind, line?.door],
			["created", "errors", "system", "system"],
		)
	})

	it("count by release and ten minutes, and keep five scrubbed samples a release", () => {
		const { errors } = board()
		errors.seen(Array.from({ length: 7 }, (_, index) => seen({ at: T0 + index })))
		errors.seen([seen({ at: T0 + WINDOW, release: "v2" })])
		assert.deepStrictEqual(
			errors.counts(idOf(), T0 + WINDOW).map((each) => [each.release, each.count]),
			[
				["v2", 1],
				["v1", 7],
			],
		)
		const samples = errors.samples(idOf())
		assert.strictEqual(samples.filter((each) => each.release === "v1").length, SAMPLES_A_RELEASE)
		// scrubbed before they were kept: the message and the text both
		for (const sample of samples) {
			assert.notInclude(sample.message, "ada@example.com")
			assert.notInclude(sample.text, "abc123")
		}
	})

	it("past a source's cap on new kinds, put the rest in one overflow group", () => {
		const { errors } = board()
		const kinds = Array.from({ length: NEW_A_MINUTE + 5 }, (_, index) =>
			seen({ stack: "", message: `kind ${"x".repeat(index + 1)} failed`, at: T0 + index }),
		)
		errors.seen(kinds)
		const groups = errors.list()
		assert.strictEqual(groups.filter((each) => !each.overflow).length, NEW_A_MINUTE)
		const [overflow] = groups.filter((each) => each.overflow)
		assert.strictEqual(errors.counts(overflow?.id ?? "", T0).at(0)?.count, 5)
		// another source has its own caps
		errors.seen([seen({ source: "web", at: T0 + 100 })])
		assert.isDefined(errors.get(idOf({ source: "web" })))
	})

	it("follow their states: resolved by hand opens again when seen, ignored stays", () => {
		const { errors } = board()
		errors.seen([seen()])
		const id = idOf()
		assert.strictEqual(
			tagOf(() => errors.edit(id, "state", "open", "open", person(ADA, T0 + 1), "k0")),
			"BadInput",
		)
		errors.edit(id, "state", "open", "resolved", person(ADA, T0 + 1), "k1")
		assert.deepStrictEqual([errors.get(id)?.how, errors.get(id)?.resolvedRelease], ["hand", "v1"])
		errors.seen([seen({ at: T0 + 2, release: "v2" })])
		assert.deepStrictEqual(
			[errors.get(id)?.state, errors.get(id)?.opened, errors.get(id)?.how],
			["open", 2, null],
		)
		errors.edit(id, "state", "open", "ignored", person(ADA, T0 + 3), "k2")
		errors.seen([seen({ at: T0 + 4 })])
		assert.strictEqual(errors.get(id)?.state, "ignored")
		assert.strictEqual(
			tagOf(() => errors.edit(id, "state", "ignored", "resolved", person(ADA, T0 + 5), "k3")),
			"BadInput",
		)
	})

	it("are assigned to a member and put in a project, each a line that undoes", () => {
		const { errors, projects, undo, history } = board()
		projects.create({ id: "p1", title: "Launch" }, person(ADA, 2), "kp")
		errors.seen([seen()])
		const id = idOf()
		errors.edit(id, "assignee", null, ADA, person(ADA, T0 + 1), "ka")
		errors.edit(id, "project", null, "p1", person(ADA, T0 + 2), "kp1")
		assert.deepStrictEqual([errors.get(id)?.assignee, errors.get(id)?.project], [ADA, "p1"])
		assert.strictEqual(
			tagOf(() =>
				errors.edit(id, "assignee", ADA, "nobody@example.com", person(ADA, T0 + 3), "kb"),
			),
			"BadInput",
		)
		const last = history("error", id).at(-1)
		undo(last?.seq ?? 0, person(ADA, T0 + 4), "ku")
		assert.isNull(errors.get(id)?.project ?? null)
	})

	it("take a hand-over whole or not at all", () => {
		const { errors } = board()
		const bad = { ...seen(), source: "" }
		assert.strictEqual(
			tagOf(() => errors.seen([seen(), bad])),
			"BadInput",
		)
		assert.deepStrictEqual(errors.list(), [])
	})

	it("forget counts and samples past thirty days", () => {
		const { errors } = board()
		errors.seen([seen()])
		errors.seen([seen({ at: T0 + KEPT, release: "v2" })])
		errors.forgetOld(T0 + KEPT + WINDOW)
		assert.deepStrictEqual(
			errors.counts(idOf(), T0 + KEPT).map((each) => each.release),
			["v2"],
		)
		assert.deepStrictEqual(
			errors.samples(idOf()).map((each) => each.release),
			["v2"],
		)
	})

	describe("on the clock", () => {
		it("marks a spike once a window, and files an issue for it in triage, by the board", () => {
			const made = board()
			const { errors, issues } = made
			errors.seen(ten(T0))
			const id = idOf()
			errors.edit(id, "assignee", null, ADA, person(ADA, T0 + 1), "k-assign")
			const tended = errors.tend(T0 + WINDOW + 5)
			assert.deepStrictEqual(tended, { spiked: 1, filed: 1, failed: 0 })
			const group = errors.get(id)
			assert.strictEqual(group?.spikeWindow, T0)
			assert.strictEqual(group?.issue, issueIdOf(id, 1))
			const issue = issues.get(issueIdOf(id, 1))
			assert.strictEqual(issue?.title, "Error: TypeError in loadUser")
			assert.strictEqual(issue?.status, "triage")
			assert.strictEqual(issue?.assignee, ADA)
			assert.strictEqual(issue?.parent, null)
			// the body links the group and says nothing an error said
			assert.include(issue?.description, `/error/${id}`)
			assert.notInclude(issue?.description, "ada@example.com")
			assert.notInclude(issue?.description, "token")
			assert.strictEqual(made.history("issue", issueIdOf(id, 1))[0]?.by, "errors")
			// whoever has the group hears the issue is theirs
			assert.deepStrictEqual(
				made.notices.inbox(ADA).entries.map((entry) => [entry.subject, entry.reason]),
				[[issueIdOf(id, 1), "assigned"]],
			)
			// once a window
			assert.deepStrictEqual(errors.tend(T0 + WINDOW + 6), { spiked: 0, filed: 0, failed: 0 })
			// a person can put it back, as any line
			const filedLine = made.history("issue", issueIdOf(id, 1))[0]
			assert.strictEqual(
				tagOf(() => made.undo(filedLine?.seq ?? 0, person(ADA, T0 + WINDOW + 7), "k-undo")),
				"ran",
			)
			assert.isTrue(issues.get(issueIdOf(id, 1))?.archived)
		})

		it("needs ten, and five times the group's usual window over the last day", () => {
			const { errors } = board()
			errors.seen(Array.from({ length: 9 }, (_, index) => seen({ at: T0 + index })))
			assert.strictEqual(errors.tend(T0 + WINDOW).spiked, 0)
			// four a window all the last day: twelve is not five times that
			const usual = Array.from({ length: 576 }, (_, index) =>
				seen({ name: "RangeError", at: T0 + WINDOW - 24 * 60 * 60_000 + index * 150_000 }),
			)
			errors.seen(usual.slice(0, 400))
			errors.seen(usual.slice(400))
			errors.seen(
				Array.from({ length: 12 }, (_, index) =>
					seen({ name: "RangeError", at: T0 + WINDOW + index }),
				),
			)
			assert.strictEqual(errors.tend(T0 + 2 * WINDOW).spiked, 0)
			errors.seen(
				Array.from({ length: 8 }, (_, index) =>
					seen({ name: "RangeError", at: T0 + WINDOW + 20 + index }),
				),
			)
			assert.strictEqual(errors.tend(T0 + 2 * WINDOW + 1).spiked, 1)
		})

		it("posts in an open issue's thread once a day, files nothing more while it's open, and files again once the group reopens", () => {
			const { errors, issues, messages } = board()
			const id = idOf()
			errors.seen(ten(T0))
			errors.tend(T0 + WINDOW)
			errors.seen(ten(T0 + WINDOW))
			assert.deepStrictEqual(errors.tend(T0 + 2 * WINDOW), { spiked: 1, filed: 0, failed: 0 })
			errors.seen(ten(T0 + 2 * WINDOW))
			errors.tend(T0 + 3 * WINDOW)
			const thread = messages.thread("issue", issueIdOf(id, 1))
			assert.strictEqual(thread.length, 1)
			assert.include(thread[0]?.body, "spiked again")
			assert.strictEqual(thread[0]?.author, "errors")
			// its issue done, the group still open: a spike files nothing
			issues.edit(
				issueIdOf(id, 1),
				"status",
				"triage",
				"done",
				person(ADA, T0 + 3 * WINDOW + 1),
				"k-done",
			)
			errors.seen(ten(T0 + 3 * WINDOW))
			assert.deepStrictEqual(errors.tend(T0 + 4 * WINDOW), { spiked: 1, filed: 0, failed: 0 })
			// resolved, seen again, it opens a second time, and its next spike files a new issue
			errors.edit(id, "state", "open", "resolved", person(ADA, T0 + 4 * WINDOW + 1), "k-res")
			errors.seen(ten(T0 + 4 * WINDOW + 2))
			assert.strictEqual(errors.get(id)?.opened, 2)
			assert.deepStrictEqual(errors.tend(T0 + 5 * WINDOW), { spiked: 1, filed: 1, failed: 0 })
			assert.strictEqual(errors.get(id)?.issue, issueIdOf(id, 2))
		})

		it("files at most ten issues a day; past that a spike is only its line", () => {
			const { errors } = board()
			const names = Array.from({ length: FILED_A_DAY + 1 }, (_, index) => `Failure${index}`)
			errors.seen(names.flatMap((name) => ten(T0, { name })))
			assert.deepStrictEqual(errors.tend(T0 + WINDOW), {
				spiked: FILED_A_DAY + 1,
				filed: FILED_A_DAY,
				failed: 0,
			})
		})

		it("tells whoever has a group, resolved by hand, that it came back", () => {
			const { errors, notices } = board()
			const id = idOf()
			errors.seen([seen()])
			errors.edit(id, "assignee", null, ADA, person(ADA, T0 + 1), "k-a")
			errors.edit(id, "state", "open", "resolved", person(ADA, T0 + 2), "k-r")
			errors.seen([seen({ at: T0 + 3 })])
			const [entry] = notices.inbox(ADA).entries
			assert.strictEqual(entry?.subjectType, "error")
			assert.strictEqual(entry?.subject, id)
			assert.strictEqual(entry?.reason, "regressed")
			assert.strictEqual(entry?.title, "TypeError in loadUser")
		})

		it("an ignored group spikes and files nothing", () => {
			const { errors } = board()
			const id = idOf()
			errors.seen(ten(T0))
			errors.edit(id, "state", "open", "ignored", person(ADA, T0 + 20), "k-ign")
			assert.deepStrictEqual(errors.tend(T0 + WINDOW), { spiked: 1, filed: 0, failed: 0 })
		})

		it("forgets counts and samples past thirty days", () => {
			const { errors } = board()
			errors.seen([seen()])
			errors.tend(T0 + KEPT + WINDOW)
			assert.deepStrictEqual(errors.counts(idOf(), T0 + KEPT), [])
			assert.deepStrictEqual(errors.samples(idOf()), [])
		})
	})
})
