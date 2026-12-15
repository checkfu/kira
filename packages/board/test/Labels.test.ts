import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { labelIdsText } from "../src/Labels.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Labels: the workspace's list, made and kept by its people, and the labels each issue carries.

const ADA = "ada@example.com"
const ada = (at = 10) => person(ADA, at)
const CLAUDE = `agent_${"c".repeat(32)}`
const claude = actorOf(ADA, CLAUDE, "mcp", 20)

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
	made.bots.connect(CLAUDE, "Claude", ada(2))
	made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, ada(3), "l1")
	made.labels.create({ id: "l_design", name: "Design" }, ada(3), "l2")
	made.issues.file({ id: "i1", title: "Login breaks" }, ada(4), "i1")
	made.issues.file({ id: "i2", title: "New header" }, ada(4), "i2")
	return made
}

describe("the workspace's labels", () => {
	it("go on an issue as it is filed, in the one change that files it", () => {
		const made = board()
		const filed = made.issues.file(
			{ id: "i3", title: "Crash on save", labels: ["l_design", "l_bug"] },
			ada(5),
			"i3",
		)
		assert.deepStrictEqual(filed.labels, ["l_bug", "l_design"])
		const history = made.activity("issue", "i3")
		assert.strictEqual(history.length, 1)
		const now = history[0]?.now
		assert.strictEqual(
			typeof now === "object" && now !== null && "labels" in now ? now.labels : undefined,
			labelIdsText(["l_bug", "l_design"]),
		)
		// one filed without labels is written as before
		assert.deepStrictEqual(made.issues.file({ id: "i4", title: "Plain" }, ada(5), "i4").labels, [])
		// a label the workspace hasn't, or has put away, files nothing
		made.labels.edit("l_design", "archived", false, true, ada(6), "a")
		refused("NotFound", () =>
			made.issues.file({ id: "i5", title: "Old label", labels: ["l_design"] }, ada(7), "i5"),
		)
		refused("NotFound", () =>
			made.issues.file({ id: "i6", title: "No such", labels: ["l_none"] }, ada(7), "i6"),
		)
		assert.isUndefined(made.issues.get("i5"))
		assert.isUndefined(made.issues.get("i6"))
		assert.strictEqual(made.issues.file({ id: "i7", title: "Next" }, ada(8), "i7").number, 5)
	})

	it("are made with a name and a colour, gray when none is said, and listed by name", () => {
		const made = board()
		assert.deepStrictEqual(
			made.labels.list().map((label) => [label.name, label.color]),
			[
				["Bug", "red"],
				["Design", "gray"],
			],
		)
		assert.strictEqual(made.history("label", "l_bug")[0]?.field, "created")
	})

	it("never share a name among the live ones, whatever its case", () => {
		const made = board()
		refused("NameTaken", () => made.labels.create({ id: "l_x", name: "bug" }, ada(5), "x"))
		refused("NameTaken", () => made.labels.edit("l_design", "name", "Design", "BUG", ada(5), "y"))
		// archived, its name is free; bringing it back while another has it is refused
		made.labels.edit("l_bug", "archived", false, true, ada(6), "a")
		made.labels.create({ id: "l_bug2", name: "Bug" }, ada(7), "b")
		refused("NameTaken", () => made.labels.edit("l_bug", "archived", true, false, ada(8), "r"))
	})

	it("are kept by people: a bot makes one and puts it on issues, and changes none", () => {
		const made = board()
		made.labels.create({ id: "l_x", name: "Ops" }, claude, "x")
		assert.strictEqual(made.labels.get("l_x")?.name, "Ops")
		// the line it left is the bot's, and a person can undo it
		const line = made.history("label", "l_x").at(-1)
		assert.deepStrictEqual([line?.by, line?.kind], [claude.by, "agent"])
		made.undo(line?.seq ?? 0, ada(6), "u")
		assert.isUndefined(made.labels.named("Ops"))
		refused("PeopleOnly", () => made.labels.edit("l_bug", "color", "red", "blue", claude, "y"))
	})

	it("a name too long, or a colour not among them, is refused", () => {
		const made = board()
		refused("BadInput", () => made.labels.create({ id: "l_x", name: "x".repeat(41) }, ada(5), "x"))
		refused("BadInput", () => made.labels.edit("l_bug", "color", "red", "#ff0000", ada(5), "y"))
	})
})

describe("an issue's labels", () => {
	it("are put on and taken off as one change, recorded, read back and undone", () => {
		const made = board()
		const both = labelIdsText(["l_design", "l_bug"])
		assert.strictEqual(both, '["l_bug","l_design"]')
		made.issues.edit("i1", "labels", "[]", both, ada(5), "e1")
		assert.deepStrictEqual(made.issues.get("i1")?.labels, ["l_bug", "l_design"])
		const line = made.history("issue", "i1").at(-1)
		assert.deepStrictEqual([line?.field, line?.was, line?.now], ["labels", "[]", both])
		made.undo(line?.seq ?? 0, ada(6), "u1")
		assert.deepStrictEqual(made.issues.get("i1")?.labels, [])
	})

	it("a bot may put them on, for its person", () => {
		const made = board()
		made.issues.edit("i1", "labels", "[]", '["l_bug"]', claude, "e1")
		assert.deepStrictEqual(made.issues.get("i1")?.labels, ["l_bug"])
	})

	it("are written sorted and each once, or refused, so the same set is always the same", () => {
		const made = board()
		refused("BadInput", () =>
			made.issues.edit("i1", "labels", "[]", '["l_design","l_bug"]', ada(5), "x"),
		)
		refused("BadInput", () =>
			made.issues.edit("i1", "labels", "[]", '["l_bug","l_bug"]', ada(5), "y"),
		)
		refused("BadInput", () => made.issues.edit("i1", "labels", "[]", "l_bug", ada(5), "z"))
	})

	it("only a live label goes on; one archived since stays where it was", () => {
		const made = board()
		refused("NotFound", () => made.issues.edit("i1", "labels", "[]", '["l_none"]', ada(5), "x"))
		made.issues.edit("i1", "labels", "[]", '["l_bug"]', ada(5), "e1")
		made.labels.edit("l_bug", "archived", false, true, ada(6), "a")
		refused("NotFound", () => made.issues.edit("i2", "labels", "[]", '["l_bug"]', ada(7), "y"))
		// the archived one stays on i1 when another is added beside it
		made.issues.edit("i1", "labels", '["l_bug"]', '["l_bug","l_design"]', ada(8), "e2")
		assert.deepStrictEqual(made.issues.get("i1")?.labels, ["l_bug", "l_design"])
	})

	it("an undo of taking labels off puts back one archived since, which stays archived", () => {
		const made = board()
		made.issues.edit("i1", "labels", "[]", '["l_bug","l_design"]', ada(5), "e1")
		made.labels.edit("l_design", "archived", false, true, ada(6), "a")
		made.issues.edit("i1", "labels", '["l_bug","l_design"]', "[]", ada(7), "e2")
		const line = made.history("issue", "i1").at(-1)
		made.undo(line?.seq ?? 0, ada(8), "u")
		assert.deepStrictEqual(made.issues.get("i1")?.labels, ["l_bug", "l_design"])
		assert.isTrue(made.labels.get("l_design")?.archived)
		// putting it on again by hand is still refused
		made.issues.edit("i1", "labels", '["l_bug","l_design"]', '["l_bug"]', ada(9), "e3")
		refused("NotFound", () =>
			made.issues.edit("i1", "labels", '["l_bug"]', '["l_bug","l_design"]', ada(10), "e4"),
		)
	})

	it("a list is filtered to the issues carrying any of the labels asked for", () => {
		const made = board()
		made.issues.edit("i1", "labels", "[]", '["l_bug"]', ada(5), "e1")
		made.issues.edit("i2", "labels", "[]", '["l_design"]', ada(5), "e2")
		const titles = (labels: ReadonlyArray<string>) =>
			made.issues
				.list({ labels }, { take: 10 })
				.entries.map((issue) => issue.title)
				.toSorted()
		assert.deepStrictEqual(titles(["l_bug"]), ["Login breaks"])
		assert.deepStrictEqual(titles(["l_bug", "l_design"]), ["Login breaks", "New header"])
		assert.deepStrictEqual(
			made.issues.list({}, { take: 10 }).entries.find((issue) => issue.id === "i1")?.labels,
			["l_bug"],
		)
	})

	it("the filter is the board's read: it holds past the first page, page after page", () => {
		const made = board()
		// 40 more issues; every fourth carries Bug, the newest of them far past a page of 5
		for (let n = 1; n <= 40; n++) {
			made.issues.file({ id: `m${n}`, title: `More ${n}` }, ada(10 + n), `m${n}`)
			if (n % 4 === 0) {
				made.issues.edit(`m${n}`, "labels", "[]", '["l_bug"]', ada(60 + n), `e${n}`)
			}
		}
		const found: Array<string> = []
		let after: string | undefined
		for (let pages = 0; pages < 20; pages++) {
			const page = made.issues.list(
				{ labels: ["l_bug"] },
				{ take: 5, ...(after === undefined ? {} : { after }) },
			)
			found.push(...page.entries.map((issue) => issue.id))
			if (page.cursor === null) {
				break
			}
			after = page.cursor
		}
		assert.deepStrictEqual(
			found.toSorted(),
			Array.from({ length: 10 }, (_, i) => `m${(i + 1) * 4}`).toSorted(),
		)
	})
})
