import { readdirSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { assert, describe, it } from "@effect/vitest"
import { TASKS, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import type {
	EventFilter,
	HistoryReader,
	HistoryRecordFilter,
	Page,
	TraceDirection,
} from "@kira/core/History/HistoryReader"
import { historyPlanOf, HISTORY_VERSION } from "@kira/core/History/HistoryRow"
import type { HistoryInput } from "@kira/core/History/HistoryRow"
import { HistoryStore, makeHistoryInMemory, recordHistory } from "@kira/core/History/HistoryStore"
import { ProjectId } from "@kira/core/Project/Project.id"
import { KiraAggregates, KiraOpposites } from "@kira/domain/Kira.apps"
import { shardOf } from "@kira/kit/Reaction"
import { personOnScreen, reactionStamp } from "@kira/kit/Stamp"
import type { Stamp } from "@kira/kit/Stamp"
import { TaskAssigned } from "@kira/tasks/TaskAssign.command"
import { TaskFiled } from "@kira/tasks/TaskFile.command"
import { TaskProjectSet } from "@kira/tasks/TaskSetProject.command"
import { TaskStatusSet } from "@kira/tasks/TaskSetStatus.command"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import { historyStoreOver } from "../src/HistoryDatabase.ts"
import { historyReaderOver, REACHED } from "../src/HistoryReads.ts"

const DIR = new URL("../history/", import.meta.url)

const migrated = () => {
	const db = new DatabaseSync(":memory:")
	for (const file of readdirSync(DIR).toSorted()) {
		db.exec(readFileSync(new URL(file, DIR), "utf8"))
	}
	return db
}

const sqlStore = (db: DatabaseSync) =>
	historyStoreOver((statements) =>
		Effect.sync(() => {
			db.exec("BEGIN")
			for (const statement of statements) {
				db.prepare(statement.sql).run(...statement.binds)
			}
			db.exec("COMMIT")
		}),
	)

/** The D1 reader's SQL on SQLite. */
const sqlReader = (db: DatabaseSync) =>
	historyReaderOver((sql, binds) => Effect.sync(() => db.prepare(sql).all(...binds)))

const plan = historyPlanOf(KiraAggregates, KiraOpposites)

const deliver = (store: HistoryStore["Service"], inputs: ReadonlyArray<HistoryInput>) =>
	Effect.gen(function* () {
		const handle = yield* recordHistory(plan, HISTORY_VERSION)
		yield* handle(inputs)
	}).pipe(Effect.provideService(HistoryStore, store))

const ada = Email.make("ada@example.com")
const grace = Email.make("grace@example.com")
const stamp = personOnScreen(ada)
const launch = ProjectId.make("project_launch")
const text = (record: string, digest: string) => ({ subject: record, box: `text.${digest}` })

const input = (stream: string, seq: number, event: { readonly _tag: string }): HistoryInput => {
	const id = stream.slice(stream.indexOf("/") + 1)
	return {
		key: shardOf(id),
		event,
		envelope: { id, stream, seq, at: DateTime.makeUnsafe(1_700_000_000_000 + seq * 1000) },
		position: 0,
	}
}

const filed = (task: string, number: number, by: Stamp) =>
	new TaskFiled({
		counter: TASKS,
		number,
		title: text(task, "t"),
		description: text(task, "d"),
		status: "backlog",
		priority: "none",
		assignee: null,
		stamp: by,
	})

/**
 * A small workspace: task_1 is filed, a reaction assigns it, another puts it
 * in a project; task_2 is filed from outside, done and undone. Each shard
 * numbers its inputs from 1, as a projection's input log does.
 */
const workspace = (): ReadonlyArray<HistoryInput> => {
	const outside: Stamp = { ...personOnScreen(grace), outside: true }
	const inputs = [
		input(`Counter/${TASKS}`, 1, new NumberTaken({ from: 0, to: 2, stamp })),
		input("Task/task_1", 1, filed("task_1", 1, stamp)),
		input(
			"Task/task_1",
			2,
			new TaskAssigned({ from: null, to: ada, stamp: reactionStamp(stamp, "Task/task_1:1") }),
		),
		input(
			"Task/task_1",
			3,
			new TaskProjectSet({ from: null, to: launch, stamp: reactionStamp(stamp, "Task/task_1:2") }),
		),
		input("Task/task_2", 1, filed("task_2", 2, outside)),
		input("Task/task_2", 2, new TaskStatusSet({ from: "backlog", to: "done", stamp })),
		input(
			"Task/task_2",
			3,
			new TaskStatusSet({
				from: "done",
				to: "backlog",
				stamp: { ...stamp, undoes: "Task/task_2:2" },
			}),
		),
	]
	const taken = new Map<string, number>()
	return inputs.map((one) => {
		const position = (taken.get(one.key) ?? 0) + 1
		taken.set(one.key, position)
		return { ...one, position }
	})
}

/** History written by both stores, and both readers over it. */
const both = Effect.gen(function* () {
	const db = migrated()
	const memory = makeHistoryInMemory()
	yield* deliver(sqlStore(db), workspace())
	yield* deliver(memory.store, workspace())
	return { sql: sqlReader(db), memory: memory.reader }
})

/** Every page of a read, following its cursors. */
const allPages = <Row>(
	read: (after: string | undefined) => Effect.Effect<Page<Row>>,
): Effect.Effect<ReadonlyArray<ReadonlyArray<Row>>> =>
	Effect.gen(function* () {
		const pages: Array<ReadonlyArray<Row>> = []
		let after: string | undefined
		do {
			const page = yield* read(after)
			pages.push(page.entries)
			after = page.cursor ?? undefined
		} while (after !== undefined)
		return pages
	})

const events = (reader: HistoryReader["Service"], filter: EventFilter, take = 2) =>
	allPages((after) => reader.events(filter, { after, take }))
const trace = (reader: HistoryReader["Service"], from: string, direction: TraceDirection) =>
	allPages((after) => reader.trace(from, direction, { after, take: 1 }))
const records = (reader: HistoryReader["Service"], filter: HistoryRecordFilter) =>
	allPages((after) => reader.records(filter, { after, take: 1 }))

const ids = (pages: ReadonlyArray<ReadonlyArray<{ readonly id: string }>>) =>
	pages.map((page) => page.map((row) => row.id))

const steps = (pages: ReadonlyArray<ReadonlyArray<{ depth: number; event: { id: string } }>>) =>
	pages.flat().map((step) => [step.depth, step.event.id])

const recordsOf = (pages: ReadonlyArray<ReadonlyArray<{ record: string }>>) =>
	pages.flat().map((row) => row.record)

describe("History's reads in SQL answer as the reader in memory does", () => {
	it.effect("events, by every filter, page by page", () =>
		Effect.gen(function* () {
			const { sql, memory } = yield* both
			const filters: ReadonlyArray<EventFilter> = [
				{},
				{ record: "task_2" },
				{ member: grace },
				{ member: ada },
				{ from: 1_700_000_002_000, to: 1_700_000_003_000 },
				{ undoes: "Task/task_2:2" },
				{ undo: true },
				{ undo: false },
				{ session: "nobody" },
				{ run: "nobody" },
			]
			for (const filter of filters) {
				assert.deepStrictEqual(
					yield* events(sql, filter),
					yield* events(memory, filter),
					JSON.stringify(filter),
				)
			}
			assert.deepStrictEqual(ids(yield* events(sql, { record: "task_2" })), [
				["Task/task_2:3", "Task/task_2:2"],
				["Task/task_2:1"],
			])
			assert.deepStrictEqual(ids(yield* events(sql, { member: grace })), [["Task/task_2:1"]])
			const done = (yield* sql.events({ record: "task_2" }, { after: undefined, take: 3 })).entries
			assert.deepInclude(done[1], { opposite: "TaskSetStatus", undoneBy: "Task/task_2:3" })
			assert.deepInclude(done[0], { undoneBy: null })
		}),
	)

	it.effect("a trace follows cause both ways", () =>
		Effect.gen(function* () {
			const { sql, memory } = yield* both

			assert.deepStrictEqual(steps(yield* trace(sql, "Task/task_1:3", "back")), [
				[1, "Task/task_1:2"],
				[2, "Task/task_1:1"],
			])
			assert.deepStrictEqual(steps(yield* trace(sql, "Task/task_1:1", "forward")), [
				[1, "Task/task_1:2"],
				[2, "Task/task_1:3"],
			])
			for (const [from, direction] of [
				["Task/task_1:3", "back"],
				["Task/task_1:1", "forward"],
				["Task/task_2:1", "forward"],
				["Task/task_2:1", "back"],
			] as const) {
				assert.deepStrictEqual(
					yield* trace(sql, from, direction),
					yield* trace(memory, from, direction),
				)
			}
		}),
	)

	it.effect("records by type, project, home and outside, in both orders, and their count", () =>
		Effect.gen(function* () {
			const { sql, memory } = yield* both
			const filters: ReadonlyArray<HistoryRecordFilter> = [
				{ type: "Task" },
				{ type: "Task", order: "created" },
				{ type: "Task", project: launch },
				{ type: "Task", project: null },
				{ type: "Task", outside: true },
				{ type: "Task", outside: false },
				{ type: "Task", home: "task_1" },
				{ type: "Counter" },
			]
			for (const filter of filters) {
				const [fromSql, fromMemory] = [yield* records(sql, filter), yield* records(memory, filter)]
				assert.deepStrictEqual(fromSql, fromMemory, JSON.stringify(filter))
				assert.strictEqual(yield* sql.countRecords(filter), fromSql.flat().length)
				assert.strictEqual(yield* memory.countRecords(filter), fromSql.flat().length)
			}

			assert.deepStrictEqual(recordsOf(yield* records(sql, { type: "Task", project: launch })), [
				"task_1",
			])
			assert.deepStrictEqual(recordsOf(yield* records(sql, { type: "Task", outside: true })), [
				"task_2",
			])
			assert.deepStrictEqual(yield* sql.record("task_1"), yield* memory.record("task_1"))
		}),
	)

	it.effect("how far History has come: every input over its shards, growing with each", () =>
		Effect.gen(function* () {
			const { sql, memory } = yield* both
			assert.strictEqual(yield* sql.reached, workspace().length)
			assert.strictEqual(yield* memory.reached, workspace().length)
			const db = migrated()
			assert.strictEqual(yield* sqlReader(db).reached, 0)
			// One step down the shard index for each shard: never a scan of the table.
			const plan = db
				.prepare(`EXPLAIN QUERY PLAN ${REACHED}`)
				.all(...Array.from({ length: 16 }, (_, shard) => `shard-${shard}`))
				.map((row) => String(row["detail"]))
			assert.isTrue(
				plan.every((detail) => !/^SCAN history_events\b/u.test(detail)),
				plan.join("; "),
			)
			assert.isTrue(
				plan.some((detail) => detail.includes("history_events_shard")),
				plan.join("; "),
			)
		}),
	)
})
