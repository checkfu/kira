import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { viewFilter } from "../src/ChosenFilter.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { NewView } from "../src/Views.ts"
import { chosenText, displayText, PLAIN_DISPLAY, VIEWS_A_PERSON } from "../src/Views.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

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
	made.people.invite(BOB, person(ADA, 2))
	made.people.join(BOB, "Bob", person(BOB, 3))
	return made
}

const NOTHING = {
	status: [],
	priority: [],
	assignee: [],
	delegate: [],
	project: [],
	archived: [],
	parent: [],
	outside: [],
	labels: [],
	creator: [],
	member: [],
	milestone: [],
	cycle: [],
	due: [],
	created: [],
	updated: [],
	title: [],
	not: [],
}
const view = (id: string, part: Partial<NewView> = {}): NewView => ({
	id,
	name: "Urgent and mine",
	home: "all",
	tab: "active",
	chosen: { ...NOTHING, priority: ["urgent"] },
	layout: "list",
	...part,
})

/** A view as `of` answers it: saved at `at` by `owner`, unshared, grouped and ordered as the list is. */
const saved = (made: NewView, at: number, owner = ADA, shared = false) => ({
	grouping: null,
	ordering: null,
	display: PLAIN_DISPLAY,
	...made,
	createdAt: at,
	owner,
	shared,
})

describe("saved views", () => {
	it("applies each shared personal view to the person reading it", () => {
		const made = board()
		for (const [home, field] of [
			["mine", "assignee"],
			["mine:created", "createdBy"],
			["mine:subscribed", "followedBy"],
			["mine:activity", "touchedBy"],
		] as const) {
			made.views.save(view(home, { home }), person(ADA, 10))
			made.views.share(home, true, person(ADA, 11))
			const shared = made.views.of(BOB).find((v) => v.id === home)
			assert.isDefined(shared)
			assert.deepStrictEqual(viewFilter(shared, BOB, new Date()), {
				priorities: ["urgent"],
				[field]: BOB,
			})
		}
	})

	it("a person saves a view and reads it back as saved; sent again, nothing changes", () => {
		const { views } = board()
		views.save(view("v1"), person(ADA, 10))
		views.save(view("v1", { name: "Something else" }), person(ADA, 11))
		assert.deepStrictEqual(views.of(ADA), [saved(view("v1"), 10)])
	})

	it("keeps the labels a list is narrowed to; one saved before labels reads with none", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.views.save(view("v1", { chosen: { ...NOTHING, labels: ["l_bug"] } }), person(ADA, 10))
		assert.deepStrictEqual(made.views.of(ADA)[0]?.chosen.labels, ["l_bug"])
		const { labels: _, ...before } = { ...NOTHING, priority: ["urgent"] }
		sql.run("UPDATE views SET chosen = ? WHERE id = 'v1'", JSON.stringify(before))
		assert.deepStrictEqual(made.views.of(ADA)[0]?.chosen, { ...NOTHING, priority: ["urgent"] })
	})

	it("keeps an ordering by due date or last updated; one this version doesn't know reads as the list's own", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.views.save(view("v1", { ordering: "due" }), person(ADA, 10))
		made.views.save(view("v2", { ordering: "updated" }), person(ADA, 11))
		assert.deepStrictEqual(
			made.views.of(ADA).map((each) => [each.id, each.ordering]),
			[
				["v1", "due"],
				["v2", "updated"],
			],
		)
		// written by a later version, read by this one after a rollback: still there, ordered as the list is
		sql.run("UPDATE views SET ordering = 'a_way_from_later' WHERE id = 'v1'")
		assert.deepStrictEqual(made.views.of(ADA)[0], saved(view("v1"), 10))
	})

	it("another member cannot read, rename or delete it: it answers as not there", () => {
		const { views } = board()
		views.save(view("v1"), person(ADA, 10))
		assert.deepStrictEqual(views.of(BOB), [])
		refused("NotFound", () => views.rename("v1", "Mine now", person(BOB, 11)))
		refused("NotFound", () => views.remove("v1", person(BOB, 12)))
		// nor take its id for one of their own
		refused("IdTaken", () => views.save(view("v1"), person(BOB, 13)))
		assert.deepStrictEqual(views.of(ADA), [saved(view("v1"), 10)])
	})

	it("its owner renames and deletes it", () => {
		const { views } = board()
		views.save(view("v1"), person(ADA, 10))
		views.rename("v1", "Fires", person(ADA, 11))
		assert.strictEqual(views.of(ADA)[0]?.name, "Fires")
		views.remove("v1", person(ADA, 12))
		assert.deepStrictEqual(views.of(ADA), [])
		refused("NotFound", () => views.remove("v1", person(ADA, 13)))
	})

	it("is personal: no history, no pulse, nothing in anyone's inbox", () => {
		const made = board()
		const pulse = made.pulse()
		const before = JSON.stringify(made.backup().tables["changes"])
		made.views.save(view("v1"), person(ADA, 10))
		made.views.rename("v1", "Fires", person(ADA, 11))
		made.views.remove("v1", person(ADA, 12))
		assert.strictEqual(made.pulse(), pulse)
		assert.strictEqual(JSON.stringify(made.backup().tables["changes"]), before)
		assert.deepStrictEqual(made.notices.inbox(BOB).entries, [])
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
	})

	it("only people have views", () => {
		const made = board()
		const claude = actorOf(ADA, CLAUDE, "mcp", 5)
		refused("PeopleOnly", () => made.views.save(view("v1"), claude))
		made.views.save(view("v1"), person(ADA, 10))
		refused("PeopleOnly", () => made.views.rename("v1", "No", claude))
		refused("PeopleOnly", () => made.views.remove("v1", claude))
	})

	it("one person keeps at most the cap, and the refusal says so", () => {
		const { views } = board()
		for (let n = 0; n < VIEWS_A_PERSON; n++) {
			views.save(view(`v${n}`), person(ADA, 10 + n))
		}
		refused("TooMany", () => views.save(view("one-more"), person(ADA, 100)))
		// someone else's count is their own
		views.save(view("bobs"), person(BOB, 101))
		// and a retry of one already saved still answers
		views.save(view("v0"), person(ADA, 102))
	})

	it("a view of a project's issues needs the project, hides while it is archived, and goes when it is purged", () => {
		const { views, projects } = board()
		refused("NotFound", () => views.save(view("v1", { home: "p1" }), person(ADA, 10)))
		projects.create({ id: "p1", title: "Launch" }, person(ADA, 11), "k1")
		views.save(view("v1", { home: "p1" }), person(ADA, 12))
		views.save(view("v2"), person(ADA, 13))
		assert.deepStrictEqual(
			views.of(ADA).map((each) => each.id),
			["v1", "v2"],
		)
		projects.edit("p1", "archived", false, true, person(ADA, 14), "k2")
		assert.deepStrictEqual(
			views.of(ADA).map((each) => each.id),
			["v2"],
		)
		projects.edit("p1", "archived", true, false, person(ADA, 15), "k3")
		assert.strictEqual(views.of(ADA).length, 2)
		projects.edit("p1", "archived", false, true, person(ADA, 16), "k4")
		projects.purge("p1", person(ADA, 17), "k5")
		assert.deepStrictEqual(
			views.of(ADA).map((each) => each.id),
			["v2"],
		)
	})

	it("goes with a backup, and a backup from before views restores with none", () => {
		const made = board()
		made.views.save(view("v1"), person(ADA, 10))
		const taken = made.backup()
		const copy = makeBoard(memory())
		copy.restore(taken)
		assert.deepStrictEqual(copy.views.of(ADA), [saved(view("v1"), 10)])
		// a backup taken before this table has no such key
		const { views: _, ...tables } = taken.tables
		const older = makeBoard(memory())
		older.restore({ version: 1, tables })
		assert.deepStrictEqual(older.views.of(ADA), [])
		assert.strictEqual(older.people.get(ADA)?.name, "Ada")
	})

	it("leaves out a stored row that cannot be read", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.views.save(view("v1"), person(ADA, 10))
		made.views.save(view("v2"), person(ADA, 11))
		sql.run("UPDATE views SET chosen = '{' WHERE id = 'v1'")
		assert.deepStrictEqual(
			made.views.of(ADA).map((each) => each.id),
			["v2"],
		)
	})

	it("shared: every member sees it and may change it, as history anyone can undo", () => {
		const made = board()
		made.views.save(view("v1"), person(ADA, 10))
		refused("NotFound", () => made.views.share("v1", true, person(BOB, 11)))
		made.views.share("v1", true, person(ADA, 12))
		assert.deepStrictEqual(made.views.of(BOB), [saved(view("v1"), 10, ADA, true)])
		const pulse = made.pulse()
		made.views.change("v1", "name", "Urgent and mine", "Fires", person(BOB, 13), "e1")
		made.views.change("v1", "grouping", null, "project", person(BOB, 14), "e2")
		made.views.change(
			"v1",
			"chosen",
			chosenText({ ...NOTHING, priority: ["urgent"] }),
			chosenText({ ...NOTHING, status: ["todo"] }),
			person(BOB, 15),
			"e3",
		)
		assert.notStrictEqual(made.pulse(), pulse)
		const [seen] = made.views.of(ADA)
		assert.deepStrictEqual(
			[seen?.name, seen?.grouping, seen?.chosen.status],
			["Fires", "project", ["todo"]],
		)
		const lines = made.history("view", "v1")
		assert.deepStrictEqual(
			lines.map((line) => [line.field, line.by]),
			[
				["name", BOB],
				["grouping", BOB],
				["chosen", BOB],
			],
		)
		// a stale was is refused, and what is not a view's is refused
		refused("Changed", () => made.views.change("v1", "name", "Old", "New", person(ADA, 16), "e4"))
		refused("BadInput", () =>
			made.views.change("v1", "ordering", null, "sideways", person(ADA, 17), "e5"),
		)
		refused("BadInput", () => made.views.change("v1", "chosen", "{}", "[1]", person(ADA, 18), "e6"))
		// the owner undoes Bob's rename
		made.undo(lines.find((line) => line.field === "name")?.seq ?? 0, person(ADA, 19), "u1")
		assert.strictEqual(made.views.of(BOB)[0]?.name, "Urgent and mine")
		// only the owner shares, unshares and deletes
		refused("NotFound", () => made.views.remove("v1", person(BOB, 20)))
		made.views.share("v1", false, person(ADA, 21))
		assert.deepStrictEqual(made.views.of(BOB), [])
		refused("NotFound", () =>
			made.views.change("v1", "name", "Urgent and mine", "Mine", person(BOB, 22), "e7"),
		)
		// and once it is unshared, an undo of a member's line is not theirs to run
		refused("NotFound", () =>
			made.undo(lines.find((line) => line.field === "grouping")?.seq ?? 0, person(BOB, 23), "u2"),
		)
	})

	it("an unshared view changes as its owner's own state: no history, no pulse", () => {
		const made = board()
		made.views.save(view("v1", { ordering: "newest" }), person(ADA, 10))
		const pulse = made.pulse()
		made.views.change("v1", "ordering", "newest", "oldest", person(ADA, 11), "e1")
		made.views.change("v1", "layout", "list", "board", person(ADA, 12), "e2")
		refused("Changed", () =>
			made.views.change("v1", "layout", "list", "board", person(ADA, 13), "e3"),
		)
		refused("NotFound", () =>
			made.views.change("v1", "layout", "board", "list", person(BOB, 14), "e4"),
		)
		assert.strictEqual(made.pulse(), pulse)
		assert.deepStrictEqual(made.history("view", "v1"), [])
		assert.deepStrictEqual(
			[made.views.of(ADA)[0]?.ordering, made.views.of(ADA)[0]?.layout],
			["oldest", "board"],
		)
	})

	it("counts only a person's own views against the cap, and deleting a shared one keeps no words", () => {
		const made = board()
		made.views.save(view("bobs"), person(BOB, 9))
		made.views.share("bobs", true, person(BOB, 10))
		made.views.change("bobs", "name", "Urgent and mine", "Secret plan", person(ADA, 11), "e1")
		for (let n = 0; n < VIEWS_A_PERSON; n++) {
			made.views.save(view(`v${n}`), person(ADA, 20 + n))
		}
		assert.strictEqual(made.views.of(ADA).length, VIEWS_A_PERSON + 1)
		made.views.remove("bobs", person(BOB, 100))
		assert.ok(!JSON.stringify(made.backup().tables["changes"]).includes("Secret plan"))
	})
})

describe("a view's chosen filters as text", () => {
	it("is what a view saved before the newer fields holds, until one of them is used", () => {
		const old = JSON.stringify({
			status: ["todo"],
			priority: [],
			assignee: [],
			delegate: [],
			project: [],
			archived: [],
			parent: [],
			outside: [],
			labels: [],
		})
		assert.strictEqual(chosenText({ ...NOTHING, status: ["todo"] }), old)
		assert.strictEqual(
			chosenText({ ...NOTHING, status: ["todo"], title: ["login"], not: ["title"] }),
			old.replace("}", ',"title":["login"],"not":["title"]}'),
		)
	})
})

describe("how a saved view shows what it holds", () => {
	const display = {
		hidden: ["due"],
		subGrouping: "labels",
		subIssues: false,
		emptyGroups: true,
	} as const

	it("keeps the properties pressed off, a second grouping, sub-issues and empty groups", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.views.save(view("v1", { grouping: "project", display }), person(ADA, 10))
		made.views.save(view("v2"), person(ADA, 11))
		assert.deepStrictEqual(
			made.views.of(ADA).map((each) => each.display),
			[display, PLAIN_DISPLAY],
		)
	})

	it("is '{}' as text until something differs, so views from before it are not in conflict", () => {
		assert.strictEqual(displayText(PLAIN_DISPLAY), "{}")
		assert.strictEqual(
			displayText(display),
			'{"hidden":["due"],"subGrouping":"labels","subIssues":false,"emptyGroups":true}',
		)
	})

	it("changes from what it was, for its owner's own view and for a shared one", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.views.save(view("v1"), person(ADA, 10))
		made.views.change("v1", "display", "{}", displayText(display), person(ADA, 11), "e1")
		assert.deepStrictEqual(made.views.of(ADA)[0]?.display, display)
		// told what it was, or it is a conflict
		refused("Changed", () => made.views.change("v1", "display", "{}", "{}", person(ADA, 12), "e2"))
		refused("BadInput", () =>
			made.views.change("v1", "display", displayText(display), "[1]", person(ADA, 13), "e3"),
		)
		made.views.share("v1", true, person(ADA, 14))
		made.views.change("v1", "display", displayText(display), "{}", person(ADA, 15), "e4")
		assert.deepStrictEqual(made.views.of(ADA)[0]?.display, PLAIN_DISPLAY)
	})
})

describe("a view's layout", () => {
	it("may be the list, the board or the calendar", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.views.save(view("v1", { layout: "calendar" }), person(ADA, 10))
		made.views.save(view("v2", { layout: "board" }), person(ADA, 11))
		assert.deepStrictEqual(
			made.views.of(ADA).map((each) => each.layout),
			["calendar", "board"],
		)
	})
})
