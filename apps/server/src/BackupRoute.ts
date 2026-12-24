import type { Board } from "@kira/board/Board"
import * as Clock from "effect/Clock"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Stream from "effect/Stream"
import { askBoard } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"

/** Where a member downloads their own backup: what they may read of the workspace, a line to each stretch of rows. */
export const BACKUP_PATH = "/api/backup"

/**
 * A member's own backup, read as fast as they take it. One that cannot go on breaks the download off,
 * so a browser never keeps half of one as if it were whole; its last line says so too.
 */
export const backupRoute = (board: Pick<Board, "bots" | "ownBackup">) =>
	Effect.gen(function* () {
		const actor = yield* memberCalling(board)
		const lines = yield* askBoard(() => board.ownBackup(actor))
		const next = Effect.flatMap(Clock.currentTimeMillis, (now) => askBoard(() => lines.next(now)))
		const day = DateTime.formatIsoDateUtc(DateTime.makeUnsafe(actor.at))
		return HttpServerResponse.stream(
			Stream.unfold(undefined, () =>
				Effect.map(next, (text) => (text === undefined ? undefined : ([text, undefined] as const))),
			).pipe(Stream.encodeText, Stream.ensuring(Effect.sync(lines.close))),
			{
				contentType: "application/x-ndjson",
				headers: {
					"content-disposition": `attachment; filename="kira-backup-${day}.ndjson"`,
					"cache-control": "private, no-store",
					"x-content-type-options": "nosniff",
				},
			},
		)
	}).pipe(
		Effect.catchTag("Answered", ({ message, status }) =>
			Effect.succeed(HttpServerResponse.text(message, { status })),
		),
	)
