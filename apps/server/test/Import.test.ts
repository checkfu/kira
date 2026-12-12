import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import { rows } from "@kira/board/Sql"
import type { Sql } from "@kira/board/Sql"
import type { Paged } from "@kira/board/TrackerImport"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { DatabaseSync } from "node:sqlite"
import { CONFIRM_WITHIN, keyName, makeImportJob, SourceError } from "../src/ImportJob.ts"
import type { JobStore, Next, SourcePage, TrackerSource } from "../src/ImportJob.ts"
import { makeImportRoutes } from "../src/ImportRoutes.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const KEY = "fake-tracker-key-7Q2"

const memory = () => {
	const database = new DatabaseSync(":memory:")
	const sql: Sql = {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
	return sql
}

const Table = Schema.Struct({ name: Schema.String })

/** Every row of every table, as text. */
const everything = (sql: Sql) =>
	JSON.stringify(
		rows(sql, Table, "SELECT name FROM sqlite_master WHERE type = 'table'").map((table) =>
			sql.all(`SELECT * FROM "${table.name}"`),
		),
	)

const PAGES: Readonly<Record<Paged, ReadonlyArray<SourcePage>>> = {
	projects: [
		{
			items: [
				{
					id: "p",
					name: "Launch",
					description: "",
					createdAt: 10,
					creatorId: "u1",
					leadId: "u1",
				},
			],
			next: null,
		},
	],
	issues: [
		{
			items: [
				{
					id: "1",
					key: "ENG-1",
					title: "First",
					description: "",
					createdAt: 20,
					creatorId: "u1",
					group: "started",
					priority: 1,
					assigneeId: "u1",
					projectId: "p",
					parentId: null,
					teamId: "t",
				},
			],
			next: "c1",
		},
		{
			items: [
				{
					id: "2",
					key: "ENG-2",
					title: "Second",
					description: "Theirs",
					createdAt: 30,
					creatorId: "u2",
					group: "backlog",
					priority: 0,
					assigneeId: null,
					projectId: null,
					parentId: "1",
					teamId: "t",
				},
			],
			next: null,
		},
	],
	comments: [{ items: [], next: null }],
	relations: [{ items: [], next: null }],
	updates: [{ items: [], next: null }],
	documents: [
		{
			items: [
				{
					id: "d",
					title: "Launch plan",
					content: "Ship on Friday.",
					createdAt: 40,
					creatorId: "u1",
					projectId: "p",
					issueId: null,
					teamId: null,
				},
			],
			next: null,
		},
	],
}

/** A source that answers from PAGES, failing the next `failing` calls. */
const scripted = () => {
	const script = { failing: 0, calls: 0, refusing: false, dying: false }
	const fail = <A>(answer: A) =>
		Effect.suspend(() => {
			script.calls += 1
			if (script.dying) {
				return Effect.die(new TypeError("a bug of ours"))
			}
			if (script.refusing) {
				return Effect.fail(new SourceError({ why: "no", refused: true }))
			}
			if (script.failing > 0) {
				script.failing -= 1
				return Effect.fail(new SourceError({ why: "down" }))
			}
			return Effect.succeed(answer)
		})
	const source: TrackerSource = {
		people: fail([
			{ id: "u1", name: "Ada", email: ADA },
			{ id: "u2", name: "Someone", email: "someone@example.com" },
		]),
		teams: fail([{ id: "t", name: "Eng", private: false, members: [] }]),
		page: (kind, after) =>
			fail(PAGES[kind][after === null ? 0 : Number(after.slice(1))] ?? { items: [], next: null }),
	}
	return { script, source }
}

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	const kept = new Map<string, unknown>()
	const store: JobStore = {
		get: (key) => Effect.sync(() => kept.get(key)),
		put: (key, value) =>
			Effect.sync(() => {
				kept.set(key, structuredClone(value))
			}),
		delete: (key) =>
			Effect.sync(() => {
				kept.delete(key)
			}),
	}
	const { script, source } = scripted()
	const sourceFor = (name: string) => (name === "tracker" ? Option.some(source) : Option.none())
	const job = makeImportJob(board, store, sourceFor)
	const nudged: Array<string> = []
	const route = makeImportRoutes(board, job, sourceFor, (id) =>
		Effect.sync(() => {
			nudged.push(id)
		}),
	)
	const start = (headers: Record<string, string>, body: string) =>
		Effect.map(
			Effect.provideService(
				route,
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request("http://kira/api/imports/start", {
						method: "POST",
						headers: { "content-length": String(Buffer.byteLength(body)), ...headers },
						body,
					}),
				),
			),
			(response) => response.status,
		)
	/** Steps the job until it rests, and the wakes it asked for on the way. */
	const run = (id: string) =>
		Effect.gen(function* () {
			const asked: Array<Next> = []
			for (let at = 100; at < 200; at += 1) {
				const next = yield* job.step(id, at)
				asked.push(next)
				if (next._tag !== "Now") {
					break
				}
			}
			return asked
		})
	return { sql, board, kept, script, start, run, nudged, job }
}

const BODY = JSON.stringify({ id: "i1", source: "tracker", key: KEY })

describe("an import's start", () => {
	it.effect("is a member's, never an agent's, and holds the key apart from every table", () =>
		Effect.gen(function* () {
			const { sql, board, kept, start, nudged } = setUp()
			assert.deepStrictEqual(
				[
					yield* start({}, BODY),
					yield* start({ [ACTOR_HEADER]: ADA, [AGENT_HEADER]: "claude" }, BODY),
					yield* start({ [ACTOR_HEADER]: "eve@example.com" }, BODY),
					yield* start({ [ACTOR_HEADER]: ADA }, "x".repeat(5000)),
					yield* start({ [ACTOR_HEADER]: ADA }, JSON.stringify({ id: "i1", source: "tracker" })),
					yield* start(
						{ [ACTOR_HEADER]: ADA },
						JSON.stringify({ id: "i1", source: "elsewhere", key: KEY }),
					),
				],
				[401, 403, 403, 413, 400, 400],
			)
			assert.strictEqual(board.imports.get("i1"), undefined)
			assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, BODY), 200)
			assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, BODY), 409)
			assert.strictEqual(kept.get(keyName("i1")), KEY)
			assert.deepStrictEqual(nudged, ["i1"])
			assert.isFalse(everything(sql).includes(KEY))
		}),
	)
})

describe("an import's job", () => {
	it.effect(
		"offers, waits for the person's say, then reads every page once and lets the key go",
		() =>
			Effect.gen(function* () {
				const { sql, board, kept, start, run } = setUp()
				yield* start({ [ACTOR_HEADER]: ADA }, BODY)
				assert.deepStrictEqual(yield* run("i1"), [{ _tag: "Idle" }])
				assert.strictEqual(board.imports.get("i1")?.state, "uploaded")
				// nothing more until the person says who is who
				assert.deepStrictEqual(yield* run("i1"), [{ _tag: "Idle" }])
				board.imports.confirm("i1", { u1: ADA, u2: null }, [], person(ADA, 50))
				const asked = yield* run("i1")
				assert.deepStrictEqual(asked.at(-1), { _tag: "Idle" })
				const done = board.imports.get("i1")
				assert.strictEqual(done?.state, "done")
				assert.deepStrictEqual([done?.done, done?.total], [4, 4])
				assert.strictEqual(board.issues.get("tracker:2")?.parent, "tracker:1")
				// documents are the last kind read: the project theirs names is there by then
				assert.deepStrictEqual(
					[board.docs.get("tracker:d")?.title, board.docs.get("tracker:d")?.project],
					["Launch plan", "tracker:p"],
				)
				assert.strictEqual(done?.counts["documents"], 1)
				assert.strictEqual(kept.size, 0)
				// a late delivery does nothing
				assert.deepStrictEqual(yield* run("i1"), [{ _tag: "Idle" }])
				assert.isFalse(everything(sql).includes(KEY))
			}),
	)

	it.effect("a job kept from before documents were a kind goes on to read them", () =>
		Effect.gen(function* () {
			const { board, kept, start, run } = setUp()
			yield* start({ [ACTOR_HEADER]: ADA }, BODY)
			yield* run("i1")
			board.imports.confirm("i1", { u1: ADA }, [], person(ADA, 50))
			// as an older build left it: on its last kind then, with the kinds before it done
			const state = [...kept.entries()].find(([key]) => key !== keyName("i1"))
			assert.isDefined(state)
			kept.set(state?.[0] ?? "", {
				phase: "updates",
				after: null,
				failures: 0,
				done: 3,
				counts: { projects: 1, issues: 2 },
			})
			yield* run("i1")
			const done = board.imports.get("i1")
			assert.strictEqual(done?.state, "done")
			// the documents page was read; its project never came in on this run, so the doc stays out with it
			assert.strictEqual(done?.counts["documents"], 0)
			assert.isUndefined(board.docs.get("tracker:d"))
		}),
	)

	it.effect(
		"waits 30 seconds, then 2 minutes, and fails the import on the third failure in a row",
		() =>
			Effect.gen(function* () {
				const { sql, board, kept, script, start, run } = setUp()
				yield* start({ [ACTOR_HEADER]: ADA }, BODY)
				yield* run("i1")
				board.imports.confirm("i1", { u1: ADA }, [], person(ADA, 50))
				script.failing = 3
				assert.deepStrictEqual(
					[yield* run("i1"), yield* run("i1"), yield* run("i1")],
					[[{ _tag: "After", ms: 30_000 }], [{ _tag: "After", ms: 120_000 }], [{ _tag: "Idle" }]],
				)
				const failed = board.imports.get("i1")
				assert.strictEqual(failed?.state, "failed")
				assert.isTrue(failed?.why?.includes("three times") === true)
				assert.strictEqual(kept.size, 0)
				assert.isFalse(everything(sql).includes(KEY))
			}),
	)

	it.effect("a failure between successes starts the count again", () =>
		Effect.gen(function* () {
			const { board, script, start, run } = setUp()
			yield* start({ [ACTOR_HEADER]: ADA }, BODY)
			yield* run("i1")
			board.imports.confirm("i1", { u1: ADA }, [], person(ADA, 50))
			script.failing = 2
			yield* run("i1")
			yield* run("i1")
			yield* run("i1")
			assert.strictEqual(board.imports.get("i1")?.state, "done")
		}),
	)

	it.effect("a stopped import's key is erased at its next step", () =>
		Effect.gen(function* () {
			const { board, kept, start, run } = setUp()
			yield* start({ [ACTOR_HEADER]: ADA }, BODY)
			board.imports.stop("i1", person(ADA, 40))
			assert.deepStrictEqual(yield* run("i1"), [{ _tag: "Idle" }])
			assert.strictEqual(kept.size, 0)
		}),
	)

	it.effect("a refused key ends the import at once", () =>
		Effect.gen(function* () {
			const { board, kept, script, start, run } = setUp()
			yield* start({ [ACTOR_HEADER]: ADA }, BODY)
			script.refusing = true
			assert.deepStrictEqual(yield* run("i1"), [{ _tag: "Idle" }])
			assert.deepStrictEqual(
				[board.imports.get("i1")?.state, board.imports.get("i1")?.why],
				["failed", "The source refused that key."],
			)
			assert.strictEqual(kept.size, 0)
		}),
	)

	it.effect("a bug of ours ends the import at once, not as the source going quiet", () =>
		Effect.gen(function* () {
			const { board, kept, script, start, run } = setUp()
			yield* start({ [ACTOR_HEADER]: ADA }, BODY)
			yield* run("i1")
			board.imports.confirm("i1", { u1: ADA }, [], person(ADA, 50))
			script.dying = true
			assert.deepStrictEqual(yield* run("i1"), [{ _tag: "Idle" }])
			assert.deepStrictEqual(
				[board.imports.get("i1")?.state, board.imports.get("i1")?.why],
				["failed", "One record couldn't be brought in. What came in stays."],
			)
			assert.strictEqual(kept.size, 0)
		}),
	)

	it.effect("an import nobody confirms ends after a day, and one whose key is gone ends too", () =>
		Effect.gen(function* () {
			const { board, kept, start, run, job } = setUp()
			yield* start({ [ACTOR_HEADER]: ADA }, BODY)
			yield* run("i1")
			const startedAt = board.imports.get("i1")?.startedAt ?? 0
			// a confirmed import is not ended by the day's check
			yield* job.expire("i1", startedAt + CONFIRM_WITHIN - 1)
			assert.strictEqual(board.imports.get("i1")?.state, "uploaded")
			yield* job.expire("i1", startedAt + CONFIRM_WITHIN)
			assert.deepStrictEqual(
				[board.imports.get("i1")?.state, board.imports.get("i1")?.why],
				["failed", "Nobody confirmed it within a day."],
			)
			assert.strictEqual(kept.size, 0)

			yield* start(
				{ [ACTOR_HEADER]: ADA },
				JSON.stringify({ id: "i2", source: "tracker", key: KEY }),
			)
			kept.delete(keyName("i2"))
			assert.deepStrictEqual(yield* job.step("i2", startedAt + 10), { _tag: "Idle" })
			assert.strictEqual(board.imports.get("i2")?.state, "failed")
		}),
	)
})
