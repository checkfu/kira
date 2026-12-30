import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { tableSheet } from "../src/Csv.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An agent shapes a table as its page does: its columns and its views, a person undoes each, and a
// change that would lose what cells hold waits for a yes. Pins, labels and saved views beside it.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

const door = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEA, person(ADA, 1))
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
	let ids = 0
	const call = (): DoorCall => {
		ids += 1
		const seed = ids
		return {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 + ids },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${seed}`,
		}
	}
	const made = makeDoor(board)
	type Command = Parameters<typeof made.act>[0]["command"]
	const act = (command: Command, input: unknown) => made.act({ command, input }, call())
	const why = (command: Command, input: unknown) =>
		Result.match(
			answering(() => act(command, input)),
			{ onFailure: ({ refused, reason }) => `${refused}: ${reason}`, onSuccess: () => "answered" },
		)
	const table =
		act("TableCreate", {
			title: "Leads",
			columns: [
				{ name: "Name", kind: "text" },
				{ name: "Size", kind: "number" },
				{ name: "Stage", kind: "status", choices: ["New", "Won", "Lost"] },
			],
		}).table?.id ?? assert.fail("no table")
	const undo = (change: number | undefined) =>
		board.undo(change ?? assert.fail("no change"), person(ADA, 1_800_000_100_000), `u${change}`)
	const names = () =>
		(board.tables.get(table)?.fields ?? []).filter((each) => !each.retired).map(({ name }) => name)
	const views = () => made.get({ table }, call()).table?.views ?? []
	const waiting = () => board.approvals.open(1_800_000_050_000)
	return { ...made, board, call, act, why, table, undo, names, views, waiting }
}

describe("an agent shapes a table", () => {
	it("lets me target either duplicate tab without guessing which one a bare name means", () => {
		const { table, act, views, why } = door()
		for (const name of ["Launch", "launch", "Launch (1)", "All rows"]) {
			act("TableAddView", { table, name })
		}
		const tabs = () => views().map(({ name }) => name)
		assert.deepStrictEqual(tabs(), [
			"All rows (1)",
			"Launch (2)",
			"launch (3)",
			"Launch (1)",
			"All rows (2)",
		])
		assert.include(why("TableSetView", { table, view: "Launch", name: "Wrong" }), "2 views")
		assert.include(why("TableSetView", { table, view: "All rows", name: "Wrong" }), "2 views")
		act("TableSetView", { table, view: "Launch (3)", name: "Review" })
		assert.deepStrictEqual(tabs(), [
			"All rows (1)",
			"Launch",
			"Review",
			"Launch (1)",
			"All rows (2)",
		])
	})

	it("addresses an unnamed board by the tab shown after moving it right", () => {
		const { table, board, act, views } = door()
		act("TableSetView", { table, layout: "board" })
		act("TableAddView", { table, name: "Backlog" })
		const added = board.tables.get(table)?.views[1] ?? assert.fail("no backlog")
		board.tables.changeView(
			table,
			{ _tag: "Placed", view: added.id, after: null },
			person(ADA, 1_800_000_000_010),
			"move",
		)
		const tabs = () => views().map(({ name }) => name)
		assert.deepStrictEqual(tabs(), ["Backlog", "Board"])
		act("TableSetView", { table, view: "Board", name: "Review" })
		assert.deepStrictEqual(tabs(), ["Backlog", "Review"])
	})

	it("puts a new column first after the title, saves a filtered view and undoes each", () => {
		const made = door()
		const { table, act, undo } = made
		const added = act("TableAddColumn", { table, name: "Next call", kind: "date" })
		const ordered = act("TableSetView", { table, columns: ["Next call", "Name"] })
		const saved = act("TableAddView", {
			table,
			name: "Big ones",
			filter: [{ column: "Size", op: "gt", value: 10 }],
			sort: [{ column: "size", direction: "desc" }],
			hidden: ["Stage"],
		})
		assert.deepStrictEqual(made.views(), [
			{ name: "All rows", layout: "grid", columns: ["Name", "Next call", "Size", "Stage"] },
			{
				name: "Big ones",
				layout: "grid",
				columns: ["Name", "Size", "Next call"],
				hidden: ["Stage"],
				filter: [{ column: "Size", op: "gt", value: 10 }],
				sort: [{ column: "Size", direction: "desc" }],
			},
		])
		undo(saved.change)
		assert.lengthOf(made.views(), 1)
		undo(ordered.change)
		assert.deepStrictEqual(made.views()[0]?.columns, ["Name", "Size", "Stage", "Next call"])
		undo(added.change)
		assert.deepStrictEqual(made.names(), ["Name", "Size", "Stage"])
	})

	it("rejects hiding the title by name or id before saving any part of a view", () => {
		const { act, board, table, views, why } = door()
		act("TableSetView", { table, columns: ["Stage", "Size"] })
		const title = board.tables.get(table)?.fields[0]?.id ?? assert.fail("no title")
		const before = board.lastLine()
		assert.include(why("TableSetView", { table, name: "Changed", hidden: ["name"] }), "title")
		assert.include(why("TableAddView", { table, name: "New", hidden: [title] }), "title")
		assert.strictEqual(board.lastLine(), before)
		assert.deepStrictEqual(views(), [
			{ name: "All rows", layout: "grid", columns: ["Name", "Stage", "Size"] },
		])
	})

	it("reads a legacy view with a hidden title as its sheet shows it", () => {
		const { act, board, table, views } = door()
		act("TableSetView", { table, columns: ["Stage", "Size"] })
		const title = board.tables.get(table)?.fields[0]?.id ?? assert.fail("no title")
		board.tables.changeView(
			table,
			{ _tag: "Shown", view: "first", field: title, shown: false },
			person(ADA, 1_800_000_100_000),
			"legacy",
		)
		const saved = board.tables.get(table) ?? assert.fail("no table")
		const [head] = tableSheet(saved, saved.views[0], [], {
			person: (email) => email,
			prefix: "KIR",
		})
		const columns = ["Name", "Stage", "Size"]
		assert.deepStrictEqual(head, columns)
		assert.deepStrictEqual(views(), [{ name: "All rows", layout: "grid", columns }])
		act("TableRemoveColumn", { table, column: "Name" })
		act("TableSetView", { table, hidden: ["Size"] })
		assert.deepStrictEqual(views()[0]?.columns, ["Stage"])
	})

	it("pins a previously hidden field when it becomes the first live text column", () => {
		const { act, table, views, why } = door()
		act("TableAddColumn", { table, name: "Company", kind: "text" })
		act("TableSetView", { table, columns: ["Stage"], hidden: ["Company", "Size"] })
		assert.deepStrictEqual(views()[0]?.hidden, ["Company", "Size"])
		act("TableRemoveColumn", { table, column: "Name" })
		assert.deepStrictEqual(views(), [
			{ name: "All rows", layout: "grid", columns: ["Company", "Stage"], hidden: ["Size"] },
		])
		assert.include(why("TableSetView", { table, hidden: ["Company"] }), "title")
		act("TableRestoreColumn", { table, column: "Name" })
		assert.deepStrictEqual(views()[0]?.hidden, ["Company", "Size"])
	})

	it("changes several parts of a view as one, which one undo puts back", () => {
		const made = door()
		const { table, act } = made
		act("TableAddView", { table, name: "Open" })
		const changed = act("TableSetView", {
			table,
			view: "open",
			name: "Open deals",
			layout: "board",
			filter: [{ column: "Stage", op: "isNot", value: ["Lost"] }],
			group: "Stage",
		})
		const now = made.views()[1]
		assert.strictEqual(now?.name, "Open deals")
		assert.strictEqual(now?.layout, "board")
		assert.strictEqual(now?.group, "Stage")
		act("Undo", { change: changed.change })
		assert.deepStrictEqual(made.views()[1], {
			name: "Open",
			layout: "grid",
			columns: ["Name", "Size", "Stage"],
		})
		// the filters given take the place of those it had
		const only = (value: string) => [{ column: "Name", op: "is", value }]
		act("TableSetView", { table, view: "Open", filter: only("Acme") })
		const swapped = act("TableSetView", { table, view: "Open", filter: only("Bolt") })
		assert.deepStrictEqual(made.views()[1]?.filter, only("Bolt"))
		act("Undo", { change: swapped.change })
		assert.deepStrictEqual(made.views()[1]?.filter, only("Acme"))
		act("TableRemoveView", { table, view: "Open" })
		assert.lengthOf(made.views(), 1)
		assert.include(made.why("TableRemoveView", { table, view: "All rows" }), "NotAllowedHere")
		assert.include(made.why("TableSetView", { table, view: "Nope", name: "x" }), "All rows")
		assert.include(made.why("TableSetView", { table, columns: ["Nope"] }), "no column")
		assert.include(made.why("TableSetView", { table }), "BadInput")
	})

	it("renames a column at once, and holds taking away what cells hold, saying how many", () => {
		const made = door()
		const { table, act, why, board } = made
		act("RowAdd", {
			table,
			rows: [
				{ Name: "Acme", Size: 3, Stage: "Won" },
				{ Name: "Bolt", Stage: "Lost" },
			],
		})
		act("TableChangeColumn", { table, column: "Size", name: "Seats" })
		assert.deepStrictEqual(made.names(), ["Name", "Seats", "Stage"])
		// nothing holds New, so it goes at once
		act("TableChangeColumn", { table, column: "Stage", choices: ["Won", "Lost"] })
		assert.lengthOf(made.waiting(), 0)
		assert.include(
			why("TableChangeColumn", { table, column: "Stage", choices: ["Won"] }),
			"NeedsApproval",
		)
		assert.include(why("TableRemoveColumn", { table, column: "Seats" }), "NeedsApproval")
		assert.deepStrictEqual(made.names(), ["Name", "Seats", "Stage"])
		const shown = made.waiting().map((each) => each.shown)
		assert.isTrue(shown.some((each) => /Seats[^]*1 cell\b/u.test(each)))
		assert.isTrue(shown.some((each) => /Lost[^]*1 cell\b/u.test(each)))
		const ask = made.waiting().find((each) => each.command === "TableRemoveColumn")
		// renamed while it waits: the yes is still about the same column
		board.tables.editField(
			table,
			board.tables.get(table)?.fields[1]?.id ?? "",
			{ name: "Chairs" },
			person(ADA, 5),
			"r",
		)
		const said = made.answer(ask?.id ?? "", true, person(ADA, 1_800_000_060_000))
		assert.strictEqual(said.state, "used", said.result ?? "")
		assert.deepStrictEqual(made.names(), ["Name", "Stage"])
		act("TableRestoreColumn", { table, column: "Chairs" })
		assert.deepStrictEqual(made.names(), ["Name", "Chairs", "Stage"])
		assert.strictEqual(made.get({ table }, made.call()).table?.rows[0]?.cells["Chairs"], 3)
		// a yes takes what it was asked for off the list as it stands then, and nothing added meanwhile
		const stage = () => board.tables.get(table)?.fields[2] ?? assert.fail("no column")
		const choices = () => stage().choices.map(({ name }) => name)
		const [won] = stage().choices
		board.tables.editField(
			table,
			stage().id,
			{ choices: [...stage().choices, { ...(won ?? assert.fail()), name: "Hot" }] },
			person(ADA, 6),
			"hot",
		)
		const drop = made.waiting().find((each) => each.command === "TableChangeColumn")
		assert.strictEqual(
			made.answer(drop?.id ?? "", true, person(ADA, 1_800_000_061_000)).state,
			"used",
		)
		assert.deepStrictEqual(choices(), ["Won", "Hot"])
		// what a question would not say is not held with it: the agent asks for each by itself
		const mixed = why("TableChangeColumn", {
			table,
			column: "Stage",
			name: "Step",
			choices: ["Hot"],
		})
		assert.include(mixed, "BadInput")
		assert.include(mixed, 'without: ["Won"]')
		assert.include(
			why("TableChangeColumn", { table, column: "Stage", choices: ["Hot", "Cold"] }),
			"BadInput",
		)
		assert.lengthOf(made.waiting(), 0)
		assert.include(why("TableChangeColumn", { table, column: "Stage", without: ["Nope"] }), "Nope")
		act("TableChangeColumn", { table, column: "Stage", without: ["Hot"] })
		assert.deepStrictEqual(choices(), ["Won"])
		// an empty column loses nothing
		act("TableAddColumn", { table, name: "Spare", kind: "text" })
		act("TableRemoveColumn", { table, column: "Spare" })
		assert.deepStrictEqual(made.names(), ["Name", "Chairs", "Stage"])
	})
})

describe("an agent's smaller gaps", () => {
	it("pins a message for its person and takes the pin off", () => {
		const made = door()
		made.board.channels.create({ id: "chn_1", title: "launch" }, person(ADA, 2), "c1")
		const message = made.act("MessagePost", { channel: "launch", body: "Ship it" }).message
		made.act("MessagePin", { message, pinned: true })
		const thread = () => made.get({ channel: "launch" }, made.call()).channel?.thread
		assert.isTrue(thread()?.[0]?.pinned)
		assert.strictEqual(made.board.pins.list("chn_1", ADA)[0]?.by, CLAUDE)
		made.act("MessagePin", { message, pinned: false })
		assert.isUndefined(thread()?.[0]?.pinned)
	})

	it("renames, archives and restores a label by its name", () => {
		const made = door()
		made.act("LabelCreate", { name: "Bug" })
		made.act("LabelRename", { label: "bug", name: "Defect" })
		made.act("LabelArchive", { label: "Defect" })
		assert.deepStrictEqual(made.board.labels.list(), [])
		assert.include(made.why("LabelArchive", { label: "Defect" }), "NotFound")
		made.act("LabelRestore", { label: "Defect" })
		assert.deepStrictEqual(
			made.board.labels.list().map(({ name }) => name),
			["Defect"],
		)
	})

	it("asks which archived label to restore when a name was reused", () => {
		const { act, board, why } = door()
		const archive = (color: string) => {
			act("LabelCreate", { name: "Defect", color })
			const id = board.labels.named("Defect")?.id ?? assert.fail("no label")
			act("IssueFile", { title: color, labels: ["Defect"] })
			act("LabelArchive", { label: "Defect" })
			return id
		}
		const red = archive("red")
		const blue = archive("blue")
		const reason = why("LabelRestore", { label: "defect" })
		assert.include(reason, "BadInput")
		assert.include(reason, `${red} (red)`)
		assert.include(reason, `${blue} (blue)`)
		assert.include(why("LabelRestore", { label: "Other", id: blue }), "NotFound")
		assert.deepStrictEqual(board.labels.list(), [])

		act("LabelRestore", { label: "defect", id: blue })
		assert.include(why("LabelRestore", { label: "Defect", id: red }), "NameTaken")
		assert.strictEqual(board.labels.named("Defect")?.id, blue)
		assert.isTrue(board.labels.get(red)?.archived)
		assert.deepStrictEqual(board.issues.byNumber(1)?.labels, [red])
		assert.deepStrictEqual(board.issues.byNumber(2)?.labels, [blue])
	})

	const none = {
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

	it("overrides saved exclusions only for the filters the caller gives, including CSV", () => {
		const { board, search, call } = door()
		board.issues.file(
			{ id: "a", title: "Done by Ada", status: "done", assignee: ADA },
			person(ADA, 2),
			"a",
		)
		board.issues.file(
			{ id: "b", title: "Done by Bea", status: "done", assignee: BEA },
			person(ADA, 2),
			"b",
		)
		board.views.save(
			{
				id: "pending",
				name: "Pending",
				home: "all",
				tab: "all",
				layout: "list",
				chosen: {
					...none,
					status: ["done"],
					assignee: [BEA],
					delegate: [":none"],
					project: [":none"],
					not: ["status", "assignee", "delegate", "project"],
				},
			},
			person(ADA, 3),
		)
		const given = { view: "Pending", status: "done", delegate: "none", project: "none" } as const
		assert.deepStrictEqual(
			search(given, call()).issues.map((x) => x.title),
			["Done by Ada"],
		)
		const csv = search({ ...given, assignee: BEA, format: "csv" }, call()).csv?.text ?? ""
		assert.include(csv, "Done by Bea")
		assert.notInclude(csv, "Done by Ada")
		assert.isEmpty(search({ view: "Pending" }, call()).issues)
	})

	it("lets an explicit archive choice replace Only archived without changing the view", () => {
		const { board, search, call } = door()
		board.issues.file({ id: "a", title: "Active" }, person(ADA, 2), "a")
		board.issues.file({ id: "b", title: "Retired" }, person(ADA, 2), "b")
		board.issues.edit("b", "archived", false, true, person(ADA, 3), "archive")
		board.issues.file({ id: "c", title: "Newest" }, person(ADA, 4), "c")
		const view = "Only archived"
		board.views.save(
			{
				id: "old",
				name: view,
				home: "all",
				tab: "all",
				layout: "list",
				chosen: { ...none, archived: ["only"] },
			},
			person(ADA, 4),
		)
		assert.deepStrictEqual(
			search({ view, archived: false }, call()).issues.map((x) => x.title),
			["Newest", "Active"],
		)
		assert.sameMembers(
			search({ view, archived: true }, call()).issues.map((x) => x.title),
			["Active", "Retired", "Newest"],
		)
		assert.deepStrictEqual(
			search({ view, limit: 1 }, call()).issues.map((x) => x.title),
			["Retired"],
		)
		assert.isFalse(search({ view, limit: 1 }, call()).more)
		assert.include(search({ view, limit: 1, format: "csv" }, call()).csv?.text ?? "", "Retired")
	})

	it("lists the issues of a shared saved view by its name, and not another's own", () => {
		const made = door()
		const { board } = made
		const file = (id: string, status: "todo" | "done", assignee: string) =>
			board.issues.file({ id, title: id, status, assignee }, person(ADA, 2), id)
		file("mine", "todo", ADA)
		file("beas", "todo", BEA)
		file("beas done", "done", BEA)
		const save = (id: string, name: string) =>
			board.views.save(
				{
					id,
					name,
					home: "all",
					tab: "active",
					chosen: { ...none, assignee: [BEA] },
					layout: "list",
				},
				person(BEA, 3),
			)
		save("v1", "Bea's open")
		save("v2", "Private")
		board.views.share("v1", true, person(BEA, 4))
		const found = made.search({ view: "bea's open" }, made.call())
		assert.deepStrictEqual(
			found.issues.map(({ title }) => title),
			["beas"],
		)
		const private_ = answering(() => made.search({ view: "Private" }, made.call()))
		assert.isTrue(Result.isFailure(private_) && private_.failure.reason.includes("Bea's open"))
	})
})
