import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { GITHUB_ISSUES, TABLE_ROWS } from "@kira/board/Imports"
import { answerFor } from "./Answered.ts"
import type { ImportJob, SourceFor } from "./ImportJob.ts"
import type { RowsImport } from "./RowsImport.ts"
import { onScreen } from "./Callers.ts"

/**
 * Starting an import: the one way the source's key comes in.
 *
 *   POST /api/imports/start   {id, source, key}; → the import, without the key
 *
 * The key never travels in an RPC, so nothing that records commands, refusals
 * or history can hold it. It goes straight to the object's own storage, where
 * only the import's job reads it, and is erased when the import ends. Only a
 * person may start one: a bot is refused before the body is read.
 */
export const IMPORT_START_PATH = "/api/imports/start"

/** A start is a short JSON object; anything longer is refused unread. */
const MOST_BYTES = 4096

const Start = Schema.Struct({
	id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,64}$/u)),
	source: Schema.String,
	key: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1000)),
	/** the table rows go into, or the project picked for GitHub's issues */
	target: Schema.optional(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))),
})

/** The source read from an upload: a document workspace's export. */
export const WORKSPACE = "workspace"
/** The source read from an upload: a chat workspace's export. */
export const CHAT = "chat"
/** The sources whose key names the person's own upload, which the import holds. */
const FROM_UPLOAD: ReadonlySet<string> = new Set([WORKSPACE, CHAT, TABLE_ROWS])

const say = (status: number, message: string) => HttpServerResponse.text(message, { status })

export const makeImportRoutes = (
	board: Board,
	job: ImportJob,
	sourceFor: SourceFor,
	/** After a start: the job has work. */
	started: (id: string) => Effect.Effect<void>,
	/** Rows for a table: checked whole at the start, before the job writes any. */
	rows: RowsImport,
) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
		if (email === undefined) {
			return say(401, "Signed out")
		}
		if (Option.isSome(Headers.get(request.headers, AGENT_HEADER))) {
			return say(403, "Only a person starts an import.")
		}
		const at = yield* Clock.currentTimeMillis
		const admitted = (() => {
			try {
				return onScreen(board, email, at)
			} catch (error) {
				return answerFor(error).status
			}
		})()
		if (typeof admitted === "number") {
			return say(admitted, "Only a member starts an import.")
		}
		const length = Number(
			Option.getOrElse(Headers.get(request.headers, "content-length"), () => "0"),
		)
		if (!Number.isSafeInteger(length) || length <= 0 || length > MOST_BYTES) {
			return say(413, "That is not a start.")
		}
		const text = yield* Effect.orElseSucceed(request.text, () => "")
		if (text.length > MOST_BYTES) {
			return say(413, "That is not a start.")
		}
		// a decoding error would name what was sent: it is answered in fixed words instead
		const body = Option.getOrUndefined(Schema.decodeOption(Schema.fromJsonString(Start))(text))
		if (body === undefined) {
			return say(400, "A start needs an id, a source and a key.")
		}
		if (body.source !== TABLE_ROWS && Option.isNone(sourceFor(body.source, body.key))) {
			return say(400, "This workspace can't read from that source.")
		}
		const held = yield* job.holdsKey(body.id)
		// A retry sends a fresh upload under the same attempt id. Only the first upload belongs to the paste.
		if (body.source === TABLE_ROWS) {
			const previous = board.imports.get(body.id)
			if (previous !== undefined) {
				return previous.by === admitted.by &&
					previous.source === TABLE_ROWS &&
					body.target !== undefined &&
					previous.target === body.target &&
					(previous.state === "running" || previous.state === "done")
					? HttpServerResponse.jsonUnsafe(previous)
					: say(409, "That import has already started.")
			}
		}
		if (held) {
			return say(409, "That import has already started.")
		}
		const outcome = (() => {
			try {
				// an export is read from the person's own upload: its key names the file
				return board.imports.start(
					body.id,
					body.source,
					admitted,
					FROM_UPLOAD.has(body.source) ? body.key : undefined,
					body.target,
				)
			} catch (error) {
				return answerFor(error).status
			}
		})()
		if (typeof outcome === "number") {
			return outcome === 404 && FROM_UPLOAD.has(body.source)
				? say(
						404,
						body.source === TABLE_ROWS
							? "That table is gone, or the upload is gone or not yours."
							: "That upload is gone, or not yours. Upload it again.",
					)
				: outcome === 404 && body.source === GITHUB_ISSUES
					? say(404, "That project is gone. Pick another.")
					: say(outcome, "That import can't start.")
		}
		if (outcome.state !== "uploaded") {
			return say(409, "That import has already started.")
		}
		yield* job.begin(body.id, body.key)
		// From here the key is held. If the rest dies, nothing would ever let it go (its end a day
		// on is only scheduled at the last step): it is let go here, and the fault goes on up.
		return yield* Effect.gen(function* () {
			if (body.source === TABLE_ROWS) {
				// every row is checked before any is written: a bad file is refused whole, its first bad row named
				const checked = yield* rows.check(body.id)
				const result = board.imports.commit(outcome, () => {
					if (checked.why !== null) {
						board.imports.finish(body.id, { why: checked.why }, at)
					} else {
						board.imports.confirm(body.id, {}, [], admitted)
						board.imports.progress(body.id, 0, checked.total)
					}
				})
				if (result._tag !== "Applied" || checked.why !== null) {
					if (result._tag !== "Superseded") {
						yield* job.forget(body.id)
					}
					return result._tag === "Applied" && checked.why !== null
						? say(400, checked.why)
						: say(409, "That import is no longer waiting to start.")
				}
			}
			yield* started(body.id)
			return HttpServerResponse.jsonUnsafe(board.imports.get(body.id) ?? outcome)
		}).pipe(Effect.onError(() => job.forget(body.id)))
	})
