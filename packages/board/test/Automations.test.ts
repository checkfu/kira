import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { actorOf } from "../src/Bots.ts"
import { makeDoor } from "../src/Door.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Automations, part one: the record, its versions, and turning one on and off. Every save is a
// new draft; nothing live changes until a person turns on the version they were shown.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at = 10) => person(ADA, at)
const claude = (at = 20) => actorOf(ADA, BOT, "mcp", at)
const untrusted = (at = 20) => ({ ...claude(at), untrusted: true, outside: true })

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.automations.create({ id: "a1", title: "Triage new issues" }, ada(3), "a1")
	return made
}

/** An automation that posts a summary to a web hook each morning: one outward step, fixed. */
const morning: Definition = {
	trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/London" },
	start: "summarize",
	steps: {
		summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "post" },
		post: { kind: "web", method: "POST", url: "https://hooks.example.com/kira", next: null },
	},
	bot: BOT,
	budget: 200,
}

describe("automations", () => {
	it("starts with no draft, off, and a person or a bot may make one", () => {
		const made = board()
		const made1 = made.automations.get("a1")
		assert.deepStrictEqual(
			[made1?.latest, made1?.live, made1?.on, made1?.errorLimit],
			[0, null, false, 3],
		)
		made.automations.create({ id: "a2", title: "From a bot" }, claude(), "a2")
		assert.strictEqual(made.automations.list().length, 2)
		refused("IdTaken", () => made.automations.create({ id: "a1", title: "Again" }, ada(), "again"))
	})

	it("saves each draft as a new version, from the one the writer read", () => {
		const made = board()
		const first = made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
		assert.deepStrictEqual([first.from, first.to, first.problems], [0, 1, []])
		// sent again with the same key, it answers the same version
		assert.strictEqual(made.automations.saveDraft("a1", 0, morning, ada(11), "d1").to, 1)
		// from a version that is no longer the newest: refused
		refused("Changed", () => made.automations.saveDraft("a1", 0, morning, ada(12), "d2"))
		const second = made.automations.saveDraft(
			"a1",
			1,
			{ ...morning, budget: 300 },
			claude(13),
			"d3",
		)
		assert.strictEqual(second.to, 2)
		assert.notStrictEqual(second.digest, first.digest)
		assert.deepStrictEqual(
			made.automations.versions("a1").map((each) => [each.number, each.definition.budget, each.by]),
			[
				[2, 300, BOT],
				[1, 200, ADA],
			],
		)
	})

	it("finds the problems that keep a draft from being turned on", () => {
		const made = board()
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				start: "nowhere",
				steps: {
					act: { kind: "tool", connection: null, tool: "create_issue", input: {}, next: "gone" },
					call: { kind: "web", method: "GET", url: "https://{{trigger.host}}/x", next: null },
					shape: { kind: "transform", template: "{{nodes.act.output}}", next: null },
					again: { kind: "sub", automation: "a1", next: null },
				},
			},
			ada(11),
			"d1",
		)
		assert.deepStrictEqual(
			saved.problems.map((problem) => problem.step),
			[null, "act", "act", "call", "shape", "again"],
		)
		refused("NotAllowedHere", () =>
			made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on"),
		)
		// a bot that can't act is a problem of the whole
		made.bots.disconnect(BOT, ada(13))
		const later = made.automations.saveDraft("a1", 1, morning, ada(14), "d2")
		assert.deepStrictEqual(
			later.problems.map((problem) => problem.why),
			["Its bot isn't connected, or is paused or reads only."],
		)
	})

	it("is turned on by a person, as the version they were shown, with a policy per outward step", () => {
		const made = board()
		const saved = made.automations.saveDraft("a1", 0, morning, claude(11), "d1")
		refused("PeopleOnly", () =>
			made.automations.turnOn("a1", 1, saved.digest, {}, claude(12), "on"),
		)
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
		const on = made.automations.get("a1")
		assert.deepStrictEqual(
			[on?.on, on?.live, on?.liveDigest, on?.turnedOnBy],
			[true, 1, saved.digest, ADA],
		)
		// a fixed outward step starts on always; the agent step has no policy
		assert.deepStrictEqual(made.automations.policies("a1"), { post: "always" })
		refused("BadInput", () =>
			made.automations.turnOn("a1", 1, saved.digest, { summarize: "ask" }, ada(13), "on2"),
		)
	})

	it("story 21: a bot saves a new draft of one that is on, and the live version stays", () => {
		const made = board()
		const saved = made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
		made.automations.saveDraft("a1", 1, { ...morning, budget: 5000 }, claude(13), "d2")
		const after = made.automations.get("a1")
		assert.deepStrictEqual(
			[after?.latest, after?.live, after?.liveDigest, after?.on],
			[2, 1, saved.digest, true],
		)
	})

	it("story 36: a newer draft saved while a person looks makes their turn-on refused", () => {
		const made = board()
		const shown = made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
		// the person is looking at version 1 when a bot saves version 2
		made.automations.saveDraft("a1", 1, { ...morning, budget: 5000 }, claude(12), "d2")
		refused("Changed", () => made.automations.turnOn("a1", 1, shown.digest, {}, ada(13), "on"))
		assert.isFalse(made.automations.get("a1")?.on)
	})

	it("marks a draft from an untrusted bot as outside", () => {
		const made = board()
		made.automations.saveDraft("a1", 0, morning, untrusted(11), "d1")
		assert.isTrue(made.automations.version("a1", 1)?.outside)
		made.automations.saveDraft("a1", 1, morning, ada(12), "d2")
		assert.isFalse(made.automations.version("a1", 2)?.outside)
	})

	it("turns off, and an archive turns it off too", () => {
		const made = board()
		const saved = made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
		made.automations.turnOff("a1", claude(13), "off")
		assert.isFalse(made.automations.get("a1")?.on)
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(14), "on2")
		made.automations.edit("a1", "archived", false, true, ada(15), "away")
		assert.deepStrictEqual(
			[made.automations.get("a1")?.on, made.automations.get("a1")?.archived],
			[false, true],
		)
		refused("Archived", () => made.automations.saveDraft("a1", 1, morning, ada(16), "d2"))
	})

	it("writes each draft and each turn on or off to its history", () => {
		const made = board()
		const saved = made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
		made.automations.turnOff("a1", ada(13), "off")
		assert.deepStrictEqual(
			made
				.history("automation", "a1")
				.map((line) => [line.field, line.field === "created" ? null : line.now]),
			[
				["created", null],
				["latest", 1],
				["live", 1],
				["turned_on", true],
				["turned_on", false],
			],
		)
	})

	it("through the door: a bot makes one, saves a draft and turns it off, but never on", () => {
		const made = board()
		const door = makeDoor(made)
		const call = {
			actor: claude(30),
			link: (path: string) => `https://app.example${path}`,
			newId: (type: string) => `${type}_x`,
		}
		const created = door.act(
			{ command: "AutomationCreate", input: { title: "Nightly" }, key: "k1" },
			call,
		)
		const id = /\((automation_[^)]+)\)/u.exec(created.done)?.[1] ?? ""
		assert.isDefined(made.automations.get(id))
		const saved = door.act(
			{
				command: "AutomationSaveDraft",
				input: { automation: id, was: 0, definition: morning },
				key: "k2",
			},
			call,
		)
		assert.match(saved.done, /^Saved version 1 of .+\. It has no problems/u)
		assert.strictEqual(made.automations.get(id)?.on, false)
		// get gives the newest version, to save the next from
		const read = door.get({ automation: id }, call).automation
		assert.deepStrictEqual([read?.latest, read?.on, read?.definition?.budget], [1, false, 200])
		door.act({ command: "AutomationTurnOff", input: { automation: id }, key: "k3" }, call)
		const commands: ReadonlyArray<string> = door.describe().commands.map((command) => command.name)
		assert.isFalse(commands.includes("AutomationTurnOn"))
	})
})
