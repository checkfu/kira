import { readdirSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { assert, describe, it } from "@effect/vitest"
import { TASKS, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { historyPlanOf, HISTORY_VERSION } from "@kira/core/History/HistoryRow"
import type { HistoryInput } from "@kira/core/History/HistoryRow"
import { HistoryStore, makeHistoryInMemory, recordHistory } from "@kira/core/History/HistoryStore"
import { ProjectId } from "@kira/core/Project/Project.id"
import { KiraAggregates, KiraOpposites } from "@kira/domain/Kira.apps"
import { shardOf } from "@kira/kit/Reaction"
import { personOnScreen } from "@kira/kit/Stamp"
import type { Stamp } from "@kira/kit/Stamp"
import { TaskArchived } from "@kira/tasks/TaskArchive.command"
import { TaskFiled } from "@kira/tasks/TaskFile.command"
import { TaskRenamed } from "@kira/tasks/TaskRename.command"
import { TaskProjectSet } from "@kira/tasks/TaskSetProject.command"
import { TaskStatusSet } from "@kira/tasks/TaskSetStatus.command"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import { historyStoreOver } from "../src/HistoryDatabase.ts"
import type { Statement } from "../src/HistoryDatabase.ts"

const DIR = new URL("../history/", import.meta.url)

/** History's database with every migration applied, as a deploy leaves it. */
const migrated = () => {
	const db = new DatabaseSync(":memory:")
	for (const file of readdirSync(DIR).toSorted()) {
		db.exec(readFileSync(new URL(file, DIR), "utf8"))
	}
	return db
}

/** The D1 store's SQL on SQLite: each call one transaction, as a D1 batch is. */
const sqlStore = (db: DatabaseSync, refuse: (statement: Statement) => boolean = () => false) =>
	historyStoreOver((statements) =>
		Effect.sync(() => {
			db.exec("BEGIN")
			try {
				for (const statement of statements) {
					if (refuse(statement)) {
						throw new Error("refused")
					}
					db.prepare(statement.sql).run(...statement.binds)
				}
				db.exec("COMMIT")
			} catch (error) {
				db.exec("ROLLBACK")
				throw error
			}
		}),
	)

const tables = (db: DatabaseSync) => ({
	events: db.prepare("SELECT * FROM history_events ORDER BY record, seq").all(),
	records: db.prepare("SELECT * FROM history_records ORDER BY record").all(),
})

const plan = historyPlanOf(KiraAggregates, KiraOpposites)

/** Deliver inputs to History's handler, one batch, against a store. */
const deliver = (store: HistoryStore["Service"], inputs: ReadonlyArray<HistoryInput>) =>
	Effect.gen(function* () {
		const handle = yield* recordHistory(plan, HISTORY_VERSION)
		yield* handle(inputs)
	}).pipe(Effect.provideService(HistoryStore, store))

const ada = Email.make("ada@example.com")
const stamp = personOnScreen(ada)
const launch = ProjectId.make("project_launch")
const text = (record: string, digest: string) => ({ subject: record, box: `text.${digest}` })

const input = (
	stream: string,
	seq: number,
	event: { readonly _tag: string },
	position = seq,
): HistoryInput => {
	const id = stream.slice(stream.indexOf("/") + 1)
	return {
		key: shardOf(id),
		event,
		envelope: { id, stream, seq, at: DateTime.makeUnsafe(1_700_000_000_000 + seq * 1000) },
		position,
	}
}

/** A task's life: filed, put in a project, renamed, done, archived; and the counter it took a number from. */
const life = (): ReadonlyArray<HistoryInput> => {
	const task = "task_1"
	const stream = `Task/${task}`
	const filed = new TaskFiled({
		counter: TASKS,
		number: 1,
		title: text(task, "a"),
		description: text(task, "b"),
		status: "backlog",
		priority: "none",
		assignee: null,
		stamp,
	})
	const undo: Stamp = { ...stamp, undoes: `${stream}:4` }
	return [
		input(`Counter/${TASKS}`, 1, new NumberTaken({ from: 0, to: 1, stamp })),
		input(stream, 1, filed),
		input(stream, 2, new TaskProjectSet({ from: null, to: launch, stamp })),
		input(stream, 3, new TaskRenamed({ from: text(task, "a"), to: text(task, "c"), stamp })),
		input(stream, 4, new TaskStatusSet({ from: "backlog", to: "done", stamp })),
		input(stream, 5, new TaskStatusSet({ from: "done", to: "backlog", stamp: undo })),
		input(stream, 6, new TaskArchived({ stamp })),
	]
}

/** A few orders of the same inputs: reversed, and shuffled by fixed seeds. */
const reorderings = <A>(items: ReadonlyArray<A>): ReadonlyArray<ReadonlyArray<A>> => {
	const shuffled = (seed: number) => {
		const out = [...items]
		let state = seed
		for (let i = out.length - 1; i > 0; i--) {
			state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
			const j = state % (i + 1)
			;[out[i], out[j]] = [out[j]!, out[i]!]
		}
		return out
	}
	return [items.toReversed(), shuffled(1), shuffled(7), shuffled(42)]
}

const sorted = <A>(rows: ReadonlyMap<string, A>) =>
	[...rows].toSorted(([a], [b]) => a.localeCompare(b))

describe("HistoryRowsOnlyMoveForward", () => {
	it.effect("the same events delivered twice leave History unchanged", () =>
		Effect.gen(function* () {
			const db = migrated()
			const store = sqlStore(db)
			yield* deliver(store, life())
			const once = tables(db)
			yield* deliver(store, life())
			for (const one of life()) {
				yield* deliver(store, [one])
			}
			assert.deepStrictEqual(tables(db), once)
			assert.strictEqual(once.events.length, 7)
			assert.strictEqual(once.records.length, 2)
		}),
	)

	it.effect("events delivered out of order leave History as in order", () =>
		Effect.gen(function* () {
			const db = migrated()
			yield* deliver(sqlStore(db), life())
			const inOrder = tables(db)
			for (const order of reorderings(life())) {
				const other = migrated()
				for (const one of order) {
					yield* deliver(sqlStore(other), [one])
				}
				assert.deepStrictEqual(tables(other), inOrder)
			}
		}),
	)

	it.effect("a record's row is at its highest event number, with its project", () =>
		Effect.gen(function* () {
			const db = migrated()
			for (const one of life().toReversed()) {
				yield* deliver(sqlStore(db), [one])
			}
			const row = db.prepare("SELECT * FROM history_records WHERE record = 'task_1'").get()
			assert.deepInclude(row, {
				type: "Task",
				top: "task_1",
				seq: 6,
				event: "TaskArchived",
				created_seq: 1,
				project: launch,
				project_seq: 2,
				project_of_record: null,
			})
		}),
	)

	it.effect("the store in memory keeps the same rules", () =>
		Effect.gen(function* () {
			const inOrder = makeHistoryInMemory()
			yield* deliver(inOrder.store, life())
			for (const order of [life(), ...reorderings(life())]) {
				const other = makeHistoryInMemory()
				for (const one of [...order, ...order]) {
					yield* deliver(other.store, [one])
				}
				assert.deepStrictEqual(sorted(other.records), sorted(inOrder.records))
				assert.deepStrictEqual(sorted(other.events), sorted(inOrder.events))
			}
		}),
	)
})

describe("an event's row", () => {
	it.effect("holds the stamp, its opposite, what undid it, and references, never text", () =>
		Effect.gen(function* () {
			const db = migrated()
			yield* deliver(sqlStore(db), life())
			const row = (seq: number) =>
				db.prepare("SELECT * FROM history_events WHERE record = 'task_1' AND seq = ?").get(seq)
			assert.deepInclude(row(1), {
				id: "Task/task_1:1",
				name: "TaskFiled",
				type: "Task",
				stamp_by: ada,
				stamp_kind: "person",
				stamp_for: ada,
				door: "screen",
				hops: 0,
				outside: 0,
				opposite: "TaskArchive",
				payload: JSON.stringify({ texts: { title: "text.a", description: "text.b" } }),
				problem: null,
			})
			assert.deepInclude(row(3), {
				payload: JSON.stringify({ from: "text.a", to: "text.c" }),
			})
			assert.deepInclude(row(4), {
				opposite: "TaskSetStatus",
				undone_by: "Task/task_1:5",
				payload: JSON.stringify({ from: "backlog", to: "done" }),
			})
			const counter = db.prepare("SELECT opposite FROM history_events WHERE type = 'Counter'").get()
			assert.match(String(counter?.["opposite"]), /^cannot: /u)
		}),
	)

	it.effect("keeps no text a box holds before it is sealed", () =>
		Effect.gen(function* () {
			const db = migrated()
			const plain = { subject: "task_2", box: "plain:Fix the sidebar" }
			yield* deliver(sqlStore(db), [
				input("Task/task_2", 1, new TaskRenamed({ from: plain, to: plain, stamp })),
			])
			const row = db.prepare("SELECT payload FROM history_events").get()
			assert.strictEqual(row?.["payload"], JSON.stringify({ from: null, to: null }))
		}),
	)
})

describe("ABadEventNeverStopsHistory", () => {
	const bad = { _tag: "TaskPlanted", stamp }

	it.effect(
		"an event History cannot record is written as could not record, and later ones still are",
		() =>
			Effect.gen(function* () {
				const db = migrated()
				const store = sqlStore(db)
				const [first, second, ...rest] = life().slice(1)
				yield* deliver(store, [first!, input("Task/task_1", 2, bad), ...rest])
				const planted = db.prepare("SELECT * FROM history_events WHERE seq = 2").get()
				assert.deepInclude(planted, {
					name: "TaskPlanted",
					problem: "TaskPlanted names no opposite",
					stamp_by: null,
					payload: null,
				})
				assert.strictEqual(
					db.prepare("SELECT COUNT(*) AS n FROM history_events WHERE problem IS NULL").get()?.["n"],
					5,
				)
				// Recorded once it can be: the good row takes the bad one's place, and a bad one never takes a good one's.
				yield* deliver(store, [second!])
				yield* deliver(store, [input("Task/task_1", 2, bad)])
				assert.deepInclude(db.prepare("SELECT * FROM history_events WHERE seq = 2").get(), {
					name: "TaskProjectSet",
					problem: null,
				})
			}),
	)

	it.effect(
		"an event the store refuses is written as could not record, and the rest of its batch still is",
		() =>
			Effect.gen(function* () {
				const db = migrated()
				const store = sqlStore(
					db,
					// the event's own row, not the "could not record" row that takes its place
					(statement) =>
						statement.sql.startsWith("INSERT INTO history_events") &&
						statement.binds[2] === "Task/task_1:3" &&
						statement.binds.at(-1) === null,
				)
				yield* deliver(store, life())
				assert.deepInclude(
					db.prepare("SELECT * FROM history_events WHERE seq = 3 AND record = 'task_1'").get(),
					{
						name: "TaskRenamed",
						problem: "the store refused its row",
					},
				)
				assert.strictEqual(
					db.prepare("SELECT COUNT(*) AS n FROM history_events WHERE problem IS NULL").get()?.["n"],
					6,
				)
			}),
	)
})
