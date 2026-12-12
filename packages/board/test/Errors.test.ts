import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { groupIdOf, KEPT, NEW_A_MINUTE, SAMPLES_A_RELEASE, WINDOW } from "../src/Errors.ts"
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
})
