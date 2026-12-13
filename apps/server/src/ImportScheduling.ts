import type { Board } from "@kira/board/Board"
import * as Alchemy from "alchemy"
import type { RuntimeContext } from "alchemy/RuntimeContext"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { CONFIRM_WITHIN, makeImportJob } from "./ImportJob.ts"
import type { JobStore, SourceFor } from "./ImportJob.ts"
import { chatSource } from "./ChatExport.ts"
import { CHAT, makeImportRoutes, WORKSPACE } from "./ImportRoutes.ts"
import { workspaceSource } from "./WorkspaceExport.ts"
import { makeRowsImport } from "./RowsImport.ts"
import { TABLE_ROWS } from "@kira/board/Imports"
import type { UploadUnread } from "./WorkspaceExport.ts"
import { githubApi } from "./GitHubApi.ts"
import { trackerApi } from "./TrackerApi.ts"

/** The import step's callback, once it is made: the callback schedules its own next step. */
interface StepHolder {
	step?: Alchemy.Callback<{ id: string }>
}

/**
 * How an import runs behind its start: one step per wake, each wake scheduled
 * by the step before it, and an end a day later for one nobody confirmed.
 * `tell` runs after each step so open pages see it move.
 */
export const makeImportScheduling = (
	board: Board,
	store: JobStore,
	trackerUrl: Option.Option<string>,
	tell: Effect.Effect<void>,
	/** an upload's bytes, by where they are kept: for a docs export */
	readUpload: (blob: string) => Effect.Effect<Uint8Array | null, UploadUnread, RuntimeContext>,
) =>
	Effect.gen(function* () {
		// where imports from the tracker read; with no address, this workspace imports none
		const tracker = Option.flatMap(trackerUrl, (url) =>
			URL.canParse(url) ? Option.some(trackerApi(new URL(url))) : Option.none(),
		)
		// a docs export: the person's own upload, which the import holds while it runs
		const reading = yield* Effect.context<RuntimeContext>()
		const held = {
			blobOf: board.imports.heldBlob,
			read: (blob: string) => Effect.provideContext(readUpload(blob), reading),
		}
		const workspace = workspaceSource(held)
		// a chat export: the same, and an email offered only when it is a member's already
		const chat = chatSource({
			...held,
			isMember: (email) => board.people.get(email)?.state === "active",
		})
		// GitHub's issues: public repositories with no token, a private one with the person's own
		const sourceFor: SourceFor = (source, key) =>
			source === "tracker"
				? Option.flatMap(tracker, (api) => Option.fromNullishOr(api(key)))
				: source === "github"
					? Option.fromNullishOr(githubApi(key))
					: source === WORKSPACE
						? Option.fromNullishOr(workspace(key))
						: source === CHAT
							? Option.fromNullishOr(chat(key))
							: Option.none()
		const job = makeImportJob(board, store, sourceFor)
		// rows for a table, from the person's own upload: a batch a wake
		const rows = makeRowsImport(board, store, held)
		const stepOf = (id: string, at: number) =>
			board.imports.get(id)?.source === TABLE_ROWS
				? Effect.tap(rows.step(id, at), (next) =>
						next._tag === "Idle" ? job.forget(id) : Effect.void,
					)
				: job.step(id, at)
		const made: StepHolder = {}
		const again = (id: string, after: number, at: number) =>
			made.step === undefined
				? Effect.void
				: made.step
						.schedule(id, { after: `${after} millis`, payload: { id }, progress: at })
						.pipe(Effect.ignore)
		// One step of an import per delivery, at least once; each step is idempotent.
		made.step = yield* Alchemy.makeCallback("import-step", (payload: { id: string }) =>
			Effect.gen(function* () {
				const at = yield* Clock.currentTimeMillis
				const next = yield* stepOf(payload.id, at)
				yield* tell
				if (next._tag !== "Idle") {
					yield* again(payload.id, next._tag === "Now" ? 0 : next.ms, at)
				}
			}),
		)
		// A day after a start, an import nobody confirmed ends and lets its key go.
		const expiry = yield* Alchemy.makeCallback("import-expire", (payload: { id: string }) =>
			Effect.flatMap(Clock.currentTimeMillis, (at) => job.expire(payload.id, at)).pipe(
				Effect.andThen(tell),
			),
		)
		const runtime = yield* Effect.context<RuntimeContext>()
		/** Something an import's job waits on happened: its next step, now. */
		const nudge = (id: string) =>
			Effect.flatMap(Clock.currentTimeMillis, (at) =>
				again(id, 0, at).pipe(Effect.provideContext(runtime)),
			)
		/** The start of an import: its first step now, and its end a day on if nobody confirms. */
		const imports = makeImportRoutes(
			board,
			job,
			sourceFor,
			(id) =>
				Effect.andThen(
					nudge(id),
					expiry
						.schedule(id, { after: `${CONFIRM_WITHIN + 1000} millis`, payload: { id } })
						.pipe(Effect.ignore, Effect.provideContext(runtime)),
				),
			rows,
		)
		return { imports, nudge }
	})
