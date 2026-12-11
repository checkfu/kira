import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Agents.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const ada = (at = 10) => person(ADA, at)
const claude = actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 20)
const bob = person(BOB, 30)
const NEW = {
	id: "s1",
	title: "Fix login",
	prompt: "Fix the login page",
	harness: "pi",
	model: "m",
} as const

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
	made.people.invite(BOB, person("ada@example.com", 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	return made
}

describe("code sessions", () => {
	it("starts once for its person, keeping the prompt, and a retry answers the same session", () => {
		const { code } = board()
		const started = code.start(NEW, claude, "k1")
		assert.strictEqual(started.owner, ADA)
		assert.strictEqual(started.prompt, "Fix the login page")
		assert.deepStrictEqual(code.start(NEW, ada(), "k2"), started)
		refused("NotYours", () => code.start(NEW, bob, "k3"))
		refused("BadInput", () => code.start({ ...NEW, id: "s2", title: " " }, ada(), "k4"))
	})

	it("only its owner renames, moves, archives or undoes it", () => {
		const { code, projects, undo, history } = board()
		code.start(NEW, ada(), "k1")
		projects.create({ id: "p", title: "Plan" }, ada(), "k2")
		refused("NotYours", () => code.edit("s1", "title", "Fix login", "Mine", bob, "k3"))
		code.edit("s1", "project", null, "p", claude, "k4")
		const renamed = code.edit("s1", "title", "Fix login", "Fix sign-in", ada(), "k5")
		assert.strictEqual(renamed.title, "Fix sign-in")
		const [, , rename] = history("code_session", "s1")
		refused("NotYours", () => undo(rename?.seq ?? 0, bob, "k6"))
		undo(rename?.seq ?? 0, ada(), "k7")
		assert.strictEqual(code.get("s1")?.title, "Fix login")
		code.edit("s1", "archived", false, true, ada(), "k8")
		refused("Archived", () => code.edit("s1", "title", "Fix login", "Again", ada(), "k9"))
		refused("HasChildren", () => {
			projects.edit("p", "archived", false, true, ada(), "k10")
			projects.purge("p", ada(), "k11")
		})
	})

	it("records its run once; a failed start may attach later, and neither is undone", () => {
		const { code, history, undo, pulse } = board()
		code.start(NEW, ada(), "k1")
		const before = pulse()
		assert.strictEqual(code.fail("s1", "unreachable", ada(), "k2").failure, "unreachable")
		assert.isAbove(pulse(), before)
		const attached = code.attach("s1", "cf_1", ada(), "k3")
		assert.deepStrictEqual([attached.checkfu, attached.failure], ["cf_1", null])
		assert.strictEqual(code.attach("s1", "cf_1", ada(), "k4").checkfu, "cf_1")
		refused("IdTaken", () => code.attach("s1", "cf_2", ada(), "k5"))
		refused("IdTaken", () => code.fail("s1", "refused", ada(), "k6"))
		refused("NotYours", () => code.attach("s1", "cf_1", bob, "k7"))
		const line = history("code_session", "s1").find((each) => each.field === "checkfu")
		refused("CannotUndo", () => undo(line?.seq ?? 0, ada(), "k8"))
	})

	it("lists a person's sessions, newest first, a page at a time", () => {
		const { code } = board()
		code.start(NEW, ada(10), "k1")
		code.start({ ...NEW, id: "s2" }, ada(20), "k2")
		code.start({ ...NEW, id: "s3" }, bob, "k3")
		const first = code.list(ADA, {}, { take: 1 })
		assert.deepStrictEqual(
			first.entries.map((each) => each.id),
			["s2"],
		)
		const second = code.list(ADA, {}, { take: 1, after: first.cursor ?? "" })
		assert.deepStrictEqual([second.entries.map((each) => each.id), second.cursor], [["s1"], null])
	})

	it("its owner may start it again only after a failed start", () => {
		const { code } = board()
		code.start(NEW, ada(), "k1")
		refused("BadInput", () => code.retry("s1", ada()))
		code.fail("s1", "unreachable", ada(), "k2")
		refused("NotYours", () => code.retry("s1", bob))
		assert.strictEqual(code.retry("s1", claude).failure, "unreachable")
		code.attach("s1", "cf_1", ada(), "k3")
		refused("IdTaken", () => code.retry("s1", ada()))
	})
})
