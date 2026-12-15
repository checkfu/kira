import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { EVENT_CATALOG } from "../src/AutomationEvents.ts"
import type { Definition, EventCondition, Trigger } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import type { HomeType } from "../src/Messages.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A message as what starts an automation: where it is posted, whether it is a reply, whom it names
// and what it says. Never one in a direct conversation.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at: number) => person(ADA, at)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BOB, ada(1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.channels.create({ id: "c1", title: "support" }, ada(3), "c1")
	made.channels.create({ id: "c2", title: "random" }, ada(3), "c2")
	made.projects.create({ id: "p1", title: "Web" }, ada(3), "p1")
	made.issues.file({ id: "i1", title: "Broken" }, ada(3), "i1")
	made.docs.create({ id: "d1", title: "Plan" }, ada(3), "d1")
	return made
}
type Made = ReturnType<typeof board>

const definition = (trigger: Trigger): Definition => ({
	trigger,
	start: "look",
	steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
	bot: BOT,
	budget: 25,
})

/** An automation that is on and starts by this event, and by what else is asked of it. */
const listening = (eventId: string, more: ReadonlyArray<EventCondition> = []) => {
	const made = board()
	const event = EVENT_CATALOG.find((each) => each.id === eventId)
	if (event === undefined) {
		return assert.fail(`no event ${eventId}`)
	}
	made.automations.create({ id: "a1", title: "Listen" }, ada(4), "a1")
	const saved = made.automations.saveDraft(
		"a1",
		0,
		definition({
			kind: "event",
			on: event.on,
			when: event.when,
			conditions: [...event.implied, ...more],
		}),
		ada(5),
		"a1:d",
	)
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(6), "on")
	made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
	return made
}

const post = (
	made: Made,
	id: string,
	body: string,
	at: number,
	place: readonly [HomeType, string] = ["channel", "c1"],
	parent: string | null = null,
) => made.messages.post({ id, homeType: place[0], home: place[1], body, parent }, ada(at), id)

const runs = (made: Made) => made.automations.runs("a1").length
const input = (made: Made): Schema.Json =>
	Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(
		made.automations.work().start[0]?.input,
	)

describe("a message that starts an automation", () => {
	it("in the channel picked, when it says the word asked for", () => {
		const made = listening("message.in_channel", [
			{ field: "home", is: "c1" },
			{ field: "body", contains: "refund" },
		])
		post(made, "m1", "Hello", 10)
		post(made, "m2", "A refund, please", 11, ["channel", "c2"])
		post(made, "m3", "A refund, please", 12, ["issue", "i1"])
		assert.strictEqual(runs(made), 0)
		post(made, "m4", "A Refund, please", 13)
		assert.strictEqual(runs(made), 1)
		assert.deepInclude(input(made), {
			change: "created",
			channel: "support",
			body: "A Refund, please",
			thread: "m4",
			reply: false,
			mentions: [],
			link: "/chat/c1",
		})
	})

	it("as a reply, with the message its thread began with", () => {
		const made = listening("message.replied")
		post(made, "m1", "Who is on call?", 10)
		assert.strictEqual(runs(made), 0)
		post(made, "m2", "I am", 11, ["channel", "c1"], "m1")
		assert.strictEqual(runs(made), 1)
		assert.deepInclude(input(made), {
			body: "I am",
			reply: true,
			thread: "m1",
			thread_text: "Who is on call?",
		})
	})

	it("as a comment on an issue, a project or a doc, each its own event", () => {
		for (const [event, place] of [
			["message.on_issue", ["issue", "i1"]],
			["message.on_project", ["project", "p1"]],
			["message.on_doc", ["doc", "d1"]],
		] as const) {
			const made = listening(event)
			post(made, "m1", "In a channel", 10)
			for (const each of [
				["issue", "i1"],
				["project", "p1"],
				["doc", "d1"],
			] as const) {
				post(made, `on_${each[0]}`, "Here", 11, each)
			}
			assert.strictEqual(runs(made), 1, event)
			assert.deepInclude(input(made), {
				home: place[1],
				channel: null,
				issue_key: place[0] === "issue" ? "KIR-1" : null,
			})
		}
	})

	it("by whom it mentions, a person by email or name and a bot by its id", () => {
		const made = listening("message.mentions", [{ field: "mentions", has: BOB }])
		post(made, "m1", "Nobody here", 10)
		post(made, "m2", `@${BOT} and @${ADA}`, 11)
		assert.strictEqual(runs(made), 0)
		post(made, "m3", `@${BOB} see this`, 12)
		post(made, "m4", "@Bob and this", 13)
		assert.strictEqual(runs(made), 2)
		const bots = listening("message.mentions", [{ field: "mentions", has: BOT }])
		post(bots, "m1", `@${BOB} see this`, 10)
		post(bots, "m2", `@${BOT} and @${ADA}`, 11)
		assert.strictEqual(runs(bots), 1)
		assert.deepInclude(input(bots), { mentions: [ADA, BOT], mentioned: true })
	})

	it("by an edit that newly mentions somebody, and says only whom it added", () => {
		const made = listening("message.mentions")
		const edit = (was: string, now: string, at: number) =>
			made.messages.edit("m1", "body", was, now, ada(at), `e${at}`)
		post(made, "m1", "See this", 10)
		edit("See this", `@${BOB} see this`, 11)
		assert.strictEqual(runs(made), 1)
		assert.deepInclude(input(made), { change: "body", mentions: [BOB], mentioned: true })
		// words changed around the same person, and one taken out and put back, are no news
		edit(`@${BOB} see this`, `@${BOB} see that`, 12)
		edit(`@${BOB} see that`, "See that", 13)
		edit("See that", `@${BOB} see that`, 14)
		assert.strictEqual(runs(made), 1)
		edit(`@${BOB} see that`, `@${BOB} and @${ADA} see that`, 15)
		assert.strictEqual(runs(made), 2)

		const bobs = listening("message.mentions", [{ field: "mentions", has: BOB }])
		post(bobs, "m1", `@${BOB} see this`, 10)
		bobs.messages.edit("m1", "body", `@${BOB} see this`, `@${BOB} @${ADA}`, ada(11), "e1")
		assert.strictEqual(runs(bobs), 1)
		// any other start by a message posted hears no edit
		const posted = listening("message.in_channel")
		post(posted, "m1", "See this", 10)
		posted.messages.edit("m1", "body", "See this", `@${BOB} see this`, ada(11), "e1")
		assert.strictEqual(runs(posted), 1)
	})

	it("as a comment on a table's row", () => {
		const made = listening("message.on_row")
		made.tables.create({ id: "t1", title: "Leads" }, ada(7), "t1")
		made.tables.addRow({ id: "r1", table: "t1", cells: {} }, ada(8), "r1")
		post(made, "m1", "In a channel", 10)
		post(made, "m2", "Call them", 11, ["row", "r1"])
		assert.strictEqual(runs(made), 1)
		assert.deepInclude(input(made), { home: "r1", home_type: "row", body: "Call them" })
	})

	it("never in a direct conversation, whatever it says, mentions or replies to", () => {
		for (const event of ["message.in_channel", "message.replied", "message.mentions"]) {
			const made = listening(event)
			made.channels.start({ id: "dm1", with: [BOB] }, ada(10), "dm")
			post(made, "m1", `@${BOB} a refund`, 11, ["channel", "dm1"])
			post(made, "m2", `@${BOB} a refund`, 12, ["channel", "dm1"], "m1")
			made.messages.edit("m1", "body", `@${BOB} a refund`, `@${ADA} it`, ada(12), "e1")
			assert.strictEqual(runs(made), 0, event)
			post(made, "m3", `@${BOB} a refund`, 13)
			post(made, "m4", `@${BOB} a refund`, 14, ["channel", "c1"], "m3")
			assert.isAbove(runs(made), 0, event)
		}
	})

	it("is refused as never starting when it waits for what is only worked out to change", () => {
		const made = board()
		made.automations.create({ id: "a1", title: "Listen" }, ada(4), "a1")
		const problems = (trigger: Omit<Extract<Trigger, { kind: "event" }>, "kind" | "on">) =>
			made.automations.saveDraft(
				"a1",
				made.automations.versions("a1")[0]?.number ?? 0,
				definition({ kind: "event", on: "message", ...trigger }),
				ada(5),
				JSON.stringify(trigger),
			).problems.length
		assert.strictEqual(problems({ when: { kind: "changed", field: "mentions" } }), 1)
		assert.strictEqual(
			problems({ when: { kind: "any" }, conditions: [{ field: "was.mentions", has: BOB }] }),
			1,
		)
		assert.strictEqual(
			problems({ when: { kind: "any" }, conditions: [{ field: "mentions", is: BOB }] }),
			1,
		)
	})
})
