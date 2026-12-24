import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BACKUP_PATH, backupRoute } from "../src/BackupRoute.ts"

// What a member's browser gets when it downloads their own backup.

const ADA = "ada@example.com"

const workspace = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	return board
}
const asked = (board: Parameters<typeof backupRoute>[0], email?: string) =>
	Effect.map(
		Effect.provideService(
			backupRoute(board),
			HttpServerRequest.HttpServerRequest,
			HttpServerRequest.fromWeb(
				new Request(`https://kira.example${BACKUP_PATH}`, {
					headers: email === undefined ? {} : { [ACTOR_HEADER]: email },
				}),
			),
		),
		(answer) => HttpServerResponse.toWeb(answer),
	)

describe("a member's own backup", () => {
	it.effect("is a file of lines, whole to its last, and another may be taken after it", () =>
		Effect.gen(function* () {
			const board = workspace()
			for (const _ of [1, 2]) {
				const answer = yield* asked(board, ADA)
				assert.strictEqual(answer.status, 200)
				assert.strictEqual(
					answer.headers.get("content-disposition"),
					'attachment; filename="kira-backup-1970-01-01.ndjson"',
				)
				assert.strictEqual(answer.headers.get("cache-control"), "private, no-store")
				const lines = (yield* Effect.promise(() => answer.text())).trimEnd().split("\n")
				assert.include(lines[0], '"version":2')
				assert.include(lines.at(-1), '"end":true')
			}
		}),
	)

	it.effect("is refused to a stranger and to anyone signed out", () =>
		Effect.gen(function* () {
			const board = workspace()
			assert.strictEqual((yield* asked(board)).status, 401)
			const stranger = yield* asked(board, "new@example.com")
			assert.strictEqual(stranger.status, 403)
			assert.notInclude(yield* Effect.promise(() => stranger.text()), ADA)
		}),
	)

	it.effect("breaks off when the workspace's own backup begins, and never ends as if whole", () =>
		Effect.gen(function* () {
			const board = workspace()
			const answer = yield* asked(board, ADA)
			board.backupLines(0).close()
			const read = yield* Effect.promise(() => answer.text().catch(() => "broke off"))
			assert.strictEqual(read, "broke off")
		}),
	)

	it.effect("is over when its reader leaves", () =>
		Effect.gen(function* () {
			const board = workspace()
			const answer = yield* asked(board, ADA)
			const reader = answer.body?.getReader()
			yield* Effect.promise(async () => {
				await reader?.read()
				await reader?.cancel()
			})
			assert.strictEqual((yield* asked(board, ADA)).status, 200)
		}),
	)
})
