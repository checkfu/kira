import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { EVENT_CATALOG, eventNamed } from "../src/AutomationEvents.ts"
import type { Definition } from "../src/Automations.ts"
import { Trigger } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What can start an automation, by name: each name is a trigger that can be turned on and heard,
// and what was saved before there were names means what it did.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at: number) => person(ADA, at)

const definition = (trigger: Definition["trigger"]): Definition => ({
	trigger,
	start: "look",
	steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
	bot: BOT,
	budget: 25,
})

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BOB, ada(1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.projects.create({ id: "p1", title: "Billing" }, ada(3), "p1")
	return made
}

/** A board with one automation on, started by this. */
const listening = (trigger: Definition["trigger"], made = board()) => {
	made.automations.create({ id: "a1", title: "Listens" }, ada(4), "a1")
	const saved = made.automations.saveDraft("a1", 0, definition(trigger), ada(5), "d1")
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(6), "on")
	return made
}

const named = (id: string, project?: string): Definition["trigger"] => {
	const event = EVENT_CATALOG.find((each) => each.id === id)
	if (event === undefined) {
		return assert.fail(`no event ${id}`)
	}
	return {
		kind: "event",
		on: event.on,
		when: event.when,
		conditions: event.implied,
		...(project === undefined ? {} : { project }),
	}
}

const started = (made: ReturnType<typeof board>) => made.automations.runs("a1").length

const input = (made: ReturnType<typeof board>): unknown => {
	made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
	return Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(
		made.automations.work().start[0]?.input,
	)
}

describe("the events that start an automation", () => {
	it("each have a name of their own, can be turned on, and are read back by that name", () => {
		const made = board()
		assert.strictEqual(new Set(EVENT_CATALOG.map(({ id }) => id)).size, EVENT_CATALOG.length)
		made.automations.create({ id: "a1", title: "Listens" }, ada(4), "a1")
		EVENT_CATALOG.forEach((event, at) => {
			const saved = made.automations.saveDraft(
				"a1",
				at,
				definition(named(event.id)),
				ada(5 + at),
				`d${at}`,
			)
			assert.deepStrictEqual(saved.problems, [], event.id)
			assert.strictEqual(eventNamed(event.on, event.when, event.implied)?.event.id, event.id)
		})
	})

	it("starts one run when a design is made in a project, and none for a doc or another project", () => {
		const made = listening(named("design.created", "p1"))
		made.docs.create({ id: "d1", title: "Notes", project: "p1" }, ada(10), "k1")
		made.docs.create({ id: "f0", title: "Elsewhere", kind: "design" }, ada(11), "k2")
		assert.strictEqual(started(made), 0)
		made.docs.create({ id: "f1", title: "Cards", kind: "design", project: "p1" }, ada(12), "k3")
		assert.strictEqual(started(made), 1)
		assert.deepInclude(input(made), {
			type: "design",
			change: "created",
			title: "Cards",
			project: "p1",
			link: "/design/f1",
		})
	})

	it("starts one run each time a whiteboard is drawn on, and none for a design", () => {
		const made = listening(named("whiteboard.drawn"))
		made.docs.create({ id: "w1", title: "Board", kind: "whiteboard" }, ada(10), "k1")
		made.docs.create({ id: "f1", title: "Cards", kind: "design" }, ada(11), "k2")
		assert.strictEqual(started(made), 0)
		const draw = (id: string, at: number) =>
			made.whiteboards.change(
				"w1",
				[{ _tag: "Create", shapes: [{ id, kind: "note", parent: null }] }],
				ada(at),
				id,
			)
		draw("one", 12)
		assert.strictEqual(started(made), 1)
		// the same step sent again is the same change
		draw("one", 12)
		assert.strictEqual(started(made), 1)
		draw("two", 13)
		assert.strictEqual(started(made), 2)
		assert.deepInclude(input(made), {
			type: "whiteboard",
			change: "canvas",
			shapes: 1,
			link: "/whiteboard/w1",
		})
	})

	it("still hears designs and whiteboards for a trigger on docs saved before they had names", () => {
		const saved = Schema.decodeUnknownSync(Trigger)({ kind: "event", on: "doc" })
		const made = listening(saved)
		made.docs.create({ id: "d1", title: "Notes" }, ada(10), "k1")
		made.docs.create({ id: "f1", title: "Cards", kind: "design" }, ada(11), "k2")
		assert.strictEqual(started(made), 2)
		// no name says it, since the ones for docs mean a doc alone
		assert.isUndefined(eventNamed("doc", { kind: "any" }, []))
	})

	it("is archived only when it is put away, not when it comes back", () => {
		const made = listening(named("doc.archived"))
		made.docs.create({ id: "d1", title: "Notes" }, ada(10), "k1")
		made.docs.edit("d1", "archived", false, true, ada(11), "k2")
		assert.strictEqual(started(made), 1)
		made.docs.edit("d1", "archived", true, false, ada(12), "k3")
		assert.strictEqual(started(made), 1)
	})

	it("hears a project update posted in its project, with the page it is on", () => {
		const made = listening(named("update.created", "p1"))
		made.updates.post(
			{ id: "u1", project: "p1", health: "on_track", description: "Fine" },
			ada(10),
			"k1",
		)
		assert.strictEqual(started(made), 1)
		assert.deepInclude(input(made), { type: "update", link: "/project/p1/updates" })
	})

	it("never starts from a direct conversation, what is said in it or a file put there", () => {
		const talk = (made: ReturnType<typeof board>) => {
			made.channels.start({ id: "dm1", with: [BOB] }, ada(10), "dm")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "dm1", body: "Only for Bob" },
				ada(11),
				"m1",
			)
			made.files.begin(
				{ id: "f1", name: "secret.png", kind: "image/png", size: 10, digest: "a".repeat(64) },
				"blob1",
				ada(12),
			)
			made.files.attach("f1", "message", "m1", ada(12), "f1")
		}
		for (const id of ["channel.any", "message.any", "file.any"]) {
			const made = listening(named(id))
			talk(made)
			assert.strictEqual(started(made), 0, id)
			// tried as a draft, it is given none of them as its sample
			made.automations.runNow("a1", ada(14), "try", { dry: true, version: 1 })
			made.automations.drySent("a1", "aut_dry", made.automations.work().drySend[0]?.digest ?? "")
			assert.notInclude(JSON.stringify(made.automations.work().start), "secret", id)
			assert.notInclude(JSON.stringify(made.automations.work().start), "Only for Bob", id)
		}
		// the same said in a channel starts one
		const made = listening(named("message.created"))
		made.channels.create({ id: "general", title: "general" }, ada(10), "c1")
		made.messages.post(
			{ id: "m2", homeType: "channel", home: "general", body: "For everyone" },
			ada(11),
			"m2",
		)
		assert.strictEqual(started(made), 1)
		assert.deepInclude(input(made), { type: "message", link: "/chat/general" })
	})
})
