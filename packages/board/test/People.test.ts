import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Agents.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const CODEX = `agent_${"d".repeat(32)}`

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
	return made
}

describe("people", () => {
	it("a person joins once, as themselves, whatever the case of their address", () => {
		const { people } = board()
		const again = people.join("Ada@Example.com", "Someone else", person("ADA@example.com", 5))
		assert.deepStrictEqual(again, {
			email: ADA,
			name: "Ada",
			joinedAt: 1,
			state: "active",
			invitedBy: null,
			invitedAt: null,
		})
		assert.deepStrictEqual(
			people.list().map((each) => each.email),
			[ADA],
		)
		assert.isTrue(people.has("ADA@EXAMPLE.COM"))
	})

	it("nobody joins for someone else, and no agent joins at all", () => {
		const { people } = board()
		refused("NotYours", () => people.join(BOB, "Bob", person(ADA, 2)))
		refused("PeopleOnly", () => people.join(BOB, "Bob", actorOf(BOB, CLAUDE, "mcp", 2)))
		refused("BadInput", () => people.join(BOB, " ", person(BOB, 2)))
		assert.isFalse(people.has(BOB))
	})
})

describe("agents", () => {
	it("a person connects an app once, and it acts for them", () => {
		const { agents } = board()
		const connected = agents.connect(CLAUDE, "Claude", person(ADA, 10))
		assert.deepStrictEqual(connected, {
			id: CLAUDE,
			client: "Claude",
			owner: ADA,
			connected: true,
			connectedAt: 10,
			disconnectedAt: null,
			paused: false,
			mayWrite: true,
			trusted: false,
			mayStartCode: false,
		})
		assert.deepStrictEqual(agents.connect(CLAUDE, "Claude", person(ADA, 11)), connected)
		assert.deepStrictEqual(agents.admit(ADA, CLAUDE, "mcp", 12), {
			by: CLAUDE,
			kind: "agent",
			for: ADA,
			door: "mcp",
			at: 12,
			// not trusted yet: what it writes is marked as from outside, and its new issues wait in triage
			outside: true,
			untrusted: true,
		})
		agents.set(CLAUDE, "trusted", true, person(ADA, 13))
		assert.isUndefined(agents.admit(ADA, CLAUDE, "mcp", 14).outside)
	})

	it("only its person connects or disconnects it, and never through an agent", () => {
		const { agents, people } = board()
		people.invite(BOB, person("ada@example.com", 2))
		people.join(BOB, "Bob", person(BOB, 2))
		agents.connect(CLAUDE, "Claude", person(ADA, 10))
		refused("NotYours", () => agents.connect(CLAUDE, "Claude", person(BOB, 11)))
		refused("NotYours", () => agents.disconnect(CLAUDE, person(BOB, 11)))
		refused("PeopleOnly", () => agents.disconnect(CLAUDE, actorOf(ADA, CLAUDE, "mcp", 11)))
		refused("PeopleOnly", () => agents.connect(CODEX, "Codex", actorOf(ADA, CLAUDE, "mcp", 11)))
		refused("NotAMember", () => agents.connect(CODEX, "Codex", person("eve@example.com", 11)))
		refused("BadInput", () => agents.connect("agent_x", "Codex", person(ADA, 11)))
	})

	it("a disconnected agent is let in no more, and its id is not used again", () => {
		const { agents } = board()
		agents.connect(CLAUDE, "Claude", person(ADA, 10))
		assert.isFalse(agents.disconnect(CLAUDE, person(ADA, 20)).connected)
		assert.strictEqual(agents.disconnect(CLAUDE, person(ADA, 30)).disconnectedAt, 20)
		refused("SignedOut", () => agents.admit(ADA, CLAUDE, "mcp", 31))
		refused("IdTaken", () => agents.connect(CLAUDE, "Claude", person(ADA, 32)))
	})

	it("the gate lets in members, and agents only for their own person", () => {
		const { agents, people } = board()
		people.invite(BOB, person("ada@example.com", 2))
		people.join(BOB, "Bob", person(BOB, 2))
		agents.connect(CLAUDE, "Claude", person(ADA, 10))
		assert.deepStrictEqual(agents.admit("Ada@example.com", null, "screen", 5), person(ADA, 5))
		refused("NotAMember", () => agents.admit("eve@example.com", null, "screen", 5))
		refused("SignedOut", () => agents.admit(BOB, CLAUDE, "mcp", 5))
		refused("SignedOut", () => agents.admit(ADA, CODEX, "mcp", 5))
		// the door's own question before a call: is this app's sign-in still standing?
		assert.deepStrictEqual(
			[agents.signedIn(ADA, CLAUDE), agents.signedIn(BOB, CLAUDE), agents.signedIn(ADA, CODEX)],
			[true, false, false],
		)
	})

	it("lists a person's agents, newest first", () => {
		const { agents } = board()
		agents.connect(CLAUDE, "Claude", person(ADA, 10))
		agents.connect(CODEX, "Codex", person(ADA, 20))
		assert.deepStrictEqual(
			agents.of(ADA).map((agent) => agent.client),
			["Codex", "Claude"],
		)
	})

	it("its person pauses and resumes it: paused, every call is refused, and it stays signed in", () => {
		const { agents, people } = board()
		people.invite(BOB, person("ada@example.com", 2))
		people.join(BOB, "Bob", person(BOB, 2))
		agents.connect(CLAUDE, "Claude", person(ADA, 10))
		refused("PeopleOnly", () =>
			agents.set(CLAUDE, "paused", true, agents.admit(ADA, CLAUDE, "mcp", 11)),
		)
		refused("NotYours", () => agents.set(CLAUDE, "paused", true, person(BOB, 11)))
		assert.isTrue(agents.set(CLAUDE, "paused", true, person(ADA, 12)).paused)
		refused("Paused", () => agents.admit(ADA, CLAUDE, "mcp", 13))
		assert.isTrue(agents.get(CLAUDE)?.connected)
		agents.set(CLAUDE, "paused", false, person(ADA, 14))
		assert.strictEqual(agents.admit(ADA, CLAUDE, "mcp", 15).by, CLAUDE)
	})

	it("an agent whose person was removed is resumed by no one", () => {
		const { agents, people } = board()
		people.invite(BOB, person(ADA, 2))
		people.join(BOB, "Bob", person(BOB, 3))
		agents.connect(CODEX, "Codex", person(BOB, 10))
		agents.set(CODEX, "paused", true, person(BOB, 11))
		people.remove(BOB, person(ADA, 12))
		// not by another member, and its own person is no longer let in to do it
		refused("NotYours", () => agents.set(CODEX, "paused", false, person(ADA, 13)))
		refused("NotAMember", () => agents.admit(BOB, null, "screen", 14))
		refused("NotAMember", () => agents.admit(BOB, CODEX, "mcp", 14))
		assert.isTrue(agents.get(CODEX)?.paused)
	})

	it("keeps the consent page's choices: may it write, and is it trusted", () => {
		const { agents } = board()
		const chosen = agents.connect(CLAUDE, "Claude", person(ADA, 10), {
			mayWrite: false,
			trusted: true,
		})
		assert.deepStrictEqual([chosen.mayWrite, chosen.trusted], [false, true])
		assert.isTrue(agents.set(CLAUDE, "mayWrite", true, person(ADA, 11)).mayWrite)
	})
})

describe("members", () => {
	it("a disconnected agent is left no work: its delegated issues lose it, in history", () => {
		const made = board()
		const { agents, issues } = made
		agents.connect(CODEX, "Codex", person(ADA, 2))
		issues.file({ id: "t", title: "Hand off" }, person(ADA, 3), "k1")
		issues.edit("t", "delegate", null, CODEX, person(ADA, 4), "k2")
		assert.isFalse(made.disconnectAgent(CODEX, person(ADA, 5)).connected)
		assert.strictEqual(issues.get("t")?.delegate, null)
		assert.deepStrictEqual(
			[made.activity("issue", "t").at(-1)?.field, made.activity("issue", "t").at(-1)?.by],
			["delegate", ADA],
		)
	})

	const DAY = 86_400_000
	it("the first to sign in starts the workspace; after that only the invited join, within 7 days", () => {
		const { people } = board()
		refused("NotInvited", () => people.join(BOB, "Bob", person(BOB, 2)))
		refused("NotAMember", () => people.invite("cy@example.com", person(BOB, 2)))
		refused("BadInput", () => people.invite("not an address", person(ADA, 2)))
		const invited = people.invite("Bob@Example.com", person(ADA, 3))
		assert.deepStrictEqual([invited.email, invited.state, invited.invitedBy], [BOB, "invited", ADA])
		// invited is not yet a member: nothing is assigned to them, and they aren't listed as one
		assert.isFalse(people.has(BOB))
		assert.deepStrictEqual(
			people.list().map((each) => each.email),
			[ADA],
		)
		assert.strictEqual(people.join(BOB, "Bob", person(BOB, 4)).state, "active")
		refused("NameTaken", () => people.invite(BOB, person(ADA, 5)))
		// an invitation nobody takes up is over after 7 days, and can be sent again
		people.invite("cy@example.com", person(ADA, 10))
		refused("NotInvited", () =>
			people.join("cy@example.com", "Cy", person("cy@example.com", 10 + 7 * DAY)),
		)
		people.invite("cy@example.com", person(ADA, 20 + 7 * DAY))
		people.withdraw("cy@example.com", person(BOB, 21 + 7 * DAY))
		refused("NotInvited", () =>
			people.join("cy@example.com", "Cy", person("cy@example.com", 22 + 7 * DAY)),
		)
	})

	it("removing a member disconnects their agents and unassigns their work, and each can be put back", () => {
		const made = board()
		const { people, agents, issues, projects } = made
		refused("LastPerson", () => made.removePerson(ADA, person(ADA, 2), "r0"))
		people.invite(BOB, person(ADA, 2))
		people.join(BOB, "Bob", person(BOB, 3))
		agents.connect(CODEX, "Codex", person(BOB, 4))
		issues.file({ id: "t", title: "Bob's", assignee: BOB }, person(ADA, 5), "k1")
		issues.edit("t", "delegate", null, CODEX, person(BOB, 6), "k2")
		projects.create({ id: "p", title: "Bob leads", lead: BOB }, person(ADA, 7), "k3")
		refused("PeopleOnly", () => made.removePerson(BOB, agents.admit(BOB, CODEX, "mcp", 8), "r1"))
		people.invite("cy@example.com", person(BOB, 8))
		made.removePerson(BOB, person(ADA, 9), "r2")
		// the invitation Bob sent goes with him
		refused("NotInvited", () => people.join("cy@example.com", "Cy", person("cy@example.com", 10)))
		assert.isFalse(people.has(BOB))
		refused("NotAMember", () => agents.admit(BOB, null, "screen", 10))
		assert.isFalse(agents.get(CODEX)?.connected)
		assert.deepStrictEqual([issues.get("t")?.assignee, issues.get("t")?.delegate], [null, null])
		assert.strictEqual(projects.get("p")?.lead, null)
		// history still names them, and says who unassigned the work
		assert.strictEqual(people.everyone(11).find((each) => each.email === BOB)?.name, "Bob")
		assert.strictEqual(made.activity("issue", "t").at(-1)?.by, ADA)
		// nothing new is assigned to someone removed; invited again, they come back as themselves
		refused("NotFound", () => issues.edit("t", "assignee", null, BOB, person(ADA, 12), "k4"))
		people.invite(BOB, person(ADA, 13))
		assert.strictEqual(people.join(BOB, "Bob", person(BOB, 14)).state, "active")
	})
})

describe("contacts", () => {
	it("an import brings in a project's update with its author and time, once, and it sets the health", () => {
		const made = board()
		const { contacts, projects, updates } = made
		const importing = { ...person(ADA, 50), door: "import" as const }
		projects.create({ id: "p", title: "Brought over" }, person(ADA, 2), "k")
		contacts.mirror({ source: "tracker", sourceId: "u_17", name: "Dana" }, person(ADA, 3), "c")
		const said = {
			id: "tracker:up_4",
			project: "p",
			health: "at_risk" as const,
			description: "Two weeks behind.",
			author: "tracker:u_17",
			postedAt: 1_700_000_000_000,
		}
		refused("NotFound", () =>
			updates.import({ ...said, author: "tracker:nobody" }, importing, "u0"),
		)
		const first = updates.import(said, importing, "u1")
		assert.deepStrictEqual(
			[first.added, first.update.author, first.update.createdAt],
			[true, "tracker:u_17", 1_700_000_000_000],
		)
		assert.isFalse(updates.import(said, importing, "u2").added)
		assert.strictEqual(updates.of("p").length, 1)
		assert.strictEqual(projects.list({}, { take: 5 }).entries[0]?.health, "at_risk")
	})

	it("an import brings in a message as its author wrote it: a contact's, once, and nobody is told", () => {
		const made = board()
		const { contacts, messages, issues } = made
		const importing = { ...person(ADA, 50), door: "import" as const }
		issues.file({ id: "t", title: "Brought over" }, person(ADA, 2), "k")
		const said = {
			id: "tracker:c_9",
			homeType: "issue" as const,
			home: "t",
			body: "Seen on staging too.",
			author: "tracker:u_17",
			postedAt: 1_700_000_000_000,
		}
		refused("NotFound", () => messages.import(said, importing, "i0"))
		contacts.mirror({ source: "tracker", sourceId: "u_17", name: "Dana" }, person(ADA, 3), "c")
		const first = messages.import(said, importing, "i1")
		assert.deepStrictEqual(
			[first.added, first.message.author, first.message.createdAt],
			[true, "tracker:u_17", 1_700_000_000_000],
		)
		// a second run, with another key: the same message, nothing added
		assert.isFalse(messages.import(said, importing, "i2").added)
		assert.strictEqual(messages.thread("issue", "t").length, 1)
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
		// it is the contact's, not the importer's: Ada doesn't edit its words
		refused("NotYours", () =>
			messages.edit("tracker:c_9", "body", said.body, "Rewritten", person(ADA, 60), "e"),
		)
	})

	it("someone outside the team is recorded once, however often an import sees them", () => {
		const made = board()
		const { contacts } = made
		const seen = { source: "tracker", sourceId: "u_17", name: "Dana" }
		refused("PeopleOnly", () => contacts.mirror(seen, actorOf(ADA, CLAUDE, "mcp", 2), "c0"))
		refused("BadInput", () =>
			contacts.mirror({ ...seen, source: "Not A Source" }, person(ADA, 2), "c0"),
		)
		const first = contacts.mirror(seen, person(ADA, 3), "c1")
		assert.strictEqual(first.id, "tracker:u_17")
		// a second run, with a new key and a new name: the same contact, renamed, no second line
		const again = contacts.mirror({ ...seen, name: "Dana K" }, person(ADA, 4), "c2")
		assert.deepStrictEqual([again.id, again.name], ["tracker:u_17", "Dana K"])
		assert.strictEqual(contacts.list(10).length, 1)
		assert.strictEqual(made.history("contact", first.id).length, 1)
		// not a member: nothing is assigned to a contact
		assert.isFalse(made.people.has("tracker:u_17"))
		refused("NotArchived", () => contacts.purge(first.id, person(ADA, 5), "p0"))
		contacts.edit(first.id, false, true, person(ADA, 6), "e1")
		assert.deepStrictEqual(contacts.list(10), [])
		contacts.purge(first.id, person(ADA, 7), "p1")
		assert.isUndefined(contacts.get(first.id))
		assert.isFalse(JSON.stringify(made.backup()).includes("Dana"))
	})
})
