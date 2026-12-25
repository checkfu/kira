import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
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
	it("keeps out someone the deployment vouches for once an invitation of theirs is withdrawn", () => {
		const { people } = board()
		assert.isTrue(people.mayJoin(BOB, 2, true))
		people.invite(BOB, person(ADA, 2))
		people.withdraw(BOB, person(ADA, 3))
		assert.isFalse(people.mayJoin(BOB, 4, true))
		refused("NotInvited", () => people.join(BOB, "Bob", person(BOB, 4), true))
	})

	it("advances the pulse only for committed changes in membership", () => {
		const sql = memory()
		const { people, pulse } = makeBoard(sql)
		const start = pulse()
		people.join(ADA, "Ada", person(ADA, 1))
		people.join(BOB, "Bob", person(BOB, 2), true)
		assert.strictEqual(pulse(), start + 2)
		people.rename(BOB, "Bob II", person(BOB, 3))
		assert.strictEqual(pulse(), start + 3)
		people.rename(BOB, "Bob II", person(BOB, 4))
		people.join(BOB, "Bob", person(BOB, 5))
		people.everyone(6)
		refused("NotYours", () => people.rename(BOB, "Other", person(ADA, 7)))
		assert.throws(
			() =>
				sql.atomically(() => {
					people.rename(BOB, "Other", person(BOB, 8))
					throw new Error("roll back")
				}),
			"roll back",
		)
		assert.strictEqual(people.get(BOB)?.name, "Bob II")
		assert.strictEqual(pulse(), start + 3)
		people.remove(BOB, person(ADA, 9))
		people.invite(BOB, person(ADA, 10))
		people.invite(BOB, person(ADA, 10))
		people.invite(BOB, person(ADA, 11))
		people.withdraw(BOB, person(ADA, 12))
		assert.strictEqual(pulse(), start + 7)
	})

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
			role: "owner",
			owner: true,
		})
		assert.deepStrictEqual(
			people.list().map((each) => each.email),
			[ADA],
		)
		assert.isTrue(people.has("ADA@EXAMPLE.COM"))
	})

	it("nobody joins for someone else, and no bot joins at all", () => {
		const { people } = board()
		refused("NotYours", () => people.join(BOB, "Bob", person(ADA, 2)))
		refused("PeopleOnly", () => people.join(BOB, "Bob", actorOf(BOB, CLAUDE, "mcp", 2)))
		refused("BadInput", () => people.join(BOB, " ", person(BOB, 2)))
		assert.isFalse(people.has(BOB))
	})

	// SEEN in a bug bash: the welcome fills a name from the address, most press Join, and the
	// name was theirs for good. A member renames themselves; the list shows the new name
	it("a member renames themselves, and the members list shows the new name", () => {
		const { people } = board()
		const renamed = people.rename("Ada@Example.com", "Ada Lovelace", person(ADA, 3))
		assert.strictEqual(renamed.name, "Ada Lovelace")
		assert.deepStrictEqual(
			people.list().map((each) => [each.email, each.name]),
			[[ADA, "Ada Lovelace"]],
		)
	})

	it("a rename is refused in words for anyone not a member, a bot, or a name that isn't one", () => {
		const made = board()
		const { people } = made
		people.invite(BOB, person(ADA, 2))
		refused("NotAMember", () => people.rename(BOB, "Bob", person(BOB, 3)))
		people.join(BOB, "Bob", person(BOB, 4))
		made.removePerson(BOB, person(ADA, 5), "r1")
		refused("NotAMember", () => people.rename(BOB, "Bobby", person(BOB, 6)))
		refused("PeopleOnly", () => people.rename(ADA, "Ada", actorOf(ADA, CLAUDE, "mcp", 7)))
		refused("BadInput", () => people.rename(ADA, " ", person(ADA, 8)))
		refused("BadInput", () => people.rename(ADA, "", person(ADA, 8)))
		assert.strictEqual(people.get(ADA)?.name, "Ada")
		assert.strictEqual(people.get(BOB)?.name, "Bob")
	})
})

describe("bots", () => {
	it("a person connects an app once, and it acts for them", () => {
		const { bots } = board()
		const connected = bots.connect(CLAUDE, "Claude", person(ADA, 10))
		assert.deepStrictEqual(connected, {
			id: CLAUDE,
			client: "Claude",
			owner: ADA,
			connected: true,
			connectedAt: 10,
			disconnectedAt: null,
			paused: false,
			mayWrite: true,
			// an app its person connected on the consent page is them working through a tool
			trusted: true,
			mayStartCode: false,
			script: false,
		})
		assert.deepStrictEqual(bots.connect(CLAUDE, "Claude", person(ADA, 11)), connected)
		assert.deepStrictEqual(bots.admit(ADA, CLAUDE, "mcp", 12), {
			by: CLAUDE,
			kind: "agent",
			for: ADA,
			door: "mcp",
			at: 12,
		})
		// its person says not to trust it: what it writes is marked as from outside, and its new
		// issues wait in triage, until they say otherwise
		bots.set(CLAUDE, "trusted", false, person(ADA, 13))
		assert.deepStrictEqual(bots.admit(ADA, CLAUDE, "mcp", 14), {
			by: CLAUDE,
			kind: "agent",
			for: ADA,
			door: "mcp",
			at: 14,
			outside: true,
			untrusted: true,
		})
		bots.set(CLAUDE, "trusted", true, person(ADA, 15))
		assert.isUndefined(bots.admit(ADA, CLAUDE, "mcp", 16).outside)
	})

	it("only its person connects or disconnects it, and never through a bot", () => {
		const { bots, people } = board()
		people.invite(BOB, person("ada@example.com", 2))
		people.join(BOB, "Bob", person(BOB, 2))
		bots.connect(CLAUDE, "Claude", person(ADA, 10))
		refused("NotYours", () => bots.connect(CLAUDE, "Claude", person(BOB, 11)))
		refused("NotYours", () => bots.disconnect(CLAUDE, person(BOB, 11)))
		refused("PeopleOnly", () => bots.disconnect(CLAUDE, actorOf(ADA, CLAUDE, "mcp", 11)))
		refused("PeopleOnly", () => bots.connect(CODEX, "Codex", actorOf(ADA, CLAUDE, "mcp", 11)))
		refused("NotAMember", () => bots.connect(CODEX, "Codex", person("eve@example.com", 11)))
		refused("BadInput", () => bots.connect("agent_x", "Codex", person(ADA, 11)))
	})

	it("a disconnected bot is let in no more, and its id is not used again", () => {
		const { bots } = board()
		bots.connect(CLAUDE, "Claude", person(ADA, 10))
		assert.isFalse(bots.disconnect(CLAUDE, person(ADA, 20)).connected)
		assert.strictEqual(bots.disconnect(CLAUDE, person(ADA, 30)).disconnectedAt, 20)
		refused("SignedOut", () => bots.admit(ADA, CLAUDE, "mcp", 31))
		refused("IdTaken", () => bots.connect(CLAUDE, "Claude", person(ADA, 32)))
	})

	it("the gate lets in members, and bots only for their own person", () => {
		const { bots, people } = board()
		people.invite(BOB, person("ada@example.com", 2))
		people.join(BOB, "Bob", person(BOB, 2))
		bots.connect(CLAUDE, "Claude", person(ADA, 10))
		assert.deepStrictEqual(bots.admit("Ada@example.com", null, "screen", 5), person(ADA, 5))
		refused("NotAMember", () => bots.admit("eve@example.com", null, "screen", 5))
		refused("SignedOut", () => bots.admit(BOB, CLAUDE, "mcp", 5))
		refused("SignedOut", () => bots.admit(ADA, CODEX, "mcp", 5))
		// the door's own question before a call: is this app's sign-in still standing?
		assert.deepStrictEqual(
			[bots.signedIn(ADA, CLAUDE), bots.signedIn(BOB, CLAUDE), bots.signedIn(ADA, CODEX)],
			[true, false, false],
		)
	})

	it("lists a person's bots, newest first", () => {
		const { bots } = board()
		bots.connect(CLAUDE, "Claude", person(ADA, 10))
		bots.connect(CODEX, "Codex", person(ADA, 20))
		assert.deepStrictEqual(
			bots.of(ADA).map((bot) => bot.client),
			["Codex", "Claude"],
		)
	})

	it("its person pauses and resumes it: paused, every call is refused, and it stays signed in", () => {
		const { bots, people } = board()
		people.invite(BOB, person("ada@example.com", 2))
		people.join(BOB, "Bob", person(BOB, 2))
		bots.connect(CLAUDE, "Claude", person(ADA, 10))
		refused("PeopleOnly", () =>
			bots.set(CLAUDE, "paused", true, bots.admit(ADA, CLAUDE, "mcp", 11)),
		)
		refused("NotYours", () => bots.set(CLAUDE, "paused", true, person(BOB, 11)))
		assert.isTrue(bots.set(CLAUDE, "paused", true, person(ADA, 12)).paused)
		refused("Paused", () => bots.admit(ADA, CLAUDE, "mcp", 13))
		assert.isTrue(bots.get(CLAUDE)?.connected)
		bots.set(CLAUDE, "paused", false, person(ADA, 14))
		assert.strictEqual(bots.admit(ADA, CLAUDE, "mcp", 15).by, CLAUDE)
	})

	it("a bot whose person was removed is resumed by no one", () => {
		const { bots, people } = board()
		people.invite(BOB, person(ADA, 2))
		people.join(BOB, "Bob", person(BOB, 3))
		bots.connect(CODEX, "Codex", person(BOB, 10))
		bots.set(CODEX, "paused", true, person(BOB, 11))
		people.remove(BOB, person(ADA, 12))
		// not by another member, and its own person is no longer let in to do it
		refused("NotYours", () => bots.set(CODEX, "paused", false, person(ADA, 13)))
		refused("NotAMember", () => bots.admit(BOB, null, "screen", 14))
		refused("NotAMember", () => bots.admit(BOB, CODEX, "mcp", 14))
		assert.isTrue(bots.get(CODEX)?.paused)
	})

	it("keeps the consent page's choices: may it write, and is it trusted", () => {
		const { bots } = board()
		const chosen = bots.connect(CLAUDE, "Claude", person(ADA, 10), {
			mayWrite: false,
			trusted: true,
		})
		assert.deepStrictEqual([chosen.mayWrite, chosen.trusted], [false, true])
		assert.isTrue(bots.set(CLAUDE, "mayWrite", true, person(ADA, 11)).mayWrite)
	})
})

describe("members", () => {
	it("a disconnected bot is left no work: its delegated issues lose it, in history", () => {
		const made = board()
		const { bots, issues } = made
		bots.connect(CODEX, "Codex", person(ADA, 2))
		issues.file({ id: "t", title: "Hand off" }, person(ADA, 3), "k1")
		issues.edit("t", "delegate", null, CODEX, person(ADA, 4), "k2")
		assert.isFalse(made.disconnectBot(CODEX, person(ADA, 5)).connected)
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

	// KIR-225: a person invited a minute ago was offered Remove beside the one who started the
	// workspace, and could take it from them
	it("the one who started the workspace is removed by no member, and leaves once there is another owner", () => {
		const made = board()
		const { people } = made
		people.invite(BOB, person(ADA, 2))
		people.join(BOB, "Bob", person(BOB, 3))
		assert.deepStrictEqual(
			people.list().map((each) => [each.email, each.owner]),
			[
				[ADA, true],
				[BOB, false],
			],
		)
		try {
			made.removePerson(ADA, person(BOB, 4), "r1")
			assert.fail("removed the owner")
		} catch (error) {
			assert.isTrue(isRefused(error))
			assert.strictEqual(
				isRefused(error) ? error.message : "",
				"Only an owner can do that. Ask Ada.",
			)
		}
		assert.isTrue(people.has(ADA))
		people.setRole(BOB, "owner", person(ADA, 5))
		made.removePerson(ADA, person(ADA, 5), "r2")
		assert.isFalse(people.has(ADA))
		assert.isFalse(people.get(ADA)?.owner)
	})

	it("removing a member disconnects their bots and unassigns their work, and each can be put back", () => {
		const made = board()
		const { people, bots, issues, projects } = made
		refused("LastPerson", () => made.removePerson(ADA, person(ADA, 2), "r0"))
		people.invite(BOB, person(ADA, 2))
		people.join(BOB, "Bob", person(BOB, 3))
		bots.connect(CODEX, "Codex", person(BOB, 4))
		issues.file({ id: "t", title: "Bob's", assignee: BOB }, person(ADA, 5), "k1")
		issues.edit("t", "delegate", null, CODEX, person(BOB, 6), "k2")
		projects.create({ id: "p", title: "Bob leads", lead: BOB }, person(ADA, 7), "k3")
		refused("PeopleOnly", () => made.removePerson(BOB, bots.admit(BOB, CODEX, "mcp", 8), "r1"))
		people.setRole(BOB, "admin", person(ADA, 8))
		people.invite("cy@example.com", person(BOB, 8))
		made.removePerson(BOB, person(ADA, 9), "r2")
		// the invitation Bob sent goes with him
		refused("NotInvited", () => people.join("cy@example.com", "Cy", person("cy@example.com", 10)))
		assert.isFalse(people.has(BOB))
		refused("NotAMember", () => bots.admit(BOB, null, "screen", 10))
		assert.isFalse(bots.get(CODEX)?.connected)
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
