import { makeBoard } from "@kira/board/Board"
import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import { rows } from "@kira/board/Sql"
import type { Sql } from "@kira/board/Sql"
import type { Import } from "@kira/board/Imports"
import { makeTrackerImport } from "@kira/board/TrackerImport"
import type { Paged } from "@kira/board/TrackerImport"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { githubKey } from "@kira/board/GitHubKey"
import { afterEach, vi } from "vitest"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { memory } from "../../../packages/board/test/sqlite.ts"
import * as Deferred from "effect/Deferred"
import * as Fiber from "effect/Fiber"
import {
	CONFIRM_WITHIN,
	jobName,
	keyName,
	makeImportJob,
	SourceError,
	TRYING_AGAIN,
} from "../src/ImportJob.ts"
import type { JobStore, Next, SourcePage, TrackerSource } from "../src/ImportJob.ts"
import { makeImportRoutes } from "../src/ImportRoutes.ts"
import { makeRowsImport } from "../src/RowsImport.ts"
import { carrying } from "../src/CarriedFiles.ts"
import type { Carrying } from "../src/CarriedFiles.ts"
import { chatSource } from "../src/ChatExport.ts"
import { githubApi } from "../src/GitHubApi.ts"
import { idOf, UploadUnread, workspaceSource } from "../src/WorkspaceExport.ts"
import { inHand } from "../src/Zip.ts"
import { zipOf } from "./zipOf.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const KEY = "fake-tracker-key-7Q2"

const barrier = Effect.gen(function* () {
	const entered = yield* Deferred.make<void>()
	const release = yield* Deferred.make<void>()
	return {
		wait: Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(release)),
		entered: Deferred.await(entered),
		release: Deferred.succeed(release, undefined),
	}
})

const Table = Schema.Struct({ name: Schema.String })

/** Every row of every table, as text. */
const everything = (sql: Sql) =>
	JSON.stringify(
		rows(sql, Table, "SELECT name FROM sqlite_master WHERE type = 'table'").map((table) =>
			sql.all(`SELECT * FROM "${table.name}"`),
		),
	)

const PAGES: Readonly<Record<Paged, ReadonlyArray<SourcePage>>> = {
	channels: [{ items: [], next: null }],
	messages: [{ items: [], next: null }],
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
	labels: [{ items: [], next: null }],
	milestones: [{ items: [], next: null }],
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

const setUp = (
	more: Record<string, (key: string) => TrackerSource | undefined> = {},
	pause = Effect.void,
) => {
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
	const sourceFor = (name: string, key: string) =>
		name === "tracker" ? Option.some(source) : Option.fromNullishOr(more[name]?.(key))
	const job = makeImportJob(board, store, sourceFor)
	const nudged: Array<string> = []
	// rows for a table: uploads by where they are kept
	const uploads = new Map<string, Uint8Array>()
	const rowsJob = makeRowsImport(board, store, {
		blobOf: (file) => board.imports.heldBlob(file),
		read: (blob) => Effect.as(pause, uploads.get(blob) ?? null),
	})
	const route = makeImportRoutes(
		board,
		job,
		sourceFor,
		(id) =>
			Effect.sync(() => {
				nudged.push(id)
			}),
		rowsJob,
	)
	const post = (headers: Record<string, string>, body: string) =>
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
		)
	const start = (headers: Record<string, string>, body: string) =>
		Effect.map(post(headers, body), (response) => response.status)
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
	return { sql, board, kept, script, post, start, run, nudged, job, uploads, store, rowsJob }
}

const BODY = JSON.stringify({ id: "i1", source: "tracker", key: KEY })

describe("an import's start", () => {
	it.effect("is a member's, never a bot's, and holds the key apart from every table", () =>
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

describe("an import whose start dies after its key is held", () => {
	it.effect("lets the key go: nothing else ever would", () =>
		Effect.gen(function* () {
			const { board, job, kept, rowsJob } = setUp()
			const { source } = scripted()
			const route = makeImportRoutes(
				board,
				job,
				() => Option.some(source),
				() => Effect.die("the scheduler is gone"),
				rowsJob,
			)
			const exit = yield* Effect.exit(
				Effect.provideService(
					route,
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request("http://kira/api/imports/start", {
							method: "POST",
							headers: { "content-length": String(Buffer.byteLength(BODY)), [ACTOR_HEADER]: ADA },
							body: BODY,
						}),
					),
				),
			)
			// the fault is not hidden, and the key is not left behind
			assert.strictEqual(exit._tag, "Failure")
			assert.isFalse(kept.has(keyName("i1")))
		}),
	)
})

describe("the same work imported again", () => {
	it.effect("brings back what an undo put away, and leaves what a person archived", () =>
		Effect.gen(function* () {
			const page = (...items: ReadonlyArray<unknown>) => ({ items, next: null })
			const said = (
				id: string,
				more:
					| { readonly issueId: string }
					| { readonly channelId: string; readonly reactions: ReadonlyArray<never> },
			) => ({
				id,
				parentId: null,
				authorId: "u1",
				authorName: "Ada",
				createdAt: 45,
				body: "Looks right.",
				...more,
			})
			const pages: Partial<Record<Paged, SourcePage>> = {
				projects: page(...PAGES.projects.flatMap(({ items }) => items)),
				issues: page(...PAGES.issues.flatMap(({ items }) => items)),
				comments: page(said("c", { issueId: "1" }), said("c2", { issueId: "1" })),
				documents: page(...PAGES.documents.flatMap(({ items }) => items)),
				channels: page({
					id: "ch",
					name: "launch",
					description: "",
					createdAt: 42,
					creatorId: "u1",
					teamId: null,
				}),
				messages: page(said("m", { channelId: "ch", reactions: [] })),
			}
			const { source } = scripted()
			const { board, start, run } = setUp({
				again: () => ({
					...source,
					page: (kind) => Effect.succeed(pages[kind] ?? page()),
				}),
			})
			const bringIn = (id: string) =>
				Effect.gen(function* () {
					const body = JSON.stringify({ id, source: "again", key: KEY })
					assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, body), 200)
					yield* run(id)
					board.imports.confirm(id, { u1: ADA }, [], person(ADA, 50))
					yield* run(id)
					assert.strictEqual(board.imports.get(id)?.state, "done")
					return board.imports.get(id)?.counts
				})
			const away = () => ({
				project: board.projects.get("again:p")?.archived,
				issues: [board.issues.get("again:1")?.archived, board.issues.get("again:2")?.archived],
				comments: [
					board.messages.get("again:c")?.archived,
					board.messages.get("again:c2")?.archived,
				],
				doc: board.docs.get("again:d")?.archived,
				channel: board.channels.get("again:ch")?.archived,
				message: board.messages.get("again:m")?.archived,
			})
			const all = (archived: boolean) => ({
				project: archived,
				issues: [archived, archived],
				comments: [archived, archived],
				doc: archived,
				channel: archived,
				message: archived,
			})
			const first = yield* bringIn("a1")
			assert.deepStrictEqual(away(), all(false))
			// twice round: what the second import brought back, its own undo takes away again
			for (const [undone, next] of [
				["a1", "a2"],
				["a2", "a3"],
			] as const) {
				const plan = board.undoGroups.plan({ import: undone }, person(ADA, 300))
				board.undoGroups.run(plan, person(ADA, 300), `undo-${undone}`)
				assert.deepStrictEqual(away(), all(true))
				assert.deepStrictEqual(yield* bringIn(next), first)
				assert.deepStrictEqual(away(), all(false))
			}
			// a person's own archive and delete are theirs: another import leaves them so
			board.messages.edit("again:c", "archived", false, true, person(ADA, 400), "k-comment")
			board.issues.edit("again:2", "archived", false, true, person(ADA, 401), "k-issue")
			board.docs.edit("again:d", "archived", false, true, person(ADA, 402), "k-doc")
			yield* bringIn("a4")
			assert.deepStrictEqual(away(), {
				...all(false),
				issues: [false, true],
				comments: [true, false],
				doc: true,
			})
		}),
	)
})

describe("an import's job", () => {
	it("keeps the children of an excluded tracker page private", () => {
		const { board } = setUp()
		board.imports.start("i1", "tracker", person(ADA, 10))
		makeTrackerImport(board, "i1", 11).offer(
			[],
			[{ id: "private", name: "Private", private: true, members: [ADA] }],
		)
		board.imports.confirm("i1", {}, [], person(ADA, 12))
		const doc = {
			createdAt: 1,
			creatorId: null,
			projectId: null,
			issueId: null,
			content: "Private",
		}
		const wrote = makeTrackerImport(board, "i1", 13).page("documents", [
			{ ...doc, id: "p", title: "Parent", teamId: "private" },
			{ ...doc, id: "c", title: "Child", teamId: null, parentId: "p" },
		])
		assert.deepStrictEqual(wrote, { counts: { documents: 0 }, left: [] })
		assert.isUndefined(board.docs.get("tracker:c"))
	})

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

	it.effect("a job kept from before a chat export's kinds goes on through them to its end", () =>
		Effect.gen(function* () {
			const { board, kept, start, run } = setUp()
			yield* start({ [ACTOR_HEADER]: ADA }, BODY)
			yield* run("i1")
			board.imports.confirm("i1", { u1: ADA }, [], person(ADA, 50))
			// as an older build left it: on documents, its last kind then
			const state = [...kept.entries()].find(([key]) => key !== keyName("i1"))
			kept.set(state?.[0] ?? "", {
				phase: "documents",
				after: null,
				failures: 0,
				done: 3,
				counts: {},
			})
			yield* run("i1")
			const done = board.imports.get("i1")
			assert.strictEqual(done?.state, "done")
			assert.deepStrictEqual(
				[done?.counts["documents"], done?.counts["channels"], done?.counts["messages"]],
				[0, 0, 0],
			)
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

	it.effect(
		"says on the import that its source is not answering while it waits, and takes it back once it answers",
		() =>
			Effect.gen(function* () {
				const { board, script, start, run } = setUp()
				yield* start({ [ACTOR_HEADER]: ADA }, BODY)
				yield* run("i1")
				board.imports.confirm("i1", { u1: ADA }, [], person(ADA, 50))
				script.failing = 1
				yield* run("i1")
				// still running, and saying why nothing is moving
				const waiting = board.imports.get("i1")
				assert.strictEqual(waiting?.state, "running")
				assert.isTrue(waiting?.why?.endsWith(TRYING_AGAIN) === true)
				yield* run("i1")
				const done = board.imports.get("i1")
				assert.strictEqual(done?.state, "done")
				assert.isNull(done?.why)
			}),
	)

	it.effect("a late project page preserves a newer retry and a lagging cursor can replay", () =>
		Effect.gen(function* () {
			const gate = yield* barrier
			const { board, store, start, job, script, sql } = setUp()
			const { source } = scripted()
			const delayed = makeImportJob(board, store, () =>
				Option.some({
					...source,
					page: (kind, after) => Effect.andThen(gate.wait, source.page(kind, after)),
				}),
			)
			yield* start({ [ACTOR_HEADER]: ADA }, BODY)
			yield* job.step("i1", 10)
			board.imports.confirm("i1", { u1: ADA }, [], person(ADA, 20))
			const first = yield* store.get(jobName("i1"))
			const fiber = yield* Effect.forkChild(delayed.step("i1", 30))
			yield* gate.entered
			script.failing = 2
			assert.deepStrictEqual(yield* job.step("i1", 40), { _tag: "After", ms: 30_000 })
			yield* gate.release
			assert.deepStrictEqual(yield* Fiber.join(fiber), { _tag: "Superseded" })
			assert.deepStrictEqual(sql.all("SELECT id FROM projects"), [])
			assert.deepStrictEqual(yield* job.step("i1", 50), { _tag: "After", ms: 120_000 })
			assert.strictEqual((yield* job.step("i1", 60))._tag, "Now")
			const before = board.lastLine()
			yield* store.put(jobName("i1"), first)
			assert.strictEqual((yield* job.step("i1", 70))._tag, "Now")
			assert.strictEqual(board.lastLine(), before)
			assert.strictEqual(sql.all("SELECT id FROM projects").length, 1)
			assert.strictEqual(board.imports.existing("i1").done, 1)
		}),
	)
	it.effect("replays a live page that gained a document without counting a block link twice", () =>
		Effect.gen(function* () {
			const { source } = scripted()
			let changed = false
			const { board, store, job, start, run } = setUp({
				live: () => ({
					...source,
					page: (kind, after) => {
						if (kind === "relations") {
							return Effect.succeed({
								items: [{ id: "block", kind: "blocks", from: "1", to: "2" }],
								next: null,
							})
						}
						if (kind === "documents" && changed) {
							return Effect.succeed({
								items: ["d", "new"].map((id) => ({
									id,
									title: id,
									content: id,
									createdAt: 40,
									creatorId: "u1",
									projectId: "p",
									issueId: null,
									teamId: null,
								})),
								next: null,
							})
						}
						return source.page(kind, after)
					},
				}),
			})
			yield* start({ [ACTOR_HEADER]: ADA }, JSON.stringify({ id: "i1", source: "live", key: KEY }))
			yield* job.step("i1", 10)
			board.imports.confirm("i1", { u1: ADA }, [], person(ADA, 20))
			for (let at = 30; at < 50; at += 1) {
				const previous = yield* store.get(jobName("i1"))
				assert.strictEqual((yield* job.step("i1", at))._tag, "Now")
				if (board.docs.get("live:d") !== undefined) {
					yield* store.put(jobName("i1"), previous)
					changed = true
					break
				}
				if (board.imports.existing("i1").done === 4) {
					yield* store.put(jobName("i1"), previous)
					assert.strictEqual((yield* job.step("i1", at))._tag, "Now")
				}
			}
			yield* run("i1")
			assert.strictEqual(board.docs.get("live:new")?.text, "new")
			const done = board.imports.existing("i1")
			assert.deepStrictEqual([done.state, done.done, done.total], ["done", 6, 6])
			assert.deepStrictEqual(cameIn(done), { projects: 1, issues: 2, relations: 1, documents: 2 })
		}),
	)
	for (const during of ["offer", "page", "failure"]) {
		it.effect(`ignores a late tracker ${during} after Stop`, () =>
			Effect.gen(function* () {
				const gate = yield* barrier
				const { board, store, kept, start, sql } = setUp()
				const { source } = scripted()
				const job = makeImportJob(board, store, () =>
					Option.some({
						...source,
						people: during === "offer" ? Effect.andThen(gate.wait, source.people) : source.people,
						page: (kind, after) =>
							Effect.andThen(
								gate.wait,
								during === "failure"
									? Effect.fail(new SourceError({ why: "offline" }))
									: source.page(kind, after),
							),
					}),
				)
				yield* start({ [ACTOR_HEADER]: ADA }, BODY)
				if (during !== "offer") {
					yield* job.step("i1", 10)
					board.imports.confirm("i1", { u1: ADA }, [], person(ADA, 20))
				}
				const fiber = yield* Effect.forkChild(job.step("i1", 30))
				yield* gate.entered
				const stopped = board.imports.stop("i1", person(ADA, 40))
				const before = board.lastLine()
				yield* gate.release
				assert.deepStrictEqual(yield* Fiber.join(fiber), { _tag: "Idle" })
				assert.strictEqual(kept.size, 0)
				const reopened = makeBoard(sql)
				assert.strictEqual(reopened.lastLine(), before)
				assert.deepStrictEqual(reopened.imports.get("i1"), stopped)
				assert.deepStrictEqual(sql.all("SELECT id FROM projects"), [])
			}),
		)
	}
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

			// one stopped at the board, as its person's role was lowered, leaves no key behind either
			yield* start(
				{ [ACTOR_HEADER]: ADA },
				JSON.stringify({ id: "i3", source: "tracker", key: KEY }),
			)
			board.imports.stop("i3", person(ADA, 60))
			assert.isAbove(kept.size, 0)
			yield* job.expire("i3", startedAt + CONFIRM_WITHIN)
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

/** An upload as an import opens it, or none. */
const openIn = (uploads: ReadonlyMap<string, Uint8Array>, blob: string) => {
	const bytes = uploads.get(blob)
	return bytes === undefined ? null : inHand(bytes)
}

/** What brings an export's files in, their bytes kept in `uploads` as the bucket keeps them. */
const carryingIn = (
	board: () => Board,
	source: string,
	uploads: Map<string, Uint8Array>,
): Carrying => {
	const here = () =>
		carrying(board(), source, (blob, bytes) =>
			Effect.sync(() => {
				uploads.set(blob, bytes)
			}),
		)
	return {
		carry: (key, file) => here().carry(key, file),
		isHere: (type, id) => here().isHere(type, id),
		cameIn: (endings) => here().cameIn(endings),
	}
}

/** A start of a docs export import from upload `key`. */
const exportBody = (id: string, key: string) => JSON.stringify({ id, source: "workspace", key })

describe("an import of a docs export", () => {
	it.effect(
		"reads the person's own upload with nothing to ask, nests its pages, and lets the upload go at the end",
		() =>
			Effect.gen(function* () {
				const uploads = new Map<string, Uint8Array>()
				const { board, start, run } = setUp({
					workspace: workspaceSource({
						blobOf: (file) => board.imports.heldBlob(file),
						open: (blob) => Effect.succeed(openIn(uploads, blob)),
						...carryingIn(() => board, "workspace", uploads),
					}),
				})
				const zip = yield* Effect.promise(() =>
					zipOf([
						{ path: `Home ${"a".repeat(32)}.md`, bytes: new TextEncoder().encode("# Home\n\nTop") },
						{
							path: `Home ${"a".repeat(32)}/Child ${"b".repeat(32)}.md`,
							bytes: new TextEncoder().encode("# Child\n\n![a picture](Child/pic.png)"),
						},
					]),
				)
				const upload = (id: string, by: string) => {
					board.files.begin(
						{
							id,
							name: "export.zip",
							kind: "application/zip",
							size: zip.length,
							digest: "0".repeat(64),
						},
						`blob-${id}`,
						person(by, 0),
					)
					uploads.set(`blob-${id}`, zip)
				}
				upload("f1", ADA)
				upload("f2", BEN)
				// someone else's upload, or none, is refused; the person's own starts
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, exportBody("i2", "f2")), 404)
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, exportBody("i3", "nope")), 404)
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, exportBody("i1", "f1")), 200)
				assert.strictEqual(board.imports.heldBlob("f1"), "blob-f1")
				// held while it runs: the hourly sweep leaves it
				assert.notInclude(board.files.sweep(CONFIRM_WITHIN), "blob-f1")
				yield* run("i1")
				const done = board.imports.get("i1")
				assert.deepStrictEqual([done?.state, done?.counts["documents"]], ["done", 2])
				const home = board.docs.get(`workspace:${"a".repeat(32)}`)
				const child = board.docs.get(`workspace:${"b".repeat(32)}`)
				assert.deepStrictEqual([home?.title, home?.text], ["Home", "Top"])
				// a picture the export doesn't hold stays behind, its link left as text, and is said to
				assert.deepStrictEqual(done?.left, [
					{ what: "pic.png", why: "A page links to it, and the export doesn't hold it." },
				])
				assert.deepStrictEqual(
					[child?.home, child?.text],
					[`doc:workspace:${"a".repeat(32)}`, "![a picture](Child/pic.png)"],
				)
				// it ended: the upload is no longer held, and the sweep takes it
				assert.isUndefined(board.imports.heldBlob("f1"))
				assert.include(board.files.sweep(CONFIRM_WITHIN), "blob-f1")
				// taken back whole, then brought in again from the same export: its pages stand again
				board.undoGroups.run(
					board.undoGroups.plan({ import: "i1" }, person(ADA, 300)),
					person(ADA, 300),
					"k-undo",
				)
				assert.isTrue(board.docs.get(`workspace:${"a".repeat(32)}`)?.archived)
				upload("f3", ADA)
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, exportBody("i4", "f3")), 200)
				yield* run("i4")
				assert.deepStrictEqual(
					[board.imports.get("i4")?.state, board.imports.get("i4")?.counts["documents"]],
					["done", 2],
				)
				assert.deepStrictEqual(
					[
						board.docs.get(`workspace:${"a".repeat(32)}`)?.archived,
						board.docs.get(`workspace:${"b".repeat(32)}`)?.archived,
					],
					[false, false],
				)
			}),
	)

	it.effect("ends saying what is wrong with the upload, when it can't be brought in as it is", () =>
		Effect.gen(function* () {
			const { board, start, run } = setUp({
				workspace: workspaceSource({
					blobOf: (file) => board.imports.heldBlob(file),
					open: () => Effect.succeed(inHand(new TextEncoder().encode("not a zip at all, this"))),
					...carryingIn(() => board, "workspace", new Map()),
				}),
			})
			board.files.begin(
				{ id: "f1", name: "export.zip", kind: "application/zip", size: 22, digest: "0".repeat(64) },
				"blob-f1",
				person(ADA, 0),
			)
			assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, exportBody("i1", "f1")), 200)
			yield* run("i1")
			const ended = board.imports.get("i1")
			assert.deepStrictEqual([ended?.state, ended?.why], ["failed", "That file isn't a zip."])
		}),
	)
})

const PICTURE = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
const HEX = (letter: string) => letter.repeat(32)
const words = (path: string, text: string) => ({ path, bytes: new TextEncoder().encode(text) })

/** What an import brought in, without the kinds it had none of. */
const cameIn = (each: Import | undefined) =>
	Object.fromEntries(Object.entries(each?.counts ?? {}).filter(([, count]) => count > 0))

/** A docs export of these files, uploaded and imported as often as asked. */
const exported = (files: Parameters<typeof zipOf>[0]) =>
	Effect.gen(function* () {
		const uploads = new Map<string, Uint8Array>()
		const made = setUp({
			workspace: workspaceSource({
				blobOf: (file) => board.imports.heldBlob(file),
				open: (blob) => Effect.succeed(openIn(uploads, blob)),
				...carryingIn(() => board, "workspace", uploads),
			}),
		})
		const { board, start, run } = made
		const zip = yield* Effect.promise(() => zipOf(files))
		const begin = (id: string) =>
			Effect.gen(function* () {
				board.files.begin(
					{
						id: `f-${id}`,
						name: "export.zip",
						kind: "application/zip",
						size: zip.length,
						digest: "0".repeat(64),
					},
					`blob-${id}`,
					person(ADA, 0),
				)
				uploads.set(`blob-${id}`, zip)
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, exportBody(id, `f-${id}`)), 200)
			})
		/** Imports it as `id`, step by step. */
		const bring = (id: string) =>
			Effect.gen(function* () {
				yield* begin(id)
				const steps = yield* run(id)
				return { steps: steps.length, import: board.imports.get(id) }
			})
		return { ...made, uploads, begin, bring }
	})

it.effect("keeps the page's counts when the board committed before the cursor was saved", () =>
	Effect.gen(function* () {
		const { board, store, job, begin, run, bring } = yield* exported([
			words(`Plan ${HEX("a")}.md`, "# Plan\n\n![missing](missing.png)"),
			words(`Here ${HEX("b")}.md`, "# Here\n\nThere"),
		])
		const here = `workspace:${HEX("b")}`
		board.docs.create({ id: here, title: "Here", text: "Already here" }, person(ADA, 1), "here")
		yield* begin("i1")
		for (let at = 10; at < 30; at += 1) {
			const previous = yield* store.get(jobName("i1"))
			assert.strictEqual((yield* job.step("i1", at))._tag, "Now")
			if (board.docs.get(`workspace:${HEX("a")}`) !== undefined) {
				yield* store.put(jobName("i1"), previous)
				break
			}
		}
		const before = board.lastLine()
		yield* run("i1")
		const done = board.imports.existing("i1")
		assert.deepStrictEqual([done.state, done.done, done.total], ["done", 2, 2])
		assert.deepStrictEqual(cameIn(done), { documents: 1 })
		assert.strictEqual(done.leftInAll, 1)
		assert.deepStrictEqual(
			done.left.map((each) => each.what),
			["missing.png"],
		)
		assert.strictEqual(board.lastLine(), before)
		assert.strictEqual(board.docs.get(here)?.text, "Already here")
		assert.deepStrictEqual(cameIn((yield* bring("i2")).import), {})
	}),
)

const TASKS = [
	words(
		`Home ${HEX("a")}.md`,
		`# Home\n\n[One](Home%20${HEX("a")}/Tasks%20${HEX("c")}/One%20${HEX("d")}.md) and [Two](Home%20${HEX("a")}/Tasks%20${HEX("c")}/Two%20${HEX("e")}.md), all in [Tasks](Home%20${HEX("a")}/Tasks%20${HEX("c")}.csv)`,
	),
	words(
		`Home ${HEX("a")}/Tasks ${HEX("c")}_all.csv`,
		'Name,Done,Cost,Due,Stage,Owner,Code\nOne,Yes,"1,200","March 3, 2024",Later,Ada,007\nTwo,No,3.5,,Later,Ben,008\nTwo,Yes,4,"April 1, 2024",Now,Cy,009\nFour,No,,,Now,Di,010\n',
	),
	words(
		`Home ${HEX("a")}/Tasks ${HEX("c")}/One ${HEX("d")}.md`,
		`# One\n\nDone: Yes\nCost: 1,200\n\nIts own words ![shot](One%20${HEX("d")}/shot%20(1).png)`,
	),
	// says nothing its row doesn't
	words(`Home ${HEX("a")}/Tasks ${HEX("c")}/Two ${HEX("e")}.md`, "# Two\n\nDone: No\nCost: 3.5"),
	words(
		`Home ${HEX("a")}/Tasks ${HEX("c")}/Two ${HEX("f")}.md`,
		"# Two\n\nDone: Yes\nCost: 4\n\nThe second",
	),
	{ path: `Home ${HEX("a")}/Tasks ${HEX("c")}/One ${HEX("d")}/shot (1).png`, bytes: PICTURE },
	// in a page's folder, with no page showing it
	{ path: `Home ${HEX("a")}/plan.pdf`, bytes: new Uint8Array([37, 80, 68, 70, 45]) },
	{ path: "loose.bin", bytes: new Uint8Array([1]) },
]

describe("an export's tables and files", () => {
	it.effect("keeps a rejected page's children, links and attachments, and reports the move", () =>
		Effect.gen(function* () {
			const { board, bring, uploads } = yield* exported([
				words("Parent.md", "x".repeat(512 * 1024 + 1)),
				words("Parent/Child.md", "# Child\n\n[A](Child/A.md)"),
				words("Parent/Child/A.md", "# A\n\n![image](A/image.png)"),
				{ path: "Parent/Child/A/image.png", bytes: PICTURE },
				words("Other.md", "# Other\n\nUnrelated"),
			])
			const { import: done } = yield* bring("i1")
			const at = (stem: string) => board.docs.get(`workspace:${idOf(stem)}`)
			assert.isUndefined(at("Parent"))
			assert.strictEqual(at("Other")?.text, "Unrelated")
			const child = at("Parent/Child")
			const nested = at("Parent/Child/A")
			assert.isNull(child?.home)
			assert.strictEqual(child?.text, `[A](/doc/${nested?.id})`)
			assert.strictEqual(nested?.home, `doc:${child?.id}`)
			const [image] = board.files.of("doc", nested?.id ?? "")
			assert.strictEqual(nested?.text, `![image](/api/files/${image?.id})`)
			assert.deepStrictEqual(
				uploads.get(board.files.bytesOf(image?.id ?? "", person(BEN, 200)).blob),
				PICTURE,
			)
			assert.deepStrictEqual(cameIn(done), { documents: 3, files: 1 })
			assert.deepStrictEqual(done?.left, [
				{ what: "Parent", why: "A doc holds 512 KB of text at most." },
				{
					what: "Child",
					why: "Imported at the top level because its parent could not be imported.",
				},
			])
			assert.deepStrictEqual(cameIn((yield* bring("i2")).import), {})
			assert.strictEqual(at("Parent/Child/A")?.home, `doc:${child?.id}`)
			assert.lengthOf(board.files.of("doc", nested?.id ?? ""), 1)
		}),
	)

	it.effect("names an oversized page and keeps the indentation after a row's cells", () =>
		Effect.gen(function* () {
			const { board, bring } = yield* exported([
				words(`Large ${HEX("a")}.md`, "x".repeat(512 * 1024 + 1)),
				words("Tasks.csv", "Name,Done\nOne,Yes"),
				words(`Tasks/One ${HEX("d")}.md`, "# One\r\n\r\nDone: Yes\r\n\r\n    code"),
			])
			const { import: done } = yield* bring("i1")
			assert.deepStrictEqual(done?.left, [
				{ what: "Large", why: "A doc holds 512 KB of text at most." },
			])
			assert.strictEqual(done?.counts["documents"], 1)
			assert.isUndefined(board.docs.get(`workspace:${HEX("a")}`))
			assert.strictEqual(board.docs.get(`workspace:${HEX("d")}`)?.text, "    code")
		}),
	)

	// as kira's own export has them: every file in one folder, beside no page
	it.effect("says a file stayed behind only when no page brought it in", () =>
		Effect.gen(function* () {
			const { bring } = yield* exported([
				words("Docs/One.md", "# One\n\n![](../Files/shot.png)"),
				words("Docs/Two.md", "# Two\n\n[plan](../Files/plan.pdf) and [none](../Files/none.txt)"),
				{ path: "Files/shot.png", bytes: PICTURE },
				{ path: "Files/plan.pdf", bytes: new Uint8Array([37, 80, 68, 70, 45]) },
				{ path: "Files/none.txt", bytes: new Uint8Array() },
				{ path: "Files/unnamed.txt", bytes: new Uint8Array([1]) },
			])
			const expected = [
				{ what: "none.txt", why: "It is empty." },
				{ what: "Files/unnamed.txt", why: "No page shows it." },
			]
			const { import: first } = yield* bring("i1")
			assert.deepStrictEqual([cameIn(first)["files"], first?.left], [2, expected])
			// again: they are here already
			const { import: again } = yield* bring("i2")
			assert.deepStrictEqual(again?.left.at(-1), expected[1])
			assert.isFalse(again?.left.some(({ what }) => what.includes("shot") || what.includes("plan")))
		}),
	)

	it.effect("brings a .csv in as a table, and each row's page on its row", () =>
		Effect.gen(function* () {
			const { board, bring, uploads } = yield* exported(TASKS)
			const { import: done } = yield* bring("i1")
			assert.deepStrictEqual(
				[done?.state, cameIn(done), done?.left],
				[
					"done",
					{ documents: 3, tables: 1, rows: 4, files: 2 },
					[{ what: "loose.bin", why: "No page shows it." }],
				],
			)
			const table = board.tables.get(`workspace:${HEX("c")}`)
			assert.deepStrictEqual(
				[table?.title, table?.home, table?.fields.map(({ name, kind }) => [name, kind])],
				[
					"Tasks",
					`doc:workspace:${HEX("a")}`,
					[
						["Name", "text"],
						["Done", "checkbox"],
						["Cost", "number"],
						["Due", "date"],
						["Stage", "choice"],
						// a name says nobody for certain, and a code is no number
						["Owner", "text"],
						["Code", "text"],
					],
				],
			)
			const rowsHere = board.tables.rows(`workspace:${HEX("c")}`, { take: 10 }).rows
			const saidOf = (row: (typeof rowsHere)[number]) =>
				(table?.fields ?? []).map((field) => row.cells[field.id] ?? null)
			assert.sameDeepMembers(rowsHere.map(saidOf), [
				["One", "Yes", 1200, "2024-03-03", "Later", "Ada", "007"],
				["Two", null, 3.5, null, "Later", "Ben", "008"],
				["Two", "Yes", 4, "2024-04-01", "Now", "Cy", "009"],
				["Four", null, null, null, "Now", "Di", "010"],
			])
			const rowSaying = (code: string) =>
				rowsHere.find((row) => saidOf(row).at(-1) === code)?.id ?? "none"
			// each page on the row whose cells it repeats, and only what the row doesn't say
			const one = board.docs.get(`workspace:${HEX("d")}`)
			const [shot] = board.files.of("doc", one?.id ?? "")
			assert.deepStrictEqual(
				[one?.home, one?.text],
				[`row:${rowSaying("007")}`, `Its own words ![shot](/api/files/${shot?.id})`],
			)
			assert.deepStrictEqual([shot?.name, shot?.kind], ["shot (1).png", "image/png"])
			// a doc draws a picture only at an address of this shape
			assert.match(shot?.id ?? "", /^file_[0-9a-f]{32}$/u)
			const { blob } = board.files.bytesOf(shot?.id ?? "", person(BEN, 200))
			assert.deepStrictEqual(uploads.get(blob), PICTURE)
			const second = board.docs.get(`workspace:${HEX("f")}`)
			assert.deepStrictEqual(
				[second?.home, second?.text],
				[`row:${rowSaying("009")}`, "The second"],
			)
			// a page's links lead to what each became, and its folder's file is under its words
			const [plan] = board.files.of("doc", `workspace:${HEX("a")}`)
			assert.strictEqual(
				board.docs.get(`workspace:${HEX("a")}`)?.text,
				`[One](/doc/workspace:${HEX("d")}) and [Two](/row/${rowSaying("008")}), all in [Tasks](/table/workspace:${HEX("c")})\n\n[plan.pdf](/api/files/${plan?.id})`,
			)
			// a row's page is read with its row, and is in no list of docs
			assert.deepStrictEqual(
				board.docs.list({}).map((doc) => doc.id),
				[`workspace:${HEX("a")}`],
			)
			assert.deepStrictEqual(
				board.docs.list({ row: rowSaying("007") }).map((doc) => doc.id),
				[`workspace:${HEX("d")}`],
			)
		}),
	)

	it.effect("keeps a row page's zip as an attachment inside a split export", () =>
		Effect.gen(function* () {
			const attachment = yield* Effect.promise(() =>
				zipOf([words("Prices.csv", "Item,Cost\nPen,3\n")]),
			)
			const part = yield* Effect.promise(() =>
				zipOf([
					words("Tables/Leads.csv", "Name\nAcme\n"),
					words("Tables/Leads/Acme/Call.md", "# Call\n\n[Quote](../../../Files/quote.zip)"),
					{ path: "Files/quote.zip", bytes: attachment },
				]),
			)
			const { board, bring, uploads } = yield* exported([{ path: "Part-1.zip", bytes: part }])
			const first = yield* bring("i1")
			assert.deepStrictEqual(cameIn(first.import), { tables: 1, rows: 1, documents: 1, files: 1 })
			assert.deepStrictEqual(first.import?.left, [])
			const [table] = board.tables.list()
			const [row] = board.tables.rows(table?.id ?? "", { take: 1 }).rows
			const [call] = board.docs.list({ row: row?.id ?? "" })
			const [file] = board.files.of("doc", call?.id ?? "")
			assert.strictEqual(board.docs.get(call?.id ?? "")?.text, `[Quote](/api/files/${file?.id})`)
			assert.strictEqual(file?.name, "quote.zip")
			const { blob } = board.files.bytesOf(file?.id ?? "", person(BEN, 200))
			assert.deepStrictEqual(uploads.get(blob), attachment)
			const again = yield* bring("i2")
			assert.deepStrictEqual(
				[again.import?.state, cameIn(again.import), again.import?.left],
				["done", {}, []],
			)
		}),
	)

	it.effect("brings every doc in a row's folder in on that row", () =>
		Effect.gen(function* () {
			const { board, bring } = yield* exported([
				words("Tables/Leads.csv", "Name,Code\nAcme,1\nAcme,2\n"),
				words("Tables/Leads/Acme 2/Call.md", "# Call\n\nFirst."),
				words("Tables/Leads/Acme 2/Next.md", "# Next\n\nSecond."),
			])
			yield* bring("i1")
			const [table] = board.tables.list()
			const rows = board.tables.rows(table?.id ?? "", { take: 10 }).rows
			assert.deepStrictEqual(
				rows.map(({ id }) =>
					board.docs
						.list({ row: id })
						.map(({ title }) => title)
						.toSorted(),
				),
				[[], ["Call", "Next"]],
			)
		}),
	)

	it.effect("makes nothing twice, and stands whole again after an undo", () =>
		Effect.gen(function* () {
			const { sql, board, bring } = yield* exported(TASKS)
			yield* bring("i1")
			const all = () =>
				["docs", "data_tables", "data_rows", "files WHERE home IS NOT NULL"].map((from) =>
					sql.all(`SELECT id FROM ${from}`),
				)
			const live = () =>
				["docs", "data_tables", "data_rows", "files"].map(
					(from) => sql.all(`SELECT id FROM ${from} WHERE archived = 0`).length,
				)
			const once = all()
			const again = yield* bring("i2")
			assert.deepStrictEqual([again.import?.state, cameIn(again.import)], ["done", {}])
			assert.deepStrictEqual(all(), once)
			const undo = { import: "i1" }
			board.undoGroups.run(
				board.undoGroups.plan(undo, person(ADA, 300)),
				person(ADA, 300),
				"k-undo",
			)
			assert.deepStrictEqual(live().slice(0, 3), [0, 0, 0])
			// a table's columns went with it: nothing of it is said to be left
			assert.deepStrictEqual(board.undoGroups.changes(undo, person(ADA, 300)), [])
			const back = yield* bring("i3")
			assert.deepStrictEqual(
				[back.import?.state, cameIn(back.import)],
				["done", { documents: 3, tables: 1, rows: 4, files: 2 }],
			)
			assert.deepStrictEqual(all(), once)
			assert.deepStrictEqual(live().slice(0, 3), [3, 1, 4])
		}),
	)

	it.effect(
		"takes a long table and heavy files over several steps, and names what is too big",
		() =>
			Effect.gen(function* () {
				const MB = 1024 * 1024
				const count = 1200
				const { board, bring } = yield* exported([
					words(
						`Long ${HEX("1")}.csv`,
						["Name", ...Array.from({ length: count }, (_, at) => `Row ${at}`)].join("\n"),
					),
					words(`Album ${HEX("2")}.md`, "# Album"),
					...Array.from({ length: 4 }, (_, at) => ({
						path: `Album ${HEX("2")}/${at}.png`,
						bytes: new Uint8Array(3 * MB).fill(at + 1),
					})),
					{ path: `Album ${HEX("2")}/huge.png`, bytes: new Uint8Array(21 * MB) },
				])
				const { steps, import: done } = yield* bring("i1")
				assert.deepStrictEqual(cameIn(done), { documents: 1, tables: 1, rows: count, files: 4 })
				assert.deepStrictEqual(done?.left, [{ what: "huge.png", why: "It is over 20 MB." }])
				assert.isAbove(steps, 4)
				assert.strictEqual(board.tables.get(`workspace:${HEX("1")}`)?.rows, count)
				assert.strictEqual(board.files.of("doc", `workspace:${HEX("2")}`).length, 4)
			}),
	)
})

/** A start of a chat export import from upload `key`. */
const chatBody = (id: string, key: string) => JSON.stringify({ id, source: "chat", key })

const said = (path: string, value: unknown) => ({
	path,
	bytes: new TextEncoder().encode(JSON.stringify(value)),
})

describe("an import of a chat export", () => {
	it.effect("puts a file the export holds on its message, and names one it only names", () =>
		Effect.gen(function* () {
			const uploads = new Map<string, Uint8Array>()
			const { sql, board, start, run } = setUp({
				chat: chatSource({
					blobOf: (file) => board.imports.heldBlob(file),
					open: (blob) => Effect.succeed(openIn(uploads, blob)),
					...carryingIn(() => board, "chat", uploads),
					isMember: () => false,
				}),
			})
			const message = (ts: string, text: string, files: ReadonlyArray<object>) => ({
				user: "U1",
				ts,
				text,
				files,
			})
			const zip = yield* Effect.promise(() =>
				zipOf([
					said("users.json", [{ id: "U1", profile: { real_name: "Cy" } }]),
					said("channels.json", [{ id: "C1", name: "general" }]),
					said("groups.json", [{ id: "G1", name: "secret" }]),
					said("general/2024-01-01.json", [
						message("1.0", "Look", [
							{ id: "F0AAAAAA1", name: "shot.png" },
							{ id: "F0AAAAAA2", name: "gone.pdf" },
						]),
						message("2.0", "", [{ id: "F0AAAAAA3", name: "only.png" }]),
					]),
					said("secret/2024-01-01.json", [
						message("3.0", "Hush", [{ id: "F0AAAAAA4", name: "secret.png" }]),
					]),
					{ path: "files/F0AAAAAA1/shot.png", bytes: PICTURE },
					{ path: "files/F0AAAAAA3-only.png", bytes: PICTURE },
				]),
			)
			board.files.begin(
				{
					id: "f1",
					name: "chat.zip",
					kind: "application/zip",
					size: zip.length,
					digest: "0".repeat(64),
				},
				"blob-f1",
				person(ADA, 0),
			)
			uploads.set("blob-f1", zip)
			assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, chatBody("i1", "f1")), 200)
			yield* run("i1")
			board.imports.confirm("i1", { U1: null }, [], person(ADA, 90))
			yield* run("i1")
			const done = board.imports.get("i1")
			assert.deepStrictEqual(
				[done?.state, cameIn(done), done?.left],
				[
					"done",
					{ channels: 1, messages: 2, files: 2 },
					// and no word of the private conversation that stayed out
					[{ what: "gone.pdf", why: "The export holds only its name." }],
				],
			)
			assert.deepStrictEqual(
				rows(
					sql,
					Schema.Struct({ body: Schema.String, name: Schema.String }),
					"SELECT m.body, f.name FROM messages AS m JOIN files AS f ON f.home = m.id ORDER BY m.created_at",
				),
				[
					{ body: "Look\n\n[gone.pdf]", name: "shot.png" },
					{ body: "[only.png]", name: "only.png" },
				],
			)
		}),
	)

	it.effect(
		"honors each archive's choices even when earlier imports made the channels",
		() =>
			Effect.gen(function* () {
				const uploads = new Map<string, Uint8Array>()
				const { sql, board, start, run } = setUp({
					chat: chatSource({
						blobOf: (file) => board.imports.heldBlob(file),
						open: (blob) => Effect.succeed(openIn(uploads, blob)),
						...carryingIn(() => board, "chat", uploads),
						isMember: (email) => board.people.get(email)?.state === "active",
					}),
				})
				const all = ["C1", "G1", "M1", "D1"]
				const optional = all.slice(1)
				const marks = () =>
					sql.all(
						"SELECT * FROM read_marks WHERE subject IN ('chat:G1','chat:M1','chat:D1') ORDER BY person,subject",
					)
				const read = (n: number, ticked: ReadonlyArray<string>, expected: number) =>
					Effect.gen(function* () {
						const file = `f${n}`
						const id = `i${n}`
						const zip = yield* Effect.promise(() =>
							zipOf([
								said("users.json", [
									{ id: "U1", profile: { real_name: "Ada", email: ADA } },
									{ id: "U2", profile: { real_name: "Ben", email: BEN } },
									{ id: "U3", profile: { real_name: "Cy" } },
								]),
								...["channels", "groups", "mpims", "dms"].map((name, i) =>
									said(`${name}.json`, [{ id: all[i], name: all[i], members: ["U1"] }]),
								),
								...(n === 5
									? Array.from({ length: 100 }, (_, day) => said(`G1/2023-${day}.json`, []))
									: []),
								...all.map((channel) =>
									said(`${channel}/2024-01-01.json`, [
										...(channel === "G1" ? [{ text: "private malformed entry" }] : []),
										{ user: "U1", text: "Root", ts: "1704100000.000100" },
										...Array.from({ length: n === 1 ? 0 : n < 5 ? 1 : 2 }, (_, i) => ({
											user: channel === "C1" ? "U1" : "U3",
											text: `Reply ${i}`,
											thread_ts: "1704100000.000100",
											ts: `170410000${i + 1}.000000`,
											reactions: [{ name: "+1", users: ["U2"] }],
										})),
									]),
								),
							]),
						)
						board.files.begin(
							{
								id: file,
								name: "chat.zip",
								kind: "application/zip",
								size: zip.length,
								digest: "0".repeat(64),
							},
							file,
							person(ADA, 0),
						)
						uploads.set(file, zip)
						assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, chatBody(id, file)), 200)
						yield* run(id)
						board.imports.confirm(id, { U1: ADA, U2: BEN, U3: null }, ticked, person(ADA, 50))
						yield* run(id)
						const job = board.imports.get(id)
						assert.strictEqual(job?.state, "done")
						assert.strictEqual(job?.counts["messages"] ?? 0, expected)
						assert.strictEqual(job?.leftInAll, ticked.includes("G1") ? 1 : 0)
						assert.isFalse(JSON.stringify(job?.left).includes("private malformed entry"))
						assert.lengthOf(
							sql.all("SELECT key FROM changes WHERE key LIKE ?", `import:${id}:message:%`),
							expected,
						)
					})
				yield* read(1, optional, 4)
				const before = marks()
				yield* read(2, [], 1)
				assert.deepStrictEqual(marks(), before)
				assert.isEmpty(sql.all("SELECT * FROM contacts"))
				assert.lengthOf(sql.all("SELECT * FROM emoji"), 1)
				const check = (channel: string, count: number) => {
					const [root, ...replies] = board.messages.thread("channel", `chat:${channel}`)
					assert.strictEqual(root?.body, "Root")
					assert.lengthOf(replies, count)
					for (const reply of replies) {
						assert.strictEqual(reply.parent, root?.id)
					}
				}
				check("C1", 1)
				for (const channel of optional) {
					check(channel, 0)
				}
				yield* read(3, optional, 3)
				yield* read(4, optional, 0)
				for (const channel of all) {
					check(channel, 1)
				}
				assert.lengthOf(sql.all("SELECT * FROM emoji"), 4)
				yield* read(5, ["M1"], 2)
				for (const channel of all) {
					check(channel, channel === "C1" || channel === "M1" ? 2 : 1)
				}
			}),
		30_000,
	)

	it.effect(
		"offers its people and private parts, brings public channels and their threads, and keeps no stranger's email",
		() =>
			Effect.gen(function* () {
				const uploads = new Map<string, Uint8Array>()
				const { sql, board, start, run } = setUp({
					chat: chatSource({
						blobOf: (file) => board.imports.heldBlob(file),
						open: (blob) => Effect.succeed(openIn(uploads, blob)),
						...carryingIn(() => board, "chat", uploads),
						isMember: (email) => board.people.get(email)?.state === "active",
					}),
				})
				// a channel of someone's own already has the name
				board.channels.create({ id: "c_own", title: "general" }, person(BEN, 1), "k-own")
				const zip = yield* Effect.promise(() =>
					zipOf([
						said("users.json", [
							{ id: "U1", profile: { real_name: "Ada", email: ADA } },
							{ id: "U2", profile: { real_name: "Ben", email: BEN } },
							{ id: "U3", profile: { real_name: "Cy", email: "cy@elsewhere.example" } },
						]),
						said("channels.json", [
							{ id: "C1", name: "general", created: 1, members: ["U1", "U2", "U3"] },
						]),
						said("groups.json", [{ id: "G1", name: "secret", created: 1, members: ["U1"] }]),
						said("general/2024-01-01.json", [
							// The reply comes first in the file and rounds to the same millisecond as its parent.
							{ user: "U3", text: "Nice", ts: "1704100000.000200", thread_ts: "1704100000.000100" },
							{
								user: "U1",
								text: "Plan is up, <@U2>",
								ts: "1704100000.000100",
								reactions: [{ name: "+1", users: ["U2", "U3"] }],
							},
							{ subtype: "channel_join", user: "U3", text: "joined", ts: "1704100002.000000" },
						]),
						said("secret/2024-01-01.json", [{ user: "U1", text: "hush", ts: "1704100003.000000" }]),
					]),
				)
				board.files.begin(
					{
						id: "f1",
						name: "chat.zip",
						kind: "application/zip",
						size: zip.length,
						digest: "0".repeat(64),
					},
					"blob-f1",
					person(ADA, 0),
				)
				uploads.set("blob-f1", zip)
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, chatBody("i1", "f1")), 200)
				yield* run("i1")
				const offered = board.imports.get("i1")?.offered
				// a member's email is offered to match; a stranger's never
				assert.deepStrictEqual(
					offered?.people.map((each) => [each.id, each.email]),
					[
						["U1", ADA],
						["U2", BEN],
						["U3", null],
					],
				)
				assert.deepStrictEqual(
					offered?.private.map((each) => each.id),
					["G1"],
				)
				board.imports.confirm("i1", { U1: ADA, U2: BEN, U3: null }, [], person(ADA, 50))
				yield* run("i1")
				const done = board.imports.get("i1")
				assert.deepStrictEqual(
					[done?.state, done?.counts["channels"], done?.counts["messages"]],
					["done", 1, 2],
				)
				// the name was taken: the import's channel is named apart
				const channel = board.channels.get("chat:C1")
				assert.strictEqual(channel?.title, "general (imported)")
				assert.strictEqual(board.channels.get("c_own")?.title, "general")
				// the private channel was not ticked in
				assert.isUndefined(board.channels.get("chat:G1"))
				const [first, reply] = board.messages.thread("channel", "chat:C1")
				assert.deepStrictEqual([first?.body, first?.author], ["Plan is up, @Ben", ADA])
				assert.strictEqual(reply?.parent, first?.id)
				assert.strictEqual(board.contacts.get(reply?.author ?? "")?.name, "Cy")
				// a member's emoji came; a stranger's stayed behind
				assert.deepStrictEqual(sql.all("SELECT emoji, member FROM emoji"), [
					{ emoji: "👍", member: BEN },
				])
				// nothing woke: no notices for the mention, and no stranger's address anywhere
				assert.deepStrictEqual(sql.all("SELECT * FROM notices"), [])
				assert.isFalse(everything(sql).includes("cy@elsewhere.example"))
			}),
	)
})

const TOKEN = "fake-github-token-8M4"

/** GitHub with one private repository, answering each path; `refuse` answers every read with a 401 that says the token back. */
const privateGitHub = (refuse: boolean, comments: ReadonlyArray<number> = [9]) => {
	const sent: Array<{ host: string; method: string; auth: string | null }> = []
	const repo = "/repos/acme/secret"
	const pages = new Map<string, unknown>([
		[repo, { full_name: "acme/secret", private: true }],
		[`${repo}/assignees`, [{ login: "octo" }]],
		[`${repo}/labels`, []],
		[`${repo}/milestones`, []],
		[
			`${repo}/issues`,
			[
				{
					number: 1,
					title: "Fix the gate",
					body: "Words",
					state: "open",
					state_reason: null,
					created_at: "2026-01-02T03:04:05Z",
					user: { login: "octo" },
					assignee: { login: "octo" },
				},
			],
		],
		[
			`${repo}/issues/comments`,
			comments.map((id) => ({
				id,
				body: "Seen",
				created_at: "2026-01-03T03:04:05Z",
				user: { login: `reader${id}` },
				issue_url: "https://api.github.com/repos/acme/secret/issues/1",
			})),
		],
	])
	vi.stubGlobal("fetch", (input: Request | string | URL, init?: RequestInit) => {
		const request = new Request(input, init)
		const url = new URL(request.url)
		const auth = request.headers.get("authorization")
		sent.push({ host: url.host, method: request.method, auth })
		if (refuse) {
			// a GitHub that says back what it was sent: none of it may reach kira's words
			return Promise.resolve(
				Response.json({ message: `Bad credentials: ${auth ?? ""}` }, { status: 401 }),
			)
		}
		const body = pages.get(url.pathname)
		return Promise.resolve(
			body === undefined ? new Response("{}", { status: 404 }) : Response.json(body),
		)
	})
	return sent
}

/** Everything written to the console while `work` runs. */
const logged = <A, E>(work: Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		const lines: Array<string> = []
		const keep = (...parts: ReadonlyArray<unknown>) => {
			lines.push(
				parts.map((part) => (typeof part === "string" ? part : JSON.stringify(part))).join(" "),
			)
		}
		const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
			vi.spyOn(console, level).mockImplementation(keep),
		)
		const result = yield* Effect.ensuring(
			work,
			Effect.sync(() => {
				for (const spy of spies) {
					spy.mockRestore()
				}
			}),
		)
		return { result, lines }
	})

const githubBody = (id: string) =>
	JSON.stringify({ id, source: "github", key: githubKey(["acme/secret"], TOKEN) })

describe("a GitHub import with a token", () => {
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it.effect("does not add or restore comments on an issue from an earlier private import", () =>
		Effect.gen(function* () {
			const { board, start, run } = setUp({ github: githubApi })
			const bring = (id: string, selected: boolean, comments: ReadonlyArray<number>) =>
				Effect.gen(function* () {
					privateGitHub(false, comments)
					assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, githubBody(id)), 200)
					yield* run(id)
					board.imports.confirm(id, { octo: ADA }, selected ? ["acme/secret"] : [], person(ADA, 50))
					yield* run(id)
					const done = board.imports.existing(id)
					assert.strictEqual(done.state, "done")
					assert.deepStrictEqual(done.left, [])
					return cameIn(done)
				})
			assert.deepStrictEqual(yield* bring("g1", true, [9]), { issues: 1, comments: 1 })
			assert.deepStrictEqual(yield* bring("g2", true, [9, 10]), { comments: 1 })
			const at = person(ADA, 300)
			board.undoGroups.run(board.undoGroups.plan({ import: "g2" }, at), at, "undo-g2")
			const comment = (id: number) => board.messages.get(`github:acme.secret-comment-${id}`)
			assert.isTrue(comment(10)?.archived)
			const before = board.lastLine()
			assert.deepStrictEqual(yield* bring("g3", false, [9, 10, 11]), {})
			assert.strictEqual(board.lastLine(), before)
			assert.isTrue(comment(10)?.archived)
			assert.isUndefined(comment(11))
			assert.isUndefined(board.contacts.get("github:reader11"))
			assert.deepStrictEqual(yield* bring("g4", true, [9, 10, 11]), { comments: 2 })
			assert.isFalse(comment(10)?.archived)
			assert.isFalse(comment(11)?.archived)
		}),
	)

	it.effect("sends it only to GitHub, and leaves it in no table, answer, storage or log", () =>
		Effect.gen(function* () {
			const sent = privateGitHub(false)
			const { sql, board, kept, start, run } = setUp({ github: githubApi })
			const { lines } = yield* logged(
				Effect.gen(function* () {
					assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, githubBody("g1")), 200)
					yield* run("g1")
					assert.deepStrictEqual(
						board.imports.get("g1")?.offered.private.map((part) => part.id),
						["acme/secret"],
					)
					board.imports.confirm("g1", { octo: ADA }, ["acme/secret"], person(ADA, 50))
					yield* run("g1")
				}),
			)
			const done = board.imports.get("g1")
			assert.strictEqual(done?.state, "done")
			assert.strictEqual(board.issues.get("github:acme.secret-1")?.title, "Fix the gate")
			assert.isTrue(sent.length > 0)
			assert.isTrue(
				sent.every(
					(each) =>
						each.host === "api.github.com" &&
						each.method === "GET" &&
						each.auth === `Bearer ${TOKEN}`,
				),
			)
			assert.strictEqual(kept.size, 0)
			assert.isFalse(everything(sql).includes(TOKEN))
			assert.isFalse(JSON.stringify(done).includes(TOKEN))
			assert.isFalse(lines.some((line) => line.includes(TOKEN)))
		}),
	)

	it.effect("ends in fixed words when GitHub refuses it and says it back", () =>
		Effect.gen(function* () {
			privateGitHub(true)
			const { sql, board, kept, start, run } = setUp({ github: githubApi })
			const { lines } = yield* logged(
				Effect.gen(function* () {
					yield* start({ [ACTOR_HEADER]: ADA }, githubBody("g2"))
					yield* run("g2")
				}),
			)
			const failed = board.imports.get("g2")
			assert.strictEqual(failed?.state, "failed")
			assert.strictEqual(failed?.why, "The source refused that key.")
			assert.strictEqual(kept.size, 0)
			assert.isFalse(everything(sql).includes(TOKEN))
			assert.isFalse(JSON.stringify(failed).includes(TOKEN))
			assert.isFalse(lines.some((line) => line.includes(TOKEN)))
		}),
	)
})

/** Table t1, and an upload of rows as JSON, held by the file's id. */
const withRows = (list: ReadonlyArray<unknown>, pause = Effect.void) => {
	const made = setUp({}, pause)
	const { board, uploads } = made
	board.tables.create({ id: "t1", title: "Leads" }, person(ADA, 1), "k-t1")
	board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, person(ADA, 2), "k-f1")
	board.tables.addField(
		"t1",
		{ id: "f_size", name: "Size", kind: "number" },
		person(ADA, 3),
		"k-f2",
	)
	const bytes = new TextEncoder().encode(JSON.stringify(list))
	const upload = (id: string) => {
		board.files.begin(
			{
				id,
				name: "rows.json",
				kind: "application/json",
				size: bytes.length,
				digest: "0".repeat(64),
			},
			`blob-${id}`,
			person(ADA, 4),
		)
		uploads.set(`blob-${id}`, bytes)
	}
	upload("f1")
	return { ...made, upload }
}
const body = JSON.stringify({ id: "i1", source: "table-rows", key: "f1", target: "t1" })
const many = (count: number) =>
	Array.from({ length: count }, (_, at) => ({ f_name: `Lead ${at + 1}`, f_size: at }))

describe("rows for a table, from the person's own upload", () => {
	it.effect(
		"acknowledges the original paste after a lost start reply without taking a fresh upload",
		() =>
			Effect.gen(function* () {
				const { board, post, start, upload, rowsJob, job, kept, nudged, uploads } = withRows(
					many(1001),
				)
				const headers = { [ACTOR_HEADER]: ADA }
				yield* post(headers, body)
				upload("f2")
				const retry = { id: "i1", source: "table-rows", key: "f2", target: "t1" }
				const again = JSON.stringify(retry)
				const check = Effect.gen(function* () {
					const before = board.lastLine()
					const original = board.imports.existing("i1")
					const response = yield* post(headers, again)
					assert.strictEqual(response.status, 200)
					assert.deepStrictEqual(
						yield* Effect.promise(() => HttpServerResponse.toWeb(response).json()),
						original,
					)
					assert.deepStrictEqual(board.imports.list(), [original])
					assert.strictEqual(board.lastLine(), before)
					assert.deepStrictEqual(nudged, ["i1"])
					assert.isUndefined(board.imports.heldBlob("f2"))
				})
				const reads = vi.spyOn(uploads, "get")
				yield* check
				assert.strictEqual(reads.mock.calls.length, 0)
				assert.strictEqual(kept.get(keyName("i1")), "f1")
				assert.strictEqual((yield* rowsJob.step("i1", 100))._tag, "Now")
				yield* check
				assert.strictEqual(board.imports.existing("i1").done, 1000)
				assert.strictEqual(kept.get(keyName("i1")), "f1")
				assert.strictEqual((yield* rowsJob.step("i1", 101))._tag, "Idle")
				yield* job.forget("i1")
				yield* check
				assert.strictEqual(board.imports.existing("i1").state, "done")
				assert.strictEqual(kept.size, 0)
				assert.deepStrictEqual(reads.mock.calls, [["blob-f1"], ["blob-f1"]])
				assert.strictEqual(board.tables.get("t1")?.rows, 1001)
				assert.strictEqual(board.tables.row("i1-r1001")?.cells["f_name"], "Lead 1001")
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: BEN }, again), 409)
				for (const change of [{ target: undefined }, { target: "t2" }, { source: "tracker" }]) {
					assert.strictEqual(yield* start(headers, JSON.stringify({ ...retry, ...change })), 409)
				}
				assert.strictEqual(yield* start(headers, JSON.stringify({ ...retry, id: "i2" })), 200)
				assert.deepStrictEqual(nudged, ["i1", "i2"])
			}),
	)
	it.effect("does not restart a validating, failed or stopped paste", () =>
		Effect.gen(function* () {
			const { board, start, nudged, kept } = withRows(many(1))
			for (const state of ["uploaded", "failed", "stopped"]) {
				board.imports.start(state, "table-rows", person(ADA, 10), "f1", "t1")
				if (state === "failed") {
					board.imports.finish(state, { why: "not rows" }, 20)
				}
				if (state === "stopped") {
					board.imports.stop(state, person(ADA, 20))
				}
				const before = board.imports.existing(state)
				const retry = JSON.stringify({ id: state, source: "table-rows", key: "f1", target: "t1" })
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, retry), 409)
				assert.deepStrictEqual(board.imports.get(state), before)
			}
			assert.strictEqual(kept.size, 0)
			assert.deepStrictEqual(nudged, [])
		}),
	)
	it.effect("stopping during initial validation never starts the job", () =>
		Effect.gen(function* () {
			const gate = yield* barrier
			const { board, start, kept, nudged, rowsJob } = withRows(many(1), gate.wait)
			const fiber = yield* Effect.forkChild(start({ [ACTOR_HEADER]: ADA }, body))
			yield* gate.entered
			assert.deepStrictEqual(yield* rowsJob.step("i1", 10), { _tag: "Superseded" })
			const stopped = board.imports.stop("i1", person(ADA, 40))
			yield* gate.release
			assert.strictEqual(yield* Fiber.join(fiber), 409)
			assert.deepStrictEqual(board.imports.get("i1"), stopped)
			assert.strictEqual(kept.size, 0)
			assert.deepStrictEqual(nudged, [])
		}),
	)
	for (const during of ["first batch", "failure", "second batch", "Undo paste", "UndoLast"]) {
		it.effect(`never writes after Stop during ${during}`, () =>
			Effect.gen(function* () {
				const gate = yield* barrier
				const { board, start, sql, store, uploads, rowsJob } = withRows(many(1001))
				yield* start({ [ACTOR_HEADER]: ADA }, body)
				if (during !== "first batch" && during !== "failure") {
					yield* rowsJob.step("i1", 100)
				}
				const delayed = makeRowsImport(board, store, {
					blobOf: board.imports.heldBlob,
					read: (blob) =>
						Effect.andThen(
							gate.wait,
							during === "failure"
								? Effect.fail(new UploadUnread({}))
								: Effect.succeed(uploads.get(blob) ?? null),
						),
				})
				const fiber = yield* Effect.forkChild(delayed.step("i1", 101))
				yield* gate.entered
				if (during === "UndoLast") {
					board.undoLast(person(ADA, 102), 0, "k-undo")
				} else {
					board.imports.stop("i1", person(ADA, 102))
					if (during === "Undo paste") {
						board.undoGroups.run({ rows: "i1" }, person(ADA, 103), "k-undo")
					}
				}
				const before = board.lastLine()
				const stopped = board.imports.existing("i1")
				assert.strictEqual(stopped.state, "stopped")
				yield* gate.release
				assert.deepStrictEqual(yield* Fiber.join(fiber), { _tag: "Idle" })
				const reopened = makeBoard(sql)
				assert.strictEqual(reopened.lastLine(), before)
				assert.deepStrictEqual(reopened.imports.get("i1"), stopped)
				assert.strictEqual(reopened.tables.get("t1")?.rows, during === "second batch" ? 1000 : 0)
			}),
		)
	}
	it.effect("a superseded read cannot clear the next batch's retry or schedule another wake", () =>
		Effect.gen(function* () {
			const gate = yield* barrier
			const { board, start, store, uploads, rowsJob } = withRows(many(1001))
			yield* start({ [ACTOR_HEADER]: ADA }, body)
			const delayed = makeRowsImport(board, store, {
				blobOf: board.imports.heldBlob,
				read: (blob) => Effect.as(gate.wait, uploads.get(blob) ?? null),
			})
			const down = makeRowsImport(board, store, {
				blobOf: board.imports.heldBlob,
				read: () => Effect.fail(new UploadUnread({})),
			})
			const fiber = yield* Effect.forkChild(delayed.step("i1", 100))
			yield* gate.entered
			assert.strictEqual((yield* rowsJob.step("i1", 101))._tag, "Now")
			assert.deepStrictEqual(yield* down.step("i1", 102), { _tag: "After", ms: 30_000 })
			const before = board.lastLine()
			yield* gate.release
			assert.deepStrictEqual(yield* Fiber.join(fiber), { _tag: "Superseded" })
			assert.strictEqual(board.lastLine(), before)
			assert.deepStrictEqual(yield* down.step("i1", 103), { _tag: "After", ms: 120_000 })
			assert.strictEqual((yield* rowsJob.step("i1", 104))._tag, "Idle")
			assert.strictEqual(board.tables.get("t1")?.rows, 1001)
		}),
	)
	it.effect("rolls back rows and history when progress fails", () =>
		Effect.gen(function* () {
			const { board, start, sql, rowsJob } = withRows(many(1001))
			yield* start({ [ACTOR_HEADER]: ADA }, body)
			yield* rowsJob.step("i1", 100)
			const before = board.lastLine()
			sql.run(
				"CREATE TRIGGER refuse_progress BEFORE UPDATE OF done ON imports BEGIN SELECT RAISE(ABORT, 'write failed'); END",
			)
			assert.deepStrictEqual(yield* rowsJob.step("i1", 101), { _tag: "Idle" })
			const reopened = makeBoard(sql)
			assert.strictEqual(reopened.lastLine(), before)
			assert.strictEqual(reopened.imports.get("i1")?.state, "failed")
			assert.strictEqual(reopened.imports.get("i1")?.done, 1000)
			assert.strictEqual(reopened.tables.get("t1")?.rows, 1000)
		}),
	)
	it.effect(
		"checks every row at the start, then writes a batch a wake, going on after a restart",
		() =>
			Effect.gen(function* () {
				const { board, start, store, uploads } = withRows(many(2500))
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, body), 200)
				assert.deepStrictEqual(
					[
						board.imports.get("i1")?.state,
						board.imports.get("i1")?.total,
						board.imports.get("i1")?.target,
					],
					["running", 2500, "t1"],
				)
				const first = makeRowsImport(board, store, {
					blobOf: (file) => board.imports.heldBlob(file),
					read: (blob) => Effect.succeed(uploads.get(blob) ?? null),
				})
				assert.strictEqual((yield* first.step("i1", 100))._tag, "Now")
				assert.strictEqual(board.imports.get("i1")?.done, 1000)
				// the object restarts: a new job reads where the import stands from the board
				const again = makeRowsImport(board, store, {
					blobOf: (file) => board.imports.heldBlob(file),
					read: (blob) => Effect.succeed(uploads.get(blob) ?? null),
				})
				assert.strictEqual((yield* again.step("i1", 101))._tag, "Now")
				assert.strictEqual((yield* again.step("i1", 102))._tag, "Idle")
				assert.deepStrictEqual(
					[
						board.imports.get("i1")?.state,
						board.imports.get("i1")?.done,
						board.imports.get("i1")?.counts,
					],
					["done", 2500, { rows: 2500 }],
				)
				assert.strictEqual(board.tables.get("t1")?.rows, 2500)
				assert.strictEqual(board.tables.row("i1-r1001")?.cells["f_name"], "Lead 1001")
				// one batch undoes as one group
				board.undoGroups.run(
					board.undoGroups.plan({ import: "i1", batch: 1 }, person(ADA, 200)),
					person(ADA, 200),
					"k-undo",
				)
				assert.strictEqual(board.tables.get("t1")?.rows, 1500)
			}),
	)

	it.effect(
		"waits and reads again when its upload cannot be read, and ends only at the third in a row",
		() =>
			Effect.gen(function* () {
				const { board, start, store, uploads } = withRows(many(1500))
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, body), 200)
				let down = 0
				const job = makeRowsImport(board, store, {
					blobOf: (file) => board.imports.heldBlob(file),
					read: (blob) => {
						if (down > 0) {
							down -= 1
							return Effect.fail(new UploadUnread({}))
						}
						return Effect.succeed(uploads.get(blob) ?? null)
					},
				})
				assert.strictEqual((yield* job.step("i1", 100))._tag, "Now")
				// the bucket fails twice: the import waits each time and is still running
				down = 2
				assert.deepStrictEqual(yield* job.step("i1", 101), { _tag: "After", ms: 30_000 })
				assert.deepStrictEqual(yield* job.step("i1", 102), { _tag: "After", ms: 120_000 })
				assert.deepStrictEqual(
					[board.imports.get("i1")?.state, board.imports.get("i1")?.done],
					["running", 1000],
				)
				// it reads again and finishes: the failures before are forgotten
				assert.strictEqual((yield* job.step("i1", 103))._tag, "Idle")
				assert.deepStrictEqual(
					[board.imports.get("i1")?.state, board.tables.get("t1")?.rows],
					["done", 1500],
				)
			}),
	)

	it.effect(
		"ends when its upload cannot be read three times in a row, keeping the rows before",
		() =>
			Effect.gen(function* () {
				const { board, start, store, uploads } = withRows(many(1500))
				assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, body), 200)
				let down = false
				const job = makeRowsImport(board, store, {
					blobOf: (file) => board.imports.heldBlob(file),
					read: (blob) =>
						down ? Effect.fail(new UploadUnread({})) : Effect.succeed(uploads.get(blob) ?? null),
				})
				assert.strictEqual((yield* job.step("i1", 100))._tag, "Now")
				down = true
				assert.strictEqual((yield* job.step("i1", 101))._tag, "After")
				assert.strictEqual((yield* job.step("i1", 102))._tag, "After")
				assert.strictEqual((yield* job.step("i1", 103))._tag, "Idle")
				assert.deepStrictEqual(
					[board.imports.get("i1")?.state, board.tables.get("t1")?.rows],
					["failed", 1000],
				)
			}),
	)

	it.effect("does not blame the file when the board itself could not write a batch", () =>
		Effect.gen(function* () {
			const { board, start, store, uploads } = withRows(many(10))
			assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, body), 200)
			const broken: Board = {
				...board,
				tables: {
					...board.tables,
					addBatch: () => {
						throw new TypeError("the disk is full")
					},
				},
			}
			const job = makeRowsImport(broken, store, {
				blobOf: (file) => board.imports.heldBlob(file),
				read: (blob) => Effect.succeed(uploads.get(blob) ?? null),
			})
			assert.strictEqual((yield* job.step("i1", 100))._tag, "Idle")
			const ended = board.imports.get("i1")
			assert.strictEqual(ended?.state, "failed")
			assert.strictEqual(ended?.why, "Some rows couldn't be written. The rows before it stay.")
		}),
	)

	it.effect("refuses a file with a bad row whole, naming it, and writes nothing", () =>
		Effect.gen(function* () {
			const list = many(50).map((row, at) => (at === 36 ? { ...row, f_size: "lots" } : row))
			const { board, start, kept } = withRows(list)
			assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, body), 400)
			const ended = board.imports.get("i1")
			assert.strictEqual(ended?.state, "failed")
			assert.match(ended?.why ?? "", /^Row 37: /u)
			assert.strictEqual(board.tables.get("t1")?.rows, 0)
			assert.isUndefined(kept.get(keyName("i1")))
		}),
	)

	it.effect("goes only into a table that is there", () =>
		Effect.gen(function* () {
			const { start } = withRows(many(1))
			const gone = JSON.stringify({ id: "i2", source: "table-rows", key: "f1", target: "nope" })
			assert.strictEqual(yield* start({ [ACTOR_HEADER]: ADA }, gone), 404)
		}),
	)
})

describe("an import from GitHub", () => {
	const REPO = "/repos/acme/app"
	const bug = { id: 1, name: "Bug", color: "d73a4a" }
	const docs = { id: 2, name: "docs", color: "0075ca" }
	const beta = {
		number: 4,
		title: "Beta",
		due_on: "2027-03-31T07:00:00Z",
		created_at: "2026-01-01T00:00:00Z",
	}
	const first = {
		number: 12,
		title: "Crashes on start",
		body: "It does.",
		state: "open",
		created_at: "2026-01-02T00:00:00Z",
		user: { login: "octo" },
		assignee: { login: "mona" },
		assignees: [{ login: "mona" }, { login: "hubot" }],
		labels: [bug, docs],
		milestone: beta,
	}
	const ANSWERS: ReadonlyMap<string, unknown> = new Map<string, unknown>([
		[REPO, { full_name: "acme/app", private: false }],
		[`${REPO}/assignees`, [{ login: "mona" }]],
		[`${REPO}/labels`, [bug, docs, { id: 3, name: "unused", color: "ededed" }]],
		[`${REPO}/milestones`, [beta, { ...beta, number: 5, title: "Later", due_on: null }]],
		[`${REPO}/issues`, [first]],
		[`${REPO}/issues/comments`, []],
	])
	const answering = () =>
		vi.stubGlobal("fetch", (input: Request | string | URL) =>
			Promise.resolve(Response.json(ANSWERS.get(new URL(new Request(input).url).pathname))),
		)
	const bringIn = (made: ReturnType<typeof setUp>, id: string, target?: string) =>
		Effect.gen(function* () {
			const body = { id, source: "github", key: "acme/app", ...(target ? { target } : {}) }
			assert.strictEqual(yield* made.start({ [ACTOR_HEADER]: ADA }, JSON.stringify(body)), 200)
			yield* made.run(id)
			made.board.imports.confirm(id, { mona: BEN }, [], person(ADA, 150))
			yield* made.run(id)
			return made.board.imports.get(id)
		})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it.effect(
		"brings labels, milestones and the other assignees, and nothing new a second time",
		() =>
			Effect.gen(function* () {
				answering()
				const made = setUp({ github: githubApi })
				const { board } = made
				board.projects.create({ id: "p1", title: "App" }, person(ADA, 5), "p1")
				board.labels.create({ id: "l_bug", name: "bug", color: "purple" }, person(ADA, 6), "l1")
				const done = yield* bringIn(made, "g1", "p1")
				assert.strictEqual(done?.state, "done")
				assert.deepStrictEqual(
					board.labels.list().map(({ name, color }) => [name, color]),
					[
						// the one here already keeps its name and colour
						["bug", "purple"],
						["docs", "blue"],
						["unused", "gray"],
					],
				)
				assert.deepStrictEqual(
					board.milestones.of("p1").map(({ name, target, issues }) => [name, target, issues]),
					[
						["Beta", 20_270_331, 1],
						["Later", null, 0],
					],
				)
				const brought = board.issues.byNumber(1)
				assert.deepStrictEqual(
					[brought?.project, brought?.assignee, brought?.description],
					["p1", BEN, "It does.\n\nAlso assigned there: hubot"],
				)
				assert.lengthOf(brought?.labels ?? [], 2)
				assert.isTrue(brought?.labels.includes("l_bug"))
				const again = yield* bringIn(made, "g2", "p1")
				assert.deepStrictEqual(
					Object.values(again?.counts ?? { none: 1 }).filter((count) => count > 0),
					[],
				)
				assert.lengthOf(board.labels.list(), 3)
				assert.lengthOf(board.milestones.of("p1"), 2)
			}),
	)

	it.effect("leaves milestones out with no project, and is refused into one that is gone", () =>
		Effect.gen(function* () {
			answering()
			const made = setUp({ github: githubApi })
			yield* bringIn(made, "g1")
			assert.lengthOf(made.board.milestones.of(), 0)
			assert.lengthOf(made.board.issues.byNumber(1)?.labels ?? [], 2)
			const body = JSON.stringify({ id: "g2", source: "github", key: "acme/app", target: "nope" })
			assert.strictEqual(yield* made.start({ [ACTOR_HEADER]: ADA }, body), 404)
		}),
	)
})
