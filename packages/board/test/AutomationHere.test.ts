import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import type { Definition, Trigger } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { isRefused } from "../src/Refused.ts"
import { rows } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Automations as a record sees them: run on it by hand, and watching it.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at = 10) => person(ADA, at)

const doing = (trigger: Trigger): Definition => ({
	trigger,
	start: "look",
	steps: { look: { kind: "agent", prompt: "Look at {{trigger.body.key}}.", next: null } },
	bot: BOT,
	budget: 100,
})

/** Makes an automation under this id, which is its name too, and turns it on. */
const turnedOn = (made: Board, id: string, trigger: Trigger) => {
	made.automations.create({ id, title: id }, ada(3), `c:${id}`)
	const saved = made.automations.saveDraft(id, 0, doing(trigger), ada(4), `d:${id}`)
	assert.deepStrictEqual(saved.problems, [], id)
	made.automations.turnOn(id, 1, saved.digest, {}, ada(5), `o:${id}`)
}

const Body = Schema.fromJsonString(
	Schema.Struct({ type: Schema.String, title: Schema.String, key: Schema.optional(Schema.String) }),
)

/** What a run was started with, as it is kept. */
const inputOf = (db: Sql, run: string) =>
	rows(db, Schema.Struct({ input: Body }), "SELECT input FROM automation_runs WHERE id = ?", run)[0]
		?.input

const board = (db = memory()) => {
	const made = makeBoard(db)
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, ada(1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.projects.create({ id: "p1", title: "Launch" }, ada(2), "p1")
	made.issues.file({ id: "i1", title: "The app is slow", project: "p1" }, ada(2), "i1")
	made.issues.file({ id: "i2", title: "Elsewhere" }, ada(2), "i2")
	made.channels.create({ id: "c1", title: "launch" }, ada(2), "c1")
	made.channels.create({ id: "c2", title: "general" }, ada(2), "c2")
	return made
}

const named = (list: ReadonlyArray<{ readonly id: string }>) => list.map(({ id }) => id)

const whyRefused = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "done"
}

describe("an automation run by hand on a record", () => {
	it("is given the record as its trigger's body, and is for the person who ran it", () => {
		const db = memory()
		const made = board(db)
		turnedOn(made, "split", { kind: "manual", on: "issue" })
		const ran = made.automations.runNow("split", ada(20), "r1", { record: "i1" })
		assert.strictEqual(ran.outcome, "admitted")
		const run = ran.outcome === "admitted" ? ran.run : ""
		const input = inputOf(db, run)
		assert.strictEqual(input?.title, "The app is slow")
		assert.strictEqual(input?.type, "issue")
		assert.match(input?.key ?? "", /-1$/u)
		assert.strictEqual(made.automations.run(run)?.forPerson, ADA)
		assert.isFalse(made.automations.run(run)?.outside)
	})

	it("needs one of its type, and one that takes none is given none", () => {
		const made = board()
		turnedOn(made, "split", { kind: "manual", on: "issue" })
		turnedOn(made, "plain", { kind: "manual" })
		const run = (id: string, record?: string) =>
			whyRefused(() =>
				made.automations.runNow(
					id,
					ada(20),
					`r:${id}:${record ?? ""}`,
					record === undefined ? {} : { record },
				),
			)
		assert.strictEqual(run("split"), "NotAllowedHere")
		assert.strictEqual(run("split", "p1"), "NotFound")
		assert.strictEqual(run("plain", "i1"), "NotAllowedHere")
		assert.strictEqual(run("plain"), "done")
		assert.strictEqual(run("split", "i1"), "done")
	})

	it("tries a draft on the newest record of its type", () => {
		const db = memory()
		const made = board(db)
		turnedOn(made, "split", { kind: "manual", on: "project" })
		const tried = made.automations.runNow("split", ada(20), "t1", { dry: true })
		const run = tried.outcome === "admitted" ? tried.run : ""
		const input = inputOf(db, run)
		assert.strictEqual(input?.title, "Launch")
	})

	it("marks its run as from outside when the record is", () => {
		const made = board()
		const stranger = {
			...actorOf(ADA, BOT, "mcp", 6),
			untrusted: true,
			outside: true,
		}
		made.issues.file({ id: "i3", title: "From elsewhere" }, stranger, "i3")
		turnedOn(made, "split", { kind: "manual", on: "issue" })
		const ran = made.automations.runNow("split", ada(20), "r1", { record: "i3" })
		assert.isTrue(made.automations.run(ran.outcome === "admitted" ? ran.run : "")?.outside)
	})
})

describe("a record a teammate runs one on", () => {
	it("counts as words from outside for the run, which acts as somebody else", () => {
		const made = board()
		turnedOn(made, "split", { kind: "manual", on: "issue" })
		turnedOn(made, "plain", { kind: "manual" })
		const outside = (id: string, how: { readonly record?: string }, who: string, at: number) => {
			const ran = made.automations.runNow(id, person(who, at), `r${at}`, how)
			assert.strictEqual(ran.outcome, "admitted")
			const run = ran.outcome === "admitted" ? ran.run : ""
			made.automations.ended(run, "done", 0, at)
			assert.strictEqual(made.automations.run(run)?.forPerson, ADA)
			return made.automations.run(run)?.outside
		}
		assert.isTrue(outside("split", { record: "i1" }, BOB, 20))
		assert.isFalse(outside("split", { record: "i1" }, ADA, 21))
		// he gives this one no words
		assert.isFalse(outside("plain", {}, BOB, 22))
	})
})

describe("the automations for a record", () => {
	it("are those run on its type, and those that watch it, in its project or in it", () => {
		const made = board()
		turnedOn(made, "any issue", { kind: "event", on: "issue" })
		turnedOn(made, "done", {
			kind: "event",
			on: "issue",
			project: "p1",
			when: { kind: "changed", field: "status" },
			conditions: [{ field: "status", is: "done" }],
		})
		turnedOn(made, "split", { kind: "manual", on: "issue" })
		turnedOn(made, "to do", {
			kind: "queue",
			view: "lake_issues",
			filters: [{ column: "project", op: "eq", value: "p1" }],
			on: ["issue"],
		})
		turnedOn(made, "said", {
			kind: "event",
			on: "message",
			when: { kind: "created" },
			conditions: [{ field: "home", is: "c1" }],
		})
		turnedOn(made, "plain", { kind: "manual" })

		// a status it doesn't have now is one it may have next
		const one = made.automations.onRecord("issue", "i1", 30)
		assert.deepStrictEqual(named(one.runs), ["split"])
		assert.deepStrictEqual(named(one.watches), ["any issue", "done", "to do"])
		assert.deepStrictEqual(named(made.automations.onRecord("issue", "i2", 30).watches), [
			"any issue",
		])
		assert.deepStrictEqual(named(made.automations.onRecord("channel", "c1", 30).watches), ["said"])
		assert.deepStrictEqual(named(made.automations.onRecord("channel", "c2", 30).watches), [])

		made.automations.turnOff("split", ada(31), "off")
		assert.deepStrictEqual(named(made.automations.onRecord("issue", "i1", 32).runs), [])
	})

	it("are none for a doc that another one's condition names, and one for its own", () => {
		const made = board()
		for (const id of ["d1", "d2"]) {
			made.docs.create({ id, title: id }, ada(2), id)
		}
		turnedOn(made, "this doc", {
			kind: "event",
			on: "doc",
			when: { kind: "changed" },
			conditions: [{ field: "id", is: "d1" }],
		})
		assert.deepStrictEqual(named(made.automations.onRecord("doc", "d1", 30).watches), ["this doc"])
		assert.deepStrictEqual(named(made.automations.onRecord("doc", "d2", 30).watches), [])
	})
})
