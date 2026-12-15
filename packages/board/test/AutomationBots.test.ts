import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { STEP_HELD } from "../src/Approvals.ts"
import { EVENT_CATALOG } from "../src/AutomationEvents.ts"
import type { Definition, EventCondition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What happens to a bot and starts an automation, and the one thing it must never do: go round,
// an automation's bot starting the automation again by what it does in its run.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const ZOE = `agent_${"b".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`
/** 2026-12-14, a Monday, 08:00 UTC. */
const T0 = Date.UTC(2026, 11, 14, 8, 0)
const HOUR = 3_600_000
const ada = (at: number) => person(ADA, at)
const bot = (id: string, at: number) => actorOf(ADA, id, "mcp", at)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BOB, ada(1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[ZOE, "Zoe"],
	] as const) {
		made.hosted.make({ id, name, emoji: "🦊", instructions: "" }, ada(2), null)
		made.hosted.made(id, { agent: `host_${name}`, vault: `vlt_${name}`, keyDigest: name }, 3)
	}
	made.projects.create({ id: "p1", title: "Web" }, ada(3), "p1")
	made.channels.create({ id: "general", title: "general" }, ada(3), "c1")
	made.channels.edit("general", "project", null, "p1", ada(3), "c2")
	return made
}
type Made = ReturnType<typeof board>

/** An automation that is on, runs as this bot, and starts by this event. */
const listen = (
	made: Made,
	id: string,
	runsAs: string,
	eventId: string,
	more: { readonly project?: string; readonly conditions?: ReadonlyArray<EventCondition> } = {},
) => {
	const event = EVENT_CATALOG.find((each) => each.id === eventId)
	if (event === undefined) {
		return assert.fail(`no event ${eventId}`)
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
		bot: runsAs,
		budget: 25,
	}
	made.automations.create({ id, title: id }, ada(4), id)
	const saved = made.automations.saveDraft(id, 0, definition, ada(5), `${id}:d`)
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn(id, 1, saved.digest, {}, ada(6), `${id}:on`)
	const sending = made.automations.work().send.find((each) => each.id === id)
	made.automations.sent(id, `aut_${id}`, sending?.digest ?? "")
}

const runs = (made: Made, id: string) => made.automations.runs(id).length
const input = (made: Made): Schema.Json =>
	Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(
		made.automations.work().start[0]?.input,
	)
const post = (made: Made, id: string, body: string, actor = ada(T0)) =>
	made.messages.post({ id, homeType: "channel", home: "general", body }, actor, id)

const ask = (made: Made, id: string, at: number, command = "IssueFile") =>
	made.approvals.ask(
		{
			id,
			bot: MAX,
			for: ADA,
			day: "2026-12-14",
			why: "It is a big change.",
			held: { command, input: JSON.stringify({ title: "SECRET", id }), key: id },
			shown: "SECRET",
		},
		at,
	)

describe("what happens to a bot and starts an automation", () => {
	it("a message that names it, in the project of its channel, once for each bot it names", () => {
		const made = board()
		listen(made, "a1", ZOE, "bot.mentioned", {
			project: "p1",
			conditions: [{ field: "name", is: "Max" }],
		})
		post(made, "m1", `@${ZOE} hello`)
		assert.strictEqual(runs(made, "a1"), 0)
		post(made, "m2", `@${MAX} is the build green?`, ada(T0 + 1))
		made.messages.edit(
			"m2",
			"body",
			`@${MAX} is the build green?`,
			`@${MAX} is it?`,
			ada(T0 + 2),
			"e",
		)
		assert.strictEqual(runs(made, "a1"), 1)
		assert.deepInclude(input(made), {
			type: "bot",
			change: "mentioned",
			name: "Max",
			message: "m2",
			body: `@${MAX} is the build green?`,
			link: "/chat/general",
		})
	})

	it("never a message in a direct conversation", () => {
		const made = board()
		listen(made, "a1", ZOE, "bot.mentioned")
		made.channels.start({ id: "dm1", with: [BOB] }, ada(T0), "dm")
		made.messages.post(
			{ id: "m1", homeType: "channel", home: "dm1", body: `@${MAX} only for Bob` },
			ada(T0 + 1),
			"m1",
		)
		assert.strictEqual(runs(made, "a1"), 0)
		post(made, "m2", `@${MAX} for everyone`, ada(T0 + 2))
		assert.strictEqual(runs(made, "a1"), 1)
	})

	it("a yes it asks for and the answer, without what it would run", () => {
		const made = board()
		listen(made, "a1", ZOE, "bot.asked_approval")
		listen(made, "a2", ZOE, "bot.approval_answered", {
			conditions: [{ field: "answer", is: "denied" }],
		})
		ask(made, "y1", T0)
		// the same question again is the one that is open
		ask(made, "y1", T0 + 1)
		assert.deepStrictEqual([runs(made, "a1"), runs(made, "a2")], [1, 0])
		const given = input(made)
		assert.deepInclude(given, { name: "Max", approval: "y1", command: "IssueFile" })
		assert.notInclude(JSON.stringify(given), "SECRET")
		made.approvals.settle("y1", "denied", ADA, T0 + 2, null)
		made.approvals.settle("y1", "denied", ADA, T0 + 3, null)
		assert.strictEqual(runs(made, "a2"), 1)
		// taken back is not answered, and an automation's own step is not a bot's question
		ask(made, "y2", T0 + 4)
		made.approvals.settle("y2", "withdrawn", null, T0 + 5, null)
		ask(made, "y3", T0 + 6, STEP_HELD)
		assert.deepStrictEqual([runs(made, "a1"), runs(made, "a2")], [2, 1])
	})

	it("a yes it asks for, then an hour's wait and a post: that can be turned on", () => {
		const made = board()
		const asked = EVENT_CATALOG.find((each) => each.id === "bot.asked_approval")
		if (asked === undefined) {
			return assert.fail("no event for a yes asked for")
		}
		made.automations.create({ id: "a1", title: "Remind" }, ada(4), "a1")
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				trigger: { kind: "event", on: asked.on, when: asked.when, conditions: asked.implied },
				start: "hour",
				steps: {
					hour: { kind: "wait", seconds: 3600, next: "tell" },
					tell: { kind: "agent", prompt: "Post in #ops: {{trigger.body.link}}", next: null },
				},
				bot: ZOE,
				budget: 25,
			},
			ada(5),
			"a1:d",
		)
		assert.deepStrictEqual(saved.problems, [])
		made.automations.turnOn("a1", 1, saved.digest, {}, ada(6), "a1:on")
		ask(made, "y1", T0)
		assert.strictEqual(runs(made, "a1"), 1)
	})

	it("a task of its schedule that finishes or fails, without what it said", () => {
		const made = board()
		listen(made, "a1", ZOE, "bot.task_finished")
		listen(made, "a2", ZOE, "bot.task_failed")
		made.tasks.add(
			{ id: TASK, bot: MAX, prompt: "What's due?", cron: "0 9 * * *", timezone: "UTC" },
			ada(T0),
		)
		const [first] = made.tasks.due(T0 + HOUR)
		made.tasks.told(first ?? "", { _tag: "Said", text: "SECRET" }, T0 + HOUR + 1)
		made.tasks.told(first ?? "", { _tag: "Said", text: "SECRET" }, T0 + HOUR + 2)
		assert.deepStrictEqual([runs(made, "a1"), runs(made, "a2")], [1, 0])
		assert.notInclude(JSON.stringify(input(made)), "SECRET")
		const [second] = made.tasks.due(T0 + 25 * HOUR)
		made.hosted.failChat(second ?? "", "The host is busy.", T0 + 25 * HOUR + 1)
		made.hosted.failChat(second ?? "", "The host is busy.", T0 + 25 * HOUR + 2)
		assert.deepStrictEqual([runs(made, "a1"), runs(made, "a2")], [1, 1])
	})

	it("its being paused and disconnected, once each", () => {
		const made = board()
		listen(made, "a1", ZOE, "bot.paused")
		listen(made, "a2", ZOE, "bot.disconnected")
		made.bots.set(MAX, "paused", true, ada(T0))
		made.bots.set(MAX, "paused", true, ada(T0 + 1))
		made.bots.set(MAX, "paused", false, ada(T0 + 2))
		made.bots.disconnect(MAX, ada(T0 + 3))
		made.bots.disconnect(MAX, ada(T0 + 4))
		assert.deepStrictEqual([runs(made, "a1"), runs(made, "a2")], [1, 1])
	})
})

describe("an automation's bot never starts it again", () => {
	it("by what it does in its run, while what others do still starts one", () => {
		const made = board()
		listen(made, "a1", MAX, "message.created")
		post(made, "m1", "Hello")
		assert.strictEqual(runs(made, "a1"), 1)
		made.automations.started("a1.1", "run_1", T0 + 10)
		post(made, "m2", "Answered", bot(MAX, T0 + 20))
		assert.strictEqual(runs(made, "a1"), 1)
		// another bot's words, and its own once the run is over, are news
		post(made, "m3", "And me", bot(ZOE, T0 + 30))
		assert.strictEqual(runs(made, "a1"), 2)
		made.automations.ended("a1.1", "done", 5, T0 + 40)
		post(made, "m4", "Later, in a chat", bot(MAX, T0 + 50))
		assert.strictEqual(runs(made, "a1"), 3)
	})

	it("nor by way of another automation whose bot answers it", () => {
		const made = board()
		listen(made, "a1", MAX, "message.created")
		listen(made, "a2", ZOE, "issue.created")
		post(made, "m1", "Hello")
		made.automations.started("a1.1", "run_1", T0 + 10)
		made.issues.file({ id: "i1", title: "From Max" }, bot(MAX, T0 + 20), "i1")
		assert.strictEqual(runs(made, "a2"), 1)
		made.automations.ended("a1.1", "done", 5, T0 + 25)
		made.automations.started("a2.1", "run_2", T0 + 30)
		post(made, "m2", "From Zoe", bot(ZOE, T0 + 40))
		assert.strictEqual(runs(made, "a1"), 1)
		post(made, "m3", "A person's is news", ada(T0 + 50))
		assert.strictEqual(runs(made, "a1"), 2)
	})

	it("nor by the end of a coding session it began in its run, long after that run", () => {
		const made = board()
		listen(made, "a1", MAX, "code_session.ended")
		listen(made, "a2", ZOE, "code_session.ended")
		const session = (id: string, at: number) => {
			made.code.host({ id, title: "Fix it", prompt: "Fix it", model: "sonnet" }, bot(MAX, at), id)
			made.code.attach(id, `run_${id}`, bot(MAX, at + 1), `${id}:run`)
		}
		// one Max began in a chat is news to the automation that runs as Max
		session("h1", T0)
		made.code.finished("h1", T0 + 10, "finished")
		assert.deepStrictEqual([runs(made, "a1"), runs(made, "a2")], [1, 1])
		made.automations.started("a1.1", "run_1", T0 + 20)
		session("h2", T0 + 30)
		made.automations.ended("a1.1", "done", 5, T0 + 40)
		made.code.finished("h2", T0 + HOUR, "finished")
		assert.deepStrictEqual([runs(made, "a1"), runs(made, "a2")], [1, 2])
	})

	it("but hears a person's own session end, begun while its run was going", () => {
		const made = board()
		listen(made, "a1", MAX, "code_session.ended")
		const session = (id: string, by: Parameters<Made["code"]["host"]>[1]) => {
			made.code.host({ id, title: "Fix it", prompt: "Fix it", model: "sonnet" }, by, id)
			made.code.attach(id, `run_${id}`, { ...by, at: by.at + 1 }, `${id}:run`)
			made.code.finished(id, by.at + 10, "finished")
		}
		session("h1", ada(T0))
		made.automations.started("a1.1", "run_1", T0 + 20)
		session("h2", ada(T0 + 30))
		assert.strictEqual(runs(made, "a1"), 2)
	})

	it("but hears it ask for a yes in a chat while its own run only waits", () => {
		const made = board()
		listen(made, "a1", MAX, "bot.asked_approval")
		ask(made, "y1", T0)
		made.automations.started("a1.1", "run_1", T0 + 10)
		ask(made, "y2", T0 + 20)
		assert.strictEqual(runs(made, "a1"), 1)
		made.automations.mirrored("a1.1", { waitingOn: "an_hour", spent: 0 }, T0 + 30)
		ask(made, "y3", T0 + 40)
		assert.strictEqual(runs(made, "a1"), 2)
	})
})
