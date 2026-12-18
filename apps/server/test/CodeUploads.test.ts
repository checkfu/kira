import { makeBoard } from "@kira/board/Board"
import { START_FILES_KEPT } from "@kira/board/CodeSessions"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import { DatabaseSync } from "node:sqlite"
import { TestClock } from "effect/testing"
import { makeCheckfu } from "../src/Checkfu.ts"
import { makeCodeRoutes } from "../src/CodeRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"
import { startRun } from "../src/CodeRuns.ts"
import { FILE_BYTES_MOST, FILE_NAME_HEADER } from "../src/UploadedFiles.ts"
import { makeAutomationRunner } from "../src/AutomationRunner.ts"
import { Board, Host, Pulse } from "../src/Services.ts"
import { makeWorkspaceClocks } from "../src/WorkspaceClocks.ts"
import type { ClockStorage } from "../src/WorkspaceClocks.ts"

// Files a person gives a session before it begins: kept on the host and held for its start, only by
// their own hand, under a name that is only a name, and removed a day on when nothing began.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const NEW = `code_${"b".repeat(32)}`
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

/** The agent service with nothing behind it: a call a test doesn't stand in for fails the test. */
const UNASKED = Effect.runSync(
	makeCheckfu(
		{ url: "http://host.test", key: Redacted.make("k") },
		Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) => Effect.die(`Nothing answers ${request.url} here`)),
		),
	),
)

/** When the stand-in storage is to wake, if it is. */
interface Alarm {
	at: number | null
}

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	const attached: Array<{ name: string; type: string; size: number; run: string | null }> = []
	const dropped: Array<string> = []
	let made = 0
	const checkfu = {
		...UNASKED,
		attach: (
			run: string | null,
			file: { readonly name: string; readonly type: string; readonly bytes: Uint8Array },
			folder: string,
		) =>
			Effect.sync(() => {
				made += 1
				attached.push({ name: file.name, type: file.type, size: file.bytes.length, run })
				return {
					file: `file_${made}`,
					mount: `${folder}/${file.name}`,
					path: `/mnt/session/uploads/${folder}/${file.name}`,
				}
			}),
		dropFile: (file: string) => Effect.sync(() => void dropped.push(file)),
	}
	const routes = builtOf(makeCodeRoutes(board, checkfu))
	const send = (who: string, name: string, bytes: Uint8Array, type = "text/plain", id = NEW) =>
		Effect.flatMap(
			answeredBy(
				routes,
				new Request(`http://kira/api/code/sessions/${id}/uploads`, {
					method: "POST",
					headers: {
						[ACTOR_HEADER]: who,
						[FILE_NAME_HEADER]: encodeURIComponent(name),
						"content-type": type,
					},
					body: new Blob([bytes.slice()]),
				}),
			),
			Option.match({
				onNone: () => Effect.succeed({ status: 0, body: "" }),
				onSome: (response) =>
					Effect.promise(async () => ({
						status: response.status,
						body: await HttpServerResponse.toWeb(response).text(),
					})),
			}),
		)
	return { board, attached, dropped, checkfu, send }
}

describe("files given to a session before it begins", () => {
	it.effect("are kept on the host and held, under a name that is only a name", () =>
		Effect.gen(function* () {
			const { board, attached, send } = setUp()
			const placed = yield* send(ADA, "notes.txt", new TextEncoder().encode("hello"))
			assert.strictEqual(placed.status, 200)
			assert.match(placed.body, /"path":"\/mnt\/session\/uploads\/[0-9a-z]+\/notes\.txt"/u)
			// kept on the host in no session, and held for the session's start
			assert.strictEqual(attached[0]?.run, null)
			assert.deepStrictEqual(
				board.code.heldFiles(NEW, ADA, "host").map((held) => held.name),
				["notes.txt"],
			)
			// a path in the name is dropped, and a name that is only dots is no name
			assert.strictEqual((yield* send(ADA, "../../etc/passwd", PNG)).status, 200)
			assert.strictEqual(attached[1]?.name, "passwd")
			assert.strictEqual((yield* send(ADA, String.raw`C:\Users\ada\.ssh\id_rsa`, PNG)).status, 200)
			assert.strictEqual(attached[2]?.name, "id_rsa")
			assert.strictEqual((yield* send(ADA, "...", PNG)).status, 400)
			assert.strictEqual((yield* send(ADA, "a/b/", PNG)).status, 400)
			for (const held of board.code.heldFiles(NEW, ADA, "host")) {
				assert.notInclude(held.path, "..")
				assert.strictEqual(held.path.split("/").length, 2)
			}
		}),
	)

	it.effect(
		"are typed by their bytes, not by what the browser called them, and sized by them",
		() =>
			Effect.gen(function* () {
				const { attached, send } = setUp()
				yield* send(ADA, "a.txt", PNG, "text/plain")
				yield* send(ADA, "b.png", new TextEncoder().encode("just text"), "image/png")
				assert.deepStrictEqual(
					attached.map((each) => each.type),
					["image/png", "application/octet-stream"],
				)
				assert.strictEqual((yield* send(ADA, "empty", new Uint8Array(0))).status, 400)
				assert.strictEqual(
					(yield* send(ADA, "big.bin", new Uint8Array(FILE_BYTES_MOST + 1))).status,
					413,
				)
				assert.strictEqual(attached.length, 2)
			}),
	)

	it.effect(
		"are given to a session that has begun, on its run, by its owner alone; and are a person's, held for them alone",
		() =>
			Effect.gen(function* () {
				const { board, attached, dropped, send } = setUp()
				board.code.host(
					{ id: NEW, title: "Go", prompt: "Build it", project: null, model: "m" },
					person(ADA, 2),
					"k1",
				)
				// begun but with no run yet: said so, and nothing reached the host
				assert.strictEqual((yield* send(ADA, "late.txt", PNG)).status, 409)
				assert.strictEqual(attached.length, 0)
				// with its run, a file is given to it now, where its agent finds it: its owner's alone
				board.code.attach(NEW, "cf_1", person(ADA, 3), "k2")
				assert.strictEqual((yield* send(BEN, "ben.txt", PNG)).status, 404)
				assert.strictEqual(attached.length, 0)
				const given = yield* send(ADA, "late.png", PNG, "image/png")
				assert.strictEqual(given.status, 200)
				assert.match(given.body, /"path":"\/mnt\/session\/uploads\/[0-9a-z]+\/late\.png"/u)
				assert.deepStrictEqual(
					attached.map((each) => [each.name, each.run]),
					[["late.png", "cf_1"]],
				)
				// nothing is held for a start that has happened
				assert.deepStrictEqual(board.code.heldFiles(NEW, ADA, "host"), [])
				attached.length = 0
				// another id: Ben's files are Ben's, and Ada's start of an id Ben chose uses none of them
				const OTHER = `code_${"c".repeat(32)}`
				assert.strictEqual((yield* send(BEN, "ben.txt", PNG, "text/plain", OTHER)).status, 200)
				assert.deepStrictEqual(board.code.heldFiles(OTHER, ADA, "host"), [])
				assert.deepStrictEqual(
					board.code.heldFiles(OTHER, BEN, "host").map((held) => held.name),
					["ben.txt"],
				)
				// one the board would not hold (too many) is not left on the host
				for (let n = 0; n < 20; n += 1) {
					yield* send(ADA, `f${n}.txt`, PNG, "text/plain", `code_${"d".repeat(32)}`)
				}
				assert.strictEqual(dropped.length, 0)
				assert.strictEqual(
					(yield* send(ADA, "one-too-many.txt", PNG, "text/plain", `code_${"d".repeat(32)}`))
						.status,
					400,
				)
				assert.strictEqual(dropped.length, 1)
			}),
	)

	it.effect(
		"are placed in the run's uploads when the session starts, the starting person's own alone",
		() =>
			Effect.gen(function* () {
				const { board, send } = setUp()
				yield* send(ADA, "spec.pdf", PNG)
				yield* send(BEN, "ben's.txt", PNG)
				const session = board.code.host(
					{ id: NEW, title: "Go", prompt: "Build it", project: null, model: "m" },
					person(ADA, 5),
					"k1",
				)
				const asked: Array<Parameters<typeof UNASKED.start>[0]["files"]> = []
				const host = {
					...UNASKED,
					start: (options: Parameters<typeof UNASKED.start>[0]) =>
						Effect.sync(() => {
							asked.push(options.files)
							return "run_1"
						}),
					end: () => Effect.void,
					models: Effect.succeed(["first"]),
					environments: Effect.succeed([]),
					vaults: Effect.succeed([]),
				}
				assert.isTrue(yield* startRun(board, host, session, person(ADA, 6)))
				// Ben uploaded under the same id too; only the starting person's files go in
				assert.deepStrictEqual(
					asked[0]?.map((each) => each.path.split("/").at(-1)),
					["spec.pdf"],
				)
			}),
	)

	it.effect("never given to a session go a day later, from the host's storage too", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1_800_000_000_000)
			const { board, dropped, checkfu, send } = setUp()
			yield* send(ADA, "lost.txt", PNG)
			const erased: Array<string> = []
			board.code.holdFile(
				{ session: NEW, file: "start/x/1", path: "a.txt", name: "a.txt", kept: "kira" },
				person(ADA, 1_800_000_000_000),
			)
			const kept: Array<number> = []
			const alarm: Alarm = { at: null }
			const storage: ClockStorage = {
				getAlarm: () => Promise.resolve(alarm.at),
				setAlarm: (at) => {
					if (at <= 0) {
						return Promise.reject(
							new TypeError("setAlarm() cannot be called with an alarm time <= 0"),
						)
					}
					alarm.at = at
					return Promise.resolve()
				},
				deleteAlarm: () => {
					alarm.at = null
					return Promise.resolve()
				},
				get: () => Promise.resolve(undefined),
				put: (_, at) => {
					kept.push(at)
					return Promise.resolve()
				},
				delete: () => Promise.resolve(true),
			}
			const runner = yield* makeAutomationRunner().pipe(Effect.provideService(Board, board))
			const { scheduler } = yield* makeWorkspaceClocks({
				storage,
				runner,
				erase: (key) => Effect.sync(() => erased.push(key) > 0),
				settle: Effect.void,
				other: Effect.succeed(null),
			}).pipe(
				Effect.provide([
					Layer.succeed(Board, board),
					Layer.succeed(Pulse, { tell: Effect.void }),
					Layer.succeed(Host, checkfu),
				]),
			)
			yield* scheduler.wake
			assert.isNotNull(alarm.at)
			yield* TestClock.setTime(1_800_000_000_000 + START_FILES_KEPT + 1000)
			alarm.at = null
			yield* scheduler.ring
			// each from where it was kept
			assert.deepStrictEqual([dropped, erased], [["file_1"], ["start/x/1"]])
			assert.deepStrictEqual(board.code.heldFiles(NEW, ADA, "host"), [])
			assert.deepStrictEqual(board.code.heldFiles(NEW, ADA, "kira"), [])
		}),
	)
})
