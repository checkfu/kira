import { assert, describe, it } from "vitest"
import { backup, restore } from "../src/Backup.ts"
import { DUPLICATE_NEEDS_ORIGINAL } from "../src/Tasks.ts"
import { makeBoard } from "../src/Board.ts"
import { updateType } from "../src/Updates.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"
import { makeTrackerImport } from "../src/TrackerImport.ts"
import type { TrackerDocument, TrackerIssue } from "../src/TrackerImport.ts"
import { timedRead } from "./timed.ts"

const ADA = "ada@example.com"
const ada = (at = 1000): Actor => person(ADA, at)
const BEN = "ben@example.com"
const CLAUDE_ID = `agent_${"c".repeat(32)}`
const claude: Actor = { by: "agent_claude", kind: "agent", for: ADA, door: "mcp", at: 2000 }

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	return made
}
const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

describe("tasks", () => {
	it("files tasks with numbers that count up and are never used twice", () => {
		const { tasks } = board()
		const first = tasks.file({ id: "a", title: "First" }, ada(), "k1")
		const second = tasks.file({ id: "b", title: "Second" }, ada(), "k2")
		assert.deepStrictEqual([first.number, second.number], [1, 2])
		assert.strictEqual(first.status, "backlog")
		tasks.edit("b", "archived", false, true, ada(), "k3")
		assert.strictEqual(tasks.file({ id: "c", title: "Third" }, ada(), "k4").number, 3)
	})

	it("a command sent twice runs once", () => {
		const { tasks, pulse } = board()
		tasks.file({ id: "a", title: "First" }, ada(), "k1")
		const again = tasks.file({ id: "a", title: "First" }, ada(), "k1")
		assert.strictEqual(again.number, 1)
		tasks.edit("a", "status", "backlog", "todo", ada(), "k2")
		tasks.edit("a", "status", "backlog", "todo", ada(), "k2")
		assert.strictEqual(pulse(), 2)
	})

	it("refuses an edit made on a value someone has since changed", () => {
		const { tasks } = board()
		tasks.file({ id: "a", title: "First" }, ada(), "k1")
		tasks.edit("a", "status", "backlog", "todo", ada(), "k2")
		refused("Changed", () => tasks.edit("a", "status", "backlog", "done", claude, "k3"))
		assert.strictEqual(tasks.get("a")?.status, "todo")
	})

	it("refuses what a field can't hold, and what isn't here", () => {
		const { tasks } = board()
		tasks.file({ id: "a", title: "First" }, ada(), "k1")
		refused("BadInput", () => tasks.edit("a", "status", "backlog", "nope", ada(), "k2"))
		refused("BadInput", () => tasks.edit("a", "title", "First", "  ", ada(), "k3"))
		refused("NotFound", () => tasks.edit("zz", "status", "backlog", "todo", ada(), "k5"))
		refused("NotFound", () => tasks.edit("a", "assignee", null, "bob@example.com", ada(), "k6"))
		refused("NotFound", () => tasks.edit("a", "project", null, "nowhere", ada(), "k7"))
		refused("IdTaken", () => tasks.file({ id: "a", title: "Again" }, ada(), "k8"))
	})

	it("an archived task is frozen until it is restored", () => {
		const { tasks } = board()
		tasks.file({ id: "a", title: "First" }, ada(), "k1")
		tasks.edit("a", "archived", false, true, ada(), "k2")
		refused("Archived", () => tasks.edit("a", "status", "backlog", "todo", ada(), "k3"))
		tasks.edit("a", "archived", true, false, ada(), "k4")
		assert.strictEqual(tasks.edit("a", "status", "backlog", "todo", ada(), "k5").status, "todo")
	})

	it("lists in the board's order, a page at a time, and counts by status", () => {
		const { tasks } = board()
		const statuses = ["backlog", "in_progress", "todo", "done", "in_progress"] as const
		statuses.forEach((status, index) =>
			tasks.file({ id: `t${index}`, title: `Task ${index}`, status }, ada(), `k${index}`),
		)
		const first = tasks.list({}, { order: "board", take: 3 })
		assert.deepStrictEqual(
			first.entries.map((task) => task.number),
			[5, 2, 3],
		)
		assert.isNotNull(first.cursor)
		const rest = tasks.list({}, { order: "board", take: 3, after: first.cursor ?? "" })
		assert.deepStrictEqual(
			rest.entries.map((task) => task.number),
			[1, 4],
		)
		assert.isNull(rest.cursor)
		assert.deepStrictEqual(tasks.counts({}), { backlog: 1, in_progress: 2, todo: 1, done: 1 })
		assert.deepStrictEqual(tasks.counts({ statuses: ["done"] }), { done: 1 })
	})

	it("finds tasks by words of the title, short words, and any key", () => {
		const { tasks } = board()
		tasks.file({ id: "a", title: "Fix the login page" }, ada(), "k1")
		tasks.file({ id: "b", title: "Write the UI docs" }, ada(), "k2")
		const found = (text: string) => tasks.list({ text }, { take: 10 }).entries.map((t) => t.id)
		assert.deepStrictEqual(found("login"), ["a"])
		assert.deepStrictEqual(found("the docs"), ["b"])
		assert.deepStrictEqual(found("UI"), ["b"])
		assert.deepStrictEqual(found("100%"), [])
		assert.deepStrictEqual(found("KIR-2"), ["b"])
		assert.deepStrictEqual(found("old-1"), ["a"])
		tasks.edit("a", "title", "Fix the login page", "Fix sign-in", ada(), "k3")
		assert.deepStrictEqual(found("login"), [])
		assert.deepStrictEqual(found("sign-in"), ["a"])
	})

	it("imports keep their numbers, add nothing twice, and one bad row costs the others nothing", () => {
		const { tasks } = board()
		const imported = (id: string, number: number) =>
			tasks.import({ id, number, title: `Old ${number}`, filedAt: 5 }, ada(), `import-${id}`)
		assert.isTrue(imported("x12", 12).added)
		assert.isFalse(imported("x12", 12).added)
		refused("IdTaken", () => imported("y12", 12))
		assert.strictEqual(imported("x7", 7).task.number, 7)
		assert.strictEqual(tasks.get("x7")?.createdAt, 5)
		assert.strictEqual(tasks.file({ id: "new", title: "New" }, ada(), "k1").number, 13)
	})

	it("holds a hundred thousand tasks and still reads a page fast", () => {
		const sql = memory()
		const { tasks } = makeBoard(sql)
		sql.atomically(() => {
			for (let index = 0; index < 100_000; index++) {
				sql.run(
					"INSERT INTO tasks (id, number, title, description, status, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'none', 0, 0)",
					`t${index}`,
					index + 1,
					`Task about thing ${index}`,
					// descriptions are searched too, so every row carries one
					`Open the page, sign in, then press button ${index} and watch what happens.`,
					index % 3 === 0 ? "done" : "todo",
				)
			}
		})
		assert.isBelow(
			timedRead(() => tasks.list({}, { order: "board", take: 100 })),
			50,
		)
		assert.isBelow(
			timedRead(() => tasks.counts({})),
			100,
		)
		assert.isBelow(
			timedRead(() => tasks.list({ text: "thing 99999" }, { take: 10 })),
			200,
		)
		// a word in every description: the worst case, all 100,000 match
		assert.isBelow(
			timedRead(() => tasks.list({ text: "button" }, { take: 10 })),
			400,
		)
	})

	it("works out each listed project's health from a hundred thousand updates, fast", () => {
		const sql = memory()
		const { projects } = makeBoard(sql)
		sql.atomically(() => {
			for (let index = 0; index < 200; index++) {
				sql.run(
					"INSERT INTO projects (id, title, status, priority, created_at, updated_at) VALUES (?, ?, 'started', 'none', ?, ?)",
					`p${index}`,
					`Project ${index}`,
					index,
					index,
				)
				for (let update = 0; update < 500; update++) {
					sql.run(
						"INSERT INTO updates (id, project, author, by, health, description, created_at, updated_at) VALUES (?, ?, 'a', 'a', ?, 'Going fine', ?, ?)",
						`u${index}_${update}`,
						`p${index}`,
						update % 2 === 0 ? "on_track" : "at_risk",
						update,
						update,
					)
				}
			}
		})
		let listed: ReturnType<typeof projects.list> | undefined
		assert.isBelow(
			timedRead(() => {
				listed = projects.list({}, { take: 100 })
			}),
			50,
		)
		assert.strictEqual(listed?.entries[0]?.health, "at_risk")
	})
})

describe("projects", () => {
	it("lists projects with their tasks counted, found by name, words and ids", () => {
		const { tasks, projects } = board()
		projects.create({ id: "p1", title: "Launch Site" }, ada(1), "k1")
		projects.create({ id: "p2", title: "Billing" }, ada(2), "k2")
		tasks.file({ id: "a", title: "One", project: "p1", status: "done" }, ada(), "k3")
		tasks.file({ id: "b", title: "Two", project: "p1" }, ada(), "k4")
		tasks.file({ id: "c", title: "Three", project: "p1", status: "canceled" }, ada(), "k5")
		const all = projects.list({}, { take: 10 }).entries
		assert.deepStrictEqual(
			all.map(({ id, tasks: total, done }) => ({ id, total, done })),
			[
				{ id: "p2", total: 0, done: 0 },
				{ id: "p1", total: 2, done: 1 },
			],
		)
		const ids = (filter: Parameters<typeof projects.list>[0]) =>
			projects.list(filter, { take: 10 }).entries.map((project) => project.id)
		assert.deepStrictEqual(ids({ name: " launch site " }), ["p1"])
		assert.deepStrictEqual(ids({ name: "p2" }), ["p2"])
		assert.deepStrictEqual(ids({ text: "bill" }), ["p2"])
		assert.deepStrictEqual(ids({ ids: ["p1", "nope"] }), ["p1"])
		assert.strictEqual(
			tasks.list({ project: "p1" }, { take: 1 }).entries[0]?.projectTitle,
			"Launch Site",
		)
		const page = projects.list({}, { take: 1 })
		assert.deepStrictEqual(
			projects.list({}, { take: 1, after: page.cursor ?? "" }).entries.map((p) => p.id),
			["p1"],
		)
	})

	it("keeps live projects' names apart, and a project's start on or before its target", () => {
		const { projects } = board()
		projects.create(
			{ id: "p1", title: "Launch", start: 20_270_101, target: 20_270_301 },
			ada(),
			"k1",
		)
		refused("NameTaken", () => projects.create({ id: "p2", title: "launch" }, ada(), "k2"))
		projects.create({ id: "p2", title: "Billing" }, ada(), "k3")
		refused("NameTaken", () => projects.edit("p2", "title", "Billing", "LAUNCH", ada(), "k4"))
		projects.edit("p1", "archived", false, true, ada(), "k5")
		projects.edit("p2", "title", "Billing", "Launch", ada(), "k6")
		refused("NameTaken", () => projects.edit("p1", "archived", true, false, ada(), "k7"))
		const moved = projects.edit("p2", "target", null, 20_270_301, ada(), "k8")
		assert.deepStrictEqual([moved.start, moved.target], [null, 20_270_301])
		projects.edit("p2", "start", null, 20_270_201, ada(), "k9")
		const later = projects.edit("p2", "start", 20_270_201, 20_270_401, ada(), "k10")
		assert.deepStrictEqual([later.start, later.target], [20_270_401, 20_270_401])
		const earlier = projects.edit("p2", "target", 20_270_401, 20_270_115, ada(), "k11")
		assert.deepStrictEqual([earlier.start, earlier.target], [20_270_115, 20_270_115])
	})

	it("purges only an archived project that holds no task, and only for a person", () => {
		const { tasks, projects, history } = board()
		projects.create({ id: "p1", title: "Secret plan", description: "Do not tell" }, ada(), "k1")
		tasks.file({ id: "a", title: "One", project: "p1" }, ada(), "k2")
		refused("NotArchived", () => projects.purge("p1", ada(), "k3"))
		projects.edit("p1", "archived", false, true, ada(), "k4")
		refused("HasChildren", () => projects.purge("p1", ada(), "k5"))
		tasks.edit("a", "project", "p1", null, ada(), "k6")
		refused("PeopleOnly", () => projects.purge("p1", claude, "k7"))
		projects.purge("p1", ada(), "k8")
		assert.isUndefined(projects.get("p1"))
		assert.deepStrictEqual(
			projects.list({ archived: true, text: "Secret" }, { take: 5 }).entries,
			[],
		)
		const lines = history("project", "p1")
		assert.deepStrictEqual(
			lines.map((line) => line.field),
			["created", "archived", "purged"],
		)
		assert.notInclude(JSON.stringify(lines), "Secret")
		assert.notInclude(JSON.stringify(history("task", "a")), "Secret")
	})
})

describe("triage", () => {
	it("a task filed from outside starts in triage whatever it asked for; a trusted agent's doesn't", () => {
		const { tasks } = board()
		const untrusted: Actor = { ...claude, outside: true, untrusted: true }
		// a trusted agent that read outside text writes outside, and files as usual
		assert.strictEqual(
			tasks.file({ id: "e", title: "Marked" }, { ...claude, outside: true }, "k0").status,
			"backlog",
		)
		assert.strictEqual(
			tasks.file({ id: "a", title: "From outside", status: "todo" }, untrusted, "k1").status,
			"triage",
		)
		assert.strictEqual(tasks.file({ id: "b", title: "Plain" }, untrusted, "k2").status, "triage")
		assert.strictEqual(
			tasks.file({ id: "c", title: "Trusted", status: "todo" }, claude, "k3").status,
			"todo",
		)
		assert.strictEqual(tasks.file({ id: "d", title: "A person's" }, ada(), "k4").status, "backlog")
		assert.strictEqual(tasks.counts({})["triage"], 2)
		// sorting it is a change like any other, and its undo puts it back in triage
		assert.strictEqual(tasks.edit("a", "status", "triage", "todo", ada(), "k5").status, "todo")
	})
})

describe("history and undo", () => {
	it("keeps who changed what, and for whom", () => {
		const { tasks, history } = board()
		tasks.file({ id: "a", title: "First" }, ada(), "k1")
		tasks.edit("a", "status", "backlog", "todo", claude, "k2")
		assert.deepStrictEqual(
			history("task", "a").map((line) => [line.field, line.was, line.by, line.kind, line.for]),
			[
				["created", null, ADA, "person", ADA],
				["status", "backlog", "agent_claude", "agent", ADA],
			],
		)
	})

	it("undoes a change, undoes the undo, and never overwrites a newer change", () => {
		const { tasks, undo, history } = board()
		tasks.file({ id: "a", title: "First" }, ada(), "k1")
		tasks.edit("a", "status", "backlog", "todo", ada(), "k2")
		undo(2, ada(), "k3")
		assert.strictEqual(tasks.get("a")?.status, "backlog")
		assert.strictEqual(history("task", "a").at(-1)?.undoes, 2)
		undo(3, ada(), "k4")
		assert.strictEqual(tasks.get("a")?.status, "todo")
		tasks.edit("a", "status", "todo", "done", claude, "k5")
		refused("Changed", () => undo(4, ada(), "k6"))
		assert.strictEqual(tasks.get("a")?.status, "done")
		assert.deepStrictEqual(undo(5, ada(), "k7"), undo(5, ada(), "k7"))
	})

	it("undoes a filing by archiving, and an archive by restoring", () => {
		const { tasks, undo } = board()
		tasks.file({ id: "a", title: "First" }, ada(), "k1")
		undo(1, ada(), "k2")
		assert.isTrue(tasks.get("a")?.archived)
		undo(2, ada(), "k3")
		assert.isFalse(tasks.get("a")?.archived)
		refused("NotFound", () => undo(99, ada(), "k4"))
	})
})

/** A board with Claude connected for Ada, and one task. */
const withAgent = () => {
	const made = board()
	made.agents.connect(CLAUDE_ID, "Claude", ada())
	made.tasks.file({ id: "t", title: "Write the docs" }, ada(), "k0")
	return made
}

describe("delegating", () => {
	it("an unassigned task delegated is assigned to who delegated, and undo leaves them on it", () => {
		const { tasks, history, undo } = withAgent()
		tasks.edit("t", "delegate", null, CLAUDE_ID, ada(), "d1")
		assert.include(tasks.get("t"), { assignee: ADA, delegate: CLAUDE_ID })
		// a retry with the same key writes nothing more
		const lines = history("task", "t").length
		tasks.edit("t", "delegate", null, CLAUDE_ID, ada(), "d1")
		assert.strictEqual(history("task", "t").length, lines)
		// undo puts back only the delegate
		const last = history("task", "t").at(-1)
		assert.strictEqual(last?.field, "delegate")
		undo(last?.seq ?? 0, ada(), "u1")
		assert.include(tasks.get("t"), { assignee: ADA, delegate: null })
	})

	it("an agent can't be assigned, and only a connected agent can be named", () => {
		const { tasks, agents } = withAgent()
		// an agent's id isn't an email: the assignee is always a person
		refused("BadInput", () => tasks.edit("t", "assignee", null, CLAUDE_ID, ada(), "a1"))
		refused("NotFound", () =>
			tasks.edit("t", "delegate", null, `agent_${"e".repeat(32)}`, ada(), "a2"),
		)
		tasks.edit("t", "delegate", null, CLAUDE_ID, ada(), "a3")
		agents.disconnect(CLAUDE_ID, ada())
		// the delegation stays, and can still be cleared, though not set again
		assert.strictEqual(tasks.get("t")?.delegate, CLAUDE_ID)
		tasks.edit("t", "delegate", CLAUDE_ID, null, ada(), "a4")
		refused("NotFound", () => tasks.edit("t", "delegate", null, CLAUDE_ID, ada(), "a5"))
	})

	it("lists what an agent is doing, and what no agent is", () => {
		const { tasks } = withAgent()
		tasks.file({ id: "u", title: "Other" }, ada(), "k1")
		tasks.edit("t", "delegate", null, CLAUDE_ID, ada(), "d1")
		const ids = (delegate: string | null) =>
			tasks.list({ delegate }, { take: 10 }).entries.map((task) => task.id)
		assert.deepStrictEqual(ids(CLAUDE_ID), ["t"])
		assert.deepStrictEqual(ids(null), ["u"])
	})
})

describe("searching everything", () => {
	it("finds a task by its description, its key, a project by name and a message by its words", () => {
		const { tasks, projects, messages, search } = board()
		projects.create({ id: "p", title: "Launch Site" }, ada(), "k1")
		tasks.file({ id: "t", title: "Fix login", project: "p" }, ada(), "k2")
		tasks.edit("t", "description", "", "The cookie expires at midnight", ada(), "k3")
		messages.post(
			{ id: "m", homeType: "task", home: "t", body: "Saw it on Safari too" },
			ada(),
			"k4",
		)
		messages.post(
			{ id: "n", homeType: "project", home: "p", body: "Safari ships Tuesday" },
			ada(),
			"k5",
		)
		const ids = (text: string) => {
			const found = search(text, 10)
			return {
				tasks: found.tasks.map((task) => task.id),
				projects: found.projects.map((project) => project.id),
				messages: found.messages.map((message) => message.id),
			}
		}
		assert.deepStrictEqual(ids("cookie"), { tasks: ["t"], projects: [], messages: [] })
		// A word shorter than the index's three letters is looked for with LIKE, over
		// the same text the index holds: a task's title and description, a message's body.
		assert.deepStrictEqual(ids("at").tasks, ["t"])
		assert.deepStrictEqual(ids("on").messages, ["m"])
		assert.deepStrictEqual(ids("KIR-1"), { tasks: ["t"], projects: [], messages: [] })
		assert.deepStrictEqual(ids("launch").projects, ["p"])
		assert.deepStrictEqual(ids("safari").messages, ["n", "m"])
		const [found] = search("tuesday", 10).messages
		assert.include(found, { homeTitle: "Launch Site", homeNumber: null })
		assert.include(search("too", 10).messages[0], { homeTitle: "Fix login", homeNumber: 1 })
		// edited words are found, and the old ones no longer
		messages.edit("m", "body", "Saw it on Safari too", "Seen in Firefox", ada(), "k6")
		assert.deepStrictEqual(ids("safari").messages, ["n"])
		assert.deepStrictEqual(ids("firefox").messages, ["m"])
		// retracted, or on an archived task: not found
		messages.edit("n", "archived", false, true, ada(), "k7")
		tasks.edit("t", "archived", false, true, ada(), "k8")
		assert.deepStrictEqual(ids("firefox").messages, [])
		assert.deepStrictEqual(ids("safari").messages, [])
	})

	it("leaves no words of a purged task or its thread in the index", () => {
		const sql = memory()
		const { tasks, messages, people } = makeBoard(sql)
		people.join(ADA, "Ada", person(ADA, 1))
		tasks.file({ id: "t", title: "Rotate hunter2" }, ada(), "k1")
		tasks.edit("t", "description", "", "it is hunter2", ada(), "k2")
		messages.post({ id: "m", homeType: "task", home: "t", body: "pasted hunter2" }, ada(), "k3")
		tasks.edit("t", "archived", false, true, ada(), "k4")
		tasks.purge("t", ada(), "k5")
		for (const words of ["task_words", "message_words"]) {
			assert.deepStrictEqual(
				sql.all(`SELECT rowid FROM ${words} WHERE ${words} MATCH '"hunter2"'`),
				[],
			)
		}
	})
})

const tasksLinked = () => {
	const made = board()
	for (const id of ["a", "b", "c"]) {
		made.tasks.file({ id, title: `Task ${id}` }, ada(), `f${id}`)
	}
	made.projects.create({ id: "p", title: "Launch" }, ada(), "fp")
	return made
}
const blocks = (source: string, target: string) =>
	({ sourceType: "task", source, kind: "blocks", targetType: "task", target }) as const

/** Third relates to whichever record has the id "same". */
const refs = (type: "task" | "project") =>
	({ sourceType: "task", source: "third", kind: "refs", targetType: type, target: "same" }) as const

describe("links", () => {
	it("a task blocks another, which sees it as blocked by; both ways is refused", () => {
		const { links, tasks, history } = tasksLinked()
		const before = tasks.get("b")
		links.link(blocks("a", "b"), ada(), "l1")
		assert.deepStrictEqual(
			links.of("task", "b").map((link) => [link.kind, link.direction, link.other.id, link.on]),
			[["blocks", "in", "a", true]],
		)
		// linking changes neither end
		assert.deepStrictEqual(tasks.get("b"), before)
		refused("BlockingBothWays", () => links.link(blocks("b", "a"), ada(), "l2"))
		// a longer loop is not looked for
		links.link(blocks("b", "c"), ada(), "l3")
		links.link(blocks("c", "a"), ada(), "l4")
		// a retry with the same key writes nothing more
		const lines = history("link", "task:a>blocks>task:b").length
		links.link(blocks("a", "b"), ada(), "l1")
		assert.strictEqual(history("link", "task:a>blocks>task:b").length, lines)
	})

	it("unlinking turns it off, linking again turns the same link on, and undo does each", () => {
		const { links, history, undo } = tasksLinked()
		links.link(blocks("a", "b"), ada(), "l1")
		links.unlink(blocks("a", "b"), ada(), "u1")
		assert.isFalse(links.of("task", "a")[0]?.on)
		refused("NotFound", () => links.unlink(blocks("a", "b"), ada(), "u2"))
		// off, the other way is free; then this way back on is refused
		links.link(blocks("b", "a"), ada(), "l2")
		refused("BlockingBothWays", () => links.link(blocks("a", "b"), ada(), "l3"))
		links.unlink(blocks("b", "a"), ada(), "u3")
		links.link(blocks("a", "b"), ada(), "l4")
		assert.deepStrictEqual(
			links.of("task", "a").map((link) => [link.id, link.on]),
			[
				["task:a>blocks>task:b", true],
				["task:b>blocks>task:a", false],
			],
		)
		const last = history("link", "task:a>blocks>task:b").at(-1)
		undo(last?.seq ?? 0, ada(), "z1")
		assert.isFalse(links.of("task", "a")[0]?.on)
	})

	it("refs is one link from either end, between a task and a project too", () => {
		const { links } = tasksLinked()
		links.link(
			{ sourceType: "task", source: "b", kind: "refs", targetType: "task", target: "a" },
			ada(),
			"r1",
		)
		links.link(
			{ sourceType: "task", source: "a", kind: "refs", targetType: "task", target: "b" },
			ada(),
			"r2",
		)
		assert.strictEqual(links.of("task", "a").length, 1)
		links.unlink(
			{ sourceType: "task", source: "b", kind: "refs", targetType: "task", target: "a" },
			ada(),
			"r3",
		)
		assert.isFalse(links.of("task", "a")[0]?.on)
		links.link(
			{ sourceType: "task", source: "a", kind: "refs", targetType: "project", target: "p" },
			ada(),
			"r4",
		)
		assert.deepStrictEqual(
			links.of("project", "p").map((link) => [link.other.id, link.other.number]),
			[["a", 1]],
		)
	})

	it("tells apart a task and a project that share an id", () => {
		const { links, tasks, projects } = board()
		tasks.file({ id: "same", title: "A task" }, ada(), "f1")
		projects.create({ id: "same", title: "A project" }, ada(), "f2")
		tasks.file({ id: "third", title: "Third" }, ada(), "f3")
		links.link(refs("task"), ada(), "l1")
		links.link(refs("project"), ada(), "l2")
		assert.deepStrictEqual(
			links.of("task", "third").map((link) => [link.other.type, link.other.title, link.on]),
			[
				["task", "A task", true],
				["project", "A project", true],
			],
		)
		links.unlink(refs("project"), ada(), "u1")
		assert.deepStrictEqual(
			links.of("task", "third").map((link) => link.on),
			[true, false],
		)
	})

	it("refuses a link to itself, a kind its ends can't have, a missing or archived end", () => {
		const { links, tasks } = tasksLinked()
		refused("BadInput", () => links.link(blocks("a", "a"), ada(), "x1"))
		refused("BadInput", () =>
			links.link(
				{ sourceType: "task", source: "a", kind: "blocks", targetType: "project", target: "p" },
				ada(),
				"x2",
			),
		)
		refused("NotFound", () => links.link(blocks("a", "nope"), ada(), "x3"))
		tasks.edit("c", "archived", false, true, ada(), "x4")
		refused("Archived", () => links.link(blocks("a", "c"), ada(), "x5"))
	})

	it("shows its lines in both ends' activity, and is erased with a purged end", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.tasks.file({ id: "a", title: "A" }, ada(), "fa")
		made.tasks.file({ id: "b", title: "B" }, ada(), "fb")
		made.links.link(blocks("a", "b"), ada(), "l1")
		made.links.unlink(blocks("a", "b"), ada(), "u1")
		const linkLines = (id: string) =>
			made.activity("task", id).flatMap((line) => (line.type === "link" ? [line.field] : []))
		assert.deepStrictEqual(linkLines("a"), ["created", "archived"])
		assert.deepStrictEqual(linkLines("b"), ["created", "archived"])
		made.tasks.edit("a", "archived", false, true, ada(), "x1")
		made.tasks.purge("a", ada(), "x2")
		assert.deepStrictEqual(made.links.of("task", "b"), [])
		assert.deepStrictEqual(sql.all("SELECT id FROM links"), [])
	})
})

describe("stars", () => {
	it("leave out a star or link whose record isn't there, as a restored backup can carry", () => {
		const sql = memory()
		const { tasks, stars, links, people } = makeBoard(sql)
		people.join(ADA, "Ada", person(ADA, 1))
		tasks.file({ id: "t", title: "Here" }, ada(), "f1")
		stars.star("task", "t", ada())
		sql.run(
			"INSERT INTO stars (person, record_type, record, at) VALUES (?, 'task', 'gone', 5)",
			ADA,
		)
		sql.run(
			`INSERT INTO links (id, source_type, source, kind, target_type, target, created_at, updated_at)
			VALUES ('task:t>refs>task:gone', 'task', 't', 'refs', 'task', 'gone', 5, 5)`,
		)
		assert.deepStrictEqual(
			stars.of(ADA).map((star) => star.id),
			["t"],
		)
		assert.deepStrictEqual(links.of("task", "t"), [])
	})

	it("may join: the first to sign in, an invitation until it runs out, never a stranger", () => {
		assert.strictEqual(makeBoard(memory()).people.mayJoin(BEN, 1), true)
		const { people } = board()
		assert.strictEqual(people.mayJoin(ADA, 1), true)
		assert.strictEqual(people.mayJoin(BEN, 1), false)
		people.invite(BEN, person("ada@example.com", 10))
		assert.strictEqual(people.mayJoin(BEN, 10 + 7 * 86_400_000 - 1), true)
		assert.strictEqual(people.mayJoin(BEN, 10 + 7 * 86_400_000), false)
	})

	it("are each person's own, listed in the order starred, and go with a purged record", () => {
		const { tasks, projects, stars, people } = board()
		people.invite(BEN, person("ada@example.com", 1))
		people.join(BEN, "Ben", person(BEN, 1))
		tasks.file({ id: "t", title: "Fix login" }, ada(), "f1")
		projects.create({ id: "p", title: "Launch" }, ada(), "f2")
		stars.star("project", "p", ada())
		stars.star("task", "t", ada())
		stars.star("task", "t", ada())
		assert.deepStrictEqual(
			stars.of(ADA).map((star) => [star.type, star.title, star.number]),
			[
				["project", "Launch", null],
				["task", "Fix login", 1],
			],
		)
		// Ben never sees Ada's
		assert.deepStrictEqual(stars.of(BEN), [])
		stars.star("task", "t", person(BEN, 2))
		stars.unstar("task", "t", ada())
		assert.deepStrictEqual(
			stars.of(ADA).map((star) => star.id),
			["p"],
		)
		assert.deepStrictEqual(
			stars.of(BEN).map((star) => star.id),
			["t"],
		)
		refused("NotFound", () => stars.star("task", "nope", ada()))
		refused("PeopleOnly", () => stars.star("task", "t", claude))
		tasks.edit("t", "archived", false, true, ada(), "a1")
		tasks.purge("t", ada(), "a2")
		assert.deepStrictEqual(stars.of(BEN), [])
	})
})

describe("purging a task", () => {
	it("erases its words from the row, search, history and its thread", () => {
		const { tasks, messages, history, backup } = board()
		tasks.file({ id: "t", title: "Rotate the secret hunter2" }, ada(), "k1")
		tasks.edit("t", "description", "", "the key is hunter2", ada(), "k2")
		messages.post(
			{ id: "m", homeType: "task", home: "t", body: "pasted hunter2 here" },
			ada(),
			"k3",
		)
		refused("NotArchived", () => tasks.purge("t", ada(), "k4"))
		tasks.edit("t", "archived", false, true, ada(), "k5")
		refused("PeopleOnly", () => tasks.purge("t", claude, "k6"))
		tasks.purge("t", ada(), "k7")
		assert.strictEqual(tasks.get("t"), undefined)
		assert.strictEqual(messages.get("m"), undefined)
		assert.deepStrictEqual(
			tasks.list({ text: "hunter2", archived: true }, { take: 10 }).entries,
			[],
		)
		assert.isFalse(JSON.stringify(backup()).includes("hunter2"))
		// its lines stay, saying who changed what and when
		assert.isTrue(history("task", "t").some((line) => line.field === "purged"))
		// a retry with the same key does nothing more
		tasks.purge("t", ada(), "k7")
		// its number is never given out again
		assert.strictEqual(tasks.file({ id: "next", title: "Next" }, ada(), "k8").number, 2)
	})

	it("is refused while subtasks or duplicates point at it", () => {
		const { tasks } = board()
		tasks.file({ id: "top", title: "Top" }, ada(), "k1")
		tasks.file({ id: "sub", title: "Sub", parent: "top" }, ada(), "k2")
		tasks.file({ id: "dup", title: "Dup" }, ada(), "k3")
		tasks.file({ id: "orig", title: "Orig" }, ada(), "k4")
		tasks.edit("dup", "original", null, "orig", ada(), "k5")
		tasks.edit("top", "archived", false, true, ada(), "k6")
		tasks.edit("orig", "archived", false, true, ada(), "k7")
		refused("HasChildren", () => tasks.purge("top", ada(), "k8"))
		refused("HasChildren", () => tasks.purge("orig", ada(), "k9"))
	})
})

describe("filters", () => {
	it("narrows a list by priority, with status, assignee and project too", () => {
		const { tasks, projects } = board()
		projects.create({ id: "p", title: "P" }, ada(), "k0")
		tasks.file(
			{ id: "a", title: "A", priority: "urgent", project: "p", assignee: ADA },
			ada(),
			"k1",
		)
		tasks.file({ id: "b", title: "B", priority: "urgent", status: "done" }, ada(), "k2")
		tasks.file({ id: "c", title: "C", priority: "low", project: "p" }, ada(), "k3")
		const ids = (filter: Parameters<typeof tasks.list>[0]) =>
			tasks
				.list(filter, { take: 10 })
				.entries.map((t) => t.id)
				.toSorted()
		assert.deepStrictEqual(ids({ priorities: ["urgent"] }), ["a", "b"])
		assert.deepStrictEqual(ids({ priorities: ["urgent", "low"], project: "p" }), ["a", "c"])
		assert.deepStrictEqual(ids({ priorities: ["urgent"], statuses: ["backlog"], assignee: ADA }), [
			"a",
		])
		assert.strictEqual(tasks.counts({ priorities: ["low"] }).backlog, 1)
	})
})

describe("messages", () => {
	const BOB = "bob@example.com"
	const bob = (at = 1000): Actor => person(BOB, at)
	const withTask = () => {
		const made = board()
		made.people.invite(BOB, person("ada@example.com", 1))
		made.people.join(BOB, "Bob", person(BOB, 1))
		made.tasks.file({ id: "t", title: "Task" }, ada(), "k0")
		return made
	}

	it("a thread on a task: posts and one level of replies, oldest first", () => {
		const { messages } = withTask()
		messages.post(
			{ id: "m1", homeType: "task", home: "t", body: "Is this still needed?" },
			ada(),
			"k1",
		)
		messages.post(
			{ id: "m2", homeType: "task", home: "t", parent: "m1", body: "Yes" },
			bob(1100),
			"k2",
		)
		refused("BadInput", () =>
			messages.post(
				{ id: "m3", homeType: "task", home: "t", parent: "m2", body: "No" },
				ada(),
				"k3",
			),
		)
		refused("BadInput", () =>
			messages.post({ id: "m4", homeType: "task", home: "t", body: "  " }, ada(), "k4"),
		)
		refused("NotFound", () =>
			messages.post({ id: "m5", homeType: "task", home: "nope", body: "Hi" }, ada(), "k5"),
		)
		const thread = messages.thread("task", "t")
		assert.deepStrictEqual(
			thread.map((m) => [m.id, m.parent, m.author, m.body]),
			[
				["m1", null, ADA, "Is this still needed?"],
				["m2", "m1", BOB, "Yes"],
			],
		)
	})

	it("only who wrote a message edits or retracts it, and an agent only its own", () => {
		const { messages, history, undo } = withTask()
		messages.post({ id: "m1", homeType: "task", home: "t", body: "First" }, ada(), "k1")
		messages.post({ id: "m2", homeType: "task", home: "t", body: "From Claude" }, claude, "k2")
		refused("NotYours", () => messages.edit("m1", "body", "First", "Mine now", bob(), "k3"))
		refused("NotYours", () => messages.edit("m1", "body", "First", "Agent's", claude, "k4"))
		assert.strictEqual(messages.get("m2")?.author, ADA)
		messages.edit("m2", "body", "From Claude", "Edited by Claude", claude, "k5")
		messages.edit("m1", "body", "First", "First, edited", ada(), "k6")
		messages.edit("m1", "archived", false, true, ada(), "k7")
		assert.strictEqual(messages.thread("task", "t")[0]?.archived, true)
		undo(history("message", "m1").at(-1)?.seq ?? 0, ada(), "k8")
		assert.deepStrictEqual(
			[messages.get("m1")?.archived, messages.get("m1")?.body],
			[false, "First, edited"],
		)
	})

	it("a person retracts what their agent wrote for them, but its words stay the agent's", () => {
		const { messages } = withTask()
		messages.post({ id: "m1", homeType: "task", home: "t", body: "From Claude" }, claude, "k1")
		refused("NotYours", () => messages.edit("m1", "body", "From Claude", "Ada's", ada(), "k2"))
		refused("NotYours", () => messages.edit("m1", "archived", false, true, bob(), "k3"))
		messages.edit("m1", "archived", false, true, ada(), "k4")
		assert.isTrue(messages.get("m1")?.archived)
	})

	it("undo of a message's change asks the same as the change: whose it is", () => {
		const { messages, history, undo } = withTask()
		messages.post({ id: "m1", homeType: "task", home: "t", body: "Bob's" }, bob(), "k1")
		messages.edit("m1", "body", "Bob's", "Bob's, edited", bob(), "k2")
		const edit = history("message", "m1").at(-1)?.seq ?? 0
		refused("NotYours", () => undo(edit, ada(), "k3"))
		refused("NotYours", () => undo(edit, claude, "k4"))
		undo(edit, bob(), "k5")
		assert.strictEqual(messages.get("m1")?.body, "Bob's")
	})

	it("a thread on an archived task is frozen with it", () => {
		const { messages, tasks } = withTask()
		messages.post({ id: "m1", homeType: "task", home: "t", body: "Before" }, ada(), "k1")
		tasks.edit("t", "archived", false, true, ada(), "k2")
		refused("Archived", () => messages.edit("m1", "body", "Before", "After", ada(), "k3"))
	})

	it("purging a project erases its thread: no rows, and no words left in history", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.projects.create({ id: "p", title: "Secret plan" }, ada(), "k0")
		made.messages.post(
			{ id: "m1", homeType: "project", home: "p", body: "the secret words" },
			ada(),
			"k1",
		)
		made.messages.edit("m1", "body", "the secret words", "more secret words", ada(), "k2")
		made.projects.edit("p", "archived", false, true, ada(), "k3")
		made.projects.purge("p", ada(), "k4")
		assert.strictEqual(made.messages.get("m1"), undefined)
		assert.deepStrictEqual(made.messages.thread("project", "p"), [])
		const kept = JSON.stringify(made.backup().tables["changes"] ?? [])
		assert.isFalse(kept.includes("secret"))
	})

	it("nothing is posted into an archived task, and messages go with a backup", () => {
		const made = withTask()
		made.messages.post({ id: "m1", homeType: "task", home: "t", body: "Kept" }, ada(), "k1")
		made.tasks.edit("t", "archived", false, true, ada(), "k2")
		refused("NotFound", () =>
			made.messages.post({ id: "m2", homeType: "task", home: "t", body: "Late" }, ada(), "k3"),
		)
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.deepStrictEqual(copy.messages.thread("task", "t"), made.messages.thread("task", "t"))
	})
})

const healthOf = (made: ReturnType<typeof board>) =>
	made.projects.list({ archived: true }, { take: 10 }).entries.find((p) => p.id === "p")?.health

describe("updates", () => {
	const BOB = "bob@example.com"
	const bob = (at = 1000): Actor => person(BOB, at)
	const withProject = () => {
		const made = board()
		made.people.invite(BOB, person("ada@example.com", 1))
		made.people.join(BOB, "Bob", person(BOB, 1))
		made.projects.create({ id: "p", title: "Launch" }, ada(), "k0")
		return made
	}

	it("a project's health is its latest live update's, worked out, never stored", () => {
		const made = withProject()
		assert.isNull(healthOf(made))
		made.updates.post(
			{ id: "u1", project: "p", health: "on_track", description: "Fine" },
			ada(1),
			"k1",
		)
		made.updates.post(
			{ id: "u2", project: "p", health: "at_risk", description: "Slipping" },
			claude,
			"k2",
		)
		assert.strictEqual(healthOf(made), "at_risk")
		assert.deepStrictEqual(
			made.updates.of("p").map((update) => [update.id, update.author, update.by]),
			[
				["u2", ADA, "agent_claude"],
				["u1", ADA, ADA],
			],
		)
		// undoing a post archives it, and the health goes back
		made.undo(made.history("update", "u2")[0]?.seq ?? 0, claude, "k3")
		assert.strictEqual(healthOf(made), "on_track")
		assert.deepStrictEqual(
			made.updates.of("p").map((update) => update.id),
			["u1"],
		)
	})

	it("never changes: only archived moves, and only for who wrote it", () => {
		const made = withProject()
		made.updates.post(
			{ id: "u1", project: "p", health: "on_track", description: "Fine" },
			ada(),
			"k1",
		)
		// no field of an update can change: a correction is a new update
		assert.deepStrictEqual(Object.keys(updateType(memory()).fields), [])
		refused("NotYours", () => made.updates.edit("u1", "archived", false, true, bob(), "k3"))
		made.updates.edit("u1", "archived", false, true, ada(), "k4")
		made.updates.edit("u1", "archived", true, false, ada(), "k5")
		refused("BadInput", () =>
			made.updates.post(
				{ id: "u3", project: "p", health: "on_track", description: "" },
				ada(),
				"k7",
			),
		)
		refused("NotFound", () =>
			made.updates.post(
				{ id: "u4", project: "nope", health: "on_track", description: "x" },
				ada(),
				"k8",
			),
		)
	})

	it("its writer or the person it was for archives it; no other person or agent", () => {
		const made = withProject()
		const other: Actor = { ...claude, by: "agent_other" }
		made.updates.post(
			{ id: "u1", project: "p", health: "on_track", description: "A" },
			claude,
			"k1",
		)
		made.updates.post(
			{ id: "u2", project: "p", health: "on_track", description: "B" },
			claude,
			"k2",
		)
		made.updates.post({ id: "u3", project: "p", health: "on_track", description: "C" }, ada(), "k3")
		// the agent its own; Ada her agent's
		made.updates.edit("u1", "archived", false, true, claude, "k4")
		made.updates.edit("u2", "archived", false, true, ada(), "k5")
		refused("NotYours", () => made.updates.edit("u2", "archived", true, false, bob(), "k6"))
		refused("NotYours", () => made.updates.edit("u2", "archived", true, false, other, "k7"))
		// an agent never touches its person's own
		refused("NotYours", () => made.updates.edit("u3", "archived", false, true, claude, "k8"))
	})

	it("archiving the project freezes its updates and archives nothing else", () => {
		const made = withProject()
		made.updates.post(
			{ id: "u1", project: "p", health: "off_track", description: "Stuck" },
			ada(),
			"k1",
		)
		made.projects.edit("p", "archived", false, true, ada(), "k2")
		// still there, as they were: no flag copied down
		assert.strictEqual(made.updates.get("u1")?.archived, false)
		assert.strictEqual(healthOf(made), "off_track")
		refused("Archived", () => made.updates.edit("u1", "archived", false, true, ada(), "k3"))
		refused("NotFound", () =>
			made.updates.post(
				{ id: "u2", project: "p", health: "on_track", description: "Late" },
				ada(),
				"k4",
			),
		)
		made.projects.edit("p", "archived", true, false, ada(), "k5")
		made.updates.edit("u1", "archived", false, true, ada(), "k6")
	})

	it("purging the project erases its updates: no rows, and their words nowhere", () => {
		const made = withProject()
		made.updates.post(
			{ id: "u1", project: "p", health: "at_risk", description: "the secret words" },
			ada(),
			"k1",
		)
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.deepStrictEqual(copy.updates.of("p"), made.updates.of("p"))
		made.projects.edit("p", "archived", false, true, ada(), "k2")
		made.projects.purge("p", ada(), "k3")
		assert.strictEqual(made.updates.get("u1"), undefined)
		assert.isFalse(JSON.stringify(made.backup()).includes("secret"))
	})
})

describe("subtasks", () => {
	it("a subtask shows its top's project, which only the top can change", () => {
		const { tasks, projects } = board()
		projects.create({ id: "p", title: "Launch" }, ada(), "k0")
		projects.create({ id: "q", title: "Later" }, ada(), "k0b")
		tasks.file({ id: "top", title: "Top", project: "p" }, ada(), "k1")
		tasks.file({ id: "sub", title: "Sub", parent: "top" }, ada(), "k2")
		tasks.file({ id: "subsub", title: "Sub sub", parent: "sub" }, ada(), "k3")
		assert.deepStrictEqual([tasks.get("sub")?.project, tasks.get("subsub")?.project], ["p", "p"])
		refused("NotAllowedHere", () => tasks.edit("sub", "project", "p", "q", ada(), "k4"))
		refused("NotAllowedHere", () =>
			tasks.file({ id: "x", title: "X", parent: "top", project: "q" }, ada(), "k5"),
		)
		tasks.edit("top", "project", "p", "q", ada(), "k6")
		assert.deepStrictEqual([tasks.get("sub")?.project, tasks.get("subsub")?.project], ["q", "q"])
	})

	it("moved to the top, a subtask keeps the project it showed; undo puts it back under", () => {
		const { tasks, projects, history, undo } = board()
		projects.create({ id: "p", title: "Launch" }, ada(), "k0")
		tasks.file({ id: "top", title: "Top", project: "p" }, ada(), "k1")
		tasks.file({ id: "sub", title: "Sub", parent: "top" }, ada(), "k2")
		tasks.edit("sub", "parent", "top", null, ada(), "k3")
		assert.deepStrictEqual([tasks.get("sub")?.parent, tasks.get("sub")?.project], [null, "p"])
		tasks.edit("sub", "project", "p", null, ada(), "k4")
		undo(history("task", "sub").at(-1)?.seq ?? 0, ada(), "k5")
		undo(history("task", "sub").find((line) => line.field === "parent")?.seq ?? 0, ada(), "k6")
		assert.deepStrictEqual([tasks.get("sub")?.parent, tasks.get("sub")?.project], ["top", "p"])
	})

	it("undoing a move under another task leaves the task with the project it showed under it", () => {
		const { tasks, projects, history, undo } = board()
		projects.create({ id: "p", title: "P" }, ada(), "k0")
		projects.create({ id: "q", title: "Q" }, ada(), "k0b")
		tasks.file({ id: "a", title: "A", project: "q" }, ada(), "k1")
		tasks.file({ id: "b", title: "B", project: "p" }, ada(), "k2")
		tasks.edit("b", "parent", null, "a", ada(), "k3")
		assert.strictEqual(tasks.get("b")?.project, "q")
		undo(history("task", "b").at(-1)?.seq ?? 0, ada(), "k4")
		// back at the top, it keeps the project it showed, as any task moved to the top does
		assert.deepStrictEqual([tasks.get("b")?.parent, tasks.get("b")?.project], [null, "q"])
	})

	it("archived inside an archived task, subtasks stay with the one that hid them", () => {
		const { tasks } = board()
		tasks.file({ id: "a", title: "A" }, ada(), "k1")
		tasks.file({ id: "b", title: "B", parent: "a" }, ada(), "k2")
		tasks.file({ id: "c", title: "C", parent: "b" }, ada(), "k3")
		tasks.edit("b", "archived", false, true, ada(), "k4")
		tasks.edit("a", "archived", false, true, ada(), "k5")
		tasks.edit("a", "archived", true, false, ada(), "k6")
		assert.deepStrictEqual([tasks.get("b")?.archived, tasks.get("c")?.archived], [true, true])
		tasks.edit("b", "archived", true, false, ada(), "k7")
		assert.deepStrictEqual([tasks.get("b")?.archived, tasks.get("c")?.archived], [false, false])
	})

	it("never inside itself, and five levels at most", () => {
		const { tasks } = board()
		tasks.file({ id: "t1", title: "1" }, ada(), "k1")
		for (const n of [2, 3, 4, 5]) {
			tasks.file({ id: `t${n}`, title: `${n}`, parent: `t${n - 1}` }, ada(), `k${n}`)
		}
		refused("BadInput", () => tasks.file({ id: "t6", title: "6", parent: "t5" }, ada(), "k6"))
		refused("BadInput", () => tasks.edit("t1", "parent", null, "t3", ada(), "k7"))
		refused("BadInput", () => tasks.edit("t1", "parent", null, "t1", ada(), "k8"))
		tasks.file({ id: "other", title: "Other" }, ada(), "k9")
		tasks.file({ id: "inner", title: "Inner", parent: "other" }, ada(), "k9b")
		// t2 brings four levels with it: under inner they would be six
		refused("BadInput", () => tasks.edit("t2", "parent", "t1", "inner", ada(), "k10"))
		tasks.edit("t2", "parent", "t1", "other", ada(), "k11")
		tasks.edit("t4", "parent", "t3", "other", ada(), "k12")
		assert.strictEqual(tasks.get("t5")?.parent, "t4")
	})

	it("archiving a parent hides its subtasks, and restoring it brings back only those", () => {
		const { tasks } = board()
		tasks.file({ id: "top", title: "Top" }, ada(), "k1")
		tasks.file({ id: "a", title: "A", parent: "top" }, ada(), "k2")
		tasks.file({ id: "b", title: "B", parent: "top" }, ada(), "k3")
		tasks.edit("b", "archived", false, true, ada(), "k4")
		tasks.edit("top", "archived", false, true, ada(), "k5")
		assert.strictEqual(tasks.get("a")?.archived, true)
		refused("Archived", () => tasks.edit("a", "archived", true, false, ada(), "k6"))
		refused("NotFound", () => tasks.file({ id: "c", title: "C", parent: "top" }, ada(), "k7"))
		tasks.edit("top", "archived", true, false, ada(), "k8")
		assert.deepStrictEqual([tasks.get("a")?.archived, tasks.get("b")?.archived], [false, true])
		assert.deepStrictEqual(
			tasks.subtasksOf("top").map((t) => t.id),
			["a"],
		)
	})
})

describe("duplicates", () => {
	it("a task gets the duplicate status only by naming its original", () => {
		const { tasks } = board()
		tasks.file({ id: "a", title: "Original" }, ada(), "k1")
		refused("BadInput", () => tasks.edit("a", "status", "backlog", "duplicate", ada(), "k2"))
		refused("BadInput", () =>
			tasks.file({ id: "b", title: "Copy", status: "duplicate" }, ada(), "k3"),
		)
		assert.strictEqual(tasks.get("a")?.status, "backlog")
	})

	it("marking a duplicate keeps its status for when it is unmarked, and undo does the same", () => {
		const { tasks, history, undo } = board()
		tasks.file({ id: "a", title: "Original" }, ada(), "k1")
		tasks.file({ id: "b", title: "Copy", status: "todo" }, ada(), "k2")
		tasks.edit("b", "original", null, "a", ada(), "k3")
		assert.deepStrictEqual([tasks.get("b")?.status, tasks.get("b")?.original], ["duplicate", "a"])
		refused("IsDuplicate", () => tasks.edit("b", "status", "duplicate", "done", ada(), "k4"))
		// one change, one line, one undo
		const marked = history("task", "b").at(-1)
		assert.deepStrictEqual([marked?.field, marked?.now], ["original", "a"])
		undo(marked?.seq ?? 0, ada(), "k5")
		assert.deepStrictEqual([tasks.get("b")?.status, tasks.get("b")?.original], ["todo", null])
		tasks.edit("b", "original", null, "a", ada(), "k6")
		tasks.edit("b", "original", "a", null, ada(), "k7")
		assert.strictEqual(tasks.get("b")?.status, "todo")
	})

	it("a task kept as duplicate with no original, from before, still changes status", () => {
		const sql = memory()
		const { tasks, people, history, undo, undoLast } = makeBoard(sql)
		people.join(ADA, "Ada", person(ADA, 1))
		tasks.file({ id: "a", title: "A" }, ada(), "k1")
		sql.run("UPDATE tasks SET status = 'duplicate' WHERE id = 'a'")
		const moved = tasks.edit("a", "status", "duplicate", "todo", ada(), "k2")
		assert.deepStrictEqual([moved.status, moved.original], ["todo", null])
		// undoing that would make it a duplicate of nothing again: refused, with the same words
		const line = history("task", "a").at(-1)
		assert.throws(() => undo(line?.seq ?? 0, ada(), "k3"), DUPLICATE_NEEDS_ORIGINAL)
		assert.strictEqual(tasks.get("a")?.status, "todo")
		// and Ctrl+Z, in a sentence of its own
		assert.throws(
			() => undoLast(ada(), 0, "k4"),
			"Can't undo your status change on KIR-1: a duplicate needs the task it duplicates, and this has none: mark it a duplicate of a task instead.",
		)
	})

	it("an import can't bring a duplicate with no original", () => {
		const { tasks } = board()
		assert.throws(
			() =>
				tasks.import(
					{ id: "a", number: 7, title: "Old", status: "duplicate", filedAt: 1 },
					ada(),
					"k1",
				),
			DUPLICATE_NEEDS_ORIGINAL,
		)
		assert.isUndefined(tasks.get("a"))
	})

	it("refuses a duplicate of itself, of a duplicate, or of what has duplicates", () => {
		const { tasks } = board()
		tasks.file({ id: "a", title: "A" }, ada(), "k1")
		tasks.file({ id: "b", title: "B" }, ada(), "k2")
		tasks.file({ id: "c", title: "C" }, ada(), "k3")
		refused("BadInput", () => tasks.edit("a", "original", null, "a", ada(), "k4"))
		refused("NotFound", () => tasks.edit("a", "original", null, "nope", ada(), "k5"))
		tasks.edit("b", "original", null, "a", ada(), "k6")
		refused("BadInput", () => tasks.edit("c", "original", null, "b", ada(), "k7"))
		refused("IsOriginal", () => tasks.edit("a", "original", null, "c", ada(), "k8"))
		// the original can't go while a duplicate points at it
		tasks.edit("a", "archived", false, true, ada(), "k9")
		refused("Archived", () => tasks.edit("b", "original", "a", null, ada(), "k10"))
	})
})

describe("lists", () => {
	it("reads oldest first, a page at a time", () => {
		const { tasks } = board()
		for (const id of ["a", "b", "c"]) {
			tasks.file({ id, title: id }, ada(), `k${id}`)
		}
		const first = tasks.list({}, { order: "oldest", take: 2 })
		assert.deepStrictEqual(
			first.entries.map((task) => task.number),
			[1, 2],
		)
		const rest = tasks.list({}, { order: "oldest", take: 2, after: first.cursor ?? "" })
		assert.deepStrictEqual(
			rest.entries.map((task) => task.number),
			[3],
		)
	})
})

describe("undo your last change", () => {
	it("walks back through the person's own changes since the page opened", () => {
		const { tasks, undoLast, undo, history } = board()
		tasks.file({ id: "old", title: "Before the page opened" }, ada(1), "k0")
		tasks.file({ id: "a", title: "First" }, ada(10), "k1")
		tasks.edit("a", "status", "backlog", "todo", ada(20), "k2")
		tasks.edit("a", "priority", "none", "high", claude, "k3")
		tasks.edit("a", "title", "First", "Renamed", ada(40), "k4")
		const opened = 5
		undoLast(ada(50), opened, "u1")
		assert.strictEqual(tasks.get("a")?.title, "First")
		// the same key again runs once
		undoLast(ada(51), opened, "u1")
		assert.strictEqual(tasks.get("a")?.status, "todo")
		// the agent's change is not the person's own
		undoLast(ada(60), opened, "u2")
		assert.deepStrictEqual([tasks.get("a")?.status, tasks.get("a")?.priority], ["backlog", "high"])
		undoLast(ada(70), opened, "u3")
		assert.strictEqual(tasks.get("a")?.archived, true)
		// nothing from before the page opened
		refused("NotFound", () => undoLast(ada(80), opened, "u4"))
		assert.strictEqual(tasks.get("old")?.archived, false)
		refused("PeopleOnly", () => undoLast(claude, opened, "u5"))
		// the undos are changes too, and undoing one is redo
		const lastUndo = history("task", "a").at(-1)
		undo(lastUndo?.seq ?? 0, ada(90), "r1")
		assert.strictEqual(tasks.get("a")?.archived, false)
	})

	it("names the change it can't put back, so the person can look at it", () => {
		const { tasks, undoLast } = board()
		tasks.file({ id: "a", title: "First" }, ada(10), "k1")
		tasks.edit("a", "status", "backlog", "todo", ada(20), "k2")
		tasks.edit("a", "status", "todo", "done", claude, "k3")
		try {
			undoLast(ada(30), 0, "u1")
			assert.fail("expected a refusal")
		} catch (error) {
			assert.isTrue(isRefused(error))
			assert.deepStrictEqual(isRefused(error) ? [error.tag, error.message] : [], [
				"Changed",
				"Can't undo your status change on KIR-1: it changed since.",
			])
		}
	})

	it("never reaches imported or restored changes", () => {
		const { tasks, undoLast } = board()
		tasks.import(
			{ id: "a", title: "Imported", number: 7, filedAt: 10 },
			{ ...ada(10), door: "import" },
			"i1",
		)
		refused("NotFound", () => undoLast(ada(20), 0, "u1"))
	})
})

describe("backup", () => {
	it("a backup restored into an empty workspace is the same workspace", () => {
		const first = memory()
		const made = makeBoard(first)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.projects.create({ id: "p1", title: "Launch" }, ada(), "k1")
		made.tasks.file({ id: "a", title: "Fix the login page", project: "p1" }, ada(), "k2")
		made.tasks.edit("a", "status", "backlog", "todo", claude, "k3")
		made.agents.connect(CLAUDE_ID, "Claude", ada())
		made.code.start(
			{ id: "s1", title: "Fix it", prompt: "Fix the login page", harness: "pi", model: "m" },
			ada(),
			"k5",
		)
		const taken = backup(first)

		const second = memory()
		const copy = makeBoard(second)
		restore(second, taken)
		assert.deepStrictEqual(backup(second), taken)
		assert.deepStrictEqual(copy.tasks.get("a"), made.tasks.get("a"))
		assert.deepStrictEqual(copy.history("task", "a"), made.history("task", "a"))
		assert.deepStrictEqual(copy.agents.get(CLAUDE_ID), made.agents.get(CLAUDE_ID))
		assert.deepStrictEqual(copy.code.get("s1"), made.code.get("s1"))
		assert.deepStrictEqual(
			copy.tasks.list({ text: "login" }, { take: 5 }).entries.map((task) => task.id),
			["a"],
		)
		assert.strictEqual(copy.tasks.file({ id: "b", title: "Next" }, ada(), "k4").number, 2)
		refused("IdTaken", () => restore(second, taken))
	})

	it("restores a backup taken before a column was added", () => {
		const made = board()
		made.tasks.file({ id: "a", title: "Old" }, ada(), "k1")
		made.tasks.file({ id: "b", title: "Old duplicate" }, ada(), "k2")
		const taken = made.backup()
		// from before messages, links, updates and stars, too: no such keys at all
		const { messages: _m, links: _l, stars: _s, updates: _u, ...tables } = taken.tables
		const older = {
			...taken,
			tables: {
				...tables,
				tasks: (taken.tables["tasks"] ?? []).map(
					({
						original: _o,
						status_before: _s,
						parent: _p,
						archived_with: _a,
						delegate: _d,
						...row
					}) => (row["id"] === "b" ? { ...row, status: "duplicate" } : row),
				),
			},
		}
		const copy = makeBoard(memory())
		copy.restore(older)
		assert.deepStrictEqual(copy.tasks.get("a"), made.tasks.get("a"))
		// a duplicate with no original, as older boards could hold: restored row by row, as it is
		assert.deepStrictEqual(
			[copy.tasks.get("b")?.status, copy.tasks.get("b")?.original],
			["duplicate", null],
		)
	})
})

/** Claude, acting for Ada at a moment. */
const agent = (at: number): Actor => ({ by: CLAUDE_ID, kind: "agent", for: ADA, door: "mcp", at })
describe("an agent's session", () => {
	const DAY = 86_400_000
	const D1 = Date.parse("2026-12-10T00:00:00Z")

	it("stories 3 and 4: five tasks changed, one edited since: four go back, one conflicts; then that undo is undone", () => {
		const made = board()
		const { tasks, undoGroups } = made
		const names = ["a", "b", "c", "d", "e"]
		for (const id of names) {
			tasks.file({ id, title: `Task ${id}` }, ada(1), `f${id}`)
		}
		// this morning Ada retitles all five; then someone else changes one of them again
		for (const id of names) {
			tasks.edit(id, "title", `Task ${id}`, `Morning ${id}`, ada(100), `m${id}`)
		}
		made.people.invite(BEN, ada(101))
		made.people.join(BEN, "Ben", person(BEN, 102))
		tasks.edit("c", "title", "Morning c", "Ben's c", person(BEN, 150), "bc")
		const morning = { by: ADA, from: 50, until: 200 }
		refused("PeopleOnly", () => undoGroups.plan(morning, agent(300)))
		const plan = undoGroups.plan(morning, ada(300))
		assert.deepStrictEqual([plan.undone, plan.left], [4, 1])
		assert.strictEqual(
			plan.lines.find((line) => line.outcome === "conflict")?.why?.includes("changed"),
			true,
		)
		assert.strictEqual(tasks.get("a")?.title, "Morning a")
		// the list the preview shows: the plan's lines, oldest first, each on its task
		refused("PeopleOnly", () => undoGroups.changes(morning, agent(300)))
		const listed = undoGroups.changes(morning, ada(300))
		assert.deepStrictEqual(
			listed.map((line) => line.seq),
			plan.lines.map((line) => line.seq).toReversed(),
		)
		assert.deepStrictEqual(
			listed.map((line) => [line.home?.title, line.standing]),
			names.map((id) => [id === "c" ? "Ben's c" : `Morning ${id}`, true]),
		)
		const ran = undoGroups.run(morning, ada(301), "undo-1")
		assert.deepStrictEqual(ran.lines, plan.lines)
		assert.deepStrictEqual(
			names.map((id) => tasks.get(id)?.title),
			["Task a", "Task b", "Ben's c", "Task d", "Task e"],
		)
		// run again (a retry): nothing more to put back but the one in conflict
		assert.deepStrictEqual(undoGroups.run(morning, ada(302), "undo-1").undone, 0)
		// story 4: the undo itself is undone, by its key
		const back = undoGroups.run({ undo: "undo-1" }, ada(400), "undo-2")
		assert.deepStrictEqual([back.undone, back.left], [4, 0])
		assert.deepStrictEqual(
			names.map((id) => tasks.get(id)?.title),
			["Morning a", "Morning b", "Ben's c", "Morning d", "Morning e"],
		)
	})

	it("a task goes back to an earlier version: each differing field set back, each undoable", () => {
		const made = board()
		const { tasks, goBack } = made
		tasks.file({ id: "a", title: "One", priority: "low" }, ada(1), "k1")
		tasks.edit("a", "title", "One", "Two", ada(2), "k2")
		const version = made.history("task", "a").at(-1)?.seq ?? 0
		tasks.edit("a", "title", "Two", "Three", ada(3), "k3")
		tasks.edit("a", "priority", "low", "high", ada(4), "k4")
		tasks.edit("a", "status", "backlog", "todo", ada(5), "k5")
		tasks.edit("a", "status", "todo", "backlog", ada(6), "k6")
		refused("PeopleOnly", () => goBack.plan("task", "a", version, agent(7)))
		refused("NotFound", () => goBack.plan("task", "a", 999_999, ada(7)))
		const pulse = made.pulse()
		const plan = goBack.plan("task", "a", version, ada(7))
		// status ended where it was then, so it isn't listed
		assert.deepStrictEqual(
			plan.map((line) => [line.field, line.outcome]),
			[
				["title", "reverted"],
				["priority", "reverted"],
			],
		)
		assert.strictEqual(made.pulse(), pulse)
		assert.strictEqual(tasks.get("a")?.title, "Three")
		assert.deepStrictEqual(goBack.run("task", "a", version, ada(8), "g"), plan)
		assert.deepStrictEqual([tasks.get("a")?.title, tasks.get("a")?.priority], ["Two", "low"])
		// going back is itself in history: undo its title line and the title is Three again
		const line = made.history("task", "a").find((each) => each.field === "title" && each.at === 8)
		made.undo(line?.seq ?? 0, ada(9), "u")
		assert.strictEqual(tasks.get("a")?.title, "Three")
	})

	it("tasks are filtered by whose subtask they are, and by holding words from outside", () => {
		const { tasks } = board()
		const ids = (filter: Parameters<typeof tasks.list>[0]) =>
			tasks
				.list(filter, { take: 10 })
				.entries.map((task) => task.id)
				.toSorted()
		tasks.file({ id: "top", title: "Top" }, ada(1), "k1")
		tasks.file({ id: "sub", title: "Sub", parent: "top" }, ada(2), "k2")
		tasks.file({ id: "out", title: "From outside" }, { ...agent(3), outside: true }, "k3")
		assert.deepStrictEqual(ids({ parent: "top" }), ["sub"])
		assert.deepStrictEqual(ids({ parent: null }), ["out", "top"])
		assert.deepStrictEqual(ids({ outside: true }), ["out"])
		assert.deepStrictEqual(ids({ outside: false }), ["sub", "top"])
		// a person retitles it, but what it was made with still came from outside
		tasks.edit("out", "title", "From outside", "Checked", ada(4), "k4")
		assert.deepStrictEqual(ids({ outside: true }), ["out"])
	})

	it("its undo is planned line by line without doing it, and the run then ends as planned", () => {
		const made = board()
		const { tasks, sessions } = made
		const day = "2026-12-10"
		tasks.file({ id: "a", title: "First" }, agent(D1 + 10), "k1")
		tasks.edit("a", "title", "First", "Second", agent(D1 + 20), "k2")
		tasks.file({ id: "b", title: "Other" }, agent(D1 + 30), "k3")
		// a person changes the title after the agent did: that line can't go back cleanly
		tasks.edit("a", "title", "Second", "Third", person(ADA, D1 + 40), "k4")
		const pulse = made.pulse()
		assert.throws(() => sessions.plan(CLAUDE_ID, day, agent(D1 + 50)), /person|people/iu)
		const plan = sessions.plan(CLAUDE_ID, day, person(ADA, D1 + 50))
		assert.deepStrictEqual(
			plan.lines.map((line) => line.outcome),
			["reverted", "conflict", "reverted"],
		)
		assert.deepStrictEqual([plan.undone, plan.left], [2, 1])
		assert.match(plan.lines[1]?.why ?? "", /changed/iu)
		// nothing happened: the same pulse, both tasks still there
		assert.strictEqual(made.pulse(), pulse)
		assert.deepStrictEqual([tasks.get("a")?.archived, tasks.get("b")?.archived], [false, false])
		const ran = sessions.undo(CLAUDE_ID, day, person(ADA, D1 + 60), "u")
		assert.deepStrictEqual(ran.lines, plan.lines)
		assert.deepStrictEqual([tasks.get("a")?.archived, tasks.get("b")?.archived], [true, true])
	})

	it("is marked reviewed by a person, until the agent changes something more that day", () => {
		const { tasks, sessions } = board()
		const day = "2026-12-10"
		const reviewed = () => sessions.list(10).map((session) => session.reviewed)
		assert.throws(() => sessions.review(CLAUDE_ID, day, true, person(ADA, D1 + 1)), /isn.t here/iu)
		tasks.file({ id: "a", title: "First" }, agent(D1 + 10), "k1")
		assert.deepStrictEqual(reviewed(), [false])
		assert.throws(() => sessions.review(CLAUDE_ID, day, true, agent(D1 + 11)), /person|people/iu)
		sessions.review(CLAUDE_ID, day, true, person(ADA, D1 + 12))
		assert.deepStrictEqual(reviewed(), [true])
		tasks.edit("a", "title", "First", "First!", agent(D1 + 20), "k2")
		assert.deepStrictEqual(reviewed(), [false])
		sessions.review(CLAUDE_ID, day, true, person(ADA, D1 + 30))
		sessions.review(CLAUDE_ID, day, false, person(ADA, D1 + 31))
		assert.deepStrictEqual(reviewed(), [false])
	})

	it("is what one agent changed in one day: a call after midnight is in the next", () => {
		const made = board()
		const { tasks, sessions } = made
		tasks.file({ id: "a", title: "First" }, agent(D1 + 10), "k1")
		tasks.edit("a", "title", "First", "First!", agent(D1 + DAY - 1), "k2")
		tasks.file({ id: "b", title: "Second" }, agent(D1 + DAY), "k3")
		tasks.file({ id: "c", title: "Ada's own" }, ada(D1 + 20), "k4")
		assert.deepStrictEqual(
			sessions.list(10).map((s) => [s.agent, s.day, s.for, s.changes, s.standing]),
			[
				[CLAUDE_ID, "2026-12-11", ADA, 1, 1],
				[CLAUDE_ID, "2026-12-10", ADA, 2, 2],
			],
		)
		assert.deepStrictEqual(
			sessions.changes(CLAUDE_ID, "2026-12-10").map((line) => [line.record, line.field]),
			[
				["a", "created"],
				["a", "title"],
			],
		)
		refused("BadInput", () => sessions.changes(CLAUDE_ID, "yesterday"))
		// a day on which it was handed outside text says so, by the record's name
		assert.deepStrictEqual(
			sessions.list(10).map((s) => s.readOutside),
			[null, null],
		)
		made.agents.mark(CLAUDE_ID, D1 + 30, "KIR-3")
		assert.deepStrictEqual(
			sessions.list(10).map((s) => s.readOutside),
			[null, "KIR-3"],
		)
	})

	it("says what task or project each line is on: a message's is the task it sits on", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch" }, agent(D1 + 1), "p1")
		made.tasks.file({ id: "a", title: "First" }, agent(D1 + 2), "t1")
		made.messages.post(
			{ id: "m", homeType: "task", home: "a", body: "Done soon" },
			agent(D1 + 3),
			"m1",
		)
		assert.deepStrictEqual(
			made.sessions.changes(CLAUDE_ID, "2026-12-10").map((line) => [line.type, line.home]),
			[
				["project", { type: "project", id: "p", number: null, title: "Launch" }],
				["task", { type: "task", id: "a", number: 1, title: "First" }],
				["message", { type: "task", id: "a", number: 1, title: "First" }],
			],
		)
		// put back by Ada: the line stays in the session, no longer standing
		made.undo(made.sessions.changes(CLAUDE_ID, "2026-12-10")[2]?.seq ?? 0, ada(D1 + 4), "u1")
		assert.deepStrictEqual(
			made.sessions.changes(CLAUDE_ID, "2026-12-10").map((line) => line.standing),
			[true, true, false],
		)
	})

	it("is undone as a group by a person: what moved on since is left, and a retry undoes nothing twice", () => {
		const { tasks, sessions } = board()
		tasks.file({ id: "a", title: "Old" }, ada(D1 - 5), "k0")
		tasks.edit("a", "title", "Old", "Agent's", agent(D1 + 1), "k1")
		tasks.edit("a", "priority", "none", "high", agent(D1 + 2), "k2")
		tasks.file({ id: "b", title: "Made by the agent" }, agent(D1 + 3), "k3")
		// Ada has since changed the priority herself: that one can't be put back
		tasks.edit("a", "priority", "high", "low", ada(D1 + 4), "k4")
		refused("PeopleOnly", () => sessions.undo(CLAUDE_ID, "2026-12-10", agent(D1 + 5), "u0"))
		const first = sessions.undo(CLAUDE_ID, "2026-12-10", ada(D1 + 6), "u1")
		assert.deepStrictEqual([first.undone, first.left], [2, 1])
		assert.strictEqual(tasks.get("a")?.title, "Old")
		assert.strictEqual(tasks.get("a")?.priority, "low")
		assert.strictEqual(tasks.get("b")?.archived, true)
		// the same again: the two are already put back, the one still can't be
		const second = sessions.undo(CLAUDE_ID, "2026-12-10", ada(D1 + 7), "u1")
		assert.deepStrictEqual([second.undone, second.left], [0, 1])
		assert.strictEqual(sessions.list(10)[0]?.standing, 1)
	})
})

/** What the import job sends: through the import door, at the original time. */
const door = (at: number): Actor => ({ ...person(ADA, at), door: "import" })
const started = () => {
	const made = board()
	made.people.invite(BEN, ada(2))
	made.people.join(BEN, "Ben", person(BEN, 3))
	made.imports.start("i1", "tracker", ada(10))
	made.imports.offer("i1", {
		people: [
			{ id: "u1", name: "Ben There", email: BEN },
			{ id: "u2", name: "Cy Outside", email: "cy@elsewhere.example" },
		],
		private: [{ id: "t9", name: "Secret team", seenBy: ["Ben There"] }],
	})
	return made
}

describe("an import", () => {
	it("moves only along its states, and only a person starts, matches or stops it", () => {
		const made = started()
		const { imports } = made
		refused("PeopleOnly", () => imports.start("i2", "tracker", claude))
		refused("PeopleOnly", () => imports.confirm("i1", {}, [], claude))
		assert.strictEqual(imports.start("i1", "tracker", ada(11)).startedAt, 10)
		refused("NotAllowedHere", () => imports.progress("i1", 1, 5))
		refused("BadInput", () => imports.confirm("i1", { u2: "cy@elsewhere.example" }, [], ada(12)))
		refused("BadInput", () => imports.confirm("i1", {}, ["t1"], ada(12)))
		const running = imports.confirm("i1", { u1: BEN, u2: null }, ["t9"], ada(12))
		assert.deepStrictEqual(
			[running.state, running.people, running.ticked],
			["running", { u1: BEN, u2: null }, ["t9"]],
		)
		refused("NotAllowedHere", () => imports.offer("i1", { people: [], private: [] }))
		imports.progress("i1", 3, 10)
		imports.progress("i1", 2, 10)
		assert.deepStrictEqual([imports.existing("i1").done, imports.existing("i1").total], [3, 10])
		imports.finish("i1", { counts: { tasks: 3 } }, 20)
		refused("NotAllowedHere", () => imports.stop("i1", ada(21)))
		assert.deepStrictEqual(
			[imports.existing("i1").state, imports.existing("i1").endedAt, imports.existing("i1").counts],
			["done", 20, { tasks: 3 }],
		)
		imports.start("i3", "tracker", ada(30))
		assert.strictEqual(imports.stop("i3", ada(31)).state, "stopped")
		refused("NotFound", () => imports.stop("nope", ada(32)))
	})

	it("brings tasks in quietly, oldest first, found by their old keys; a second run adds nothing", () => {
		const made = started()
		const { imports, tasks, messages, contacts } = made
		made.tasks.file({ id: "mine", title: "Here before" }, ada(5), "f0")
		imports.confirm("i1", { u1: BEN, u2: null }, [], ada(12))
		const bring = (run: string) => {
			const added = [
				{ id: "tracker:a", title: "Oldest", oldKey: "ENG-1", filedAt: 100, assignee: BEN },
				{ id: "tracker:b", title: "Newer", oldKey: "ENG-2", filedAt: 200 },
			].map((task) => tasks.import(task, door(task.filedAt), `import:${run}:${task.id}`).added)
			const cy = contacts.mirror(
				{ source: "tracker", sourceId: "u2", name: "Cy Outside" },
				door(250),
				`import:${run}:u2`,
			)
			const message = messages.import(
				{
					id: "tracker:c1",
					homeType: "task",
					home: "tracker:a",
					body: "From outside",
					author: cy.id,
					postedAt: 300,
				},
				door(300),
				`import:${run}:c1`,
			)
			return [...added, message.added]
		}
		assert.deepStrictEqual(bring("i1"), [true, true, true])
		assert.deepStrictEqual([tasks.get("tracker:a")?.number, tasks.get("tracker:b")?.number], [2, 3])
		assert.deepStrictEqual(
			tasks.list({ text: "eng-2" }, { take: 5 }).entries.map((task) => task.id),
			["tracker:b"],
		)
		// assigned through the import door: nobody is told
		assert.strictEqual(made.notices.inbox(BEN).entries.length, 0)
		imports.finish("i1", { counts: { tasks: 2, messages: 1 } }, 400)
		// a year of history is not unread, for a member now or one who joins later
		assert.strictEqual(made.notices.unreadIn(BEN, "task", "tracker:a"), 0)
		made.people.invite("cat@example.com", ada(500))
		made.people.join("cat@example.com", "Cat", person("cat@example.com", 501))
		assert.strictEqual(made.notices.unreadIn("cat@example.com", "task", "tracker:a"), 0)
		// another run of the same source brings nothing twice
		imports.start("i2", "tracker", ada(600))
		imports.confirm("i2", { u1: BEN, u2: null }, [], ada(601))
		assert.deepStrictEqual(bring("i2"), [false, false, false])
		// its record shows one line for the import
		tasks.edit("tracker:a", "priority", "none", "high", ada(700), "after")
		assert.deepStrictEqual(
			made.activity("task", "tracker:a").map((line) => [line.door, line.field]),
			[
				["import", "created"],
				["screen", "priority"],
			],
		)
	})

	it("is taken back by one group undo, read as its own key range", () => {
		const made = started()
		const { imports, tasks, undoGroups } = made
		imports.confirm("i1", {}, [], ada(12))
		for (const [index, id] of ["x", "y", "z"].entries()) {
			tasks.import(
				{ id: `tracker:${id}`, title: id, filedAt: 100 + index },
				door(100 + index),
				`import:i1:${id}`,
			)
		}
		// a key that only starts the same way is not this import's
		tasks.file({ id: "near", title: "Near" }, ada(150), "import:i10:x")
		imports.finish("i1", { counts: { tasks: 3 } }, 200)
		refused("NotFound", () => undoGroups.plan({ import: "nope" }, ada(300)))
		refused("PeopleOnly", () => undoGroups.changes({ import: "i1" }, claude))
		assert.deepStrictEqual(
			undoGroups.changes({ import: "i1" }, ada(300)).map((line) => line.record),
			["tracker:x", "tracker:y", "tracker:z"],
		)
		const ran = undoGroups.run({ import: "i1" }, ada(301), "undo-import")
		assert.deepStrictEqual([ran.undone, ran.left], [3, 0])
		// what is already put back is not taken again
		assert.deepStrictEqual(undoGroups.changes({ import: "i1" }, ada(302)), [])
		assert.strictEqual(undoGroups.run({ import: "i1" }, ada(303), "undo-import-2").undone, 0)
		assert.deepStrictEqual(
			["tracker:x", "tracker:y", "tracker:z", "near"].map((id) => tasks.get(id)?.archived),
			[true, true, true, false],
		)
	})

	it("a key with this workspace's own prefix finds its own task, not one imported with that key", () => {
		const made = started()
		made.settings.setPrefix("ENG")
		made.tasks.file({ id: "one", title: "One" }, ada(5), "f1")
		made.tasks.file({ id: "two", title: "Two" }, ada(6), "f2")
		made.imports.confirm("i1", {}, [], ada(12))
		made.tasks.import(
			{ id: "tracker:t", title: "Theirs", oldKey: "ENG-2", filedAt: 50 },
			door(50),
			"import:i1:t",
		)
		made.tasks.import(
			{ id: "tracker:o", title: "Ops", oldKey: "OPS-1", filedAt: 60 },
			door(60),
			"import:i1:o",
		)
		const found = (text: string) =>
			made.tasks.list({ text }, { take: 5 }).entries.map((task) => task.id)
		assert.deepStrictEqual(found("ENG-2"), ["two"])
		assert.deepStrictEqual(found("ops-1"), ["tracker:o"])
		assert.deepStrictEqual(found("OPS-3"), ["tracker:t"])
	})
})

/** A document as a source reads it, with some fields changed. */
const document = (id: string, more: Partial<TrackerDocument>): TrackerDocument => ({
	id,
	title: ` Doc ${id} `,
	content: `Words of ${id}`,
	createdAt: 40,
	creatorId: "u1",
	projectId: null,
	issueId: null,
	teamId: null,
	...more,
})

/** An issue as a source reads it, with some fields changed. */
const issue = (id: string, more: Partial<TrackerIssue>): TrackerIssue => ({
	id,
	key: `ENG-${id}`,
	title: `Issue ${id}`,
	description: "Words",
	createdAt: 20,
	creatorId: "u1",
	group: "started",
	priority: 2,
	assigneeId: "u1",
	projectId: "p",
	parentId: null,
	teamId: "open",
	...more,
})

describe("a tracker import's pages", () => {
	it("maps the source's records, leaves an unticked private team out, and marks outside words", () => {
		const made = started()
		made.imports.confirm("i1", { u1: BEN, u2: null }, [], ada(12))
		const run = makeTrackerImport(made, "i1")
		assert.deepStrictEqual(
			run.page("projects", [
				{
					id: "p",
					name: " Launch ",
					description: "",
					createdAt: 10,
					creatorId: "u1",
					leadId: "u1",
				},
			]),
			{ added: 1, skipped: 0 },
		)
		assert.deepStrictEqual(
			run.page("issues", [
				issue("1", {}),
				issue("2", {
					parentId: "1",
					assigneeId: "u2",
					creatorId: "u2",
					group: "completed",
					priority: 0,
				}),
				issue("3", { teamId: "t9" }),
				issue("4", { group: "canceled" }),
			]),
			{ added: 3, skipped: 0 },
		)
		const [one, two, four] = ["1", "2", "4"].map((id) => made.tasks.get(`tracker:${id}`))
		assert.deepStrictEqual(
			[one?.status, one?.priority, one?.assignee, one?.project, one?.title],
			["in_progress", "high", BEN, "tracker:p", "Issue 1"],
		)
		assert.deepStrictEqual(
			[two?.parent, two?.project, two?.status, two?.priority, two?.assignee],
			["tracker:1", "tracker:p", "done", "none", null],
		)
		assert.strictEqual(made.tasks.get("tracker:3"), undefined)
		assert.strictEqual(four?.status, "canceled")
		// a member's words are inside; someone else's are outside
		assert.deepStrictEqual(made.outside("task", "tracker:1"), [])
		assert.deepStrictEqual(made.outside("task", "tracker:2"), ["created"])
		assert.deepStrictEqual(
			run.page("comments", [
				{ id: "c1", issueId: "1", body: "Mine", authorId: "u1", createdAt: 30, parentId: null },
				{ id: "c2", issueId: "1", body: "Theirs", authorId: "u2", createdAt: 31, parentId: "c1" },
				{ id: "c3", issueId: "3", body: "Left out", authorId: "u1", createdAt: 32, parentId: null },
			]),
			{ added: 2, skipped: 0 },
		)
		const thread = made.messages.thread("task", "tracker:1")
		assert.deepStrictEqual(
			thread.map((message) => [message.author, message.parent]),
			[
				[BEN, null],
				["tracker:u2", "tracker:c1"],
			],
		)
		assert.deepStrictEqual(
			run.page("relations", [
				{ id: "r1", kind: "blocks", from: "1", to: "4" },
				{ id: "r2", kind: "duplicate", from: "4", to: "1" },
			]),
			{ added: 2, skipped: 0 },
		)
		assert.strictEqual(made.tasks.get("tracker:4")?.original, "tracker:1")
		assert.deepStrictEqual(
			run.page("updates", [
				{
					id: "up",
					projectId: "p",
					body: "On track",
					authorId: "u1",
					createdAt: 40,
					health: "on_track",
				},
			]),
			{ added: 1, skipped: 0 },
		)
		// every page again: nothing twice
		assert.deepStrictEqual(run.page("issues", [issue("1", {}), issue("4", {})]), {
			added: 0,
			skipped: 0,
		})
	})

	it("brings documents in where they sat: on a project, under a task, or at the top; a private team's stay out", () => {
		const made = started()
		made.imports.confirm("i1", { u1: BEN, u2: null }, [], ada(12))
		const run = makeTrackerImport(made, "i1")
		run.page("projects", [
			{ id: "p", name: "Launch", description: "", createdAt: 10, creatorId: "u1", leadId: "u1" },
		])
		// issue 3 is the private team's, and it is not ticked in
		run.page("issues", [issue("1", {}), issue("3", { teamId: "t9" })])
		const page = [
			document("a", { projectId: "p" }),
			document("b", { issueId: "1", creatorId: "u2" }),
			document("c", {}),
			// what must stay out: on the private team's issue, of the private team itself, on a project that never came
			document("x", { issueId: "3" }),
			document("y", { teamId: "t9" }),
			document("z", { projectId: "never" }),
		]
		assert.deepStrictEqual(run.page("documents", page), { added: 3, skipped: 0 })
		const [a, b, c] = ["a", "b", "c"].map((id) => made.docs.get(`tracker:${id}`))
		assert.deepStrictEqual(
			[a?.title, a?.text, a?.home, a?.project, a?.createdAt],
			["Doc a", "Words of a", null, "tracker:p", 40],
		)
		// a doc on a task names no project of its own: it shows its task's
		assert.deepStrictEqual([b?.home, b?.project], ["task:tracker:1", null])
		assert.deepStrictEqual([c?.home, c?.project], [null, null])
		for (const id of ["x", "y", "z"]) {
			assert.isUndefined(made.docs.get(`tracker:${id}`), id)
		}
		// nothing of the left-out documents is anywhere on the board
		assert.isFalse(JSON.stringify(made.backup().tables).includes("Words of x"))
		assert.isFalse(JSON.stringify(made.backup().tables).includes("Words of y"))
		// a member's words are inside; someone else's are outside, as an imported task's are
		assert.deepStrictEqual(made.outside("doc", "tracker:a"), [])
		assert.deepStrictEqual(made.outside("doc", "tracker:b"), ["created"])
		// quiet: nobody is told
		assert.strictEqual(made.notices.inbox(BEN).entries.length, 0)
		assert.strictEqual(made.notices.inbox(ADA).entries.length, 0)
		// a second run adds nothing, and leaves a doc edited here since as it is
		const edited = made.docs.save("tracker:a", a?.body ?? "", "Edited here.", ada(500), "edit-a")
		assert.deepStrictEqual(
			run.page("documents", [document("a", { projectId: "p", content: "Changed there" })]),
			{ added: 0, skipped: 0 },
		)
		assert.deepStrictEqual(run.page("documents", page), { added: 0, skipped: 0 })
		assert.strictEqual(made.docs.get("tracker:a")?.text, edited.text)
		// the import's undo takes the docs back with the rest
		made.undoGroups.run({ import: "i1" }, ada(600), "undo-docs")
		assert.deepStrictEqual(
			["b", "c"].map((id) => made.docs.get(`tracker:${id}`)?.archived),
			[true, true],
		)
		assert.strictEqual(made.tasks.get("tracker:1")?.archived, true)
	})

	it("brings a sub-issue too deep in under its nearest ancestor, linked to its old parent; the undo takes all back", () => {
		const made = started()
		made.imports.confirm("i1", { u1: BEN }, [], ada(12))
		const run = makeTrackerImport(made, "i1")
		run.page("projects", [
			{
				id: "p",
				name: "Launch",
				description: "Ship it.",
				createdAt: 10,
				creatorId: "u1",
				leadId: null,
				initiatives: ["Growth", "Q1"],
			},
		])
		assert.strictEqual(
			made.projects.get("tracker:p")?.description,
			"Ship it.\n\nInitiative: Growth, Q1",
		)
		// a chain seven deep: Kira takes five
		const chain = ["1", "2", "3", "4", "5", "6", "7"].map((id, at) =>
			issue(id, { parentId: at === 0 ? null : String(at), createdAt: 20 + at }),
		)
		assert.deepStrictEqual(run.page("issues", chain), { added: 7, skipped: 0 })
		assert.deepStrictEqual(
			["5", "6", "7"].map((id) => made.tasks.get(`tracker:${id}`)?.parent),
			["tracker:4", "tracker:4", "tracker:4"],
		)
		const moved = (id: string, was: string) =>
			made.links
				.of("task", `tracker:${id}`)
				.some((link) => link.kind === "refs" && link.other.id === `tracker:${was}` && link.on)
		assert.deepStrictEqual([moved("6", "5"), moved("7", "6"), moved("5", "4")], [true, true, false])
		// once more: nothing twice
		assert.deepStrictEqual(run.page("issues", chain), { added: 0, skipped: 0 })
		made.undoGroups.run({ import: "i1" }, ada(400), "undo-deep")
		assert.isFalse(moved("6", "5"))
		assert.strictEqual(made.tasks.get("tracker:7")?.archived, true)
	})
})
