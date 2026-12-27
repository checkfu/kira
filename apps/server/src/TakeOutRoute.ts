import type { Board } from "@kira/board/Board"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Stream from "effect/Stream"
import { ATTACHMENT } from "./ExportNames.ts"
import { memberCalling } from "./Callers.ts"
import type { CopyBucket } from "./FileCopies.ts"
import { takeOut } from "./TakeOut.ts"
import type { Asked } from "./TakeOut.ts"
import { zipped } from "./ZipWrite.ts"
import type { ZipEntry } from "./ZipWrite.ts"

/** Where a member downloads what they may read here as files other tools read, in one zip. */
export const TAKE_OUT_PATHS: ReadonlyMap<string, Asked> = new Map([
	["/api/export", "everything"],
	["/api/export/docs", "docs"],
])

/** What the zip says of files whose bytes could not be found, in place of them. */
const MISSING = "Missing files.txt"

/**
 * Read as fast as they take it, like their backup, and kept nowhere. One that cannot go on breaks
 * the download off, so a browser never keeps half of one as if it were whole.
 */
export const takeOutRoute = <E>(board: Board, bucket: Pick<CopyBucket<E>, "get">, asked: Asked) =>
	Effect.gen(function* () {
		const actor = yield* memberCalling(board)
		const missing: Array<string> = []
		const encoder = new TextEncoder()
		const wordsOf = (words: Iterable<string>) =>
			Stream.map(Stream.fromIterable(words, { chunkSize: 1 }), (each) => encoder.encode(each))
		const entries = Stream.fromIterable(takeOut(board, actor, asked), { chunkSize: 1 }).pipe(
			Stream.flatMap((each): Stream.Stream<ZipEntry<E>, E> =>
				"words" in each
					? Stream.succeed({ ...each, bytes: wordsOf(each.words()) })
					: Stream.unwrap(
							Effect.map(bucket.get(each.blob), (found) => {
								if (found === null) {
									missing.push(each.path)
									return Stream.empty
								}
								return Stream.succeed({ ...each, comment: ATTACHMENT, bytes: found.body })
							}),
						),
			),
			Stream.concat(
				Stream.suspend(() =>
					missing.length === 0
						? Stream.empty
						: Stream.succeed({
								path: MISSING,
								at: actor.at,
								bytes: wordsOf([`${missing.join("\n")}\n`]),
							}),
				),
			),
		)
		const day = DateTime.formatIsoDateUtc(DateTime.makeUnsafe(actor.at))
		return HttpServerResponse.stream(zipped(entries), {
			contentType: "application/zip",
			headers: {
				"content-disposition": `attachment; filename="kira-${asked === "docs" ? "docs" : "export"}-${day}.zip"`,
				"cache-control": "private, no-store",
				"x-content-type-options": "nosniff",
			},
		})
	}).pipe(
		Effect.catchTag("Answered", ({ message, status }) =>
			Effect.succeed(HttpServerResponse.text(message, { status })),
		),
	)
