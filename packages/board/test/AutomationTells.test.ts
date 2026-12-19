import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { APPROVAL_LASTS } from "../src/Approvals.ts"
import type { Definition } from "../src/Automations.ts"
import { Definition as DefinitionSchema } from "../src/Automations.ts"
import { WAITING_LONG } from "../src/AutomationTells.ts"
import type { Notify } from "../src/AutomationTells.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A run that fails is told once in the channel its version names, or nowhere: a run's end is no inbox news.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at = 10) => person(ADA, at)

const definition = (notify?: Notify): Definition => ({
	trigger: { kind: "manual" },
	start: "draft",
	steps: {
		draft: { kind: "agent", prompt: "Draft it.", next: "post" },
		post: { kind: "web", method: "POST", url: "https://hooks.example.com/kira", next: null },
	},
	bot: BOT,
	budget: 200,
	...(notify === undefined ? {} : { notify }),
})

/** An automation on, with as many runs going as asked. */
const going = (notify?: Notify, runs = 1) => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.channels.create({ id: "ops", title: "ops" }, ada(3), "ops")
	made.automations.create({ id: "a1", title: "Nightly report" }, ada(3), "a1")
	const saved = made.automations.saveDraft("a1", 0, definition(notify), ada(11), "d1")
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
	made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
	for (let n = 1; n <= runs; n += 1) {
		made.automations.runNow("a1", ada(20 + n), `k${n}`)
	}
	made.automations.started("a1.1", "run_1", 30)
	return made
}
const told = (made: ReturnType<typeof going>, who = ADA) =>
	made.notices
		.inbox(who)
		.entries.filter((entry) => entry.subjectType === "automation")
		.map((entry) => [entry.reason, entry.excerpt, entry.count])
const said = (made: ReturnType<typeof going>) =>
	made.messages.thread("channel", "ops").map((message) => message.body)
const fail = (made: ReturnType<typeof going>, run: string, at: number, why: string) =>
	made.automations.ended(run, "failed", 0, at, undefined, undefined, why)

describe("how a run's end is told", () => {
	it("a run's end is no inbox news: not to the person it ran for, nor to anyone else", () => {
		const made = going()
		fail(made, "a1.1", 40, "post: the address answered 500")
		fail(made, "a1.1", 41, "post: the address answered 500")
		assert.deepStrictEqual(told(made), [])
		assert.deepStrictEqual(told(made, BEN), [])
	})

	it("opens the automation once that turned itself off; a run's end opens nothing", () => {
		const made = going(undefined, 3)
		const opens = () => made.notices.inbox(ADA).entries.map((entry) => entry.path)
		fail(made, "a1.1", 40, "post: no")
		assert.deepStrictEqual(opens(), [])
		made.automations.started("a1.2", "run_2", 41)
		fail(made, "a1.2", 42, "post: no")
		assert.deepStrictEqual(opens(), [])
		// the third in a row turns it off, which is told, and opens the automation
		made.automations.started("a1.3", "run_3", 43)
		fail(made, "a1.3", 44, "post: no")
		assert.deepStrictEqual(opens(), ["/automation/a1"])
		assert.deepStrictEqual(
			told(made).map(([reason]) => reason),
			["automation_off"],
		)
	})

	it("keeps one automation's failures off its one row", () => {
		const made = going(undefined, 2)
		fail(made, "a1.1", 40, "post: no")
		made.automations.started("a1.2", "run_2", 41)
		fail(made, "a1.2", 42, "post: still no")
		// the failures are no inbox news
		assert.deepStrictEqual(told(made), [])
		// and when the automation itself is told of, its row is that alone
		made.automations.unsendable("a1", [{ step: null, why: "no" }], 44)
		assert.deepStrictEqual(told(made), [
			["automation_off", "It turned itself off. The agent service cannot run it: no", 1],
		])
	})

	it("says a run over its budget where its version names, and nothing of one done or stopped", () => {
		// the words, said in the channel its version names
		const inChannel = going({ on: ["over_budget"], to: { kind: "channel", channel: "ops" } })
		inChannel.automations.ended("a1.1", "over_budget", 300, 40)
		assert.deepStrictEqual(said(inChannel), [
			"[Nightly report](/automation/a1/run/1): Run 1 was stopped: it went over its budget of $2.00, which counts what its bot steps spend too.",
		])
		// to the person it ran for: no inbox row of it
		const over = going()
		over.automations.ended("a1.1", "over_budget", 300, 40)
		assert.deepStrictEqual(told(over), [])
		for (const how of ["done", "stopped"] as const) {
			const made = going()
			made.automations.ended("a1.1", how, 0, 40)
			assert.deepStrictEqual(told(made), [])
		}
	})

	it("posts in the channel its version names instead, naming nobody a step's words name", () => {
		const made = going({ on: ["failed"], to: { kind: "channel", channel: "ops" } })
		fail(made, "a1.1", 40, "post: ask @ben@example.com")
		const [body, ...more] = said(made)
		assert.strictEqual(
			body,
			"[Nightly report](/automation/a1/run/1): Run 1 failed at Post: ask ＠ben＠example.com.",
		)
		assert.deepStrictEqual(more, [])
		assert.deepStrictEqual(told(made), [])
		assert.isFalse(
			made.notices.inbox(BEN).entries.some((entry) => entry.reasons.includes("mention")),
		)
	})

	it("when the channel it tells is gone, the run's end is heard nowhere", () => {
		const made = going({ on: ["failed"], to: { kind: "channel", channel: "ops" } })
		made.channels.edit("ops", "archived", false, true, ada(35), "gone")
		fail(made, "a1.1", 40, "post: no")
		assert.deepStrictEqual(said(made), [])
		assert.deepStrictEqual(told(made), [])
	})

	it("tells one done where its version asks, and no inbox row anywhere", () => {
		const inChannel = going({ on: ["done"], to: { kind: "channel", channel: "ops" } })
		inChannel.automations.ended("a1.1", "done", 0, 40)
		assert.deepStrictEqual(said(inChannel), [
			"[Nightly report](/automation/a1/run/1): Run 1 is done.",
		])
		const asks = going({ on: ["done"], to: { kind: "inbox" } })
		asks.automations.ended("a1.1", "done", 0, 40)
		assert.deepStrictEqual(told(asks), [])
		const silent = going({ on: [], to: { kind: "inbox" } })
		fail(silent, "a1.1", 40, "post: no")
		assert.deepStrictEqual(told(silent), [])
	})

	it("reminds nobody in the inbox that a step waits for their yes, after a while or not", () => {
		const made = going()
		const wait = { node: "post__ask", visit: 1, message: "POST /x" }
		made.automations.yesFor("a1.1", wait, 50)
		made.automations.yesFor("a1.1", wait, 50 + WAITING_LONG - 1)
		assert.deepStrictEqual(told(made), [])
		made.automations.yesFor("a1.1", wait, 50 + WAITING_LONG)
		made.automations.yesFor("a1.1", wait, 60 + WAITING_LONG)
		assert.deepStrictEqual(told(made), [])
	})

	// SEEN of a bot's limit: the inbox went on saying what had long been put right
	it("a step waiting on a yes lists nothing, once it is answered, expires, or its run is stopped", () => {
		const wait = { node: "post__ask", visit: 1, message: "POST /x" }
		const waiting = () => {
			const made = going()
			made.automations.yesFor("a1.1", wait, 50)
			made.automations.yesFor("a1.1", wait, 50 + WAITING_LONG)
			assert.deepStrictEqual(told(made), [])
			return made
		}
		const answered = waiting()
		const [asked] = answered.approvals.open(60 + WAITING_LONG)
		answered.approvals.settle(asked?.id ?? "", "used", ADA, 61 + WAITING_LONG, null)
		assert.deepStrictEqual(told(answered), [])
		const expired = waiting()
		expired.automations.yesFor("a1.1", wait, 50 + APPROVAL_LASTS + 1)
		assert.deepStrictEqual(told(expired), [])
		const stopped = waiting()
		stopped.automations.ended("a1.1", "stopped", 0, 60 + WAITING_LONG)
		assert.deepStrictEqual(told(stopped), [])
	})

	it("a run failed lists nothing, once one had from it is done, and while that fails", () => {
		const made = going()
		fail(made, "a1.1", 40, "post: no")
		const retry = made.automations.retry("a1.1", ada(41), "r1")
		made.automations.started(retry, "run_2", 42)
		fail(made, retry, 43, "post: still no")
		assert.deepStrictEqual(told(made), [])
		const again = made.automations.runAgain(retry, ada(44), "g1")
		const run = again.outcome === "admitted" ? again.run : ""
		made.automations.started(run, "run_3", 45)
		made.automations.ended(run, "done", 0, 46)
		assert.deepStrictEqual(told(made), [])
	})

	it("leaves nothing said of a failed run when another, not had from it, is done", () => {
		const made = going(undefined, 2)
		fail(made, "a1.1", 40, "post: no")
		assert.deepStrictEqual(told(made), [])
		made.automations.started("a1.2", "run_2", 41)
		made.automations.ended("a1.2", "done", 0, 42)
		assert.deepStrictEqual(told(made), [])
	})

	it("says no more that it turned itself off once it is on, whoever turned it on, or is put away", () => {
		const off = () => {
			const made = going()
			made.automations.unsendable("a1", [{ step: null, why: "no" }], 40)
			assert.strictEqual(told(made)[0]?.[0], "automation_off")
			return made
		}
		const on = off()
		const digest = on.automations.version("a1", 1)?.digest ?? ""
		on.automations.turnOn("a1", 1, digest, {}, ada(50), "on-again")
		assert.deepStrictEqual(told(on), [])
		// and it is said anew when it happens again
		on.automations.unsendable("a1", [{ step: null, why: "no" }], 60)
		assert.strictEqual(told(on)[0]?.[2], 1)
		const away = off()
		away.automations.edit("a1", "archived", false, true, ada(50), "away")
		assert.deepStrictEqual(told(away), [])
	})

	it("is no draft to turn on while it names a channel that isn't there", () => {
		const made = going()
		const saved = made.automations.saveDraft(
			"a1",
			1,
			definition({ on: ["failed"], to: { kind: "channel", channel: "nope" } }),
			ada(50),
			"d2",
		)
		assert.deepStrictEqual(
			saved.problems.map((each) => each.why),
			[
				"The channel it tells how its runs end isn't one everyone reads. Pick another, or tell nobody.",
			],
		)
	})

	it("reads a version saved before it could say who hears", () => {
		const before = Schema.encodeSync(DefinitionSchema)(definition())
		assert.isFalse("notify" in before)
		assert.isUndefined(Schema.decodeSync(DefinitionSchema)(before).notify)
	})
})
