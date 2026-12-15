import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"
import { ACTS_ALLOWED, ACTS_EXCLUDED, actOf, actProblem } from "../src/AutomationActs.ts"

// A step of kind act takes one of the door's commands: which, and whether its input fits, is
// decided at save. A template in an input stands for whatever it says at run time.

describe("the commands an act step may take", () => {
	it("are the door's commands but those that make no sense in a run", () => {
		for (const command of [
			"Undo",
			"UndoSession",
			"AutomationCreate",
			"AutomationSaveDraft",
			"WatchAdd",
			"TaskAdd",
		]) {
			assert.isTrue(ACTS_EXCLUDED.has(command), command)
			assert.isUndefined(actOf(command), command)
		}
		assert.isTrue(ACTS_ALLOWED.includes("IssueFile"))
		assert.isTrue(ACTS_ALLOWED.includes("MessagePost"))
		assert.isFalse((ACTS_ALLOWED as ReadonlyArray<string>).includes("Undo"))
	})
})

describe("an act step's input, checked at save", () => {
	it("is refused for a command that is not allowed or not there, with why", () => {
		assert.match(actProblem("Undo", {}) ?? "", /not something an automation can do/u)
		assert.match(actProblem("Nope", {}) ?? "", /not a command Kira has/u)
		assert.match(actProblem("IssueFile", "title") ?? "", /object of named fields/u)
	})

	it("is refused for a field the command does not take, a missing one, and a value that does not read", () => {
		assert.match(actProblem("IssueFile", { title: "x", colour: "red" }) ?? "", /takes no "colour"/u)
		assert.match(actProblem("IssueFile", {}) ?? "", /needs title/u)
		assert.match(actProblem("IssueFile", { title: 3 }) ?? "", /^IssueFile: title /u)
	})

	it("passes what fits, and a template in place of any value", () => {
		assert.isNull(actProblem("IssueFile", { title: "Ship it" }))
		assert.isNull(
			actProblem("IssueFile", { title: "{{trigger.body.title}}", priority: "{{trigger.body.p}}" }),
		)
		assert.isNull(
			actProblem("IssueFile", {
				title: "From {{trigger.body.who}}",
				labels: ["{{trigger.body.l}}"],
			}),
		)
		// a field still has to be one the command takes, with or without a template in it
		assert.match(
			actProblem("IssueFile", { title: "x", nope: "{{trigger.body.y}}" }) ?? "",
			/takes no "nope"/u,
		)
	})
})

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

/** A draft whose only step is an act step. */
const drafted = (act: { readonly command: string; readonly input: unknown }): Definition => ({
	trigger: { kind: "manual" },
	start: "do",
	steps: { do: { kind: "act", command: act.command, input: act.input as never, next: null } },
	bot: BOT,
	budget: 100,
})

describe("saving a draft with an act step", () => {
	const saved = (act: { readonly command: string; readonly input: unknown }) => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.bots.connect(BOT, "Claude", person(ADA, 2))
		made.automations.create({ id: "a1", title: "Acts" }, person(ADA, 3), "a1")
		return made.automations.saveDraft("a1", 0, drafted(act), person(ADA, 4), "d1")
	}

	it("keeps it and says why an unknown command or a bad input cannot be turned on", () => {
		assert.isTrue(
			saved({ command: "Undo", input: {} }).problems.some((each) =>
				/not something an automation can do/u.test(each.why),
			),
		)
		assert.isTrue(
			saved({ command: "IssueFile", input: { title: 3 } }).problems.some((each) =>
				each.why.startsWith("IssueFile: title"),
			),
		)
		assert.isTrue(
			saved({ command: "IssueFile", input: { title: "{{trigger.body.t}}" } }).problems.every(
				(each) => !each.why.startsWith("IssueFile"),
			),
		)
	})
})
