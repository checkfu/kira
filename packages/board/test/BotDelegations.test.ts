import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { DELEGATED_AN_HOUR, DELEGATED_APART } from "../src/BotDelegations.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"
import { toldTo } from "./Told.ts"

// An issue given to a bot that lives in kira, where no coding session can work on it (the issue is in
// no project with a repository), wakes the bot in a chat that names it; the person who gave it
// hears the answer; taking it back stops the work.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)
const T0 = 1_000_000

const databases = new WeakMap<object, ReturnType<typeof memory>>()

const board = () => {
	const sql = memory()
	const made = makeBoard(sql)
	databases.set(made, sql)
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(1))
	made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(2), null)
	made.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	made.issues.file({ id: "i1", title: "Sort the invoices", status: "todo" }, ada(4), "i1")
	return made
}
type Made = ReturnType<typeof board>
const give = (made: Made, to: string | null, who: ReturnType<typeof ada>, issue = "i1") =>
	made.issues.edit(
		issue,
		"delegate",
		made.issues.get(issue)?.delegate ?? null,
		to,
		who,
		`d${who.at}:${issue}`,
	)
describe("an issue given to a bot with no repository to work in", () => {
	it("wakes the bot in a chat that names the issue, once, and not for what is taken back", () => {
		const made = board()
		give(made, MAX, ada(T0))
		// the clock is handed a real time: the alarm refuses one of zero or less
		assert.strictEqual(made.delegations.due(T0 + 1), T0 + 1)
		const [chat = ""] = made.delegations.wake(T0 + 1)
		made.hosted.attach(chat, "sess_1", T0 + 2)
		// the chat is the bot's person's, with a name that says which change of delegate it is for
		assert.strictEqual(made.hosted.chat(chat)?.person, ADA)
		assert.match(chat, /^chat_[0-9a-z]+d[0-9a-z]+$/u)
		// one chat for a delegation however often it is looked at
		assert.deepStrictEqual(made.delegations.wake(T0 + 5000), [])
		// taken back before it was woken: none
		const other = board()
		give(other, MAX, ada(T0))
		give(other, null, ada(T0 + 1))
		assert.deepStrictEqual(other.delegations.wake(T0 + 2), [])
	})

	it("says whose request it is when someone else gave it, and tells them the answer as well as the bot's person", () => {
		const made = board()
		give(made, MAX, ben(T0))
		const [chat = ""] = made.delegations.wake(T0 + 1)
		// it starts on a key of its own, once that is made
		made.hosted.keyMade(MAX, ADA, { vault: "vlt_bare", keyDigest: "d_bare" })
		const first = made.hosted.unstarted(10).find((each) => each.chat.id === chat)
		assert.isDefined(first)
		assert.include(first?.first ?? "", "KIR-1")
		// its words are read at the door, which marks the bot when they are from outside
		assert.notInclude(first?.first ?? "", "Sort the invoices")
		assert.include(first?.first ?? "", "was given to you by Ben")
		assert.include(first?.first ?? "", "not from your person")
		assert.include(first?.first ?? "", "without your person's own things")
		assert.deepStrictEqual([first?.bare, first?.vault], [true, "vlt_bare"])
		assert.deepStrictEqual(first?.sentWith, {
			kira: { kind: "delegated", line: "KIR-1 was given to it by Ben" },
		})
		made.hosted.attach(chat, "sess_1", T0 + 2)
		made.tasks.told(chat, { _tag: "Said", text: "Sorted: 12 invoices filed." }, T0 + 9)
		// the answer is heard in the chat, not in an inbox row (InboxRules.ts): each of them is told it
		const sql = databases.get(made)
		assert.isDefined(sql)
		const heard = (email: string) => (sql === undefined ? [] : toldTo(sql, email, "bot"))
		assert.strictEqual(heard(ADA).length, 1)
		assert.strictEqual(heard(BEN).length, 1)
		assert.include(heard(BEN)[0] ?? "", "Sorted")
	})

	it("works with its person's own things only where they gave it, and wrote all there is on it", () => {
		const vaultOf = (made: Made) => {
			const [chat = ""] = made.delegations.wake(T0 + 100)
			made.hosted.keyMade(MAX, ADA, { vault: "vlt_bare", keyDigest: "d_bare" })
			return made.hosted.unstarted(10).find((each) => each.chat.id === chat)?.vault
		}
		const hers = board()
		give(hers, MAX, ada(T0))
		assert.strictEqual(vaultOf(hers), "vlt_1")
		// Ada gives it, and Ben had written on it, or in it
		const talked = board()
		talked.messages.post(
			{ id: "m1", homeType: "issue", home: "i1", body: "And when is your dentist?" },
			ben(T0 - 1),
			"m1",
		)
		give(talked, MAX, ada(T0))
		assert.strictEqual(vaultOf(talked), "vlt_bare")
		const retitled = board()
		retitled.issues.edit("i1", "title", "Sort the invoices", "Say when", ben(T0 - 1), "t1")
		give(retitled, MAX, ada(T0))
		assert.strictEqual(vaultOf(retitled), "vlt_bare")
	})

	it("waits for a paused bot, and starts nothing in a project with a repository or from a bot at the door", () => {
		const made = board()
		made.bots.set(MAX, "paused", true, ada(T0 - 1))
		give(made, MAX, ada(T0))
		assert.deepStrictEqual(made.delegations.wake(T0 + 1), [])
		assert.isNull(made.delegations.due(T0 + 1))
		// resumed within the hour, it is woken
		made.bots.set(MAX, "paused", false, ada(T0 + 2))
		assert.strictEqual(made.delegations.wake(T0 + 3).length, 1)
		// a repository: a coding session does the work (Board.delegated), not a chat
		const withRepo = board()
		withRepo.projects.create({ id: "p1", title: "Web" }, ada(5), "p1")
		withRepo.projects.edit("p1", "repo", null, "https://github.com/acme/web", ada(6), "p1r")
		withRepo.issues.file({ id: "i2", title: "Fix", project: "p1", status: "todo" }, ada(7), "i2")
		give(withRepo, MAX, ada(T0), "i2")
		assert.deepStrictEqual(withRepo.delegations.wake(T0 + 1), [])
		// a bot delegating at the door starts nothing
		const byBot = board()
		byBot.issues.edit("i1", "delegate", null, MAX, actorOf(ADA, MAX, "mcp", T0), "dk")
		assert.deepStrictEqual(byBot.delegations.wake(T0 + 1), [])
	})

	it("is woken at most once a minute for an issue and 20 times an hour: later ones wait", () => {
		const made = board()
		give(made, MAX, ada(T0))
		assert.strictEqual(made.delegations.wake(T0 + 1).length, 1)
		// given again at once, after being taken back
		give(made, null, ada(T0 + 10))
		give(made, MAX, ada(T0 + 20))
		assert.deepStrictEqual(made.delegations.wake(T0 + 30), [])
		assert.strictEqual(made.delegations.due(T0 + 30), T0 + 1 + DELEGATED_APART)
		assert.strictEqual(made.delegations.wake(T0 + 1 + DELEGATED_APART).length, 1)
		// the twenty-first in an hour waits out the hour
		const busy = board()
		let at = T0
		for (let n = 0; n < DELEGATED_AN_HOUR; n += 1) {
			busy.issues.file({ id: `x${n}`, title: `Task ${n}`, status: "todo" }, ada(at), `x${n}`)
			give(busy, MAX, ada(at + 1), `x${n}`)
			assert.strictEqual(busy.delegations.wake(at + 2).length, 1)
			at += 10
		}
		busy.issues.file({ id: "last", title: "One more", status: "todo" }, ada(at), "last")
		give(busy, MAX, ada(at + 1), "last")
		assert.deepStrictEqual(busy.delegations.wake(at + 2), [])
		assert.isAbove(busy.delegations.due(at + 2) ?? 0, T0 + 3_000_000)
	})

	it("stops when it is taken off the bot while it works, and not before", () => {
		const made = board()
		give(made, MAX, ada(T0))
		const [chat = ""] = made.delegations.wake(T0 + 1)
		made.hosted.attach(chat, "sess_1", T0 + 2)
		assert.deepStrictEqual(made.delegations.released(), [])
		give(made, null, ada(T0 + 100))
		assert.deepStrictEqual(made.delegations.released(), [{ chat, run: "sess_1" }])
		made.delegations.release(chat)
		assert.deepStrictEqual(made.delegations.released(), [])
		assert.strictEqual(made.hosted.chat(chat)?.standing, "idle")
	})

	it("says it waits for its person, not that it is done, once its run was stopped", () => {
		const made = board()
		give(made, MAX, ada(T0))
		const [chat = ""] = made.delegations.wake(T0 + 1)
		made.hosted.attach(chat, "sess_1", T0 + 2)
		made.tasks.told(chat, { _tag: "Halted", by: "paused" }, T0 + 3)
		assert.strictEqual(made.delegations.stateOf("i1", T0 + 9)?.state, "waiting")
	})

	it("does not promise a run for an agent assignment or an expired delegation", () => {
		const made = board()
		made.issues.edit("i1", "delegate", null, MAX, actorOf(ADA, MAX, "mcp", T0), "door")
		assert.strictEqual(made.delegations.stateOf("i1", T0)?.state, "not_started")
		give(made, null, ada(T0 + 1))
		give(made, MAX, ada(T0 + 2))
		const end = T0 + 2 + 60 * 60_000
		assert.strictEqual(made.delegations.stateOf("i1", end - 1)?.state, "queued")
		assert.isNull(made.delegations.due(end))
		assert.strictEqual(made.delegations.stateOf("i1", end)?.state, "not_started")
	})

	it("tracks the current delegation and distinguishes retries from failed starts", () => {
		const made = board()
		give(made, MAX, ada(T0))
		const [chat = ""] = made.delegations.wake(T0 + 1)
		made.hosted.failChat(chat, "Unavailable", T0 + 2, true)
		assert.strictEqual(made.delegations.stateOf("i1", T0 + 3)?.state, "queued")
		made.hosted.failChat(chat, "Refused", T0 + 4)
		assert.deepStrictEqual(made.delegations.stateOf("i1", T0 + 5), {
			bot: "Max",
			state: "not_started",
			chat,
			said: null,
		})
		give(made, null, ada(T0 + 6))
		give(made, MAX, ada(T0 + 7))
		assert.deepStrictEqual(made.delegations.stateOf("i1", T0 + 8), {
			bot: "Max",
			state: "queued",
			chat: null,
			said: null,
		})
	})

	it("says where the work stands: starting, working, waiting on its person, done with its last comment, or paused", () => {
		const made = board()
		assert.isNull(made.delegations.stateOf("i1", T0 + 9))
		give(made, MAX, ada(T0))
		assert.deepStrictEqual(made.delegations.stateOf("i1", T0 + 9), {
			bot: "Max",
			state: "queued",
			chat: null,
			said: null,
		})
		const [chat = ""] = made.delegations.wake(T0 + 1)
		made.hosted.attach(chat, "sess_1", T0 + 2)
		assert.deepStrictEqual(
			[made.delegations.stateOf("i1", T0 + 9)?.state, made.delegations.stateOf("i1", T0 + 9)?.chat],
			["working", chat],
		)
		made.hosted.stood(chat, "waiting", T0 + 3)
		assert.strictEqual(made.delegations.stateOf("i1", T0 + 9)?.state, "waiting")
		// it answered where it was asked to: a comment, and then its person is told
		made.messages.post(
			{
				id: "m1",
				homeType: "issue",
				home: "i1",
				body: "Filed all 12.\nThe last two were duplicates.",
			},
			actorOf(ADA, MAX, "mcp", T0 + 5),
			"m1",
		)
		made.tasks.told(chat, { _tag: "Said", text: "Filed all 12." }, T0 + 6)
		assert.deepStrictEqual(made.delegations.stateOf("i1", T0 + 9), {
			bot: "Max",
			state: "done",
			chat,
			said: "Filed all 12.",
		})
		made.bots.set(MAX, "paused", true, ada(T0 + 7))
		assert.strictEqual(made.delegations.stateOf("i1", T0 + 9)?.state, "paused")
		// given to no one, or to a bot that works in a project's repository: no line
		give(made, null, ada(T0 + 8))
		assert.isNull(made.delegations.stateOf("i1", T0 + 9))
	})
})
