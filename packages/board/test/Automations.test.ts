import { graphOf } from "../src/AutomationGraph.ts"
import { assert, describe, it } from "vitest"
import { APPROVAL_LASTS } from "../src/Approvals.ts"
import { Automation } from "../src/AutomationRecord.ts"
import { Schema } from "effect"
import {
	AutomationGlance,
	EVENT_TEXT_MOST,
	standingOf,
	TRIGGER_KEPT,
	upTo,
	stoppedFor,
} from "../src/Automations.ts"
import type { Definition, EventCondition, EventWhen, Trigger } from "../src/Automations.ts"
import { actorOf } from "../src/Bots.ts"
import { makeDoor } from "../src/Door.ts"
import { WAITING_MOST } from "../src/AutomationPace.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { migrate } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory, unmigrated } from "./sqlite.ts"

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

const board = (db = memory()) => {
	const made = makeBoard(db)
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

const on = () => {
	const made = board()
	const saved = made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
	return made
}

// KIR-339: a workspace with no bot yet could save no draft at all. A draft with no bot saves, says
// the one thing to fix, and is not turned on until a bot is picked.
describe("a draft that names no bot", () => {
	it("saves, says to pick who it runs as, and cannot be turned on", () => {
		const made = board()
		const saved = made.automations.saveDraft("a1", 0, { ...morning, bot: "" }, ada(11), "d1")
		assert.deepStrictEqual(
			saved.problems.map((problem) => [problem.step, problem.why]),
			[["summarize", "Pick which bot it asks."]],
		)
		refused("NotAllowedHere", () =>
			made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on"),
		)
		// picking one is the next version, and clears it
		const picked = made.automations.saveDraft("a1", 1, morning, ada(13), "d2")
		assert.deepStrictEqual(picked.problems, [])
	})
})

const event = (change: number) => ({
	key: `event:${change}`,
	cause: { kind: "event" as const, type: "issue", record: "t1", field: `f${change}` },
	outside: false,
})

const slot = (at: number) => ({
	key: `slot:${at}`,
	cause: { kind: "schedule" as const, slot: at },
	outside: false,
})

const chained = (before: ReadonlyArray<string>, key: string) => ({
	key,
	cause: { kind: "run" as const, run: "x.1" },
	outside: false,
	before,
})

// an event trigger's table: what is done after it is on, and how many runs that starts
type Trig = Extract<Definition["trigger"], { readonly kind: "event" }>
/** How many runs an automation on this trigger starts from what is done after it is on. */
const runsAfter = (trigger: Trig, act: (made: ReturnType<typeof board>) => void) => {
	const made = board()
	made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, ada(3), "l1")
	made.labels.create({ id: "l_design", name: "Design" }, ada(3), "l2")
	made.issues.file({ id: "old", title: "Filed before" }, ada(4), "old")
	made.issues.edit("old", "labels", "[]", '["l_bug"]', ada(4), "old-l")
	made.issues.file({ id: "bare", title: "No labels" }, ada(4), "bare")
	const saved = made.automations.saveDraft("a1", 0, { ...morning, trigger }, ada(11), "d1")
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
	act(made)
	return made.automations.runs("a1").length
}
const BUG = [{ field: "labels", has: "bug" }] as const
/** Filed, then given its labels: two changes, as the app and the door make them. */
const fileBug = (made: ReturnType<typeof board>) => {
	made.issues.file({ id: "n1", title: "Crash" }, ada(20), "n1")
	made.issues.edit("n1", "labels", "[]", '["l_bug"]', ada(21), "n1l")
}
/** Filed with its label, in the one change that makes it: as the New issue dialog and IssueFile can. */
const fileBugAtOnce = (made: ReturnType<typeof board>) =>
	made.issues.file({ id: "n3", title: "Crash", labels: ["l_bug"] }, ada(20), "n3")
const filePlain = (made: ReturnType<typeof board>) =>
	made.issues.file({ id: "n2", title: "Idea" }, ada(20), "n2")
const labelBare = (made: ReturnType<typeof board>) =>
	made.issues.edit("bare", "labels", "[]", '["l_bug"]', ada(20), "e1")
const addDesignToOld = (made: ReturnType<typeof board>) =>
	made.issues.edit("old", "labels", '["l_bug"]', '["l_bug","l_design"]', ada(20), "e5")
const retitleOld = (made: ReturnType<typeof board>) =>
	made.issues.edit("old", "title", "Filed before", "Renamed", ada(20), "e2")
const retitleBare = (made: ReturnType<typeof board>) =>
	made.issues.edit("bare", "title", "No labels", "Renamed", ada(20), "e3")
const created = { kind: "created" } as const
const labelsChanged = { kind: "changed", field: "labels" } as const
const changed = { kind: "changed" } as const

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

	it("makes one with its first version in one change: a person's first save", () => {
		const made = board()
		const made2 = made.automations.create(
			{ id: "a2", title: "Morning summary", definition: morning },
			ada(11),
			"a2",
		)
		assert.deepStrictEqual([made2.latest, made2.live, made2.on], [1, null, false])
		assert.deepStrictEqual(made.automations.version("a2", 1)?.definition, {
			...morning,
			// the board decodes a schedule back whole: what decodes by default is there, as Repeats reads
			trigger: {
				catchUp: false,
				cron: "0 9 * * 1-5",
				kind: "schedule",
				once: null,
				timezone: "Europe/London",
			},
		})
		// sent again with the same key: the same one, still with one version
		assert.strictEqual(
			made.automations.create(
				{ id: "a2", title: "Morning summary", definition: morning },
				ada(11),
				"a2",
			).latest,
			1,
		)
		assert.strictEqual(made.automations.versions("a2").length, 1)
		// one that can't be saved makes nothing at all
		refused("BadInput", () =>
			made.automations.create(
				{ id: "a3", title: "Broken", definition: { ...morning, start: "No Such Step" } },
				ada(12),
				"a3",
			),
		)
		assert.isUndefined(made.automations.get("a3"))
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

	// SEEN: a bot's plain-words draft posted with a tool step and waited for a label an issue
	// doesn't keep as a field; both were offered to turn on, and neither could ever work
	it("says a tool step on a connection that isn't there can't run, and an event field a record doesn't have never starts it", () => {
		const made = board()
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				trigger: {
					kind: "event",
					on: "issue",
					fields: { labels: "bug", status: "todo", colour: "red" },
				},
				start: "post",
				steps: {
					post: {
						kind: "tool",
						connection: "kira",
						tool: "act",
						input: { command: "MessagePost" },
						next: null,
					},
				},
			},
			ada(11),
			"d1",
		)
		assert.deepStrictEqual(
			saved.problems.map((problem) => [problem.step, problem.why]),
			[
				[
					null,
					"Its trigger compares labels with one value, but an issue keeps a list there, so it never starts: ask whether it has the value.",
				],
				[
					null,
					"Its trigger asks for colour, which isn't a field an issue has, so it never starts.",
				],
				["post", "There is no connection kira here."],
			],
		)
	})

	// SEEN by reading: a step with nothing in it saved with no problem, turned on, and failed every run
	it("finds a step left blank, and a question the service reads no more of", () => {
		const made = board()
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				start: "ask",
				steps: {
					ask: { kind: "agent", prompt: "  ", next: "run" },
					run: { kind: "code", script: "", tools: [], next: "pick" },
					pick: {
						kind: "decide",
						question: "x".repeat(4097),
						paths: { yes: null, no: null },
					},
				},
			},
			ada(11),
			"d1",
		)
		assert.deepStrictEqual(
			saved.problems.map((problem) => [problem.step, problem.why]),
			[
				["ask", "It has no words for the bot: write what it is to do."],
				["run", "Its code is empty."],
				["pick", "Its question is over 4096 characters: the agent service reads no more."],
			],
		)
	})

	// SEEN by reading: a request to localhost or a private address saved clean, then failed every run
	it("finds a web step to a host the agent service will not call", () => {
		const made = board()
		const why = (url: string, key: string) =>
			made.automations
				.saveDraft(
					"a1",
					made.automations.get("a1")?.latest ?? 0,
					{
						...morning,
						start: "call",
						steps: { call: { kind: "web", method: "GET", url, next: null } },
					},
					ada(11),
					key,
				)
				.problems.map((problem) => problem.why)
		const NOT_PUBLIC =
			"Its host isn't a public one: the agent service calls only public https addresses, never localhost, a local name or a private address."
		assert.deepStrictEqual(why("https://localhost/x", "w1"), [NOT_PUBLIC])
		assert.deepStrictEqual(why("https://intranet/x", "w2"), [NOT_PUBLIC])
		assert.deepStrictEqual(why("https://wiki.internal/x", "w3"), [NOT_PUBLIC])
		assert.deepStrictEqual(why("https://192.168.1.4/x", "w4"), [NOT_PUBLIC])
		assert.deepStrictEqual(why("https://10.0.0.1:8443/x", "w5"), [NOT_PUBLIC])
		assert.deepStrictEqual(why("https://api.example.com/x#top", "w6"), [
			"Its address has a # in it: the agent service refuses one with a fragment. Leave it out.",
		])
		assert.deepStrictEqual(why("https://api.example.com:8443/x?y=1", "w7"), [])
		assert.deepStrictEqual(why("https://8.8.8.8/x", "w8"), [])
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
					again: { kind: "sub", automation: "a1", next: null },
				},
			},
			ada(11),
			"d1",
		)
		assert.deepStrictEqual(
			saved.problems.map((problem) => problem.step),
			[null, "act", "act", "call", "again"],
		)
		refused("NotAllowedHere", () =>
			made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on"),
		)
		// a bot that can't run it is a problem of the whole: said of that bot, by name, with the one
		// reason that holds and what its person can do
		const whys = (key: string, at: number) =>
			made.automations
				.saveDraft("a1", made.automations.get("a1")?.latest ?? 0, morning, ada(at), key)
				.problems.map((problem) => problem.why)
		made.bots.set(BOT, "paused", true, ada(13))
		assert.deepStrictEqual(whys("d2", 14), [
			"Claude is paused, so it can't run this. Resume it, or pick another under Runs as.",
			"Done by: Claude is paused, so it can't run this. Resume it, or pick another under Runs as.",
		])
		made.bots.set(BOT, "paused", false, ada(15))
		made.bots.set(BOT, "mayWrite", false, ada(16))
		assert.deepStrictEqual(whys("d3", 17), [
			"Claude may only read, so it can't run this. Let it change things, or pick another under Runs as.",
			"Done by: Claude may only read, so it can't run this. Let it change things, or pick another under Runs as.",
		])
		made.bots.set(BOT, "mayWrite", true, ada(18))
		made.bots.disconnect(BOT, ada(19))
		assert.deepStrictEqual(whys("d4", 20), [
			"Claude's sign-in has ended, so it can't run this. Pick another under Runs as, or connect it again.",
			"Done by: Claude's sign-in has ended, so it can't run this. Pick another under Runs as, or connect it again.",
		])
		assert.deepStrictEqual(
			made.automations
				.saveDraft("a1", 4, { ...morning, bot: `agent_${"9".repeat(32)}` }, ada(21), "d5")
				.problems.map((problem) => problem.why),
			["Its bot isn't one this workspace has.", "Done by: Its bot isn't one this workspace has."],
		)
	})

	it("refuses a draft with a credential typed in a header, and keeps nothing of it", () => {
		const made = board()
		refused("BadInput", () =>
			made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					start: "post",
					steps: {
						post: {
							kind: "web",
							method: "POST",
							url: "https://hooks.example.com/kira",
							headers: { Authorization: "Bearer sk-1234" },
							next: null,
						},
					},
				},
				ada(11),
				"d1",
			),
		)
		assert.strictEqual(made.automations.get("a1")?.latest, 0)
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

	it("keeps that mark on a copy a person saves unchanged, and on the version brought back", () => {
		const made = board()
		const { automations } = made
		const outside = (id: string, number: number) => automations.version(id, number)?.outside
		automations.saveDraft("a1", 0, morning, untrusted(), "d1")
		const copy = (id: string, definition: Definition) =>
			automations.create({ id, title: "Copy", definition, copyOf: "a1" }, ada(30), id)
		// what it spends is not its words
		copy("same", { ...morning, budget: morning.budget + 1 })
		assert.isTrue(outside("same", 1))
		const ours: Definition = { ...morning, trigger: { kind: "manual" } }
		copy("changed", ours)
		assert.isFalse(outside("changed", 1))
		automations.saveDraft("a1", 1, ours, ada(31), "d2")
		assert.isFalse(outside("a1", 2))
		automations.saveDraft("a1", 2, morning, ada(32), "d3")
		assert.isTrue(outside("a1", 3))
		// the team's words are theirs whoever saves them next: brought back, they are unmarked
		automations.saveDraft("a1", 3, ours, untrusted(33), "d4")
		automations.saveDraft("a1", 4, morning, ada(34), "d5")
		automations.saveDraft("a1", 5, ours, ada(35), "d6")
		assert.deepStrictEqual([outside("a1", 4), outside("a1", 6)], [true, false])
	})

	it("marks a draft from an untrusted bot as outside", () => {
		const made = board()
		made.automations.saveDraft("a1", 0, morning, untrusted(11), "d1")
		assert.isTrue(made.automations.version("a1", 1)?.outside)
		// a person's own words are theirs; the same ones saved again are not
		made.automations.saveDraft("a1", 1, { ...morning, trigger: { kind: "manual" } }, ada(12), "d2")
		assert.isFalse(made.automations.version("a1", 2)?.outside)
	})

	it("answers where it stands as one state: off, on at a version, failing, or archived", () => {
		const fresh = board()
		assert.deepStrictEqual(fresh.automations.get("a1")?.standing, { _tag: "Off" })
		const made = on()
		assert.deepStrictEqual(made.automations.get("a1")?.standing, { _tag: "On", version: 1 })
		assert.deepStrictEqual(
			made.automations.list().map((each) => each.standing),
			[{ _tag: "On", version: 1 }],
		)
		made.automations.edit("a1", "archived", false, true, ada(15), "away")
		assert.deepStrictEqual(made.automations.get("a1")?.standing, { _tag: "Archived" })
		// every way what is kept of one can be, and the one state each is
		const kept = { on: true, live: 3, errorsInRow: 0, archived: false }
		assert.deepStrictEqual(standingOf({ ...kept, errorsInRow: 2 }), {
			_tag: "Failing",
			version: 3,
			inRow: 2,
		})
		assert.deepStrictEqual(standingOf({ ...kept, on: false, errorsInRow: 2 }), { _tag: "Off" })
		assert.deepStrictEqual(standingOf({ ...kept, live: null }), { _tag: "Off" })
		assert.deepStrictEqual(standingOf({ ...kept, archived: true }), { _tag: "Archived" })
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

	// SEEN 2026-12-19 (KIR-1279): a message trigger for one issue's thread needed the issue's inner
	// id, which the door never shows; {field:"home", is:"KIR-39"} saved with no problems and never started
	it("through the door: a message's home is named by an issue's key or a channel's name, and one naming nothing is a problem", () => {
		const made = board()
		made.issues.file({ id: "t1", title: "Crash" }, ada(4), "t1")
		made.channels.create({ id: "c1", title: "launch" }, ada(4), "c1")
		const door = makeDoor(made)
		const call = {
			actor: claude(30),
			link: (path: string) => `https://app.example${path}`,
			newId: (type: string) => `${type}_x`,
		}
		const onMessage = (home: string): Definition => ({
			...morning,
			trigger: {
				kind: "event",
				on: "message",
				when: { kind: "created" },
				conditions: [{ field: "home", is: home }],
			},
			start: "summarize",
			steps: { summarize: { kind: "agent", prompt: "Answer it.", next: null } },
		})
		const save = (was: number, home: string) =>
			door.act(
				{
					command: "AutomationSaveDraft",
					input: { automation: "a1", was, definition: onMessage(home) },
					key: `k${was}`,
				},
				call,
			).done
		const homeSaved = (version: number) => {
			const trigger = made.automations.version("a1", version)?.definition.trigger
			return trigger?.kind === "event" ? trigger.conditions : undefined
		}
		assert.match(
			save(0, "nowhere"),
			/Nothing here is "nowhere" for a message to be posted on, so it never starts/u,
		)
		assert.match(save(1, "#Launch"), /It has no problems/u)
		assert.deepStrictEqual(homeSaved(2), [{ field: "home", is: "c1" }])
		assert.match(save(2, "KIR-1"), /It has no problems/u)
		assert.deepStrictEqual(homeSaved(3), [{ field: "home", is: "t1" }])
		// on the issue's thread, it starts when someone posts there and not elsewhere
		made.automations.turnOn(
			"a1",
			3,
			made.automations.get("a1")?.latestDigest ?? "",
			{},
			ada(40),
			"on",
		)
		made.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: "Elsewhere" },
			ada(41),
			"m1",
		)
		assert.lengthOf(made.automations.runs("a1"), 0)
		made.messages.post(
			{ id: "m2", homeType: "issue", home: "t1", body: "Still broken" },
			ada(42),
			"m2",
		)
		assert.lengthOf(made.automations.runs("a1"), 1)
	})

	// SEEN 2026-12-20 (KIR-1472): home_type channel with home KIR-21 saved with no problems though a
	// message on an issue never has home_type channel, and an issue key nothing has was refused
	// outright while a channel nothing has was a problem
	it("through the door: a home of one kind asked to be of another is a problem, and an unknown key is one too", () => {
		const made = board()
		made.issues.file({ id: "t1", title: "Crash" }, ada(4), "t1")
		const door = makeDoor(made)
		const call = {
			actor: claude(30),
			link: (path: string) => `https://app.example${path}`,
			newId: (type: string) => `${type}_x`,
		}
		const save = (was: number, conditions: ReadonlyArray<EventCondition>) =>
			door.act(
				{
					command: "AutomationSaveDraft",
					input: {
						automation: "a1",
						was,
						definition: {
							...morning,
							trigger: { kind: "event", on: "message", when: { kind: "created" }, conditions },
							start: "summarize",
							steps: { summarize: { kind: "agent", prompt: "Answer it.", next: null } },
						},
					},
					key: `k${was}`,
				},
				call,
			).done
		assert.match(
			save(0, [
				{ field: "home_type", is: "channel" },
				{ field: "home", is: "KIR-1" },
			]),
			/It asks for a message on a channel, but the place it names is an issue, so it never starts/u,
		)
		assert.match(
			save(1, [
				{ field: "home_type", is: "issue" },
				{ field: "home", is: "KIR-1" },
			]),
			/It has no problems/u,
		)
		assert.match(
			save(2, [{ field: "home", is: "KIR-99999" }]),
			/Nothing here is "KIR-99999" for a message to be posted on, so it never starts/u,
		)
	})

	// SEEN: one drafted from plain words kept the person's whole sentence as its title, "When run
	// by hand, reply with the single word PLAIN"; the bot drafting it gives it a short name
	it("through the door: a draft names it while its title is the one it was asked from; a person's name stands", () => {
		const made = board()
		const door = makeDoor(made)
		const call = {
			actor: claude(30),
			link: (path: string) => `https://app.example${path}`,
			newId: (type: string) => `${type}_${made.automations.list().length}`,
		}
		const sentence = "When run by hand, reply with the single word PLAIN"
		const make = (key: string) => {
			const created = door.act(
				{ command: "AutomationCreate", input: { title: sentence }, key },
				call,
			)
			return /\((automation_[^)]+)\)/u.exec(created.done)?.[1] ?? ""
		}
		const named = make("k1")
		const saved = door.act(
			{
				command: "AutomationSaveDraft",
				input: {
					automation: named,
					was: 0,
					definition: morning,
					name: { was: sentence, to: "Reply PLAIN" },
				},
				key: "k2",
			},
			call,
		)
		assert.strictEqual(made.automations.get(named)?.title, "Reply PLAIN")
		assert.match(saved.done, /Named it Reply PLAIN\./u)
		// a draft without a name, as bots saved before: its title stays
		door.act(
			{
				command: "AutomationSaveDraft",
				input: { automation: named, was: 1, definition: morning },
				key: "k3",
			},
			call,
		)
		assert.strictEqual(made.automations.get(named)?.title, "Reply PLAIN")
		// named by a person since it was asked: theirs stands, and the draft is saved all the same
		const theirs = make("k4")
		made.automations.edit(theirs, "title", sentence, "PLAIN replies", ada(31), "e1")
		const kept = door.act(
			{
				command: "AutomationSaveDraft",
				input: {
					automation: theirs,
					was: 0,
					definition: morning,
					name: { was: sentence, to: "Reply PLAIN" },
				},
				key: "k5",
			},
			call,
		)
		assert.strictEqual(made.automations.get(theirs)?.title, "PLAIN replies")
		assert.strictEqual(made.automations.get(theirs)?.latest, 1)
		assert.match(kept.done, /It keeps its name, PLAIN replies: it was renamed since\./u)
	})

	describe("through the door: the bot it runs as", () => {
		const MAX = `agent_${"a".repeat(32)}`
		/** Ada's door as Claude, an app connected from outside, and Max, a bot of hers that lives in kira. */
		const withMax = () => {
			const made = board()
			made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(4), null)
			made.hosted.made(MAX, { agent: "agt_max", vault: "vlt_max", keyDigest: "k" }, 5)
			const door = makeDoor(made)
			const call = {
				actor: claude(30),
				link: (path: string) => `https://app.example${path}`,
				newId: (type: string) => `${type}_x`,
			}
			return { made, door, call }
		}
		// the morning automation with its bot left out
		const unnamed = {
			trigger: morning.trigger,
			start: morning.start,
			steps: morning.steps,
			budget: morning.budget,
		}

		// SEEN: an agent outside kira found definition.bot required, with nothing at the door saying
		// what it is or where to find one, and guessed its own id
		it("whoami lists the bots Ada's automations may run as: those that live in kira first", () => {
			const { door, call } = withMax()
			assert.deepStrictEqual(door.whoami(call).bots, [
				{ id: MAX, name: "Max", inKira: true, runs: true },
				{ id: BOT, name: "Claude", inKira: false, runs: true, you: true },
			])
			const described = door
				.describe()
				.commands.find((command) => command.name === "AutomationSaveDraft")
			assert.include(JSON.stringify(described?.input), "whoami's bots lists the ones you may name")
		})

		it("left out, a first draft runs as the first of Ada's bots that can, one that lives in kira", () => {
			const { made, door, call } = withMax()
			const saved = door.act(
				{
					command: "AutomationSaveDraft",
					input: { automation: "a1", was: 0, definition: unnamed },
					key: "k1",
				},
				call,
			)
			assert.include(saved.done, `Its bot was left out: it runs as Max (${MAX}).`)
			assert.include(saved.done, "It has no problems")
			assert.strictEqual(made.automations.version("a1", 1)?.definition.bot, MAX)
		})

		it("left out of a later draft, it keeps the bot the newest version runs as", () => {
			const { made, door, call } = withMax()
			made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
			door.act(
				{
					command: "AutomationSaveDraft",
					input: { automation: "a1", was: 1, definition: unnamed },
					key: "k1",
				},
				call,
			)
			assert.strictEqual(made.automations.version("a1", 2)?.definition.bot, BOT)
		})

		it("an app connected from outside is said plainly: its agent steps can't act in kira; and the bots that can", () => {
			const { door, call } = withMax()
			const outside = door.act(
				{
					command: "AutomationSaveDraft",
					input: { automation: "a1", was: 0, definition: morning },
					key: "k1",
				},
				call,
			)
			assert.include(outside.done, "is an app connected from outside kira")
			assert.include(outside.done, "can't act in kira")
			assert.include(outside.done, `Max (${MAX}, lives in kira)`)
			const inKira = door.act(
				{
					command: "AutomationSaveDraft",
					input: { automation: "a1", was: 1, definition: { ...morning, bot: MAX } },
					key: "k2",
				},
				call,
			)
			assert.match(
				inKira.done,
				/^Saved version 2 of a1\. It has no problems: a person can turn it on from its page\.$/u,
			)
		})

		it("one that isn't a bot of the workspace's names the bots that can run it", () => {
			const { door, call } = withMax()
			const unknown = door.act(
				{
					command: "AutomationSaveDraft",
					input: {
						automation: "a1",
						was: 0,
						definition: { ...morning, bot: `agent_${"e".repeat(32)}` },
					},
					key: "k1",
				},
				call,
			)
			assert.include(unknown.done, "Its bot isn't one this workspace has.")
			assert.include(unknown.done, `Max (${MAX}, lives in kira)`)
		})

		it("AutomationArchive puts it away and turns it off; again, it says so", () => {
			const { made, door, call } = withMax()
			const saved = made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
			const archived = door.act(
				{ command: "AutomationArchive", input: { automation: "a1" }, key: "k1" },
				call,
			)
			assert.strictEqual(archived.done, "Archived Triage new issues, and it is off")
			assert.deepStrictEqual(
				[made.automations.get("a1")?.archived, made.automations.get("a1")?.on],
				[true, false],
			)
			const again = door.act(
				{ command: "AutomationArchive", input: { automation: "a1" }, key: "k2" },
				call,
			)
			assert.strictEqual(again.done, "Triage new issues was archived already")
			refused("NotFound", () =>
				door.act({ command: "AutomationArchive", input: { automation: "nope" }, key: "k3" }, call),
			)
		})
	})

	describe("admitting a trigger", () => {
		it("records nothing while it is off", () => {
			const made = board()
			assert.deepStrictEqual(made.automations.admit("a1", event(1), 100), { outcome: "off" })
			assert.deepStrictEqual(made.automations.triggers("a1"), [])
		})

		it("story 20: the same delivery twice starts one run", () => {
			const made = on()
			const hook = { key: "webhook:d-1", cause: { kind: "webhook" as const }, outside: true }
			const first = made.automations.admit("a1", hook, 100)
			assert.deepStrictEqual(first, { outcome: "admitted", run: "a1.1" })
			assert.deepStrictEqual(made.automations.admit("a1", hook, 101), { outcome: "repeat" })
			assert.strictEqual(made.automations.runs("a1").length, 1)
			const run = made.automations.run("a1.1")
			// for whoever turned it on, outside because its cause is, on the live version
			assert.deepStrictEqual(
				[run?.state, run?.forPerson, run?.outside, run?.version, run?.budget],
				["queued", ADA, true, 1, 200],
			)
		})

		it("keeps a key thirty days, and lets the older ones go as it admits", () => {
			const made = on()
			made.automations.admit("a1", event(1), 100)
			const later = 100 + TRIGGER_KEPT + 1
			made.automations.admit("a1", event(2), later)
			assert.deepStrictEqual(
				made.automations.triggers("a1").map((each) => each.key),
				["event:2"],
			)
			// a key let go is new again
			assert.strictEqual(made.automations.admit("a1", event(1), later + 1).outcome, "admitted")
		})

		it("never catches up a missed slot, and skips one while a run is in flight", () => {
			const db = memory()
			const made = board(db)
			const saved = made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
			assert.strictEqual(made.automations.admit("a1", slot(2000), 2001).outcome, "admitted")
			assert.deepStrictEqual(made.automations.admit("a1", slot(1000), 2002), {
				outcome: "dropped",
				why: "A slot no later than the last one taken.",
			})
			assert.isTrue(made.automations.startedHere("a1.1", 2003))
			assert.deepStrictEqual(made.automations.admit("a1", slot(3000), 3001), { outcome: "skipped" })
		})

		it("stops a chain at three, and one that comes back to itself", () => {
			const made = on()
			assert.strictEqual(
				made.automations.admit("a1", chained(["b", "c"], "k1"), 100).outcome,
				"admitted",
			)
			assert.strictEqual(made.automations.run("a1.1")?.depth, 2)
			assert.deepStrictEqual(made.automations.admit("a1", chained(["b", "c", "d"], "k2"), 101), {
				outcome: "dropped",
				why: "A chain of runs stops at 3.",
			})
			assert.deepStrictEqual(made.automations.admit("a1", chained(["a1"], "k3"), 102), {
				outcome: "dropped",
				why: "Its own automation is among the runs before it.",
			})
		})

		it("drops a trigger when twenty wait", () => {
			const made = on()
			for (let index = 0; index < WAITING_MOST; index += 1) {
				made.automations.admit("a1", event(index), 100 + index)
			}
			assert.deepStrictEqual(made.automations.admit("a1", event(99), 200), {
				outcome: "dropped",
				why: "20 triggers wait already.",
			})
		})

		it("runs by hand for whoever asked, once per key, never above the version's budget", () => {
			const made = on()
			assert.deepStrictEqual(made.automations.runNow("a1", claude(30), "h1"), {
				outcome: "admitted",
				run: "a1.1",
			})
			assert.deepStrictEqual(made.automations.runNow("a1", claude(31), "h1"), { outcome: "repeat" })
			assert.strictEqual(made.automations.run("a1.1")?.forPerson, ADA)
			made.automations.admit("a1", { ...event(5), budget: 9999 }, 40)
			assert.strictEqual(made.automations.run("a1.2")?.budget, 200)
		})

		it("refuses a schedule that isn't one as a problem", () => {
			const made = board()
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{ ...morning, trigger: { kind: "schedule", cron: "every day", timezone: "Mars/Olympus" } },
				ada(11),
				"d1",
			)
			assert.deepStrictEqual(
				saved.problems.map((problem) => problem.why),
				[
					"Its schedule isn't a cron line: it has 2 fields, not 5.",
					"Its schedule's time zone isn't one.",
				],
			)
			const late = made.automations.saveDraft(
				"a1",
				1,
				{ ...morning, trigger: { kind: "schedule", cron: "61 25 * * *", timezone: "UTC" } },
				ada(12),
				"d2",
			)
			assert.deepStrictEqual(
				late.problems.map((problem) => problem.why),
				["Its schedule isn't a cron line: its minute, 61, isn't 0–59."],
			)
		})

		it("hears a change in kira: a new issue in its project, with the fields it names", () => {
			const made = board()
			made.projects.create({ id: "p1", title: "Billing" }, ada(4), "p1")
			made.projects.create({ id: "p2", title: "Other" }, ada(4), "p2")
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					trigger: { kind: "event", on: "issue", project: "p1", fields: { priority: "urgent" } },
				},
				ada(11),
				"d1",
			)
			made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
			made.issues.file(
				{ id: "t1", title: "Elsewhere", project: "p2", priority: "urgent" },
				ada(13),
				"t1",
			)
			made.issues.file({ id: "t2", title: "Not urgent", project: "p1" }, ada(14), "t2")
			assert.strictEqual(made.automations.runs("a1").length, 0)
			made.issues.file(
				{ id: "t3", title: "Card declined", project: "p1", priority: "urgent" },
				ada(15),
				"t3",
			)
			const runs = made.automations.runs("a1")
			assert.deepStrictEqual(
				runs.map((run) => run.cause),
				[{ kind: "event", type: "issue", record: "t3", field: "created" }],
			)
			// a change to it that leaves it urgent in the project is heard too, once per change
			made.issues.edit("t2", "priority", "none", "urgent", ada(16), "e1")
			assert.strictEqual(made.automations.runs("a1").length, 2)
		})

		// SEEN: "when an issue is filed" started a run on every later edit of every issue, and a
		// label could not be asked for at all
		describe("which change starts an event trigger's run, and what it holds after it", () => {
			const TABLE: ReadonlyArray<
				readonly [string, Trig, (made: ReturnType<typeof board>) => void, number]
			> = [
				[
					"filed: one run for being made, none for its labels after",
					{ kind: "event", on: "issue", when: created },
					fileBug,
					1,
				],
				[
					"filed: an edit of one filed before doesn't",
					{ kind: "event", on: "issue", when: created },
					retitleOld,
					0,
				],
				[
					"filed with the label in one change, made and has it: starts",
					{ kind: "event", on: "issue", when: created, conditions: BUG },
					fileBugAtOnce,
					1,
				],
				[
					"filed without the label, made and has it: doesn't",
					{ kind: "event", on: "issue", when: created, conditions: BUG },
					fileBug,
					0,
				],
				[
					"filed with the label in one change: being made isn't its labels changing",
					{ kind: "event", on: "issue", when: labelsChanged, conditions: BUG },
					fileBugAtOnce,
					0,
				],
				[
					"gets the label once filed: starts once",
					{ kind: "event", on: "issue", when: labelsChanged, conditions: BUG },
					fileBug,
					1,
				],
				[
					"gets the label long after: starts",
					{ kind: "event", on: "issue", when: labelsChanged, conditions: BUG },
					labelBare,
					1,
				],
				[
					"filed without it: doesn't",
					{ kind: "event", on: "issue", when: labelsChanged, conditions: BUG },
					filePlain,
					0,
				],
				[
					"had it already, another label put on: doesn't",
					{ kind: "event", on: "issue", when: labelsChanged, conditions: BUG },
					addDesignToOld,
					0,
				],
				[
					"its labels changed: another field changing doesn't",
					{ kind: "event", on: "issue", when: labelsChanged, conditions: BUG },
					retitleOld,
					0,
				],
				[
					"any field changed, on one with the label: starts",
					{ kind: "event", on: "issue", when: changed, conditions: BUG },
					retitleOld,
					1,
				],
				[
					"any field changed, on one without it: doesn't",
					{ kind: "event", on: "issue", when: changed, conditions: BUG },
					retitleBare,
					0,
				],
				[
					"any field changed: being made isn't a change",
					{ kind: "event", on: "issue", when: changed },
					filePlain,
					0,
				],
				[
					"hasn't the label, when made: starts",
					{
						kind: "event",
						on: "issue",
						when: changed,
						conditions: [{ field: "labels", hasNot: "Design" }],
					},
					labelBare,
					1,
				],
				[
					"hasn't the label, when it is put on: doesn't",
					{
						kind: "event",
						on: "issue",
						when: changed,
						conditions: [{ field: "labels", hasNot: "Design" }],
					},
					addDesignToOld,
					0,
				],
				[
					"said as before (no when): every change starts one, made and each edit",
					{ kind: "event", on: "issue", fields: { title: "Crash" } },
					(made) => {
						fileBug(made)
						made.issues.edit("n1", "priority", "none", "high", ada(22), "e4")
					},
					3,
				],
				[
					"a field is a value and a list has one, both after the change",
					{
						kind: "event",
						on: "issue",
						when: changed,
						conditions: [{ field: "title", is: "Renamed" }, ...BUG],
					},
					(made) => {
						retitleOld(made)
						retitleBare(made)
					},
					1,
				],
			]
			for (const [what, trigger, act, runs] of TABLE) {
				it(what, () => {
					assert.strictEqual(runsAfter(trigger, act), runs)
				})
			}

			it("keeps a label named when saved as its id, so a rename leaves it working", () => {
				const made = board()
				made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, ada(3), "l1")
				const saved = made.automations.saveDraft(
					"a1",
					0,
					{
						...morning,
						trigger: { kind: "event", on: "issue", when: labelsChanged, conditions: BUG },
					},
					ada(11),
					"d1",
				)
				assert.deepStrictEqual(made.automations.version("a1", 1)?.definition.trigger, {
					kind: "event",
					on: "issue",
					when: labelsChanged,
					conditions: [{ field: "labels", has: "l_bug" }],
				})
				made.labels.edit("l_bug", "name", "Bug", "Defect", ada(12), "rename")
				made.automations.turnOn("a1", 1, saved.digest, {}, ada(13), "on")
				fileBug(made)
				assert.strictEqual(made.automations.runs("a1").length, 1)
			})

			// SEEN: a run on a new bug had no title or key to reply to
			it("gives the run the record as it is after the change, an issue's key and labels by name", () => {
				const made = board()
				made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, ada(3), "l1")
				const saved = made.automations.saveDraft(
					"a1",
					0,
					{
						...morning,
						trigger: { kind: "event", on: "issue", when: labelsChanged, conditions: BUG },
					},
					ada(11),
					"d1",
				)
				made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
				made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
				made.issues.file({ id: "n1", title: "Crash", description: "x".repeat(5000) }, ada(20), "n1")
				made.issues.edit("n1", "labels", "[]", '["l_bug"]', ada(21), "n1l")
				const input = made.automations.work().start[0]?.input ?? "{}"
				const body: unknown = JSON.parse(input)
				assert.deepInclude(body, {
					type: "issue",
					change: "labels",
					id: "n1",
					title: "Crash",
					key: "KIR-1",
					labels: ["Bug"],
				})
				assert.strictEqual(
					typeof body === "object" && body !== null && "description" in body
						? String(body.description).length
						: 0,
					EVENT_TEXT_MOST + 1,
				)
				// only the fields a person would name: SEEN, an issue's body led with kira's bookkeeping
				for (const field of [
					"original",
					"status_before",
					"archived_with",
					"old_key",
					"counter",
					"status_rank",
					"priority_rank",
				]) {
					assert.notProperty(body, field)
				}
			})

			it("starts one run for an issue filed with the label, its body naming it, and none for one filed without", () => {
				const made = board()
				made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, ada(3), "l1")
				const saved = made.automations.saveDraft(
					"a1",
					0,
					{ ...morning, trigger: { kind: "event", on: "issue", when: created, conditions: BUG } },
					ada(11),
					"d1",
				)
				assert.deepStrictEqual(saved.problems, [])
				made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
				made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
				made.issues.file({ id: "n0", title: "Idea" }, ada(19), "n0")
				made.issues.file({ id: "n1", title: "Crash", labels: ["l_bug"] }, ada(20), "n1")
				const started = made.automations.work().start
				assert.strictEqual(started.length, 1)
				const body: unknown = JSON.parse(started[0]?.input ?? "{}")
				assert.deepInclude(body, {
					type: "issue",
					change: "created",
					id: "n1",
					title: "Crash",
					key: "KIR-2",
					labels: ["Bug"],
				})
				assert.strictEqual(made.automations.runs("a1").length, 1)
			})

			// SEEN: a reply posted as {"text":"…"}, the drafting step's whole output
			it("keeps what an agent step gave back as its words, and anything else's whole", () => {
				const made = board()
				made.automations.saveDraft(
					"a1",
					0,
					{
						...morning,
						steps: {
							summarize: { kind: "agent", prompt: "Summarize.", next: "post" },
							post: {
								kind: "agent",
								prompt: "Post {{ nodes.summarize.output }} and {{nodes.call.output}}.",
								next: "call",
							},
							call: { kind: "web", method: "GET", url: "https://hooks.example.com/x", next: null },
						},
					},
					ada(11),
					"d1",
				)
				const post = made.automations.version("a1", 1)?.definition.steps["post"]
				assert.strictEqual(
					post?.kind === "agent" ? post.prompt : "",
					"Post {{nodes.summarize.output.text}} and {{nodes.call.output}}.",
				)
			})

			it("takes a new issue with a label: one can be filed with it", () => {
				const made = board()
				made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, ada(3), "l1")
				const saved = made.automations.saveDraft(
					"a1",
					0,
					{ ...morning, trigger: { kind: "event", on: "issue", when: created, conditions: BUG } },
					ada(11),
					"d1",
				)
				assert.deepStrictEqual(saved.problems, [])
			})

			it("says a label no one has made, a list asked as one value, and a value asked as a list", () => {
				const made = board()
				const saved = made.automations.saveDraft(
					"a1",
					0,
					{
						...morning,
						trigger: {
							kind: "event",
							on: "issue",
							when: { kind: "changed", field: "colour" },
							conditions: [
								{ field: "project", is: "Launch" },
								{ field: "assignee", is: "nobody@example.com" },
								{ field: "status", is: "flying" },
								{ field: "priority", is: "extreme" },
								{ field: "labels", has: "Nope" },
								{ field: "title", has: "x" },
							],
						},
					},
					ada(11),
					"d1",
				)
				assert.deepStrictEqual(
					saved.problems.map((problem) => problem.why),
					[
						"It starts when colour changes, which isn't a field an issue has.",
						'Unknown project "Launch". Give a project id.',
						'Unknown assignee "nobody@example.com". Give a person\'s email.',
						'Unknown status "flying". Choose one of triage, backlog, todo, in_progress, in_review, done, canceled, duplicate.',
						'Unknown priority "extreme". Choose one of urgent, high, medium, low, none.',
						'No label is called "Nope".',
						"Its trigger asks whether title has a value, but an issue keeps one value there: ask whether it is the value.",
					],
				)
			})
		})

		it("runs a schedule's slot as it comes, and none missed while nothing was awake", () => {
			const made = board()
			const friday = Date.parse("2026-12-11T10:00:00Z")
			const saved = made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, friday), "on")
			// weekdays at nine in London: Monday next
			assert.strictEqual(made.automations.nextScheduled(), Date.parse("2026-12-14T09:00:00Z"))
			assert.deepStrictEqual(made.automations.tendSchedules(friday + 60_000), [])
			// Monday nine, a minute late: the slot runs once, and none before it was on does
			const monday = Date.parse("2026-12-14T09:01:00Z")
			assert.deepStrictEqual(
				made.automations.tendSchedules(monday).map((each) => each.outcome),
				["admitted"],
			)
			assert.deepStrictEqual(made.automations.runs("a1")[0]?.cause, {
				kind: "schedule",
				slot: Date.parse("2026-12-14T09:00:00Z"),
			})
			assert.deepStrictEqual(made.automations.tendSchedules(monday + 1), [])
			assert.strictEqual(made.automations.nextScheduled(), Date.parse("2026-12-15T09:00:00Z"))
			// asleep until Wednesday noon: Wednesday's nine is three hours gone, and is not caught up
			const wednesday = Date.parse("2026-12-16T12:00:00Z")
			assert.deepStrictEqual(made.automations.tendSchedules(wednesday), [])
			assert.strictEqual(made.automations.nextScheduled(), Date.parse("2026-12-17T09:00:00Z"))
		})

		it("catches up one slot missed while nothing was awake, when the version says to", () => {
			const made = board()
			const sunday = Date.parse("2026-12-13T10:00:00Z")
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					trigger: {
						kind: "schedule",
						cron: "0 9 * * 1-5",
						timezone: "Europe/London",
						catchUp: true,
					},
				},
				ada(11),
				"d1",
			)
			made.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, sunday), "on")
			// asleep from the Sunday until Tuesday noon: Tuesday's nine, missed by three hours, runs
			const tuesday = Date.parse("2026-12-15T12:00:00Z")
			assert.deepStrictEqual(
				made.automations.tendSchedules(tuesday).map((each) => each.outcome),
				["admitted"],
			)
			assert.deepStrictEqual(made.automations.runs("a1")[0]?.cause, {
				kind: "schedule",
				slot: Date.parse("2026-12-15T09:00:00Z"),
			})
			// the gap brings one run, not one a slot: the tend that follows brings nothing
			assert.deepStrictEqual(made.automations.tendSchedules(tuesday + 1), [])
			assert.strictEqual(made.automations.nextScheduled(), Date.parse("2026-12-16T09:00:00Z"))
		})

		it("runs a once automation at its moment, once, and turns it off after", () => {
			const made = board()
			const moment = Date.parse("2026-12-14T09:00:00Z")
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					trigger: {
						kind: "schedule",
						cron: "0 9 14 12 *",
						timezone: "Europe/London",
						once: moment,
					},
				},
				ada(11),
				"d1",
			)
			made.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, moment - 3_600_000), "on")
			assert.strictEqual(made.automations.nextScheduled(), moment)
			assert.deepStrictEqual(made.automations.tendSchedules(moment - 60_000), [])
			// its moment come round, however late: it runs, and is off after
			assert.deepStrictEqual(
				made.automations.tendSchedules(moment + 60_000).map((each) => each.outcome),
				["admitted"],
			)
			assert.deepStrictEqual(made.automations.runs("a1")[0]?.cause, {
				kind: "schedule",
				slot: moment,
			})
			// on till that run is over: a run of one that is off is never started
			assert.isTrue(made.automations.get("a1")?.on)
			assert.strictEqual(made.automations.nextScheduled(), null)
			assert.deepStrictEqual(made.automations.tendSchedules(moment + 120_000), [])
			made.automations.ended("a1.1", "done", 0, moment + 180_000)
			assert.isFalse(made.automations.get("a1")?.on)
		})

		it("through the door: a bot runs one that is on, and none while it is off", () => {
			const made = board()
			const door = makeDoor(made)
			const call = {
				actor: claude(40),
				link: (path: string) => `https://app.example${path}`,
				newId: (type: string) => `${type}_x`,
			}
			const off = door.act(
				{ command: "AutomationRun", input: { automation: "a1" }, key: "r0" },
				call,
			)
			assert.strictEqual(off.done, "No run started: it is off. Only a person turns it on.")
			const saved = made.automations.saveDraft("a1", 0, morning, ada(41), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, ada(42), "on")
			const ran = door.act(
				{ command: "AutomationRun", input: { automation: "a1" }, key: "r1" },
				call,
			)
			assert.strictEqual(ran.done, "Queued the run a1.1")
			const retry = door.act(
				{ command: "AutomationRun", input: { automation: "a1" }, key: "r1" },
				call,
			)
			assert.include(retry.done, "a1.1")
			assert.notInclude(retry.done, "erased")
			assert.isUndefined(made.automations.run("a1.2"))
		})
	})
})

/** A run by hand, as Ada. */
const manual = (made: ReturnType<typeof on>, key: string, at: number) =>
	made.automations.runNow("a1", ada(at), key)

describe("running on Checkfu", () => {
	it("sends the live version first, then starts its runs one at a time, oldest first", () => {
		const made = on()
		manual(made, "k1", 20)
		manual(made, "k2", 21)
		const first = made.automations.work()
		assert.deepStrictEqual(
			first.send.map((each) => [each.id, each.checkfuId, "graph" in each.translated]),
			[["a1", null, true]],
		)
		// nothing starts before Checkfu holds the version its runs are pinned to
		assert.deepStrictEqual(first.start, [])
		made.automations.sent("a1", "aut_1", first.send[0]?.digest ?? "")
		const next = made.automations.work()
		assert.deepStrictEqual(next.send, [])
		assert.deepStrictEqual(
			next.start.map((each) => [each.run.id, each.checkfuId]),
			[["a1.1", "aut_1"]],
		)
		made.automations.started("a1.1", "run_1", 30)
		const going = made.automations.work()
		assert.deepStrictEqual(going.start, [])
		assert.deepStrictEqual(going.follow, [
			{ run: "a1.1", checkfuRun: "run_1", budget: 200, life: { _tag: "Going" } },
		])
		made.automations.mirrored("a1.1", { waitingOn: "approve", spent: 3 }, 31)
		assert.strictEqual(made.automations.run("a1.1")?.state, "waiting")
		made.automations.ended("a1.1", "done", 4, 40)
		const ended = made.automations.run("a1.1")
		assert.deepStrictEqual([ended?.state, ended?.endedHow, ended?.spent], ["ended", "done", 4])
		assert.deepStrictEqual(
			made.automations.work().start.map((each) => each.run.id),
			["a1.2"],
		)
		// told twice, a run ends once
		made.automations.ended("a1.1", "failed", 9, 41)
		assert.strictEqual(made.automations.run("a1.1")?.endedHow, "done")
	})

	it("goes from one wait to the next within one reading of the clock", () => {
		const made = on()
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		manual(made, "k1", 20)
		made.automations.started("a1.1", "run_1", 30)
		const stands = () => {
			const run = made.automations.run("a1.1")
			return { life: run?.life, spent: run?.spent }
		}
		made.automations.mirrored("a1.1", { waitingOn: "look", spent: 1 }, 31)
		assert.deepStrictEqual(stands(), { life: { _tag: "Waiting", on: "look" }, spent: 1 })
		made.automations.mirrored("a1.1", { waitingOn: "tell", spent: 2 }, 31)
		assert.deepStrictEqual(stands(), { life: { _tag: "Waiting", on: "tell" }, spent: 2 })
		made.automations.mirrored("a1.1", { waitingOn: null, spent: 3 }, 31)
		assert.deepStrictEqual(stands(), { life: { _tag: "Running" }, spent: 3 })
	})

	it("turns itself off after failures in a row at its limit, and its queued runs never start", () => {
		const made = on()
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		for (const n of [1, 2, 3]) {
			manual(made, `k${n}`, 20 + n)
		}
		manual(made, "k4", 24)
		for (const n of [1, 2, 3]) {
			made.automations.started(`a1.${n}`, `run_${n}`, 30 + n)
			made.automations.ended(`a1.${n}`, n === 2 ? "over_budget" : "failed", 0, 40 + n)
		}
		assert.strictEqual(made.automations.get("a1")?.on, false)
		const stopped = made.automations.run("a1.4")
		assert.deepStrictEqual([stopped?.state, stopped?.endedHow], ["ended", "stopped"])
		assert.deepStrictEqual(made.automations.work().start, [])
	})

	it("starts the count again after a run that does not fail", () => {
		const made = on()
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		const hows = ["failed", "failed", "done", "failed", "failed"] as const
		hows.forEach((how, index) => {
			manual(made, `k${index}`, 20 + index)
			made.automations.started(`a1.${index + 1}`, `run_${index}`, 30 + index)
			made.automations.ended(`a1.${index + 1}`, how, 0, 40 + index)
		})
		assert.strictEqual(made.automations.get("a1")?.on, true)
	})

	it("ends queued runs that will never start: turned off, or pinned to an older version", () => {
		const made = on()
		manual(made, "k1", 20)
		const saved = made.automations.saveDraft("a1", 1, { ...morning, budget: 20 }, ada(21), "d2")
		made.automations.turnOn("a1", 2, saved.digest, {}, ada(22), "on2")
		manual(made, "k2", 23)
		made.automations.tidy(24)
		assert.strictEqual(made.automations.run("a1.1")?.endedHow, "stopped")
		assert.strictEqual(made.automations.run("a1.2")?.state, "queued")
		made.automations.turnOff("a1", ada(25), "off")
		made.automations.tidy(26)
		assert.strictEqual(made.automations.run("a1.2")?.endedHow, "stopped")
		assert.deepStrictEqual(
			made.automations.triggers("a1").map((each) => each.why),
			["It was turned off.", "A newer version was turned on before it started."],
		)
	})

	it("says as it is saved what would stop it being sent, and turns on once that is put right", () => {
		const made = board()
		made.automations.create({ id: "a2", title: "Other" }, ada(10), "a2")
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				steps: {
					...morning.steps,
					post: { kind: "web", method: "POST", url: "https://hooks.example.com/kira", next: "x" },
					x: { kind: "sub", automation: "a2", next: null },
				},
			},
			ada(11),
			"d1",
		)
		assert.deepStrictEqual(saved.problems, [
			{ step: "x", why: "The automation it runs has not been turned on yet." },
		])
		assert.throws(
			() => made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on"),
			/Fix its problems/u,
		)
		// the one it runs is turned on once: the draft that waited for it has nothing wrong any more
		const other = made.automations.saveDraft("a2", 0, morning, ada(13), "d2")
		made.automations.turnOn("a2", 1, other.digest, {}, ada(14), "on-a2")
		assert.strictEqual(made.automations.get("a1")?.latestProblems, 0)
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(15), "on")
		assert.isTrue(made.automations.work().send.every(({ translated }) => "graph" in translated))
	})

	it("turns off one Checkfu cannot run any more, saying why", () => {
		const made = board()
		const saved = made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
		manual(made, "k1", 20)
		made.automations.unsendable("a1", [{ step: "x", why: "Its connection is gone." }], 21)
		assert.strictEqual(made.automations.get("a1")?.on, false)
		assert.strictEqual(made.automations.run("a1.1")?.endedHow, "stopped")
		// the page says why it is off: what it told its person
		assert.match(
			made.automations.offWhy("a1") ?? "",
			/^It turned itself off\. The agent service cannot run it: x: /u,
		)
		// once a person turns it on and off again, it is theirs to say
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(30), "on2")
		assert.strictEqual(made.automations.offWhy("a1"), null)
		made.automations.turnOff("a1", ada(31), "off2")
		assert.strictEqual(made.automations.offWhy("a1"), null)
	})
})

/** A run started on Checkfu, and how it waits at a step. */
const waiting = () => {
	const made = on()
	made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
	manual(made, "k1", 20)
	made.automations.started("a1.1", "run_1", 21)
	return made
}
const wait = (message: string) => ({ node: "post__ask", visit: 1, message })

describe("the yes a run's step waits for", () => {
	it("is asked once, of every member, for that exact input; a changed input needs a new yes", () => {
		const made = waiting()
		assert.strictEqual(made.automations.yesFor("a1.1", wait("POST /x\n\nhello"), 30), undefined)
		assert.strictEqual(made.automations.yesFor("a1.1", wait("POST /x\n\nhello"), 31), undefined)
		const [first] = made.approvals.open(32)
		assert.strictEqual(made.approvals.open(32).length, 1)
		made.automations.yesFor("a1.1", wait("POST /x\n\ngoodbye"), 33)
		const open = made.approvals.open(34)
		assert.strictEqual(open.length, 1)
		assert.notStrictEqual(open[0]?.id, first?.id)
		assert.strictEqual(made.approvals.get(first?.id ?? "")?.state, "withdrawn")
		makeDoor(made).answer(open[0]?.id ?? "", true, ada(35))
		assert.strictEqual(made.automations.yesFor("a1.1", wait("POST /x\n\ngoodbye"), 36), "approved")
		made.automations.yesSent("a1.1", wait(""))
		assert.strictEqual(made.automations.yesFor("a1.1", wait("POST /x\n\ngoodbye"), 37), undefined)
	})

	// KIR-1089: each case of the yes a run keeps, Asked and Sent, read back as the run goes on
	it("once sent is never asked again at that visit, and is asked anew at the step's next visit", () => {
		const made = waiting()
		assert.strictEqual(made.automations.yesDue("a1.1", 29), 29, "no yes asked: due now")
		made.automations.yesFor("a1.1", wait("POST /x"), 30)
		const [asked] = made.approvals.open(31)
		assert.isAbove(made.automations.yesDue("a1.1", 31) ?? 0, 31, "asked: due when it runs out")
		makeDoor(made).answer(asked?.id ?? "", true, ada(32))
		assert.strictEqual(made.automations.yesFor("a1.1", wait("POST /x"), 33), "approved")
		made.automations.yesSent("a1.1", wait(""))
		assert.strictEqual(made.automations.yesDue("a1.1", 34), 34, "sent: nothing to look at")
		assert.strictEqual(made.automations.yesFor("a1.1", wait("POST /x"), 35), undefined)
		assert.strictEqual(made.approvals.open(36).length, 0)
		made.automations.yesFor("a1.1", { ...wait("POST /x"), visit: 2 }, 37)
		const [again] = made.approvals.open(38)
		assert.isDefined(again)
		assert.notStrictEqual(again?.id, asked?.id)
	})

	it("is taken back when its run ends without an answer", () => {
		const made = waiting()
		made.automations.yesFor("a1.1", wait("POST /x"), 30)
		const [asked] = made.approvals.open(31)
		made.automations.ended("a1.1", "stopped", 0, 32, ADA)
		assert.strictEqual(made.approvals.open(33).length, 0)
		assert.strictEqual(made.approvals.get(asked?.id ?? "")?.state, "withdrawn")
	})

	it("keeps the answer it had when its run ends after it", () => {
		const made = waiting()
		made.automations.yesFor("a1.1", wait("POST /x"), 30)
		const [asked] = made.approvals.open(31)
		makeDoor(made).answer(asked?.id ?? "", true, ada(32))
		made.automations.ended("a1.1", "done", 0, 33)
		assert.strictEqual(made.approvals.get(asked?.id ?? "")?.state, "used")
	})

	it("answers declined to a no, and expired when nobody answers in time", () => {
		const made = waiting()
		made.automations.yesFor("a1.1", wait("POST /x"), 30)
		makeDoor(made).answer(made.approvals.open(31)[0]?.id ?? "", false, ada(31))
		assert.strictEqual(made.automations.yesFor("a1.1", wait("POST /x"), 32), "declined")
		const other = waiting()
		other.automations.yesFor("a1.1", wait("POST /x"), 30)
		assert.strictEqual(
			other.automations.yesFor("a1.1", wait("POST /x"), 30 + APPROVAL_LASTS + 1),
			"expired",
		)
	})
})

/** What automations told Ada: notices on an automation, among the rest of her inbox. */
const toldAda = (made: ReturnType<typeof on>) =>
	made.notices.inbox(ADA).entries.filter((entry) => entry.subjectType === "automation")

describe("what an automation tells the person who turned it on", () => {
	it("says once a day that it is dropping triggers, on one notice for the automation", () => {
		const made = on()
		for (let n = 0; n <= WAITING_MOST + 2; n += 1) {
			manual(made, `k${n}`, 20 + n)
		}
		const day = 24 * 60 * 60 * 1000
		manual(made, "late", day + 50)
		const told = toldAda(made)
		assert.deepStrictEqual(
			told.map((each) => [each.reason, each.title, each.count, each.by, each.at]),
			[["triggers_dropped", "Triage new issues", 2, "automations", day + 50]],
		)
		assert.strictEqual(made.notices.inbox(ADA).unread.all, 1)
		assert.deepStrictEqual(made.notices.inbox(ADA).automations, [])
		// done, it stays done until the automation tells her something new
		made.notices.mark(told[0]?.id ?? 0, "done", ada(day + 60))
		assert.strictEqual(toldAda(made).length, 0)
		manual(made, "later", day + 70)
		assert.strictEqual(toldAda(made).length, 0)
		manual(made, "next day", 2 * day + 10)
		assert.strictEqual(toldAda(made)[0]?.state, "unread")
	})

	it("says no more that it drops triggers once it is turned off, or lets one in on a later day", () => {
		const full = () => {
			const made = on()
			for (let n = 0; n <= WAITING_MOST; n += 1) {
				manual(made, `k${n}`, 20 + n)
			}
			assert.strictEqual(toldAda(made)[0]?.reason, "triggers_dropped")
			return made
		}
		const day = 24 * 60 * 60 * 1000
		const off = full()
		off.automations.turnOff("a1", ada(500), "off")
		assert.deepStrictEqual(toldAda(off), [])
		// on again the same day, and dropping again: it is said again
		const digest = off.automations.version("a1", 1)?.digest ?? ""
		off.automations.turnOn("a1", 1, digest, {}, ada(501), "on-again")
		for (let n = 0; n <= WAITING_MOST; n += 1) {
			manual(off, `m${n}`, 510 + n)
		}
		assert.strictEqual(toldAda(off)[0]?.count, 1)
		// room again: the same day it stays said, the next it is over
		const room = full()
		room.automations.ended("a1.1", "stopped", 0, 600)
		manual(room, "same day", 601)
		assert.strictEqual(toldAda(room).length, 1)
		room.automations.ended("a1.2", "stopped", 0, 602)
		manual(room, "next day", day + 1)
		assert.deepStrictEqual(toldAda(room), [])
	})

	it("says when it turned itself off after failures in a row, in its own words", () => {
		const made = on()
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		for (const n of [1, 2, 3]) {
			manual(made, `k${n}`, 20 + n)
			made.automations.started(`a1.${n}`, `run_${n}`, 30 + n)
			made.automations.ended(`a1.${n}`, "failed", 0, 40 + n)
		}
		assert.deepStrictEqual(
			toldAda(made).map((each) => [each.reason, each.excerpt, each.path]),
			[["automation_off", "It turned itself off: 3 runs in a row failed.", "/automation/a1"]],
		)
	})

	it("says one failed run as one, when it turns off after a single failure", () => {
		const made = board()
		const saved = made.automations.saveDraft("a1", 0, { ...morning, errorLimit: 1 }, ada(11), "d1")
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		manual(made, "k1", 21)
		made.automations.started("a1.1", "run_1", 31)
		made.automations.ended("a1.1", "failed", 0, 41)
		// SEEN: "1 runs in a row failed."
		assert.deepStrictEqual(
			toldAda(made).map((each) => each.excerpt),
			["It turned itself off: Its run failed."],
		)
	})

	it("goes with its automation when that is archived", () => {
		const made = on()
		made.notices.fromAutomation(
			{ person: ADA, automation: "a1", reason: "automation_off", why: "Off.", key: "off:1" },
			50,
		)
		assert.strictEqual(toldAda(made).length, 1)
		made.automations.edit("a1", "archived", false, true, ada(60), "arch")
		assert.strictEqual(toldAda(made).length, 0)
	})
})

describe("pausing every automation", () => {
	it("admits nothing, refuses a run by hand, holds queued runs, and turns none off", () => {
		const made = on()
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		manual(made, "k1", 20)
		assert.strictEqual(made.automations.pause(true, ada(21), "p1"), true)
		assert.deepStrictEqual(made.automations.pausing(), {
			_tag: "Paused",
			by: ADA,
			at: 21,
			stopped: 0,
		})
		assert.strictEqual(made.automations.work().paused, true)
		assert.deepStrictEqual(made.automations.work().start, [])
		refused("NotAllowedHere", () => manual(made, "k2", 22))
		assert.strictEqual(
			made.automations.delivered("a1", { _tag: "Carried", digest: "1" }, "{}", 23).outcome,
			"off",
		)
		assert.deepStrictEqual(
			made.automations.runs("a1").map((run) => run.state),
			["queued"],
		)
		assert.strictEqual(made.automations.get("a1")?.on, true)
		refused("PeopleOnly", () => made.automations.pause(false, claude(24), "p2"))
		assert.strictEqual(made.automations.pause(false, ada(25), "p3"), false)
		assert.deepStrictEqual(
			made.automations.work().start.map((each) => each.run.id),
			["a1.1"],
		)
		assert.deepStrictEqual(made.automations.pausing(), { _tag: "Running" })
	})

	// KIR-1093: each life a run on the host has in the runner's hands, and whom its stop is for
	it("gives each run going one life: going, paused for who paused, turned off, or stopped by a person", () => {
		const made = waiting()
		const life = () => made.automations.work().follow.map((each) => each.life)
		assert.deepStrictEqual(life(), [{ _tag: "Going" }])
		made.automations.pause(true, ada(30), "p1")
		assert.deepStrictEqual(life(), [{ _tag: "Paused", by: ADA }])
		assert.strictEqual(stoppedFor({ _tag: "Paused", by: ADA }), ADA)
		made.automations.turnOff("a1", ada(31), "off1")
		assert.deepStrictEqual(life(), [{ _tag: "TurnedOff" }])
		assert.strictEqual(stoppedFor({ _tag: "TurnedOff" }), undefined)
		made.automations.stop("a1.1", ada(32), "s1")
		assert.deepStrictEqual(life(), [{ _tag: "StoppedBy", by: ADA }])
		assert.strictEqual(stoppedFor({ _tag: "StoppedBy", by: ADA }), ADA)
	})
})

/** A run of a1 that failed on Checkfu. */
const failedRun = () => {
	const made = on()
	made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
	manual(made, "k1", 20)
	made.automations.started("a1.1", "cr_1", 21)
	made.automations.ended("a1.1", "failed", 0, 22)
	return made
}

describe("retrying a failed run", () => {
	it("runs it again with its cause, for the person who retried it, continuing Checkfu's run", () => {
		const made = failedRun()
		const retry = made.automations.retry("a1.1", ada(30), "r1")
		assert.strictEqual(made.automations.retry("a1.1", ada(30), "r1"), retry)
		const run = made.automations.run(retry)
		assert.deepStrictEqual(
			[run?.cause, run?.triggerKey, run?.state, run?.from],
			[{ kind: "manual" }, "retry:a1.1", "queued", { _tag: "Retry", of: "a1.1" }],
		)
		// its copy is sent again for this one run, with what the run it retries had done
		assert.deepStrictEqual(made.automations.work().start, [])
		const [sending] = made.automations.work().send
		assert.deepStrictEqual(sending?.resumes, { run: retry, from: "cr_1", keyedAs: "a1.1" })
		made.automations.sent("a1", "aut_1", sending?.digest ?? "")
		assert.deepStrictEqual(
			[made.automations.work().send, made.automations.work().start.map((each) => each.run.id)],
			[[], [retry]],
		)
		// and once more after it starts, as it was: no other run goes on from there
		made.automations.started(retry, "cr_2", 31)
		assert.deepStrictEqual(
			made.automations.work().send.map((each) => each.resumes),
			[null],
		)
	})

	it("is refused for a retry that never started: it has nothing of its own to go on from", () => {
		const made = failedRun()
		const retry = made.automations.retry("a1.1", ada(30), "r1")
		made.automations.ended(retry, "failed", 0, 31)
		refused("NotAllowedHere", () => made.automations.retry(retry, ada(32), "r2"))
	})

	it("is refused for a bot, a run that did not fail, a second retry, a run going, or a pause", () => {
		const made = failedRun()
		refused("PeopleOnly", () => made.automations.retry("a1.1", claude(30), "r0"))
		refused("NotFound", () => made.automations.retry("a1.9", ada(30), "r1"))
		manual(made, "k2", 31)
		refused("NotAllowedHere", () => made.automations.retry("a1.1", ada(32), "r2"))
		made.automations.ended("a1.2", "done", 0, 33)
		refused("NotAllowedHere", () => made.automations.retry("a1.2", ada(34), "r3"))
		made.automations.pause(true, ada(35), "p1")
		refused("NotAllowedHere", () => made.automations.retry("a1.1", ada(36), "r4"))
		made.automations.pause(false, ada(37), "p2")
		const retry = made.automations.retry("a1.1", ada(38), "r5")
		made.automations.ended(retry, "failed", 0, 39)
		refused("NotAllowedHere", () => made.automations.retry("a1.1", ada(40), "r6"))
	})
})

describe("a dry run", () => {
	// SEEN: a failed test offered Retry, and the retry was admitted as a plain run of the live version
	it("is retried as it was tried: dry, of its version, stopping where it stopped, on or off", () => {
		const made = board()
		made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
		// off, and never turned on: a test of its draft fails
		const test = made.automations.runNow("a1", ada(12), "k1", { version: 1, step: "summarize" })
		assert.strictEqual(test.outcome, "admitted")
		const failed = test.outcome === "admitted" ? test.run : ""
		made.automations.ended(failed, "failed", 0, 13)
		const again = made.automations.run(made.automations.retry(failed, ada(14), "r1"))
		assert.deepStrictEqual(
			[again?.dry, again?.version, again?.only, again?.triggerKey],
			[true, 1, "summarize", `retry:${failed}`],
		)
		// on, with a later version live: a whole try of the first is retried as a try of the first
		made.automations.ended(again?.id ?? "", "done", 0, 15)
		const second = made.automations.saveDraft("a1", 1, morning, ada(16), "d2")
		made.automations.turnOn("a1", 2, second.digest, {}, ada(17), "on")
		const tried = made.automations.runNow("a1", ada(18), "k2", { dry: true, version: 1 })
		const whole = tried.outcome === "admitted" ? tried.run : ""
		made.automations.ended(whole, "failed", 0, 19)
		const wholeAgain = made.automations.run(made.automations.retry(whole, ada(20), "r2"))
		assert.deepStrictEqual(
			[wholeAgain?.dry, wholeAgain?.version, wholeAgain?.only],
			[true, 1, null],
		)
	})

	it("tests a draft up to one step: a try that stops after it, one at a time", () => {
		const made = board()
		made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
		// by a person, of a version named, at a step that is there and has one way on
		refused("PeopleOnly", () =>
			made.automations.runNow("a1", claude(12), "k0", { version: 1, step: "summarize" }),
		)
		refused("BadInput", () => made.automations.runNow("a1", ada(12), "k1", { step: "summarize" }))
		refused("BadInput", () =>
			made.automations.runNow("a1", ada(12), "k2", { version: 1, step: "no_such" }),
		)
		const tested = made.automations.runNow("a1", ada(13), "k3", { version: 1, step: "summarize" })
		assert.deepStrictEqual(tested, { outcome: "admitted", run: "a1.1" })
		assert.deepStrictEqual(
			[made.automations.run("a1.1")?.dry, made.automations.run("a1.1")?.only],
			[true, "summarize"],
		)
		// while it goes, no other test of it starts; a whole try still queues behind it
		refused("NotAllowedHere", () =>
			made.automations.runNow("a1", ada(14), "k4", { version: 1, step: "post" }),
		)
		// its twin holds the draft cut after the step: the step leads nowhere, what follows is left
		const sending = made.automations.work().drySend
		const sent = sending[0]
		assert.deepStrictEqual(
			sending.map((each) => [each.id, each.run]),
			[["a1", "a1.1"]],
		)
		const whole = upTo(morning, "post")
		assert.strictEqual(upTo(morning, "summarize").steps["summarize"]?.kind, "agent")
		assert.deepStrictEqual(
			[
				"next" in (upTo(morning, "summarize").steps["summarize"] ?? {}) &&
					upTo(morning, "summarize").steps["summarize"],
				whole.steps["summarize"],
			],
			[
				{ kind: "agent", prompt: "Summarize yesterday's issues.", next: null },
				{ kind: "agent", prompt: "Summarize yesterday's issues.", next: "post" },
			],
		)
		// what nothing leads to any more is left out: the host refuses a step nothing leads to
		assert.deepStrictEqual(Object.keys(upTo(morning, "summarize").steps), ["summarize"])
		assert.deepStrictEqual(Object.keys(upTo(morning, "post").steps), ["summarize", "post"])
		assert.deepStrictEqual(
			Object.keys(
				sent !== undefined && "graph" in sent.translated ? sent.translated.graph.nodes : {},
			).includes("post"),
			false,
		)
		// a step of a kind with more than one way on is left whole
		assert.deepStrictEqual(upTo(morning, "no_such"), morning)
		made.automations.drySent("a1", "aut_dry", sent?.digest ?? "")
		assert.deepStrictEqual(
			made.automations.work().start.map((each) => [each.run.id, each.run.only, each.checkfuId]),
			[["a1.1", "summarize", "aut_dry"]],
		)
		// ended, a whole try of the same version takes a twin of its own: the cut one is not it
		made.automations.started("a1.1", "cr_1", 15)
		made.automations.ended("a1.1", "done", 0, 16)
		made.automations.runNow("a1", ada(17), "k5", { dry: true, version: 1 })
		const next = made.automations.work().drySend
		assert.deepStrictEqual(
			next.map((each) => [each.run, each.digest !== sent?.digest]),
			[["a1.2", true]],
		)
		// and a test may start again
		made.automations.drySent("a1", "aut_dry", next[0]?.digest ?? "")
		made.automations.started("a1.2", "cr_2", 18)
		made.automations.ended("a1.2", "done", 0, 19)
		assert.deepStrictEqual(
			made.automations.runNow("a1", ada(20), "k6", { version: 1, step: "post" }),
			{ outcome: "admitted", run: "a1.3" },
		)
	})

	it("starts a try of an event's draft with the newest record that would start it", () => {
		const made = board()
		made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, ada(3), "l1")
		made.issues.file({ id: "old", title: "Filed before", labels: ["l_bug"] }, ada(4), "old")
		made.issues.file({ id: "bare", title: "No labels" }, ada(5), "bare")
		made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				trigger: { kind: "event", on: "issue", when: { kind: "created" }, conditions: BUG },
			},
			ada(11),
			"d1",
		)
		made.automations.runNow("a1", ada(13), "k1", { dry: true, version: 1 })
		made.automations.drySent("a1", "aut_dry", made.automations.work().drySend[0]?.digest ?? "")
		const input: unknown = JSON.parse(made.automations.work().start[0]?.input ?? "null")
		// the newer issue has no such label: the one that meets the conditions is the sample
		assert.deepInclude(input, { type: "issue", title: "Filed before", labels: ["Bug"] })
		// one that starts by hand has nothing delivered, tried or not
		const plain = board()
		plain.automations.saveDraft("a1", 0, { ...morning, trigger: { kind: "manual" } }, ada(11), "d1")
		plain.automations.runNow("a1", ada(13), "k1", { dry: true, version: 1 })
		plain.automations.drySent("a1", "aut_dry", plain.automations.work().drySend[0]?.digest ?? "")
		assert.strictEqual(plain.automations.work().start[0]?.input, null)
	})

	it("tries a draft while the automation is off, on its dry twin, and counts toward nothing", () => {
		const made = board()
		made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
		refused("PeopleOnly", () =>
			made.automations.runNow("a1", claude(12), "k0", { dry: true, version: 1 }),
		)
		refused("NotAllowedHere", () => made.automations.runNow("a1", ada(12), "k1", { version: 1 }))
		const tried = made.automations.runNow("a1", ada(13), "k2", { dry: true, version: 1 })
		assert.deepStrictEqual(tried, { outcome: "admitted", run: "a1.1" })
		assert.strictEqual(made.automations.run("a1.1")?.dry, true)
		// tidying leaves it: a dry run goes on while the automation is off
		made.automations.tidy(14)
		const sending = made.automations.work().drySend
		assert.deepStrictEqual(
			sending.map((each) => [each.id, each.run, each.checkfuId]),
			[["a1", "a1.1", null]],
		)
		const graph =
			sending[0] !== undefined && "graph" in sending[0].translated
				? sending[0].translated.graph
				: undefined
		assert.strictEqual(graph?.nodes["post"]?.["type"], "code")
		assert.deepStrictEqual(made.automations.work().start, [])
		made.automations.drySent("a1", "aut_dry", sending[0]?.digest ?? "")
		assert.deepStrictEqual(made.automations.work().drySend, [])
		assert.deepStrictEqual(
			made.automations.work().start.map((each) => [each.run.id, each.checkfuId]),
			[["a1.1", "aut_dry"]],
		)
		made.automations.started("a1.1", "cr_1", 15)
		assert.deepStrictEqual(
			made.automations.work().follow.map((each) => each.life),
			[{ _tag: "Going" }],
		)
		made.automations.ended("a1.1", "failed", 0, 16)
		assert.strictEqual(made.automations.get("a1")?.errorsInRow, 0)
	})
})

/** a1 runs a2 as its one step; a2 is made, and on when asked. */
const parentAndChild = (childOn: boolean) => {
	const made = board()
	made.automations.create({ id: "a2", title: "Post the summary" }, ada(4), "a2")
	if (childOn) {
		const child = made.automations.saveDraft("a2", 0, morning, ada(5), "c1")
		made.automations.turnOn("a2", 1, child.digest, {}, ada(6), "c-on")
		made.automations.sent("a2", "aut_2", made.automations.work().send[0]?.digest ?? "")
	}
	const parent = made.automations.saveDraft(
		"a1",
		0,
		{ ...morning, start: "child", steps: { child: { kind: "sub", automation: "a2", next: null } } },
		ada(7),
		"p1",
	)
	made.automations.turnOn("a1", 1, parent.digest, {}, ada(8), "p-on")
	manual(made, "k1", 20)
	return made
}

describe("another automation run as a step", () => {
	it("shows only live callers, even beyond the list limit and under newer drafts", () => {
		const made = parentAndChild(true)
		const automations = made.automations
		for (let i = 0; i < 501; i++) {
			automations.create({ id: "extra_" + i, title: "Other " + i }, ada(i + 30), "extra_" + i)
		}
		const callers = () => automations.callers("a2")
		const parent = { id: "a1", title: "Triage new issues", version: 1, steps: ["child"] }
		assert.deepStrictEqual(callers(), { count: 1, parents: [parent] })
		const draft = automations.saveDraft("a1", 1, morning, ada(600), "v2")
		assert.deepStrictEqual(callers(), { count: 1, parents: [parent] })
		automations.turnOn("a1", 2, draft.digest, {}, ada(601), "publish")
		assert.strictEqual(callers().count, 0)
		const step = { kind: "sub" as const, automation: "a2", next: null }
		const again = automations.saveDraft(
			"a1",
			2,
			{ ...morning, start: "first", steps: { first: { ...step, next: "second" }, second: step } },
			ada(602),
			"v3",
		)
		assert.strictEqual(callers().count, 0)
		automations.turnOn("a1", 3, again.digest, {}, ada(603), "republish")
		assert.deepStrictEqual(callers(), {
			count: 1,
			parents: [{ ...parent, version: 3, steps: ["first", "second"] }],
		})
		const other = automations.saveDraft(
			"extra_0",
			0,
			{ ...morning, start: "child", steps: { child: step } },
			ada(604),
			"other",
		)
		automations.turnOn("extra_0", 1, other.digest, {}, ada(605), "other-on")
		assert.strictEqual(callers().count, 2)
		automations.edit("extra_0", "archived", false, true, ada(606), "archive")
		assert.strictEqual(callers().count, 1)
		automations.turnOff("a1", ada(607), "stop")
		assert.strictEqual(callers().count, 0)
	})

	it("is admitted once for each visit, one deeper in the chain, for the same person", () => {
		const made = parentAndChild(true)
		const first = made.automations.child("a1.1", "child", 1, 21)
		assert.deepStrictEqual(made.automations.child("a1.1", "child", 1, 22), first)
		assert.deepStrictEqual(first, { outcome: "admitted", run: "a2.1" })
		const run = made.automations.run("a2.1")
		assert.deepStrictEqual(
			[run?.cause, run?.depth, run?.forPerson, run?.dry],
			[{ kind: "run", run: "a1.1" }, 1, ADA, false],
		)
		assert.deepStrictEqual(made.automations.child("a1.1", "child", 2, 23), {
			outcome: "admitted",
			run: "a2.2",
		})
	})

	it("starts nothing when the other automation is off, or the step runs none", () => {
		const made = parentAndChild(false)
		assert.deepStrictEqual(made.automations.child("a1.1", "child", 1, 21), {
			outcome: "dropped",
			why: "Post the summary is off.",
		})
		assert.strictEqual(made.automations.child("a1.1", "nothing", 1, 22).outcome, "dropped")
		assert.deepStrictEqual(made.automations.runs("a2"), [])
	})
})

const plannedIssue = () => {
	const made = board()
	made.projects.create({ id: "p1", title: "Launch" }, ada(4), "p1")
	made.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, ada(5), "m1")
	made.cycles.create({ id: "c1", name: "One", start: 20_270_104, end: 20_270_117 }, ada(6), "c1")
	made.issues.file(
		{ id: "i1", title: "Ship", project: "p1", milestone: "m1", cycle: "c1" },
		ada(7),
		"i1",
	)
	return made
}

describe("an issue's current cycle and milestone in automations", () => {
	it.each(["cycle", "milestone"])("matches its %s again only after undo", (field) => {
		const made = plannedIssue()
		made.projects.create({ id: "web", title: "Web" }, ada(8), "web")
		if (field === "cycle") {
			made.cycles.edit("c1", "archived", false, true, ada(9), "remove")
		} else {
			made.issues.edit("i1", "project", "p1", "web", ada(9), "move")
		}
		const changed = made.lastLine()
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				trigger: {
					kind: "event",
					on: "issue",
					when: { kind: "changed", field: "title" },
					conditions: [{ field, is: field === "cycle" ? "c1" : "m1" }],
				},
			},
			ada(10),
			"draft",
		)
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(11), "on")
		made.issues.edit("i1", "title", "Ship", "Ship later", ada(12), "title")
		assert.isEmpty(made.automations.runs("a1"))
		made.undo(changed, ada(13), "undo")
		made.issues.edit("i1", "title", "Ship later", "Ship now", ada(14), "title-again")
		assert.lengthOf(made.automations.runs("a1"), 1)
	})

	it("uses the same current fields for a draft's sample and the input to its runner", () => {
		const made = plannedIssue()
		made.cycles.edit("c1", "archived", false, true, ada(8), "cycle")
		made.milestones.edit("m1", "archived", false, true, ada(9), "milestone")
		made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				trigger: {
					kind: "event",
					on: "issue",
					conditions: [
						{ field: "cycle", isEmpty: true },
						{ field: "milestone", isEmpty: true },
					],
				},
			},
			ada(10),
			"draft",
		)
		made.automations.runNow("a1", ada(11), "try", { dry: true, version: 1 })
		made.automations.drySent("a1", "aut_dry", made.automations.work().drySend[0]?.digest ?? "")
		const input: unknown = JSON.parse(made.automations.work().start[0]?.input ?? "null")
		assert.deepInclude(input, { id: "i1", cycle: null })
	})
})

/** a1, on, works each urgent issue once: a queue asked again after an issue changes. */
const urgentQueue = (made: ReturnType<typeof board>, backlog?: "work" | "only_new") => {
	const saved = made.automations.saveDraft(
		"a1",
		0,
		{
			...morning,
			trigger: {
				kind: "queue",
				view: "lake_issues",
				filters: [{ column: "priority", op: "eq", value: "urgent" }],
				on: ["issue"],
			},
		},
		ada(11),
		"d1",
	)
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on", backlog)
}

describe("a queue", () => {
	it("starts work only on issues still in one of the queue's milestones", () => {
		const made = board()
		made.projects.create({ id: "launch", title: "Launch" }, ada(4), "launch")
		made.projects.create({ id: "web", title: "Web" }, ada(4), "web")
		for (const id of ["alpha", "beta"]) {
			made.milestones.create({ id, project: "launch", name: id }, ada(5), id)
		}
		for (const id of ["removed", "moved", "current"]) {
			made.issues.file(
				{ id, title: id, project: "launch", milestone: id === "removed" ? "alpha" : "beta" },
				ada(6),
				id,
			)
		}
		made.milestones.edit("alpha", "archived", false, true, ada(7), "remove")
		made.issues.edit("moved", "project", "launch", "web", ada(8), "move")
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				trigger: {
					kind: "queue",
					view: "lake_issues",
					filters: [{ column: "milestone", op: "in", value: ["alpha", "beta"] }],
					on: ["issue"],
				},
			},
			ada(9),
			"d1",
		)
		assert.strictEqual(made.automations.queueMatching("a1", 1, 10), 1)
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(11), "on")
		made.automations.tendQueues(12)
		assert.deepStrictEqual(
			made.automations.runs("a1").map((run) => run.triggerKey),
			["queue:current"],
		)
	})

	for (const column of ["cycle", "milestone"] as const) {
		it.each(["removed", "restored"])(`rechecks issues when their ${column} is %s`, (change) => {
			const made = plannedIssue()
			const id = column === "cycle" ? "c1" : "m1"
			const remove = (at: number) => {
				const target = column === "cycle" ? made.cycles : made.milestones
				target.edit(id, "archived", false, true, ada(at), "remove")
				return made.lastLine()
			}
			const removed = change === "restored" ? remove(8) : undefined
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					trigger: {
						kind: "queue",
						view: "lake_issues",
						filters: [{ column, op: "eq", value: change === "restored" ? id : null }],
						on: ["issue"],
					},
				},
				ada(9),
				"d1",
			)
			made.automations.turnOn("a1", 1, saved.digest, {}, ada(10), "on")
			assert.isEmpty(made.automations.tendQueues(1000))
			if (column === "cycle") {
				made.milestones.edit("m1", "archived", false, true, ada(2000), "other")
			} else {
				made.cycles.edit("c1", "archived", false, true, ada(2000), "other")
			}
			assert.isNull(made.automations.nextQueue())
			if (removed === undefined) {
				remove(3000)
			} else {
				made.undo(removed, ada(3000), "restore")
			}
			assert.strictEqual(made.automations.queueMatching("a1", 1, 3000), 1)
			assert.strictEqual(made.automations.nextQueue(), 61_000)
			assert.isEmpty(made.automations.tendQueues(60_999))
			made.automations.tendQueues(61_000)
			assert.deepStrictEqual(
				made.automations.runs("a1").map((run) => run.triggerKey),
				["queue:i1"],
			)
			const [sent] = made.automations.work().send
			made.automations.sent("a1", "aut_1", sent?.digest ?? "")
			const input: unknown = JSON.parse(made.automations.work().start[0]?.input ?? "null")
			assert.deepInclude(input, {
				id: "i1",
				cycle: column === "cycle" && change === "restored" ? "c1" : null,
			})
			assert.isNull(made.automations.nextQueue())
		})
	}

	it("counts and starts only issues due in the last day in UTC", () => {
		const made = board()
		const midnight = Date.UTC(2026, 0, 15)
		for (const due of [20_260_114, 20_260_115, 20_260_116]) {
			made.issues.file({ id: `i${due}`, title: "Task", due }, ada(5), `file-${due}`)
		}
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				trigger: {
					kind: "queue",
					view: "lake_issues",
					filters: [{ column: "due", op: "since", value: 1 }],
					on: ["issue"],
				},
			},
			ada(11),
			"d1",
		)
		assert.strictEqual(made.automations.queueMatching("a1", 1, midnight), 1)
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(midnight), "on")
		made.automations.tendQueues(midnight + 1)
		assert.deepStrictEqual(
			made.automations.runs("a1").map((run) => run.triggerKey),
			["queue:i20260115"],
		)
	})

	it("admits each record that newly matches once, asked at most once a minute (QueueAdmitsNewMatchesOnce)", () => {
		const made = board()
		made.issues.file({ id: "t1", title: "Card declined", priority: "urgent" }, ada(5), "t1")
		made.issues.file({ id: "t2", title: "Typo", priority: "low" }, ada(6), "t2")
		assert.strictEqual(made.automations.queueMatching("a1", 0, 10), null)
		urgentQueue(made)
		// turned on with its backlog: asked at once
		assert.strictEqual(made.automations.nextQueue(), 0)
		made.automations.tendQueues(1000)
		assert.deepStrictEqual(
			made.automations.runs("a1").map((run) => [run.triggerKey, run.cause]),
			[["queue:t1", { kind: "event", type: "issue", record: "t1", field: "queue" }]],
		)
		assert.strictEqual(made.automations.nextQueue(), null)
		// a change marks it to be asked again, no sooner than a minute after the last ask
		made.issues.file({ id: "t3", title: "Outage", priority: "urgent" }, ada(1500), "t3")
		assert.strictEqual(made.automations.nextQueue(), 61_000)
		assert.deepStrictEqual(made.automations.tendQueues(30_000), [])
		made.automations.tendQueues(61_000)
		made.automations.tendQueues(200_000)
		assert.strictEqual(made.automations.nextQueue(), null)
		assert.deepStrictEqual(
			made.automations.runs("a1").map((run) => run.triggerKey),
			["queue:t3", "queue:t1"],
		)
	})

	it("works each unassigned urgent issue, and tells its run which one", () => {
		const made = board()
		made.issues.file({ id: "t1", title: "Outage", priority: "urgent" }, ada(5), "t1")
		made.issues.file({ id: "t2", title: "Taken", priority: "urgent", assignee: ADA }, ada(6), "t2")
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				trigger: {
					kind: "queue",
					view: "lake_issues",
					filters: [
						{ column: "priority", op: "eq", value: "urgent" },
						{ column: "assignee", op: "eq", value: null },
					],
					on: ["issue"],
				},
			},
			ada(11),
			"d1",
		)
		assert.deepStrictEqual(saved.problems, [])
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
		made.automations.tendQueues(1000)
		const [sent] = made.automations.work().send
		made.automations.sent("a1", "aut_1", sent?.digest ?? "")
		const body: unknown = JSON.parse(made.automations.work().start[0]?.input ?? "null")
		assert.deepInclude(body, { type: "issue", id: "t1", key: "KIR-1", title: "Outage" })
		assert.strictEqual(made.automations.runs("a1").length, 1)
	})

	it("of coding sessions is asked again when one starts", () => {
		const made = board()
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				trigger: {
					kind: "queue",
					view: "lake_sessions",
					filters: [{ column: "harness", op: "eq", value: "acp" }],
					on: ["code_session"],
				},
			},
			ada(11),
			"d1",
		)
		assert.deepStrictEqual(saved.problems, [])
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
		made.automations.tendQueues(1000)
		assert.isNull(made.automations.nextQueue())
		const machine = `machine_${"a".repeat(32)}`
		made.machines.connect({ id: machine, name: "Mini" }, ada(13))
		made.machines.saidAcp(machine, true)
		made.code.start(
			{ id: "c1", title: "Fix", prompt: "Fix it", harness: "acp", machine },
			ada(2000),
			"c1",
		)
		const due = made.automations.nextQueue()
		assert.isNotNull(due)
		assert.strictEqual(made.automations.tendQueues(due ?? 0).length, 1)
	})

	it.each([1, 999, 1000, 1001])(
		"leaves all %i existing matches when activated only for new records",
		(count) => {
			const db = memory()
			const made = board(db)
			db.run(
				`WITH RECURSIVE backlog(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM backlog WHERE n < ?)
				INSERT INTO issues (id, number, title, status, priority, created_at, updated_at)
				SELECT 'old_' || n, 10000+n, 'Outage', 'todo', 'urgent', 5, 5 FROM backlog`,
				count,
			)
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					trigger: {
						kind: "queue",
						view: "lake_issues",
						filters: [{ column: "priority", op: "eq", value: "urgent" }],
						on: ["issue"],
					},
				},
				ada(11),
				"d1",
			)
			assert.strictEqual(made.automations.queueMatching("a1", 1, 11), count)
			made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on", "only_new")
			assert.strictEqual(made.automations.queueMatching("a1", 1, 13), 0)
			made.issues.file({ id: "t2", title: "Outage", priority: "urgent" }, ada(70_000), "t2")
			made.automations.tendQueues(200_000)
			assert.strictEqual(made.automations.nextQueue(), null)
			assert.strictEqual(made.automations.queueMatching("a1", 1, 200_000), 0)
			assert.deepStrictEqual(
				made.automations.runs("a1").map((run) => run.triggerKey),
				["queue:t2"],
			)
		},
	)

	it("stops at the waiting cap without dropping a match, and leaves a backlog past it unless asked", () => {
		const made = board()
		for (let each = 0; each < WAITING_MOST + 5; each += 1) {
			made.issues.file(
				{ id: `t${each}`, title: `Urgent ${each}`, priority: "urgent" },
				ada(5),
				`t${each}`,
			)
		}
		urgentQueue(made, "work")
		made.automations.tendQueues(1000)
		assert.strictEqual(made.automations.runs("a1").length, WAITING_MOST)
		assert.strictEqual(made.automations.nextQueue(), 61_000)
		assert.strictEqual(
			made.automations.triggers("a1").filter((each) => each.outcome === "dropped").length,
			0,
		)
		for (const run of made.automations.runs("a1")) {
			made.automations.ended(run.id, "done", 0, 2000)
		}
		assert.lengthOf(made.automations.tendQueues(61_000), 5)
		assert.strictEqual(made.automations.nextQueue(), null)
		assert.strictEqual(made.automations.queueMatching("a1", 1, 61_000), 0)
		// unsaid, a backlog past the cap is left for only new ones
		const left = board()
		for (let each = 0; each < WAITING_MOST + 5; each += 1) {
			left.issues.file(
				{ id: `t${each}`, title: `Urgent ${each}`, priority: "urgent" },
				ada(5),
				`t${each}`,
			)
		}
		urgentQueue(left)
		left.automations.tendQueues(1000)
		assert.strictEqual(left.automations.runs("a1").length, 0)
	})

	it("is a problem when its filters name what its view lacks", () => {
		const made = board()
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				trigger: {
					kind: "queue",
					view: "lake_issues",
					filters: [{ column: "secret", op: "eq", value: "x" }],
					on: ["issue"],
				},
			},
			ada(11),
			"d1",
		)
		assert.deepStrictEqual(
			saved.problems.map((each) => each.why),
			["Its queue: lake_issues has no column secret."],
		)
	})
})

describe("an automation at a glance", () => {
	it("says its bot, how it last ran, when its schedule runs next, and what today's runs spent", () => {
		const made = on()
		const DAY = 86_400_000
		// a run yesterday and one today: only today's counts toward today
		const yesterday = 20 * DAY - 1000
		const today = 20 * DAY + 3_600_000
		manual(made, "k1", yesterday)
		manual(made, "k2", today)
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		made.automations.started("a1.1", "run_1", yesterday + 10)
		made.automations.ended("a1.1", "done", 30, yesterday + 20)
		made.automations.started("a1.2", "run_2", today + 10)
		made.automations.ended("a1.2", "failed", 7, today + 20)
		const [glance] = made.automations.glances(today + 60_000)
		assert.strictEqual(glance?.bot, BOT)
		assert.deepStrictEqual(glance?.lastRun, { number: 2, endedHow: "failed", at: today + 20 })
		assert.strictEqual(glance?.spentToday, 7)
		// both were in January; on the first of February, UTC, the month starts again
		assert.strictEqual(glance?.spentMonth, 37)
		assert.strictEqual(made.automations.spentMonth("a1", today), 37)
		assert.strictEqual(made.automations.glances(31 * DAY)[0]?.spentMonth, 0)
		// weekdays at nine in London: the slot after now
		const next = glance?.nextRunAt ?? 0
		assert.ok(next > today + 60_000 && next - today < 4 * DAY)
		assert.strictEqual(new Date(next).getUTCMinutes(), 0)
	})

	it("reads an archived one's glance only when asked for the archived ones", () => {
		const made = on()
		manual(made, "k1", 50)
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		made.automations.started("a1.1", "run_1", 60)
		made.automations.ended("a1.1", "done", 0, 70)
		made.automations.edit("a1", "archived", false, true, ada(80), "archive")
		assert.deepStrictEqual(made.automations.glances(100), [])
		const [glance] = made.automations.glances(100, true)
		assert.strictEqual(glance?.id, "a1")
		assert.deepStrictEqual(glance?.lastRun, { number: 1, endedHow: "done", at: 70 })
	})

	it("reads an answer from a server before webhook addresses as one never made", () => {
		const made = board()
		const encoded = Schema.encodeSync(Automation)(made.automations.get("a1")!)
		const { hookMadeAt: _, ...older } = encoded
		assert.isNull(Schema.decodeSync(Automation)(older).hookMadeAt)
	})

	it("plans nothing for one that is off, and has no last run before one ends", () => {
		const made = board()
		made.automations.saveDraft("a1", 0, morning, ada(11), "d1")
		assert.deepStrictEqual(made.automations.glances(100), [
			{
				id: "a1",
				bot: BOT,
				lastRun: null,
				nextRunAt: null,
				spentToday: 0,
				spentMonth: 0,
				trigger: "schedule",
				lastTestAt: null,
				local: false,
				madeByBot: null,
			},
		])
	})

	it("says when it was last tested apart from its last run: none, a test alone, a test then a run", () => {
		const made = on()
		const glance = () => made.automations.glances(100)[0]
		assert.deepStrictEqual([glance()?.lastRun, glance()?.lastTestAt], [null, null])
		// a test ends: not a run, but said
		made.automations.runNow("a1", ada(20), "k1", { dry: true, version: 1 })
		made.automations.drySent("a1", "aut_dry", made.automations.work().drySend[0]?.digest ?? "")
		made.automations.started("a1.1", "cr_1", 30)
		made.automations.ended("a1.1", "done", 0, 40)
		assert.deepStrictEqual([glance()?.lastRun, glance()?.lastTestAt], [null, 40])
		// then a run ends: both are said, each its own
		manual(made, "k2", 50)
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		made.automations.started("a1.2", "run_2", 60)
		made.automations.ended("a1.2", "done", 0, 70)
		assert.deepStrictEqual(
			[glance()?.lastRun, glance()?.lastTestAt],
			[{ number: 2, endedHow: "done", at: 70 }, 40],
		)
		// an answer from a server that does not know it yet reads as never tested
		assert.strictEqual(
			Schema.decodeSync(AutomationGlance)({
				id: "a1",
				bot: null,
				lastRun: null,
				nextRunAt: null,
				spentToday: 0,
				spentMonth: 0,
				trigger: "schedule",
			}).lastTestAt,
			null,
		)
	})

	it("says the kind of its trigger: the live version's, the newest before one is on, none before any", () => {
		const made = board()
		const triggers: ReadonlyArray<Trigger> = [
			{ kind: "manual" },
			morning.trigger,
			{ kind: "event", on: "issue" },
			{ kind: "queue", view: "lake_issues", filters: [], on: ["issue"] },
			{ kind: "webhook" },
			{ kind: "email" },
		]
		triggers.forEach((trigger, index) => {
			const id = `t${index}`
			made.automations.create({ id, title: trigger.kind }, ada(20 + index), id)
			made.automations.saveDraft(id, 0, { ...morning, trigger }, ada(30 + index), `d${id}`)
		})
		// on with a schedule, then a webhook drafted after it: the live one's is said
		const saved = made.automations.saveDraft("a1", 0, morning, ada(40), "a1-1")
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(41), "a1-on")
		made.automations.saveDraft(
			"a1",
			1,
			{ ...morning, trigger: { kind: "webhook" } },
			ada(42),
			"a1-2",
		)
		made.automations.create({ id: "none", title: "Nothing yet" }, ada(50), "none")
		const kinds = Object.fromEntries(
			made.automations.glances(100).map((glance) => [glance.id, glance.trigger]),
		)
		assert.deepStrictEqual(kinds, {
			t0: "manual",
			t1: "schedule",
			t2: "event",
			t3: "queue",
			t4: "webhook",
			t5: "email",
			a1: "schedule",
			none: null,
		})
		// a glance from a server without the field reads as none
		assert.strictEqual(
			Schema.decodeSync(AutomationGlance)({
				id: "a1",
				bot: null,
				lastRun: null,
				nextRunAt: null,
				spentToday: 0,
				spentMonth: 0,
			}).trigger,
			null,
		)
	})
})

describe("what automations told people before their notices were notices", () => {
	it("moves over: one notice for each person's automation, the newest cause last, done only if all were", () => {
		const sql = unmigrated()
		const fold = MIGRATIONS.findIndex((entry) => entry.includes("notice_causes ADD COLUMN why"))
		assert.isAbove(fold, 0)
		migrate(sql, MIGRATIONS.slice(0, fold))
		sql.run("INSERT INTO people (email, name, joined_at) VALUES (?, ?, ?)", ADA, "Ada", 1)
		sql.run(
			"INSERT INTO automations (id, title, description, created_by, created_at, updated_at) VALUES ('a1', 'Triage', '', ?, 1, 1)",
			ADA,
		)
		const told = (reason: string, why: string, key: string, state: string, at: number) =>
			sql.run(
				"INSERT INTO automation_notices (person, automation, reason, why, key, state, at) VALUES (?, 'a1', ?, ?, ?, ?, ?)",
				ADA,
				reason,
				why,
				key,
				state,
				at,
			)
		told("triggers_dropped", "Dropped some.", "dropped:a1:1", "done", 10)
		told("automation_off", "It turned itself off.", "off:a1:2", "unread", 20)
		migrate(sql, MIGRATIONS)
		const made = makeBoard(sql)
		const [notice] = made.notices.inbox(ADA).entries
		assert.deepStrictEqual(
			[
				notice?.subjectType,
				notice?.reason,
				notice?.count,
				notice?.excerpt,
				notice?.at,
				notice?.state,
			],
			["automation", "automation_off", 2, "It turned itself off.", 20, "unread"],
		)
		// its key still notices once
		made.notices.fromAutomation(
			{ person: ADA, automation: "a1", reason: "automation_off", why: "Again.", key: "off:a1:2" },
			30,
		)
		assert.strictEqual(made.notices.inbox(ADA).entries[0]?.count, 2)
	})
})

describe("a person stopping a run", () => {
	it("ends one queued now, and has the runner stop one going, for them and counted as no error", () => {
		const made = on()
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		manual(made, "k1", 20)
		manual(made, "k2", 21)
		made.automations.started("a1.1", "run_1", 30)
		// queued: it ends at once
		made.automations.stop("a1.2", ada(31), "s2")
		assert.deepStrictEqual(
			[made.automations.run("a1.2")?.state, made.automations.run("a1.2")?.endedHow],
			["ended", "stopped"],
		)
		// going: the runner is told to stop it, for Ada
		made.automations.stop("a1.1", ada(32), "s1")
		assert.deepStrictEqual(made.automations.work().follow, [
			{ run: "a1.1", checkfuRun: "run_1", budget: 200, life: { _tag: "StoppedBy", by: ADA } },
		])
		// sent again with its key, it is the same stop; with another, it is refused
		made.automations.stop("a1.1", ada(33), "s1")
		refused("NotAllowedHere", () => made.automations.stop("a1.1", ada(34), "s3"))
		made.automations.ended("a1.1", "stopped", 0, 40, ADA)
		assert.strictEqual(made.automations.get("a1")?.errorsInRow, 0)
		refused("NotAllowedHere", () => made.automations.stop("a1.1", ada(41), "s4"))
	})

	it("is a person's alone", () => {
		const made = on()
		manual(made, "k1", 20)
		refused("PeopleOnly", () => made.automations.stop("a1.1", claude(21), "s1"))
	})
})

describe("a run's steps", () => {
	it("are read through kira by its person and their agent once it has started", () => {
		const made = on()
		manual(made, "k1", 20)
		refused("NotAllowedHere", () => made.automations.traced("a1.1"))
		// her agent too, until it has started
		refused("NotAllowedHere", () => made.automations.traced("a1.1"))
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		made.automations.started("a1.1", "run_1", 30)
		// with its run on the host, the version it ran, and what it started with: none, for a manual run
		const traced = made.automations.traced("a1.1")
		assert.strictEqual(made.automations.traced("a1.1").checkfuRun, "run_1")
		assert.strictEqual(traced.checkfuRun, "run_1")
		assert.deepStrictEqual(
			Object.keys(traced.definition?.steps ?? {}),
			Object.keys(made.automations.versions("a1")[0]?.definition.steps ?? {}),
		)
		assert.isNull(traced.input)
		refused("NotFound", () => made.automations.traced("a1.9"))
	})
})

const issueTrigger = (conditions: ReadonlyArray<EventCondition>, when?: EventWhen): Definition => ({
	...morning,
	trigger: { kind: "event", on: "issue", ...(when === undefined ? {} : { when }), conditions },
})

const problemsOfTrigger = (conditions: ReadonlyArray<EventCondition>) =>
	board()
		.automations.saveDraft("a1", 0, issueTrigger(conditions), ada(11), "d1")
		.problems.map((problem) => problem.why)

// KIR-325: an event trigger's conditions with the wider set of operators, what it was before the
// change (was.<field>) and who made it (by, by_kind): the engine reads them as the unit tests of
// Conditions.ts do, and the save-time check names what can never match.
describe("an event trigger's conditions, wider", () => {
	it("starts on a change from one value to another, by a person: the one run, not the others", () => {
		const trigger: Trig = {
			kind: "event",
			on: "issue",
			when: { kind: "changed", field: "status" },
			conditions: [
				{ field: "was.status", is: "in_progress" },
				{ field: "status", is: "done" },
				{ field: "by_kind", is: "person" },
				{ field: "title", contains: "login" },
			],
		}
		const moves = (by: ReturnType<typeof ada>, first: string, title = "Login fails") =>
			runsAfter(trigger, (made) => {
				made.issues.file({ id: "i1", title }, ada(13), "i1")
				if (first !== "backlog") {
					made.issues.edit("i1", "status", "backlog", first, ada(14), "s1")
				}
				made.issues.edit("i1", "status", first, "done", by, "s2")
			})
		// in progress to done, by a person, in a login issue
		assert.strictEqual(moves(ada(15), "in_progress"), 1)
		// by an agent, from backlog, or of another title: none
		assert.strictEqual(moves(claude(15), "in_progress"), 0)
		assert.strictEqual(moves(ada(15), "backlog"), 0)
		assert.strictEqual(moves(ada(15), "in_progress", "Slow page"), 0)
	})

	it("starts when every condition holds and one of an any-of group does", () => {
		const trigger: Trig = {
			kind: "event",
			on: "issue",
			when: { kind: "created" },
			conditions: [{ field: "priority", is: "urgent" }],
			any: [
				{ field: "title", contains: "login" },
				{ field: "title", contains: "payment" },
			],
		}
		const filed = (title: string, priority: "urgent" | "low") =>
			runsAfter(trigger, (made) => {
				made.issues.file({ id: "n1", title, priority }, ada(13), "n1")
			})
		assert.strictEqual(filed("Login fails", "urgent"), 1)
		assert.strictEqual(filed("Payment declined", "urgent"), 1)
		assert.strictEqual(filed("Slow page", "urgent"), 0, "none of the group")
		assert.strictEqual(filed("Login fails", "low"), 0, "the condition outside the group")
	})

	it("checks the group's conditions as it checks the others", () => {
		const whys = problemsOfTrigger([])
		assert.deepStrictEqual(whys, [])
		const made = board()
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				...morning,
				trigger: {
					kind: "event",
					on: "issue",
					any: [
						{ field: "title", gt: 3 },
						{ field: "colour", is: "red" },
					],
				},
			},
			ada(11),
			"d1",
		)
		assert.deepStrictEqual(
			saved.problems.map((problem) => problem.why),
			[
				"Its trigger asks whether title is more than, but that is words, not a number: ask whether it is, contains or starts with the words.",
				"Its trigger asks for colour, which isn't a field an issue has, so it never starts.",
			],
		)
	})

	it("says what can never match: more or less than on words, contains on a number", () => {
		const whys = problemsOfTrigger([
			{ field: "title", gt: 3 },
			{ field: "number", contains: "1" },
			{ field: "labels", startsWith: "l_" },
			{ field: "was.colour", is: "red" },
		])
		assert.deepStrictEqual(
			whys.filter((why) => why.includes("Its trigger")),
			[
				"Its trigger asks whether title is more than, but that is words, not a number: ask whether it is, contains or starts with the words.",
				"Its trigger asks whether number contains, but that is a number: ask whether it is, is more than, or is less than a number.",
				"Its trigger asks whether labels starts with, but an issue keeps a list there, so it never starts: ask whether it has the value, or is empty.",
				"Its trigger asks for was.colour, which isn't a field an issue has, so it never starts.",
			],
		)
		// the ones that fit are no problem
		assert.deepStrictEqual(
			problemsOfTrigger([
				{ field: "priority", in: ["urgent", "high"] },
				{ field: "assignee", isEmpty: true },
				{ field: "was.assignee", isNotEmpty: true },
				{ field: "by", isNot: "someone@example.com" },
			]),
			[],
		)
	})
})

// KIR-334: a filter, "only continue if": its test holds and the run goes on, or the run ends as done,
// filtered out: never a failure, never told as one, and it says which filter stopped it.
describe("a filter step", () => {
	const filtering: Definition = {
		...morning,
		trigger: { kind: "manual" },
		start: "only_big",
		steps: {
			only_big: {
				kind: "if",
				rules: [
					{
						when: "{{trigger.body.amount}} is more than 100",
						next: "say",
						test: { all: [{ value: "{{trigger.body.amount}}", op: "gt", to: 100 }] },
					},
				],
				otherwise: null,
				filter: true,
			},
			say: { kind: "agent", prompt: "Say it is big.", next: null },
		},
		notify: { on: ["done", "failed"], to: { kind: "inbox" } },
	}

	it("sends the host a filter's own end, and checks it is one comparison with no Otherwise", () => {
		const made = board()
		const saved = made.automations.saveDraft("a1", 0, filtering, ada(11), "d1")
		assert.deepStrictEqual(saved.problems, [])
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
		manual(made, "k1", 20)
		const sent = made.automations.work().send[0]?.translated
		const nodes = sent !== undefined && "graph" in sent ? sent.graph.nodes : {}
		assert.deepStrictEqual(nodes["only_big__filtered"], { type: "end", result: "Filtered out" })
		assert.strictEqual(nodes["only_big"]?.["else"], "only_big__filtered")
		const other = board()
		const bad = other.automations.saveDraft(
			"a1",
			0,
			{
				...filtering,
				steps: {
					...filtering.steps,
					only_big: {
						kind: "if",
						rules: [{ when: "x", next: "say" }],
						otherwise: "say",
						filter: true,
					},
				},
			},
			ada(11),
			"d1",
		)
		assert.deepStrictEqual(
			bad.problems.map((problem) => problem.why),
			[
				"A filter has one rule, and it is a comparison.",
				"A filter ends the run, filtered out, when its comparison does not hold: it has no Otherwise.",
			],
		)
	})

	it("ends a run it stopped as done, saying where, and tells nobody, though done is told", () => {
		const made = board()
		const saved = made.automations.saveDraft("a1", 0, filtering, ada(11), "d1")
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
		manual(made, "k1", 20)
		manual(made, "k2", 21)
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		made.automations.work()
		made.automations.started("a1.1", "run_1", 30)
		// the first was filtered out; the second ran on, and it is told
		made.automations.ended("a1.1", "done", 0, 40, undefined, undefined, undefined, "only_big")
		const filtered = made.automations.run("a1.1")
		assert.deepStrictEqual(
			[filtered?.endedHow, filtered?.why, filtered?.life],
			["done", null, { _tag: "Ended", how: "filtered", step: "only_big" }],
		)
		assert.strictEqual(toldAda(made).length, 0, "nothing told of a filtered run")
		made.automations.work()
		made.automations.started("a1.2", "run_2", 41)
		made.automations.ended("a1.2", "done", 0, 50)
		assert.strictEqual(made.automations.run("a1.2")?.why ?? null, null)
		assert.strictEqual(toldAda(made).length, 0, "a done run lists no row now, as asked")
		// neither is a failure: the count of failures in a row stays at none
		assert.strictEqual(made.automations.get("a1")?.on, true)
	})
})

describe("hosted child capabilities", () => {
	it("never translates mapped inputs or a required answer into a completion-only signal", () => {
		for (const options of [
			{ requireResult: true as const },
			{ mapping: [{ name: "text", kind: "literal" as const, value: "billing" }] },
		]) {
			const definition: Definition = {
				...morning,
				start: "child",
				steps: {
					child: { kind: "sub", automation: "a2", next: "summarize", ...options },
					...morning.steps,
				},
			}
			for (const dry of [false, true]) {
				const translated = graphOf(definition, () => true, {}, { dry })
				assert.isTrue(
					"problems" in translated &&
						translated.problems.some(
							(problem) => problem.step === "child" && problem.why.includes("completion"),
						),
				)
			}
		}
	})
	it("keeps parallel completion-only calls distinct when the parent polls again", () => {
		const made = parentAndChild(true)
		const call = (branch: string) => made.automations.child("a1.1", "child", 1, 21, branch)
		const first = call("left")
		const second = call("right")
		assert.deepStrictEqual(first, { outcome: "admitted", run: "a2.1" })
		assert.deepStrictEqual(second, { outcome: "admitted", run: "a2.2" })
		assert.deepStrictEqual(call("right"), second)
		assert.deepStrictEqual(call("left"), first)
		assert.lengthOf(made.automations.runs("a2"), 2)
	})
})
