import { digestOf } from "../src/TextDigest.ts"
import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { commentsMessage, QUOTE_MOST, SENT_MOST } from "../src/CodeComments.ts"
import type { NewCodeComment } from "../src/CodeComments.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What people say of the lines a session changed: kept with its code, recorded without it, and sent
// to the agent once. And which files each has looked at.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at: number) => person(ADA, at)
const ben = (at: number) => person(BEN, at)

const board = () => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", ben(1))
	made.code.host({ id: "code_1", title: "Fix it", prompt: "Fix it", model: "m" }, ada(2), "s1")
	return { made, sql }
}

const comment = (id: string, more: Partial<NewCodeComment> = {}): NewCodeComment => ({
	id,
	session: "code_1",
	path: "src/a.ts",
	side: "after",
	from: 3,
	to: 5,
	quoted: "const secretSauce = 1\n",
	text: "Name this better",
	...more,
})

const refusedAs = (work: () => void) => {
	try {
		work()
		return "done"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("comments on a session's lines", () => {
	it("refuses a changed selection before claiming any comments", () => {
		const { made } = board()
		made.codeComments.add(comment("c1"), ada(3), "k1")
		made.codeComments.add(comment("c2"), ben(4), "k2")
		const reviewed = { c1: digestOf("Name this better"), c2: digestOf("Name this better") }
		made.codeComments.edit("c2", "text", "Name this better", "Change the API", ben(5), "k3")
		const send = () => made.codeComments.claim("code_1", ["c1", "c2"], "batch", reviewed)
		assert.strictEqual(refusedAs(send), "Changed")
		assert.deepStrictEqual(
			made.codeComments.of("code_1", ada(6)).comments.map((c) => c.state._tag),
			["Draft", "Draft"],
		)
		reviewed.c2 = digestOf("Change the API")
		assert.include(send()?.text, "Change the API")
	})

	it("are written by any member, changed by their writer, and deleted and undone by line", () => {
		const { made } = board()
		made.codeComments.add(comment("c1"), ben(3), "k1")
		const texts = () => made.codeComments.of("code_1", ada(9)).comments.map((each) => each.text)
		assert.strictEqual(
			refusedAs(() =>
				made.codeComments.edit("c1", "text", "Name this better", "Mine", ada(4), "k2"),
			),
			"NotYours",
		)
		made.codeComments.edit("c1", "text", "Name this better", "Call it base", ben(5), "k3")
		assert.deepStrictEqual(texts(), ["Call it base"])
		made.codeComments.edit("c1", "archived", false, true, ada(6), "k4")
		assert.deepStrictEqual(texts(), [])
		const lines = made.history("code_comment", "c1")
		assert.deepStrictEqual(
			lines.map((line) => line.field),
			["created", "text", "archived"],
		)
		made.undo(lines.at(-1)?.seq ?? 0, ada(7), "k5")
		made.undo(lines.at(1)?.seq ?? 0, ben(8), "k6")
		assert.deepStrictEqual(texts(), ["Name this better"])
	})

	it("never put the code they quote in history, and say when it was cut", () => {
		const { made, sql } = board()
		made.codeComments.add(comment("c1"), ada(3), "k1")
		made.codeComments.add(comment("c2", { quoted: "x".repeat(QUOTE_MOST + 1) }), ada(4), "k2")
		const [short, long] = made.codeComments.of("code_1", ada(5)).comments
		assert.deepStrictEqual([short?.cut, long?.cut], [false, true])
		assert.strictEqual(long?.quoted.length, QUOTE_MOST)
		const { changes = [], notices = [], notice_causes = [] } = backup(sql).tables
		assert.notInclude(JSON.stringify([changes, notices, notice_causes]), "secretSauce")
	})

	it("are refused on a file whose name says it holds a secret, and on no session at all", () => {
		const { made } = board()
		assert.strictEqual(
			refusedAs(() =>
				made.codeComments.add(comment("c1", { path: "app/.env.local" }), ada(3), "k1"),
			),
			"BadInput",
		)
		assert.strictEqual(
			refusedAs(() => made.codeComments.add(comment("c1", { from: 5, to: 3 }), ada(3), "k2")),
			"BadInput",
		)
		assert.strictEqual(
			refusedAs(() => made.codeComments.add(comment("c1", { session: "code_no" }), ada(3), "k3")),
			"NotFound",
		)
	})

	it("are its person's alone on a machine's session, in its history and a backup too", () => {
		const { made } = board()
		const machine = `machine_${"a".repeat(32)}`
		made.machines.connect({ id: machine, name: "Studio" }, ada(3))
		made.machines.saidAcp(machine, true)
		made.code.start({ id: "code_2", title: "Mine", machine, harness: "acp" }, ada(4), "s2")
		assert.strictEqual(
			refusedAs(() => made.codeComments.add(comment("c1", { session: "code_2" }), ben(5), "k1")),
			"NotYours",
		)
		assert.strictEqual(
			refusedAs(() => made.codeComments.viewed("code_2", "src/a.ts", "m", ben(5))),
			"NotYours",
		)
		made.codeComments.add(comment("c2", { session: "code_2" }), ada(6), "k2")
		made.codeComments.add(comment("c3"), ada(7), "k3")
		assert.deepStrictEqual(made.codeComments.of("code_2", ben(8)), { comments: [], viewed: [] })
		assert.strictEqual(made.codeComments.of("code_2", ada(8)).comments.length, 1)
		assert.strictEqual(
			refusedAs(() => made.codeComments.edit("c2", "archived", false, true, ben(9), "k4")),
			"NotYours",
		)
		const heard = (reader: string) =>
			made
				.changesSince(0, 100, reader)
				.flatMap((line) => (line.type === "code_comment" ? [line.record] : []))
		assert.deepStrictEqual(heard(ben(1).by), ["c3"])
		assert.deepStrictEqual(heard(ada(1).by).toSorted(), ["c2", "c3"])
		const kept = (reader?: string) =>
			(made.backup(reader).tables["code_comments"] ?? []).map((row) => String(row["id"])).toSorted()
		assert.deepStrictEqual(kept(ben(1).by), ["c3"])
		assert.deepStrictEqual(kept(), ["c2", "c3"])
		// and so are the files each looked at
		made.codeComments.viewed("code_1", "src/a.ts", "m", ada(10))
		assert.deepStrictEqual(made.backup(ben(1).by).tables["code_viewed"], [])
		assert.strictEqual(made.backup(ada(1).by).tables["code_viewed"]?.length, 1)
	})

	it("sent without word that they arrived are settled by their owner, one way or the other", () => {
		const { made } = board()
		made.codeComments.add(comment("c1"), ada(3), "k1")
		const state = () => made.codeComments.of("code_1", ada(9)).comments.map((each) => each.state)
		made.codeComments.claim("code_1", ["c1"], "batch_1")
		made.codeComments.settle("code_1", false, 5)
		assert.deepStrictEqual(state(), [{ _tag: "Draft" }])
		made.codeComments.claim("code_1", ["c1"], "batch_2")
		made.codeComments.settle("code_1", true, 6)
		assert.deepStrictEqual(state(), [{ _tag: "Sent", at: 6 }])
	})

	it("go to the agent in one message, which a second press finds again instead of another", () => {
		const { made } = board()
		made.codeComments.add(comment("c1"), ada(3), "k1")
		made.codeComments.add(comment("c2", { side: "before", from: 1, to: 1 }), ben(4), "k2")
		const first = made.codeComments.claim("code_1", ["c1", "c2"], "b1")
		assert.include(first?.text, "2. src/a.ts, line 1 of the old version")
		made.codeComments.add(comment("c3"), ada(5), "k3")
		assert.deepStrictEqual(made.codeComments.claim("code_1", ["c1", "c2", "c3"], "b2"), first)
		// what is on its way stays as it is
		assert.strictEqual(
			refusedAs(() => made.codeComments.edit("c1", "archived", false, true, ada(6), "k4")),
			"Changed",
		)
		made.codeComments.sent("b1", 7)
		assert.strictEqual(made.codeComments.claim("code_1", ["c1", "c2", "c3"], "b3")?.batch, "b3")
		made.codeComments.refused("b3")
		const states = made.codeComments.of("code_1", ada(8)).comments.map((each) => each.state)
		assert.deepStrictEqual(states, [
			{ _tag: "Sent", at: 7 },
			{ _tag: "Sent", at: 7 },
			{ _tag: "Draft" },
		])
		assert.strictEqual(
			refusedAs(() =>
				made.codeComments.edit("c1", "text", "Name this better", "Other", ada(9), "k5"),
			),
			"Changed",
		)
		assert.isUndefined(made.codeComments.claim("code_1", ["c1"], "b4"))
	})

	it("go in as many messages as they need, each no longer than one may be", () => {
		const { made } = board()
		const ids = Array.from({ length: 8 }, (_, at) => `c${at}`)
		for (const [at, id] of ids.entries()) {
			made.codeComments.add(comment(id, { text: "y".repeat(3000) }), ada(3 + at), id)
		}
		const sizes: Array<number> = []
		let next = made.codeComments.claim("code_1", ids, "b0")
		while (next !== undefined) {
			sizes.push(next.text.length)
			made.codeComments.sent(next.batch, 20)
			next = made.codeComments.claim("code_1", ids, `b${sizes.length}`)
		}
		assert.strictEqual(sizes.length, 2)
		assert.isTrue(sizes.every((size) => size <= SENT_MOST))
	})

	it("keep code with a fence of its own inside theirs", () => {
		const text = commentsMessage([
			{
				path: "a.md",
				on: "lines",
				side: "after",
				from: 1,
				to: 3,
				quoted: "```\nx\n```\n",
				cut: true,
				text: "Why?",
			},
		])
		assert.strictEqual(
			text,
			"A comment on your changes:\n\n1. a.md, lines 1 to 3 (only the start of the code is here)\n````\n```\nx\n```\n````\nWhy?",
		)
	})
})

describe("the files a person looked at", () => {
	it("are theirs alone, kept by the version they saw, with no history", () => {
		const { made, sql } = board()
		const before = backup(sql).tables["changes"]?.length
		made.codeComments.viewed("code_1", "src/a.ts", "run_1", ada(3))
		made.codeComments.viewed("code_1", "src/a.ts", "run_2", ada(4))
		assert.deepStrictEqual(made.codeComments.of("code_1", ada(5)).viewed, [
			{ path: "src/a.ts", mark: "run_2" },
		])
		assert.deepStrictEqual(made.codeComments.of("code_1", ben(5)).viewed, [])
		made.codeComments.viewed("code_1", "src/a.ts", null, ada(6))
		assert.deepStrictEqual(made.codeComments.of("code_1", ada(7)).viewed, [])
		assert.strictEqual(backup(sql).tables["changes"]?.length, before)
	})
})
