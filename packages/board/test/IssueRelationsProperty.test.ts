import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import type { Backup } from "../src/Backup.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { copiesOf } from "./sqlite.ts"

// What people do to issues every day beyond their words and status: label them, give them a
// milestone, mark them a duplicate, put them under another, hand them to a bot, move them to
// another project one at a time or a whole project's at once. Whatever the run, a command sent
// again with its key changes nothing, undoing every change gives back what was there, and the
// issues stay what the board promises: no issue is its own ancestor, a sub-issue is in its parent's project, a milestone is of the
// issue's own project, a duplicate says what it duplicates, and a delegate is a bot.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const MINUTE = 60_000
const START = 100 * MINUTE

/** Two projects, each with a milestone; two labels; a bot; four issues, one under another. */
const fresh = copiesOf((sql) => {
	const board = makeBoard(sql)
	const ada = person(ADA, 1)
	board.people.join(ADA, "Ada", ada)
	board.people.invite(BEN, ada)
	board.people.join(BEN, "Ben", person(BEN, 2))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada, null)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.projects.create({ id: "p0", title: "Launch" }, ada, "p0")
	board.projects.create({ id: "p1", title: "Web" }, ada, "p1")
	board.milestones.create({ id: "m0", project: "p0", name: "Alpha" }, ada, "m0")
	board.milestones.create({ id: "m1", project: "p1", name: "Beta" }, ada, "m1")
	board.labels.create({ id: "l0", name: "bug" }, ada, "l0")
	board.labels.create({ id: "l1", name: "design" }, ada, "l1")
	board.issues.file({ id: "i0", title: "Plan", project: "p0" }, ada, "i0")
	board.issues.file({ id: "i1", title: "Build", parent: "i0" }, ada, "i1")
	board.issues.file({ id: "i2", title: "Ship", project: "p1" }, ada, "i2")
	board.issues.file({ id: "i3", title: "Loose" }, ada, "i3")
})

const IDS = ["i0", "i1", "i2", "i3"] as const
const Which = Schema.Literals(IDS)
const Command = Schema.Union([
	Schema.TaggedStruct("Labels", {
		which: Which,
		to: Schema.Literals(["", "l0", "l1", "l0,l1"]),
	}),
	Schema.TaggedStruct("Milestone", {
		which: Which,
		to: Schema.NullOr(Schema.Literals(["m0", "m1"])),
	}),
	Schema.TaggedStruct("Duplicate", { which: Which, of: Which }),
	Schema.TaggedStruct("NotDuplicate", { which: Which }),
	Schema.TaggedStruct("Parent", { which: Which, to: Schema.NullOr(Which) }),
	Schema.TaggedStruct("Delegate", { which: Which, to: Schema.NullOr(Schema.Literal(MAX)) }),
	Schema.TaggedStruct("Project", {
		which: Which,
		to: Schema.NullOr(Schema.Literals(["p0", "p1"])),
	}),
	Schema.TaggedStruct("MoveProject", {
		from: Schema.Literals(["p0", "p1"]),
		to: Schema.Literals(["p0", "p1"]),
	}),
	Schema.TaggedStruct("ArchiveLabel", { which: Schema.Literals(["l0", "l1"]), on: Schema.Boolean }),
	Schema.TaggedStruct("ArchiveMilestone", {
		which: Schema.Literals(["m0", "m1"]),
		on: Schema.Boolean,
	}),
	Schema.TaggedStruct("Archive", { which: Which, on: Schema.Boolean }),
])
const Step = Schema.Struct({
	command: Command,
	by: Schema.Literals([ADA, BEN]),
	minutes: Schema.Literals([0, 1, 30]),
})
const Steps = Schema.Array(Step).check(Schema.isMinLength(1), Schema.isMaxLength(10))

/** What a step asks of the board, read once, so that sent again it is the same words. */
const asked = (board: Board, { command, by }: typeof Step.Type, at: number, key: string) => {
	const actor = person(by, at)
	const edit = (
		id: string,
		field: Exclude<Parameters<Board["issues"]["edit"]>[1], "labels">,
		to: string | null,
	) => {
		const was = board.issues.get(id)?.[field] ?? null
		return () => void board.issues.edit(id, field, was, to, actor, key)
	}
	switch (command._tag) {
		case "Labels": {
			const was = JSON.stringify(board.issues.get(command.which)?.labels ?? [])
			return () =>
				void board.issues.edit(
					command.which,
					"labels",
					was,
					JSON.stringify(command.to === "" ? [] : command.to.split(",")),
					actor,
					key,
				)
		}
		case "Milestone":
			return edit(command.which, "milestone", command.to)
		case "Duplicate":
			return edit(command.which, "original", command.of)
		case "NotDuplicate":
			return edit(command.which, "original", null)
		case "Parent":
			return edit(command.which, "parent", command.to)
		case "Delegate":
			return edit(command.which, "delegate", command.to)
		case "Project":
			return edit(command.which, "project", command.to)
		case "MoveProject": {
			const moved = board.issues
				.list({ project: command.from }, { take: 100 })
				.entries.map((issue) => [issue.id, issue.project] as const)
			return () => {
				// each issue is its own change, as a person's bulk move sends it: one refused, the others go
				for (const [id, was] of moved) {
					did(() => void board.issues.edit(id, "project", was, command.to, actor, `${key}:${id}`))
				}
			}
		}
		case "ArchiveLabel": {
			const was = board.labels.get(command.which)?.archived ?? false
			return () => void board.labels.edit(command.which, "archived", was, command.on, actor, key)
		}
		case "ArchiveMilestone": {
			const was = board.milestones.get(command.which)?.archived ?? false
			return () =>
				void board.milestones.edit(command.which, "archived", was, command.on, actor, key)
		}
		case "Archive": {
			const was = board.issues.get(command.which)?.archived ?? false
			return () => void board.issues.edit(command.which, "archived", was, command.on, actor, key)
		}
	}
}

/** Whether the board did it. A refusal is an answer; anything else thrown is a fault. */
const did = (work: () => void): boolean => {
	try {
		work()
		return true
	} catch (error) {
		if (isRefused(error)) {
			return false
		}
		throw error
	}
}

/** Runs the steps on a board of its own; `after` sees each command, done or refused. */
const run = (
	steps: ReadonlyArray<typeof Step.Type>,
	after: (board: Board, again: () => void, done: boolean) => void = () => undefined,
) => {
	const board = makeBoard(fresh())
	const from = board.records.lastLine()
	let at = START
	for (const [index, step] of steps.entries()) {
		at += step.minutes * MINUTE
		const work = asked(board, step, at, `k${index}`)
		after(board, work, did(work))
	}
	return { board, from, at }
}

/** What the issues must be, whatever was done to them. */
const assertSound = (board: Board) => {
	const held = IDS.map((id) => board.issues.get(id)).flatMap((issue) =>
		issue === undefined ? [] : [issue],
	)
	for (const issue of held) {
		const seen = new Set<string>()
		let at: string | null = issue.id
		while (at !== null) {
			assert.isFalse(seen.has(at), `${issue.id} is its own ancestor`)
			seen.add(at)
			at = board.issues.get(at)?.parent ?? null
		}
		if (issue.parent !== null) {
			assert.strictEqual(
				issue.project,
				board.issues.get(issue.parent)?.project,
				`${issue.id} is in another project than its parent`,
			)
		}
		if (issue.milestone !== null) {
			assert.strictEqual(
				board.milestones.get(issue.milestone)?.project,
				issue.project,
				`${issue.id} has a milestone of another project`,
			)
		}
		if (issue.original !== null) {
			assert.strictEqual(issue.status, "duplicate", `${issue.id} names an original and is not one`)
		}
	}
}

const RECORDS = ["issues", "labels", "milestones"] as const
/** The records a backup holds, each without when it last changed. */
const recordsOf = (held: Backup, only: (id: string) => boolean) =>
	Object.fromEntries(
		RECORDS.map((table) => [
			table,
			(held.tables[table] ?? [])
				.filter((row) => only(String(row["id"])))
				.map(({ updated_at: _changed, ...row }) => row),
		]),
	)

describe("any run of everyday changes to issues", () => {
	it.prop(
		"leaves the issues sound, and changes nothing when one is sent again with its key or refused",
		[Steps],
		([steps]) => {
			let before: Backup | undefined
			run(steps, (board, again, done) => {
				assertSound(board)
				const now = board.backup()
				if (done) {
					assert.isTrue(did(again))
					assert.deepStrictEqual(board.backup(), now)
				} else if (before !== undefined) {
					assert.deepStrictEqual(now, before)
				}
				before = now
			})
		},
		{ arbitrary: { runs: 100 } },
	)

	it.prop(
		"is taken back by undoing every change, the last one first",
		[Steps],
		([steps]) => {
			const start = makeBoard(fresh()).backup()
			const { board, from, at } = run(steps)
			const lines = (board.backup().tables["changes"] ?? [])
				.map((line) => Number(line["seq"]))
				.filter((seq) => seq > from)
				.toReversed()
			for (const seq of lines) {
				board.undo(seq, person(ADA, at + MINUTE), `undo${seq}`)
			}
			assert.deepStrictEqual(
				recordsOf(board.backup(), () => true),
				recordsOf(start, () => true),
			)
		},
		{ arbitrary: { runs: 100 } },
	)

	// found by the run above at release cut 56: a duplicate of an issue that was archived since
	// is a state reached by the rules, so undoing the move off it must be able to put it back
	it("puts a duplicate back on an original that was archived since, and undoes whole", () => {
		const start = makeBoard(fresh()).backup()
		const { board, from, at } = run([
			{ command: { _tag: "Duplicate", which: "i3", of: "i2" }, by: BEN, minutes: 0 },
			{ command: { _tag: "Archive", which: "i2", on: true }, by: BEN, minutes: 0 },
			{ command: { _tag: "Duplicate", which: "i3", of: "i1" }, by: BEN, minutes: 30 },
		])
		const lines = (board.backup().tables["changes"] ?? [])
			.map((line) => Number(line["seq"]))
			.filter((seq) => seq > from)
			.toReversed()
		for (const seq of lines) {
			board.undo(seq, person(ADA, at + MINUTE), `undo${seq}`)
		}
		assert.deepStrictEqual(
			recordsOf(board.backup(), () => true),
			recordsOf(start, () => true),
		)
	})

	// found by the run above: unmarking an issue that is no duplicate put its status back to
	// Backlog with no line, so undoing the move before it was refused as changed since
	it("leaves a status as it is when an issue that is no duplicate is unmarked, and undoes whole", () => {
		const start = makeBoard(fresh()).backup()
		const { board, from, at } = run([
			{ command: { _tag: "Delegate", which: "i1", to: MAX }, by: BEN, minutes: 0 },
			{ command: { _tag: "NotDuplicate", which: "i1" }, by: BEN, minutes: 0 },
		])
		assert.strictEqual(board.issues.get("i1")?.status, "in_progress")
		const lines = (board.backup().tables["changes"] ?? [])
			.map((line) => Number(line["seq"]))
			.filter((seq) => seq > from)
			.toReversed()
		for (const seq of lines) {
			board.undo(seq, person(ADA, at + MINUTE), `undo${seq}`)
		}
		assert.deepStrictEqual(
			recordsOf(board.backup(), () => true),
			recordsOf(start, () => true),
		)
	})
})
