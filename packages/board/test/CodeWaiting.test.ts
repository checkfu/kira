import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { saidByAgent, UNSURE_AFTER, WAITING_MOST, wordsOfAgent } from "../src/CodeWaiting.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a person wrote to a session whose agent was busy: kept here until it can be sent, in order,
// each once. It is the same for a session on the host, on a machine, and a bot's chat.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)

const board = (sql = memory()) => {
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(1))
	made.code.host({ id: "code_1", title: "Fix it", prompt: "Fix it", model: "m" }, ada(2), "s1")
	return made
}

const refusedAs = (work: () => void) => {
	try {
		work()
		return "done"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

const texts = (made: ReturnType<typeof board>, at = 99) =>
	made.codeWaiting.list("code_1", ada(at)).map((each) => each.text)

describe("what waits for a session's agent", () => {
	it("is its owner's alone to write, read and take back, oldest first", () => {
		const made = board()
		made.codeWaiting.add({ id: "w1", session: "code_1", text: "first" }, ada(3))
		made.codeWaiting.add({ id: "w2", session: "code_1", text: "second" }, ada(4))
		assert.deepStrictEqual(texts(made), ["first", "second"])
		// not a member's to see, say or take away: the session is not theirs
		assert.strictEqual(
			refusedAs(() => made.codeWaiting.list("code_1", ben(5))),
			"NotFound",
		)
		assert.strictEqual(
			refusedAs(() => made.codeWaiting.add({ id: "w3", session: "code_1", text: "x" }, ben(5))),
			"NotFound",
		)
		assert.strictEqual(
			refusedAs(() => made.codeWaiting.remove("w1", ben(5))),
			"NotFound",
		)
		made.codeWaiting.remove("w1", ada(6))
		assert.deepStrictEqual(texts(made), ["second"])
		// gone is gone: once taken back, or sent, a second take-back finds nothing
		assert.strictEqual(
			refusedAs(() => made.codeWaiting.remove("w1", ada(7))),
			"NotFound",
		)
		assert.strictEqual(
			refusedAs(() => made.codeWaiting.add({ id: "w2", session: "code_1", text: "x" }, ada(8))),
			"IdTaken",
		)
	})

	it("edits in place only while its owner's exact message is still waiting", () => {
		const q = board().codeWaiting
		for (const id of ["a", "b"]) {
			q.add({ id, session: "code_1", text: id }, ada(3))
		}
		const edit = (id: string, was: string, text: string, actor = ada(4)) =>
			q.edit({ session: "code_1", id, was, text, read: [] }, actor)
		assert.strictEqual(
			refusedAs(() => edit("a", "a", "no", ben(4))),
			"NotFound",
		)
		for (const invalid of [" ", "x".repeat(16_001)]) {
			assert.strictEqual(
				refusedAs(() => edit("a", "a", invalid)),
				"BadInput",
			)
		}
		edit("a", "a", "first")
		assert.strictEqual(
			refusedAs(() => edit("a", "a", "stale")),
			"Changed",
		)
		assert.strictEqual(
			refusedAs(() => q.remove("a", ada(4), "a")),
			"Changed",
		)
		assert.deepStrictEqual(
			q.list("code_1", ada(5)).map(({ id, text, at }) => [id, text, at]),
			[
				["a", "first", 3],
				["b", "b", 3],
			],
		)
		assert.strictEqual(q.next("code_1")?.id, "a")
		assert.strictEqual(q.claim("a", 6, "byItself")?.text, "first")
		assert.strictEqual(
			refusedAs(() => edit("a", "first", "late", ada(6 + UNSURE_AFTER))),
			"Changed",
		)
		assert.isUndefined(q.claim("a", 7, "byItself"))
		q.delivered("a")
		assert.strictEqual(q.next("code_1")?.id, "b")
		q.remove("b", ada(9))
		assert.strictEqual(
			refusedAs(() => edit("b", "b", "late")),
			"NotFound",
		)
		q.add({ id: "held", session: "code_1", text: "held", held: "offline" }, ada(10))
		assert.strictEqual(
			refusedAs(() => edit("held", "held", "late")),
			"Changed",
		)
		q.goAhead("code_1", "ask", "plan", ada(11))
		assert.strictEqual(
			refusedAs(() => edit(q.next("code_1")?.id ?? "", "plan", "late")),
			"Changed",
		)
	})
	it("holds no more than eight, and no empty or enormous message", () => {
		const made = board()
		for (let n = 1; n <= WAITING_MOST; n++) {
			made.codeWaiting.add({ id: `w${n}`, session: "code_1", text: `m${n}` }, ada(n + 2))
		}
		assert.strictEqual(
			refusedAs(() =>
				made.codeWaiting.add({ id: "w9", session: "code_1", text: "one more" }, ada(20)),
			),
			"TooMany",
		)
		made.codeWaiting.remove("w1", ada(21))
		made.codeWaiting.add({ id: "w9", session: "code_1", text: "one more" }, ada(22))
		assert.strictEqual(
			refusedAs(() => made.codeWaiting.add({ id: "w10", session: "code_1", text: "  " }, ada(23))),
			"BadInput",
		)
		assert.strictEqual(
			refusedAs(() =>
				made.codeWaiting.add({ id: "w11", session: "code_1", text: "x".repeat(16_001) }, ada(24)),
			),
			"BadInput",
		)
	})

	it("goes one at a time, oldest first, each claimed once", () => {
		const made = board()
		made.codeWaiting.add({ id: "w1", session: "code_1", text: "first" }, ada(3))
		made.codeWaiting.add({ id: "w2", session: "code_1", text: "second" }, ada(4))
		assert.strictEqual(made.codeWaiting.next("code_1")?.id, "w1")
		// two reports of rest at once: only one of them gets it
		assert.strictEqual(made.codeWaiting.claim("w1", 10, "pressed")?.text, "first")
		assert.strictEqual(made.codeWaiting.claim("w1", 10, "pressed"), undefined)
		// what is on its way is not offered again, and nothing goes round it: order is kept
		assert.strictEqual(made.codeWaiting.next("code_1"), undefined)
		// taken: it is gone, and the next goes
		made.codeWaiting.delivered("w1")
		assert.strictEqual(made.codeWaiting.next("code_1")?.id, "w2")
		// refused clean (busy, offline): put back, and it is the oldest again
		made.codeWaiting.claim("w2", 11, "pressed")
		made.codeWaiting.putBack("w2", null)
		assert.strictEqual(made.codeWaiting.next("code_1")?.id, "w2")
	})

	it("never sends again by itself one whose end is not known: its person says so", () => {
		const made = board()
		made.codeWaiting.add({ id: "w1", session: "code_1", text: "first" }, ada(3))
		made.codeWaiting.add({ id: "w2", session: "code_1", text: "second" }, ada(4))
		made.codeWaiting.claim("w1", 10, "pressed")
		// it may have arrived: shown as sent without word, and it holds up those behind it
		const listed = made.codeWaiting.list("code_1", ada(11))
		assert.deepStrictEqual(
			listed.map((each) => [each.id, each.state]),
			[
				["w1", "Sending"],
				["w2", "Waiting"],
			],
		)
		assert.strictEqual(made.codeWaiting.next("code_1"), undefined)
		// just claimed: it is on its way, and taking it back now would be a lie
		assert.strictEqual(
			refusedAs(() => made.codeWaiting.remove("w1", ada(12))),
			"Changed",
		)
		// a while on, nobody knows: its person may send it again (the host takes its name once) or delete it
		const later = 10 + UNSURE_AFTER
		assert.strictEqual(made.codeWaiting.claim("w1", later - 1, "pressed"), undefined)
		assert.strictEqual(made.codeWaiting.claim("w1", later, "pressed")?.id, "w1")
		made.codeWaiting.delivered("w1")
		made.codeWaiting.claim("w2", 20, "pressed")
		made.codeWaiting.remove("w2", ada(20 + UNSURE_AFTER))
		assert.deepStrictEqual(texts(made), [])
	})

	it("goes by itself only while it still waits for that, whatever was read of it before", () => {
		const made = board()
		made.codeWaiting.add({ id: "w1", session: "code_1", text: "first" }, ada(3))
		made.codeWaiting.claim("w1", 10, "byItself")
		const later = 10 + UNSURE_AFTER
		// it may have arrived: only its person sends it again, and it is known to have been sent before
		assert.strictEqual(made.codeWaiting.claim("w1", later, "byItself"), undefined)
		assert.strictEqual(made.codeWaiting.claim("w1", later, "pressed")?.sentBefore, 10)
		made.codeWaiting.putBack("w1", null)
		made.codeWaiting.holdAll("code_1", "offline")
		assert.strictEqual(made.codeWaiting.claim("w1", later, "byItself"), undefined)
	})

	it("keeps one made while its machine was away for its owner to send, never by itself", () => {
		const made = board()
		made.codeWaiting.add(
			{ id: "w1", session: "code_1", text: "while away", held: "offline" },
			ada(3),
		)
		made.codeWaiting.add({ id: "w2", session: "code_1", text: "behind it" }, ada(4))
		// it holds up the one behind it, as the order is kept
		assert.strictEqual(made.codeWaiting.next("code_1"), undefined)
		assert.deepStrictEqual(
			made.codeWaiting.list("code_1", ada(5)).map((each) => each.state),
			["Offline", "Waiting"],
		)
		// its owner presses Send on it: it is claimed as any is
		assert.strictEqual(made.codeWaiting.claim("w1", 6, "pressed")?.id, "w1")
		made.codeWaiting.delivered("w1")
		assert.strictEqual(made.codeWaiting.next("code_1")?.id, "w2")
		// what was waiting for an agent its machine no longer runs is held for its owner too
		made.codeWaiting.holdAll("code_1", "offline")
		assert.strictEqual(made.codeWaiting.next("code_1"), undefined)
		assert.deepStrictEqual(
			made.codeWaiting.list("code_1", ada(7)).map((each) => each.state),
			["Offline"],
		)
	})

	it("stays on the page, unsent, when its session ends, and is in a backup", () => {
		const sql = memory()
		const made = board(sql)
		made.codeWaiting.add({ id: "w1", session: "code_1", text: "too late" }, ada(3))
		made.code.attach("code_1", "cf_1", ada(4), "a1")
		made.code.finished("code_1", 5, "finished")
		assert.deepStrictEqual(texts(made), ["too late"])
		const kept = backup(sql).tables["code_waiting"]
		assert.strictEqual(kept?.length, 1)
	})
})

describe("an agent's words to a session", () => {
	it("tell their reader whose they are, and are read back as the agent wrote them", () => {
		assert.strictEqual(wordsOfAgent(saidByAgent("Quinn", "Look\n\nat this")), "Look\n\nat this")
		assert.strictEqual(wordsOfAgent("[From me] look"), "[From me] look")
	})
})
