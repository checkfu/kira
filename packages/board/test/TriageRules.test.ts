import { assert, describe, it } from "vitest"
import { acted } from "../src/ActRun.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import { isRefused } from "../src/Refused.ts"
import { onTriage } from "../src/TriageOrder.ts"
import type { NewTriageRule, RuleSets } from "../src/TriageRules.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Triage's rules: tried in order on a new issue that waits there, the first that matches the last
// one tried unless it says to go on; and who is on triage, a week each.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const BOT = `agent_${"c".repeat(32)}`
const WEEK = 7 * 86_400_000
/** Monday 2026-12-14, 17:00 in UTC */
const NOW = Date.UTC(2026, 11, 14, 17)
const ada = (at = NOW) => person(ADA, at)

const NOTHING: RuleSets = {
	assignee: null,
	labels: [],
	priority: null,
	project: null,
	status: null,
}
const rule = (automation: string, change: Partial<NewTriageRule>): NewTriageRule => ({
	automation,
	title: automation,
	bot: BOT,
	conditions: [],
	sets: { ...NOTHING, priority: "low" },
	after: "stop",
	...change,
})
const crashes = rule("crashes", {
	conditions: [{ field: "title", contains: "crash" }],
	sets: {
		assignee: { _tag: "OnTriage" },
		labels: ["l_bug"],
		priority: "urgent",
		project: "p1",
		status: "todo",
	},
})
const everything = rule("everything", {})

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, ada(1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.projects.create({ id: "p1", title: "Launch" }, ada(2), "p1")
	made.labels.create({ id: "l_bug", name: "Bug" }, ada(2), "l1")
	made.labels.create({ id: "l_web", name: "Web" }, ada(2), "l2")
	return made
}

/** Files an issue and runs what it started, step by step as the runner does; which automations ran. */
const filed = (
	made: Board,
	id: string,
	title: string,
	status: "triage" | "backlog" = "triage",
): ReadonlyArray<string> => {
	const at = NOW + 60_000
	made.issues.file({ id, title, status, labels: ["l_web"] }, ada(at), id)
	const door = makeDoor(made)
	return made.automations.list().flatMap(({ id: automation }) => {
		const run = made.automations.runs(automation).find((each) => each.state === "queued")
		if (run === undefined) {
			return []
		}
		made.automations.started(run.id, `checkfu_${run.id}`, at)
		let step = made.automations.version(automation, 1)?.definition.start ?? null
		while (step !== null) {
			const doing = made.automations.actingFor(run.id, automation, step)
			const key = made.issues.get(id)?.number
			const input = JSON.parse(
				JSON.stringify(doing?.input).replaceAll("{{trigger.body.key}}", `KIR-${key}`),
			)
			const came =
				doing === undefined
					? undefined
					: acted(made, door, run.id, doing, input, `${run.id}:${step}`, at, `${run.id}${step}`)
			const at_ = made.automations.version(automation, 1)?.definition.steps[step]
			const onward = at_?.kind === "act" ? at_ : undefined
			// a step that says where to go when it is refused goes there, as the runner does
			if (came?._tag === "Refused" && onward?.failed !== undefined) {
				step = onward.failed
				continue
			}
			assert.strictEqual(came?._tag, "Done", JSON.stringify(came))
			step = onward?.next ?? null
		}
		made.automations.ended(run.id, "done", 0, at)
		return [automation]
	})
}

const why = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "done"
}

describe("a new issue in Triage", () => {
	it("is given what the first rule it matches sets, and no more", () => {
		const made = board()
		made.triage.takeTurns([BOB, ADA], ada(), "turns")
		made.triage.add(crashes, ada(), "r1")
		made.triage.add(everything, ada(), "r2")
		assert.deepStrictEqual(filed(made, "i1", "The app has a crash"), ["crashes"])
		const issue = made.issues.get("i1")
		assert.deepStrictEqual(
			[issue?.status, issue?.priority, issue?.assignee, issue?.project, issue?.labels],
			["todo", "urgent", BOB, "p1", ["l_bug", "l_web"]],
		)
		assert.deepStrictEqual(filed(made, "i2", "A question"), ["everything"])
		// it was not told to leave, so it waits
		assert.deepStrictEqual(
			[made.issues.get("i2")?.status, made.issues.get("i2")?.priority],
			["triage", "low"],
		)
		// filed past Triage: no rule of its
		assert.deepStrictEqual(filed(made, "i3", "Another crash", "backlog"), [])
	})

	// SEEN 2026-12-19 (KIR-1369): with nobody taking turns, a rule giving it to whoever is on triage
	// failed at that step, so nothing after it was set and the issue stayed in Triage
	it("with nobody on triage, keeps its assignee and is given the rest the rule sets", () => {
		const made = board()
		made.triage.add(crashes, ada(), "r1")
		assert.deepStrictEqual(filed(made, "i1", "The app has a crash"), ["crashes"])
		const issue = made.issues.get("i1")
		assert.deepStrictEqual(
			[issue?.status, issue?.priority, issue?.assignee, issue?.project, issue?.labels],
			["todo", "urgent", null, "p1", ["l_bug", "l_web"]],
		)
	})

	it("shows each thing a rule set in its activity, and a person can undo it", () => {
		const made = board()
		made.triage.takeTurns([BOB], ada(), "turns")
		made.triage.add(crashes, ada(), "r1")
		filed(made, "i1", "A crash")
		const set = made.activity("issue", "i1").filter((line) => line.by === BOT)
		assert.sameMembers(
			set.map((line) => line.field),
			["labels", "priority", "assignee", "project", "status"],
		)
		const assigned = set.find((line) => line.field === "assignee")
		assert.deepStrictEqual([assigned?.was, assigned?.now, assigned?.for], [null, BOB, ADA])
		made.undo(assigned?.seq ?? 0, ada(NOW + 120_000), "u1")
		assert.isNull(made.issues.get("i1")?.assignee)
	})

	it("goes on past one marked so, in the order the rules are put", () => {
		const made = board()
		made.triage.takeTurns([ADA], ada(), "turns")
		made.triage.add({ ...crashes, after: "continue" }, ada(), "r1")
		made.triage.add(everything, ada(), "r2")
		assert.sameMembers([...filed(made, "i1", "A crash")], ["crashes", "everything"])
		const [first, second] = made.triage.shown(NOW).rules
		assert.deepStrictEqual([first?.automation, second?.automation], ["crashes", "everything"])
		made.triage.arrange(
			[
				{ automation: "everything", after: "stop" },
				{ automation: "crashes", after: "stop" },
			],
			ada(),
			"o1",
		)
		assert.deepStrictEqual(filed(made, "i2", "A crash"), ["everything"])
		assert.strictEqual(
			why(() => made.triage.arrange([{ automation: "everything", after: "stop" }], ada(), "o2")),
			"Changed",
		)
	})

	it("is tried against no rule turned off or taken away", () => {
		const made = board()
		made.triage.takeTurns([ADA], ada(), "turns")
		made.triage.add(crashes, ada(), "r1")
		made.triage.add(everything, ada(), "r2")
		made.automations.turnOff("crashes", ada(), "off")
		assert.deepStrictEqual(filed(made, "i1", "A crash"), ["everything"])
		const left = made.triage.remove("everything", ada(), "gone")
		assert.deepStrictEqual(
			left.rules.map(({ automation, on }) => [automation, on]),
			[["crashes", false]],
		)
		assert.isTrue(made.automations.get("everything")?.archived)
		assert.deepStrictEqual(filed(made, "i2", "A question"), [])
	})

	it("added again with its key is one rule, and one that sets nothing is none", () => {
		const made = board()
		made.triage.add(everything, ada(), "r1")
		assert.lengthOf(made.triage.add(everything, ada(), "r1").rules, 1)
		assert.strictEqual(
			why(() => made.triage.add(rule("empty", { sets: NOTHING }), ada(), "r2")),
			"BadInput",
		)
		assert.isUndefined(made.automations.get("empty"))
	})
})

const all = () => true

describe("who is on triage", () => {
	it("takes a week each, Monday to Sunday, and goes round", () => {
		const rota = { people: [ADA, BOB], from: NOW }
		const sunday = Date.UTC(2026, 11, 20, 23, 59)
		assert.deepStrictEqual(
			[NOW, sunday, sunday + 60_000, NOW + 2 * WEEK].map((at) => onTriage(rota, all, at)),
			[ADA, ADA, BOB, ADA],
		)
	})
	it("is never one who left, and nobody when nobody takes turns", () => {
		assert.strictEqual(
			onTriage({ people: [ADA, BOB], from: NOW }, (each) => each === BOB, NOW),
			BOB,
		)
		assert.isNull(onTriage({ people: [ADA], from: NOW }, () => false, NOW))
		assert.isNull(onTriage(undefined, all, NOW))
	})
})
