import type { Board } from "@kira/board/Board"
import * as Alchemy from "alchemy"
import type { RuntimeContext } from "alchemy/RuntimeContext"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schedule from "effect/Schedule"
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
import { recovering } from "./Recover.ts"

// An import moves only because each step schedules the next. A schedule that failed and was
// dropped left the import "running" for good with nothing to move it, and no word of why. So
// a schedule is tried a few times, and what happens when it still fails depends on where it is
// asked from: see `orRedelivered` and `orSaid`.

/** Tries a schedule again a few times, a little apart: storage that hiccups once is not a failure. */
const insisting = <E, R>(schedule: Effect.Effect<void, E, R>) =>
	schedule.pipe(Effect.retry({ schedule: Schedule.exponential("200 millis"), times: 3 }))

/**
 * For a schedule asked for inside a step: if it cannot be made, the step dies, saying why. A
 * step that dies is delivered again (each step is idempotent), so the import is moved after
 * all: by the redelivery, not by the schedule that failed.
 */
export const orRedelivered =
	(what: string) =>
	<E, R>(schedule: Effect.Effect<void, E, R>): Effect.Effect<void, never, R> =>
		insisting(schedule).pipe(
			Effect.tapError((error) => Effect.logError(what, error)),
			Effect.orDie,
		)

/**
 * For a schedule asked for from a screen's call: if it cannot be made it is said, and the call
 * goes on. The person's next confirm or stop asks again.
 */
export const orSaid =
	(what: string) =>
	<E, R>(schedule: Effect.Effect<void, E, R>): Effect.Effect<void, never, R> =>
		insisting(schedule).pipe(recovering(what, undefined))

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
	/**
	 * Run after each wake this schedules. The callbacks set the object's one alarm to their own
	 * earliest wake and know nothing of the workspace's clocks: this puts the alarm back to the
	 * earliest of both (see Scheduler.ts).
	 */
	rearm: Effect.Effect<void>,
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
				: Effect.andThen(
						made.step.schedule(id, { after: `${after} millis`, payload: { id }, progress: at }),
						rearm,
					)
		// One step of an import per delivery, at least once; each step is idempotent.
		made.step = yield* Alchemy.makeCallback("import-step", (payload: { id: string }) =>
			Effect.gen(function* () {
				const at = yield* Clock.currentTimeMillis
				const next = yield* stepOf(payload.id, at)
				yield* tell
				if (next._tag !== "Idle") {
					yield* again(payload.id, next._tag === "Now" ? 0 : next.ms, at).pipe(
						orRedelivered("imports: the next step could not be scheduled"),
						Effect.annotateLogs({ import: payload.id }),
					)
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
				again(id, 0, at).pipe(
					orSaid("imports: an import could not be nudged"),
					Effect.annotateLogs({ import: id }),
					Effect.provideContext(runtime),
				),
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
						.pipe(
							orSaid("imports: an import's end, if nobody confirms it, could not be scheduled"),
							Effect.annotateLogs({ import: id }),
							Effect.provideContext(runtime),
							Effect.andThen(rearm),
						),
				),
			rows,
		)
		return { imports, nudge }
	})
