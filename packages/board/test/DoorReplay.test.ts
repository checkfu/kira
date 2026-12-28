import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import type { Command } from "../src/DoorSchemas.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A key means one call. Sent again, a command answers without a refusal and writes nothing more, whatever
// became of the state it depended on in between (its person pressed, the issue was closed, another was
// linked): the key's dedupe comes before any check of the state. One case for each keyed command
// added since the live release 095485bf1.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const MAX = `agent_${"a".repeat(32)}`
const NOW = Date.UTC(2026, 11, 14, 8, 0)
const ada = (at: number) => person(ADA, at)

const world = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BEA, ada(1))
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "Be brief." }, ada(2), null)
	board.hosted.made(MAX, { agent: "host_Max", vault: "vlt", keyDigest: "k" }, 3)
	board.issues.file({ id: "i1", title: "Fix the crash" }, ada(4), "file1")
	board.issues.file({ id: "i2", title: "Another" }, ada(5), "file2")
	const door = makeDoor(board, true)
	let ids = 0
	const call: DoorCall = {
		actor: { by: MAX, kind: "agent", for: ADA, door: "mcp", at: NOW },
		link: (path) => path,
		newId: (type) => `${type}_${(ids += 1)}`,
	}
	const act = (command: Command, input: unknown, key: string) =>
		answering(() => door.act({ command, input, key }, call))
	return { sql, board, act, door, call }
}
type World = ReturnType<typeof world>

interface Case {
	readonly name: string
	/** the call, made twice under one key */
	readonly call: (made: World) => Result.Result<unknown, unknown>
	/** what changes between: what the command depended on */
	readonly change: (made: World) => void
}

const CASES: ReadonlyArray<Case> = [
	{
		name: "WorkOffer",
		call: ({ act }) => act("WorkOffer", { issue: "KIR-1", plan: "Find it, fix it." }, "w1"),
		// its person pressed Go ahead: the issue is the bot's now
		change: ({ board }) => {
			const [card] = board.botSuggestions.of(MAX, ada(NOW + 1))
			board.botSuggestions.answer(card?.id ?? "", "add", ada(NOW + 1))
		},
	},
	{
		name: "TaskSuggest",
		call: ({ act }) =>
			act(
				"TaskSuggest",
				{ what: "List what is due.", cron: "0 9 * * 1-5", timezone: "UTC", why: "You ask daily." },
				"s1",
			),
		// its person added the task, then dismissed another like it
		change: ({ board }) => {
			const [card] = board.botSuggestions.of(MAX, ada(NOW + 1))
			board.botSuggestions.answer(card?.id ?? "", "add", ada(NOW + 1))
		},
	},
	{
		name: "InstructionsSet",
		call: ({ act }) => act("InstructionsSet", { text: "Answer in one line." }, "i1"),
		// its person wrote other words by hand
		change: ({ board }) => {
			board.hosted.edit(MAX, { instructions: "Other words." }, ada(NOW + 2))
		},
	},
]

describe("a command sent again under its key", () => {
	it("keeps a later title when an accepted same-title rename is retried after reopening", () => {
		const { sql, board, door, call } = world()
		const same = {
			command: "IssueRename",
			input: { issue: "KIR-1", title: "Fix the crash" },
			key: "rename",
		} as const
		const before = board.lastLine()
		door.act(same, call)
		assert.strictEqual(board.lastLine(), before)
		board.issues.edit("i1", "title", "Fix the crash", "New title", person(BEA, NOW + 1), "later")
		const after = board.lastLine()
		const reopened = makeDoor(makeBoard(sql), true)
		const [retried] = reopened.actMany({ commands: [same] }, call)
		assert.strictEqual(board.issues.get("i1")?.title, "New title")
		assert.strictEqual(board.lastLine(), after)
		assert.strictEqual(retried !== undefined && "issue" in retried ? retried.issue : null, "KIR-1")
		assert.throws(
			() => reopened.act({ ...same, input: { ...same.input, issue: "KIR-2" } }, call),
			"Something else already has that id.",
		)
		reopened.act(same, { ...call, actor: { ...call.actor, for: BEA } })
		assert.strictEqual(board.issues.get("i1")?.title, "Fix the crash")
	})

	for (const [kind, inverse] of [
		["blocks", "blocked_by"],
		["blocked_by", "blocks"],
		["relates", "relates"],
	] as const) {
		it(`keeps a removed ${kind} link off when a duplicate from the other end is retried`, () => {
			const { sql, board, door, call } = world()
			const bea = { ...call, actor: person(BEA, NOW + 1) }
			const input = { issue: "KIR-1", kind, to: "KIR-2" }
			const duplicate = {
				command: "IssueLink",
				input: { issue: "KIR-2", kind: inverse, to: "KIR-1" },
				key: "duplicate",
			} as const
			const remove = { command: "IssueUnlink", input, key: "remove" } as const
			door.act({ command: "IssueLink", input, key: "link" }, call)
			const linked = board.lastLine()
			door.act(duplicate, call)
			assert.strictEqual(board.lastLine(), linked)
			door.act(remove, bea)
			const removed = board.lastLine()
			const reopened = makeDoor(makeBoard(sql), true)
			const [retry] = reopened.actMany({ commands: [duplicate] }, call)
			assert.deepStrictEqual(reopened.get({ key: "KIR-1" }, call).issue?.links, [])
			assert.deepStrictEqual(reopened.get({ key: "KIR-2" }, call).issue?.links, [])
			assert.strictEqual(board.lastLine(), removed)
			assert.strictEqual(retry !== undefined && "issue" in retry && retry.issue, "KIR-2")

			reopened.act({ ...duplicate, key: "relink" }, call)
			const relinked = board.lastLine()
			reopened.act(remove, bea)
			assert.strictEqual(board.lastLine(), relinked)
			assert.deepStrictEqual(reopened.get({ key: "KIR-1" }, call).issue?.links, [
				{ kind, to: "KIR-2", archived: false },
			])
		})
	}

	it.each([1, 2])(
		"replays a duplicate link after KIR-%i is erased and refuses a different target",
		(number) => {
			const { sql, board, door, call } = world()
			const input = { issue: "KIR-1", kind: "blocks", to: "KIR-2" }
			const duplicate = { command: "IssueLink", input, key: "duplicate" } as const
			door.act({ ...duplicate, key: "first" }, call)
			door.act(duplicate, call)
			door.act({ command: "IssueArchive", input: { issue: `KIR-${number}` }, key: "archive" }, call)
			board.issues.purge(`i${number}`, person(BEA, NOW + 1), "purge")
			const reopened = makeDoor(makeBoard(sql), true)
			assert.include(reopened.act(duplicate, call).done, "has since been erased")
			assert.throws(
				() => reopened.act({ ...duplicate, input: { ...input, to: "KIR-3" } }, call),
				"Something else already has that id.",
			)
		},
	)

	it("does not link a different project that takes the old name after an accepted duplicate", () => {
		const { sql, board, door, call } = world()
		board.projects.create({ id: "p", title: "Launch" }, ada(6), "project")
		const input = { issue: "KIR-1", kind: "relates", project: "Launch" }
		const duplicate = { command: "IssueLink", input, key: "duplicate" } as const
		door.act({ ...duplicate, key: "first" }, call)
		assert.throws(
			() => door.act({ ...duplicate, input: { ...input, kind: "blocks" } }, call),
			"Only relates",
		)
		door.act(duplicate, call)
		const bea = person(BEA, NOW + 1)
		door.act({ command: "IssueUnlink", input, key: "remove" }, { ...call, actor: bea })
		board.projects.edit("p", "title", "Launch", "Rollout", bea, "rename")
		board.projects.create({ id: "p2", title: "Launch" }, bea, "replacement")
		const after = board.lastLine()
		const reopened = makeDoor(makeBoard(sql), true)
		reopened.act(duplicate, call)
		assert.deepStrictEqual(reopened.get({ project: "Launch" }, call).project?.links, [])
		assert.deepStrictEqual(reopened.get({ key: "KIR-1" }, call).issue?.links, [])
		assert.strictEqual(board.lastLine(), after)
		for (const other of [{ project: "Rollout" }, { issue: "KIR-2" }, { kind: "blocks" }]) {
			assert.throws(
				() => reopened.act({ ...duplicate, input: { ...input, ...other } }, call),
				"Something else already has that id.",
			)
		}
	})

	it("leaves the new manual order alone on a retried move", () => {
		const { sql, board, door, call } = world()
		const order = () =>
			board.issues.list({}, { order: "manual", take: 2 }).entries.map((issue) => issue.id)
		const move = {
			command: "IssueMove",
			input: { issue: "KIR-1", before: "KIR-2" },
			key: "move",
		} as const
		const before = board.lastLine()
		door.act(move, call)
		assert.deepStrictEqual(order(), ["i1", "i2"])
		board.issues.reorder("i1", null)
		const reopened = makeDoor(makeBoard(sql), true)
		const [retried] = reopened.actMany({ commands: [move] }, call)
		assert.deepStrictEqual(order(), ["i2", "i1"])
		assert.strictEqual(board.lastLine(), before)
		assert.include(
			retried !== undefined && "done" in retried ? retried.done : "",
			"nothing new ran",
		)
	})

	it("keeps a refused issue edit's key free for a corrected call", () => {
		const { act, board } = world()
		const input = { issue: "KIR-1", status: "todo" }
		assert.isTrue(Result.isFailure(act("IssueSetStatus", { ...input, was: "done" }, "status")))
		assert.isTrue(Result.isSuccess(act("IssueSetStatus", input, "status")))
		assert.strictEqual(board.issues.get("i1")?.status, "todo")
	})

	it("leaves a doc in its project when UndoSession cannot restore the parent", () => {
		const { sql, board, door, call } = world()
		board.projects.create({ id: "p", title: "Launch" }, ada(6), "project")
		board.docs.create({ id: "notes", title: "Notes" }, ada(7), "notes")
		board.docs.create({ id: "plan", title: "Plan", home: "doc:notes" }, ada(8), "plan")
		const input = { doc: "plan", top: true, project: "Launch" }
		door.act({ command: "DocMove", input, key: "move" }, call)
		board.docs.edit("notes", "archived", false, true, person(BEA, NOW + 1), "gone")
		const undo = { command: "UndoSession", input: {}, key: "undo" } as const
		assert.include(door.act(undo, call).done, "Put back 0")
		assert.strictEqual(board.docs.get("plan")?.project, "p")
		board.docs.edit("notes", "archived", true, false, person(BEA, NOW + 2), "back")
		const reopened = makeDoor(makeBoard(sql), true)
		reopened.act(undo, call)
		assert.strictEqual(board.docs.get("plan")?.project, "p")
		assert.include(reopened.act({ ...undo, key: "again" }, call).done, "Put back 2")
		assert.strictEqual(board.docs.get("plan")?.home, "doc:notes")
	})

	it("keeps the later name, move and project of docs after reopening", () => {
		const { sql, board, door, call } = world()
		board.projects.create({ id: "p", title: "Launch" }, ada(6), "project")
		board.docs.create({ id: "plan", title: "Plan" }, ada(7), "plan")
		board.docs.create({ id: "notes", title: "Notes" }, ada(8), "notes")
		const commands = [
			{ command: "DocMove", input: { doc: "plan", top: true }, key: "move" },
			{ command: "DocRename", input: { doc: "plan", title: "Plan" }, key: "rename" },
			{ command: "DocSetProject", input: { doc: "notes", project: null }, key: "assign" },
		] as const
		const before = board.lastLine()
		for (const command of commands) {
			door.act(command, call)
		}
		assert.strictEqual(board.lastLine(), before)
		const bea = person(BEA, NOW + 1)
		board.docs.edit("plan", "home", null, "issue:i1", bea, "new-home")
		board.docs.edit("plan", "title", "Plan", "New plan", bea, "new-title")
		board.docs.edit("notes", "project", null, "p", bea, "new-project")
		const after = board.lastLine()
		const retried = makeDoor(makeBoard(sql), true).actMany({ commands }, call)
		assert.strictEqual(board.docs.get("plan")?.home, "issue:i1")
		assert.strictEqual(board.docs.get("plan")?.title, "New plan")
		assert.strictEqual(board.docs.get("notes")?.project, "p")
		assert.strictEqual(board.lastLine(), after)
		assert.deepStrictEqual(
			retried.map((line) => "doc" in line && line.doc),
			["plan", "plan", "notes"],
		)
	})

	it("keeps a teammate's project edits when unchanged values are retried by id", () => {
		const { sql, board, door, call } = world()
		const project = "project_launch"
		board.projects.create({ id: project, title: "Launch", target: 20_270_131 }, ada(6), "p")
		const commands = [
			{ command: "ProjectRename", input: { project, name: "Launch" }, key: "name" },
			{ command: "ProjectDescribe", input: { project, description: "" }, key: "description" },
			{ command: "ProjectSetStatus", input: { project, status: "backlog" }, key: "status" },
			{ command: "ProjectSetPriority", input: { project, priority: "none" }, key: "priority" },
			{ command: "ProjectSetLead", input: { project, lead: null }, key: "lead" },
			{ command: "ProjectSetTarget", input: { project, target: "2027-01-31" }, key: "target" },
			{ command: "ProjectSetStart", input: { project, start: null }, key: "start" },
		] as const
		const before = board.lastLine()
		for (const command of commands) {
			door.act(command, call)
		}
		assert.strictEqual(board.lastLine(), before)
		const bea = person(BEA, NOW + 1)
		board.projects.edit(project, "title", "Launch", "Rollout", bea, "new-name")
		board.projects.edit(project, "description", "", "Ship it", bea, "new-description")
		board.projects.edit(project, "status", "backlog", "started", bea, "new-status")
		board.projects.edit(project, "priority", "none", "high", bea, "new-priority")
		board.projects.edit(project, "lead", null, BEA, bea, "new-lead")
		const changed = board.projects.edit(project, "start", null, 20_270_210, bea, "new-start")
		const after = board.lastLine()
		const retried = makeDoor(makeBoard(sql), true).actMany({ commands }, call)
		assert.deepStrictEqual(board.projects.get(project), changed)
		assert.strictEqual(board.lastLine(), after)
		for (const line of retried) {
			assert.strictEqual("project" in line && line.project, "Rollout")
		}
	})

	const withDates = () => {
		const made = world()
		made.board.projects.create({ id: "p", title: "Launch" }, ada(6), "p")
		made.board.milestones.create({ id: "m", project: "p", name: "Beta" }, ada(7), "m")
		made.board.cycles.create(
			{ id: "c", name: "One", start: 20_270_101, end: 20_270_107 },
			ada(8),
			"c",
		)
		return made
	}

	it("replays renames before looking up the old cycle and milestone names, even if reused", () => {
		const { sql, board, door, call } = withDates()
		const cycle = {
			command: "CycleEdit",
			input: { cycle: "One", name: "Two", end: "2027-01-07" },
			key: "cycle",
		} as const
		const milestone = {
			command: "MilestoneEdit",
			input: { project: "Launch", milestone: "Beta", name: "Release", target: null },
			key: "milestone",
		} as const
		assert.throws(
			() => door.act({ ...cycle, input: { ...cycle.input, end: "2026-12-31" } }, call),
			"A cycle's last day",
		)
		door.act(cycle, call)
		door.act(milestone, call)
		assert.strictEqual(board.cycles.named("Two")?.id, "c")
		assert.strictEqual(board.milestones.named("p", "Release")?.id, "m")
		const retry = () =>
			makeDoor(makeBoard(sql), true).actMany({ commands: [cycle, milestone] }, call)
		const immediate = retry()
		const bea = person(BEA, NOW + 1)
		board.cycles.edit("c", "days", "20270101-20270107", "20270111-20270117", bea, "move")
		const other = board.cycles.create(
			{ id: "c2", name: "One", start: 20_270_101, end: 20_270_109 },
			bea,
			"new-cycle",
		)
		const beta = board.milestones.create(
			{ id: "m2", project: "p", name: "Beta", target: 20_270_315 },
			bea,
			"new-beta",
		)
		const after = board.lastLine()
		const later = retry()
		assert.deepStrictEqual(board.cycles.named("One"), other)
		assert.deepStrictEqual(board.milestones.named("p", "Beta"), beta)
		assert.strictEqual(board.lastLine(), after)
		for (const line of [...immediate, ...later]) {
			assert.include("done" in line ? line.done : "", "nothing new ran")
		}
	})

	it("keeps later dates on a retry of unchanged dates and refuses other targets", () => {
		const { sql, board, door, call } = withDates()
		const cycle = {
			command: "CycleEdit",
			input: { cycle: "One", end: "2027-01-07" },
			key: "cycle",
		} as const
		const milestone = {
			command: "MilestoneEdit",
			input: { project: "Launch", milestone: "Beta", target: null },
			key: "milestone",
		} as const
		const before = board.lastLine()
		door.act(cycle, call)
		door.act(milestone, call)
		assert.strictEqual(board.lastLine(), before)
		const bea = person(BEA, NOW + 1)
		board.cycles.edit("c", "days", "20270101-20270107", "20270101-20270109", bea, "extend")
		board.milestones.edit("m", "target", null, 20_270_315, bea, "due")
		const after = board.lastLine()
		const reopened = makeDoor(makeBoard(sql), true)
		reopened.act(cycle, call)
		reopened.act(milestone, call)
		assert.strictEqual(board.cycles.named("One")?.end, 20_270_109)
		assert.strictEqual(board.milestones.named("p", "Beta")?.target, 20_270_315)
		assert.strictEqual(board.lastLine(), after)
		assert.throws(
			() => reopened.act({ ...cycle, input: { ...cycle.input, cycle: "Two" } }, call),
			"Something else already has that id.",
		)
		assert.throws(
			() => reopened.act({ ...milestone, input: { ...milestone.input, project: "Other" } }, call),
			"Something else already has that id.",
		)
	})

	const withMessage = () => {
		const made = world()
		made.board.channels.create({ id: "c1", title: "launch" }, ada(6), "channel")
		const posted = made.door.act(
			{ command: "MessagePost", input: { channel: "launch", body: "Wait" }, key: "post" },
			made.call,
		)
		return { ...made, message: posted.message ?? "" }
	}

	it("keeps a later message edit when the original words are retried after reopening", () => {
		const { sql, board, door, call, message } = withMessage()
		const same = { command: "MessageEdit", input: { message, body: "Wait" }, key: "edit" } as const
		const before = board.lastLine()
		door.act(same, call)
		assert.strictEqual(board.lastLine(), before)
		door.act({ ...same, input: { message, body: "Ship it" }, key: "later" }, call)
		const after = board.lastLine()
		const reopened = makeDoor(makeBoard(sql), true)
		const [retried] = reopened.actMany({ commands: [same] }, call)
		assert.strictEqual(board.messages.get(message)?.body, "Ship it")
		assert.strictEqual(board.lastLine(), after)
		assert.strictEqual(retried !== undefined && "message" in retried && retried.message, message)
		assert.throws(
			() => reopened.act({ ...same, input: { message: "other", body: "Wait" } }, call),
			"Something else already has that id.",
		)
	})

	for (const pinned of [true, false]) {
		it(`keeps a teammate's change after retrying MessagePin pinned=${pinned}`, () => {
			const { sql, board, door, call, message } = withMessage()
			if (pinned) {
				board.pins.set(message, true, ada(NOW), "first")
			}
			const same = {
				command: "MessagePin",
				input: { message: ` ${message} `, pinned },
				key: "pin",
			} as const
			const before = board.lastLine()
			door.act(same, call)
			assert.strictEqual(board.lastLine(), before)
			board.pins.set(message, !pinned, person(BEA, NOW + 1), "later")
			const after = board.lastLine()
			const reopened = makeDoor(makeBoard(sql), true)
			const retry = reopened.act({ ...same, input: { message, pinned } }, call)
			assert.strictEqual(board.pins.pinned(message), !pinned)
			assert.strictEqual(board.lastLine(), after)
			assert.strictEqual(retry.message, message)
			assert.include(retry.done, "nothing new ran")
		})
	}

	it("keeps the keys of refused edits and pins available for corrected calls", () => {
		const { board, door, call, message } = withMessage()
		board.messages.post(
			{ id: "other", homeType: "issue", home: "i1", body: "Bea" },
			person(BEA, 7),
			"other",
		)
		const edit = { command: "MessageEdit", key: "edit" } as const
		const pin = { command: "MessagePin", key: "pin" } as const
		assert.throws(
			() => door.act({ ...edit, input: { message: "other", body: "Bea" } }, call),
			"Only who wrote a message can change it.",
		)
		assert.throws(
			() => door.act({ ...pin, input: { message: "other", pinned: true } }, call),
			"There's no such message in a channel.",
		)
		door.act({ ...edit, input: { message, body: "Ship it" } }, call)
		door.act({ ...pin, input: { message, pinned: true } }, call)
		assert.strictEqual(board.messages.get(message)?.body, "Ship it")
		assert.isTrue(board.pins.pinned(message))
	})

	for (const command of ["IssueArchive", "IssueRestore"] as const) {
		it(`keeps an accepted ${command} after reopening, with no history or cached answer`, () => {
			const { sql, board, door, call } = world()
			const input = { issue: "KIR-1" }
			const another = command === "IssueArchive" ? "IssueRestore" : "IssueArchive"
			if (command === "IssueArchive") {
				door.act({ command, input, key: "first" }, call)
			}
			const same = { command, input, key: "already" }
			const before = board.lastLine()
			door.act(same, call)
			assert.strictEqual(board.lastLine(), before)
			door.act({ command: another, input, key: "later" }, call)
			const after = board.lastLine()
			const reopened = makeDoor(makeBoard(sql), true)
			const [retried] = reopened.actMany({ commands: [same] }, call)
			assert.include(
				retried !== undefined && "done" in retried ? retried.done : "",
				"nothing new ran",
			)
			assert.strictEqual(board.lastLine(), after)
			assert.strictEqual(board.issues.get("i1")?.archived, command === "IssueRestore")
			// the key is of that one call: not of another command or another issue
			const taken = "Something else already has that id."
			assert.throws(() => reopened.act({ ...same, command: another }, call), taken)
			assert.throws(() => reopened.act({ ...same, input: { issue: "KIR-2" } }, call), taken)
			reopened.act({ ...same, key: "new" }, call)
			assert.isAbove(board.lastLine(), after)
			// a teammate it acts for has keys of their own: under the same one, theirs is a call that runs
			reopened.act({ command: another, input, key: "back" }, call)
			const back = board.lastLine()
			reopened.act(same, { ...call, actor: { ...call.actor, for: BEA } })
			assert.isAbove(board.lastLine(), back)
		})
	}

	for (const each of CASES) {
		it(`${each.name}: answers without a refusal and writes nothing more, whatever became of its state`, () => {
			const made = world()
			const first = each.call(made)
			assert.isTrue(Result.isSuccess(first), `${each.name} ran the first time`)
			each.change(made)
			const lines = made.board.lastLine()
			const again = each.call(made)
			assert.isTrue(
				Result.isSuccess(again),
				`${each.name} again: ${Result.isFailure(again) ? JSON.stringify(again.failure) : ""}`,
			)
			assert.strictEqual(made.board.lastLine(), lines, `${each.name} wrote nothing more`)
		})
	}
})
