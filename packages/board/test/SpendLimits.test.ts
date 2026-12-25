import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { TOLD_WORDS } from "../src/CodeTold.ts"
import { limitStopOf } from "../src/SpendLimits.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a session may spend: its person's to say, kept as a field of it, and held by the service.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const ada = (at: number) => person(ADA, at)
/** Ada's own bot, acting for them. */
const theirBot = (at: number): Actor => ({
	by: "agent_a",
	kind: "agent",
	for: ADA,
	door: "mcp",
	at,
})
const FIVE = 5_000_000
const TEN = 10_000_000
const NEW = { id: "h1", title: "Fix it", prompt: "Fix it", model: "m" } as const

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BOB, ada(1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	return made
}
/** Ada's session with a limit of $5, which the service was told as it started, its agent at work. */
const limited = () => {
	const made = board()
	made.code.host({ ...NEW, spendLimit: FIVE, effort: "high" }, ada(2), "s1")
	made.spendLimits.told("h1", FIVE, 3)
	made.code.attach("h1", "run_1", ada(3), "a1")
	made.code.stood("h1", "working", 4)
	return made
}
/** The same, stopped by the service for its limit at 100. */
const stopped = (stop: "reached" | "unpriced" = "reached") => {
	const made = limited()
	made.code.stood("h1", "idle", 100, "host", { stop, at: 100 })
	return made
}
const told = (made: ReturnType<typeof board>) =>
	made.notices.inbox(ADA).entries.map((entry) => [entry.excerpt, entry.count, entry.state])
const reasonOf = (run: () => void): string => {
	try {
		run()
		return "done"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("what a session may spend and how hard it thinks", () => {
	it("is what its person said, else its project's, and none is none", () => {
		const made = board()
		made.projects.create({ id: "p1", title: "Web" }, ada(2), "p")
		made.projects.edit("p1", "spend_limit", null, FIVE, ada(3), "p:l")
		made.projects.edit("p1", "effort", null, "low", ada(3), "p:e")
		const of = (id: string) => {
			const session = made.code.get(id)
			return [session?.spend_limit, session?.effort, session?.limitStop]
		}
		made.code.host({ ...NEW, id: "h1" }, ada(4), "s1")
		made.code.host({ ...NEW, id: "h2", project: "p1" }, ada(4), "s2")
		// one a chat app started on the service is held to its project's limit too, once taken up
		made.code.adopted(
			{ id: "h4", title: "From the chat app", project: "p1", run: "sess_4", model: null },
			ada(4),
			"s4",
		)
		assert.strictEqual(made.code.get("h4")?.spend_limit, FIVE)
		assert.deepStrictEqual(made.spendLimits.untold(9), [{ id: "h4", run: "sess_4", limit: FIVE }])
		made.code.host(
			{ ...NEW, id: "h3", project: "p1", spendLimit: TEN, effort: "max" },
			ada(4),
			"s3",
		)
		made.code.host(
			{ ...NEW, id: "h4", project: "p1", spendLimit: null, effort: null },
			ada(4),
			"s4",
		)
		assert.deepStrictEqual(["h1", "h2", "h3", "h4"].map(of), [
			[null, null, null],
			[FIVE, "low", null],
			[TEN, "max", null],
			[null, null, null],
		])
	})

	it("is its person's to change, recorded and undone, and nobody else's, nor their bot's", () => {
		const made = limited()
		assert.strictEqual(
			reasonOf(() => made.code.edit("h1", "spend_limit", FIVE, TEN, person(BOB, 5), "b")),
			"NotYours",
		)
		assert.strictEqual(
			reasonOf(() => made.code.edit("h1", "spend_limit", FIVE, TEN, theirBot(5), "c")),
			"PeopleOnly",
		)
		made.code.edit("h1", "spend_limit", FIVE, TEN, ada(5), "e1")
		assert.strictEqual(made.code.get("h1")?.spend_limit, TEN)
		const [line] = made.history("code_session", "h1").filter((each) => each.field === "spend_limit")
		assert.deepStrictEqual([line?.was, line?.now, line?.by], [FIVE, TEN, ADA])
		// under a cent is no limit anybody means
		assert.strictEqual(
			reasonOf(() => made.code.edit("h1", "spend_limit", TEN, 0, ada(6), "e2")),
			"BadInput",
		)
		// over, there is nothing to limit
		made.code.finished("h1", 50, "finished")
		assert.strictEqual(
			reasonOf(() => made.code.edit("h1", "spend_limit", TEN, null, ada(60), "e3")),
			"BadInput",
		)
	})

	it("is told the service whenever it differs from what it was last told, and only then", () => {
		const made = limited()
		assert.deepStrictEqual(made.spendLimits.untold(9), [])
		made.code.edit("h1", "spend_limit", FIVE, null, ada(5), "e1")
		assert.deepStrictEqual(made.spendLimits.untold(9), [{ id: "h1", run: "run_1", limit: null }])
		made.spendLimits.told("h1", null, 6)
		assert.deepStrictEqual(made.spendLimits.untold(9), [])
	})
})

describe("a session the service stopped for its limit", () => {
	it("knows the service's two words for it, and no other", () => {
		assert.deepStrictEqual(
			["budget_reached", "budget_unavailable", "end_turn", undefined].map(limitStopOf),
			["reached", "unpriced", null, null],
		)
	})

	it("says so to its person once, in place of ready, however often the same end is read", () => {
		const made = stopped()
		assert.strictEqual(made.code.get("h1")?.limitStop, "reached")
		assert.deepStrictEqual(told(made), [[TOLD_WORDS.at_limit, 1, "unread"]])
		made.code.stood("h1", "idle", 200, "host", { stop: "reached", at: 100 })
		made.code.stood("h1", "idle", 300)
		assert.deepStrictEqual(told(made), [[TOLD_WORDS.at_limit, 1, "unread"]])
		// its bots say nothing to it meanwhile
		assert.strictEqual(
			reasonOf(() => made.code.sayable("h1", ada(101))),
			"NotAllowedHere",
		)
	})

	it("goes on once the service has a higher limit, and the same end read again does not stop it", () => {
		const made = stopped()
		// a lower one, or the same again, changes nothing
		assert.isFalse(made.spendLimits.told("h1", FIVE, 110))
		assert.strictEqual(made.spendLimits.stopOf("h1"), "reached")
		assert.isTrue(made.spendLimits.told("h1", TEN, 120))
		assert.strictEqual(made.spendLimits.stopOf("h1"), null)
		assert.deepStrictEqual(told(made), [])
		made.code.stood("h1", "idle", 130, "host", { stop: "reached", at: 100 })
		assert.strictEqual(made.spendLimits.stopOf("h1"), null)
		// another turn that ends at the new limit does
		made.code.stood("h1", "idle", 200, "host", { stop: "reached", at: 200 })
		assert.strictEqual(made.spendLimits.stopOf("h1"), "reached")
	})

	it("says nothing of its limit not put on the service, however it stands", () => {
		const made = limited()
		const said = "kira could not put this session's spending limit on the agent service."
		made.notices.fromCode({ person: ADA, session: "h1", said, key: "limit_unsent:h1:9" }, 9)
		// how it stands is another matter: at work, the limit is still not there;
		// the telling that could not be put there takes no row now
		made.code.stood("h1", "working", 10)
		assert.deepStrictEqual(told(made), [])
		made.spendLimits.told("h1", FIVE, 11)
		assert.deepStrictEqual(told(made), [])
	})

	it("whose request had no price goes on only without a limit", () => {
		const made = stopped("unpriced")
		assert.deepStrictEqual(told(made), [[TOLD_WORDS.no_price, 1, "unread"]])
		assert.isFalse(made.spendLimits.told("h1", TEN, 110))
		assert.strictEqual(made.spendLimits.stopOf("h1"), "unpriced")
		assert.isTrue(made.spendLimits.told("h1", null, 120))
		assert.strictEqual(made.spendLimits.stopOf("h1"), null)
	})

	it("is not one with no limit of its own: that one only came to rest", () => {
		const made = board()
		made.code.host(NEW, ada(2), "s1")
		made.code.attach("h1", "run_1", ada(3), "a1")
		made.code.stood("h1", "working", 4)
		made.code.stood("h1", "idle", 100, "host", { stop: "reached", at: 100 })
		assert.strictEqual(made.spendLimits.stopOf("h1"), null)
		// coming to rest lists no row now
		assert.deepStrictEqual(told(made), [])
	})

	it("goes to a fork with the first one's, and is told again where the service was not told yet", () => {
		const made = limited()
		made.code.stood("h1", "idle", 5)
		made.code.edit("h1", "spend_limit", FIVE, TEN, ada(6), "e1")
		made.code.fork(
			{ id: "h2", title: "Fork", prompt: "Again", from: { session: "h1", at: 4 } },
			ada(7),
			"f1",
		)
		const fork = made.code.get("h2")
		assert.deepStrictEqual([fork?.spend_limit, fork?.limitSent, fork?.effort], [TEN, FIVE, "high"])
	})
})
