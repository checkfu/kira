import type { Board } from "@kira/board/Board"
import { makeTrackerImport, PAGED } from "@kira/board/TrackerImport"
import type { Paged, TrackerPerson, TrackerTeam } from "@kira/board/TrackerImport"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

// The job behind an import: it reads the source a page at a time and writes each page to
// the board, one bounded step per delivery of the workspace's durable callback. Between wakes, what it has
// done is in the object's own key-value storage, never in a table: the source's key, and
// where the job is. Every page it writes is idempotent (ids come from the source), so a
// step that is cut off and run again adds nothing twice.

/** What a source could not do, in words that never hold its key. */
export class SourceError extends Data.TaggedError("SourceError")<{ readonly why: string }> {}

/** One page of a kind, and where the next starts; null when it was the last. */
export interface SourcePage {
	readonly items: ReadonlyArray<unknown>
	readonly next: string | null
}

/** Where an import reads from. The real one talks to a tracker; tests script one. */
export interface TrackerSource {
	readonly people: Effect.Effect<ReadonlyArray<TrackerPerson>, SourceError>
	readonly teams: Effect.Effect<ReadonlyArray<TrackerTeam>, SourceError>
	readonly page: (kind: Paged, after: string | null) => Effect.Effect<SourcePage, SourceError>
}

/** The source for an import's source name and key, if this workspace can read from it. */
export type SourceFor = (source: string, key: string) => Option.Option<TrackerSource>

/** The object's own key-value storage, as the job uses it. */
export interface JobStore {
	readonly get: (key: string) => Effect.Effect<unknown>
	readonly put: (key: string, value: unknown) => Effect.Effect<void>
	readonly delete: (key: string) => Effect.Effect<void>
}

/** When the job wants its next wake: now, after a wait, or not until something changes. */
export type Next =
	| { readonly _tag: "Idle" }
	| { readonly _tag: "Now" }
	| { readonly _tag: "After"; readonly ms: number }

const IDLE: Next = { _tag: "Idle" }
const NOW: Next = { _tag: "Now" }

/** Waits after the first and the second failure in a row; the third fails the import. */
const BACK_OFF: ReadonlyArray<number> = [30_000, 120_000]

/** What the importing person is told when the source stopped answering. */
const GAVE_UP = "The source stopped answering, three times in a row. What came in stays."

const JobState = Schema.Struct({
	/** offer: read people and teams; waiting: for the person's say; then each paged kind. */
	phase: Schema.Literals(["offer", "waiting", ...PAGED]),
	after: Schema.NullOr(Schema.String),
	failures: Schema.Int,
	done: Schema.Int,
	counts: Schema.Record(Schema.String, Schema.Int),
})
type JobState = typeof JobState.Type

const FIRST: JobState = { phase: "offer", after: null, failures: 0, done: 0, counts: {} }

/** The storage key that holds an import's source key. */
export const keyName = (id: string) => `import-key:${id}`
const jobName = (id: string) => `import-job:${id}`

export const makeImportJob = (board: Board, store: JobStore, sourceFor: SourceFor) => {
	const forget = (id: string) =>
		Effect.andThen(store.delete(keyName(id)), store.delete(jobName(id)))
	const stateOf = (id: string) =>
		Effect.map(store.get(jobName(id)), (found) =>
			Option.getOrElse(Schema.decodeUnknownOption(JobState)(found), () => FIRST),
		)
	const keyOf = (id: string) =>
		Effect.map(store.get(keyName(id)), (found) => (typeof found === "string" ? found : undefined))

	/** One bounded piece of work for one import. It never fails: a failure is counted. */
	const step = (id: string, at: number): Effect.Effect<Next> =>
		Effect.gen(function* () {
			const running = board.imports.get(id)
			const key = yield* keyOf(id)
			if (
				running === undefined ||
				(running.state !== "uploaded" && running.state !== "running") ||
				key === undefined
			) {
				yield* forget(id)
				return IDLE
			}
			const source = Option.getOrUndefined(sourceFor(running.source, key))
			if (source === undefined) {
				board.imports.finish(id, { why: "This workspace can't read from that source." }, at)
				yield* forget(id)
				return IDLE
			}
			const state = yield* stateOf(id)
			const tracker = makeTrackerImport(board, id)
			if (running.state === "uploaded") {
				if (state.phase !== "offer") {
					return IDLE
				}
				const people = yield* source.people
				const teams = yield* source.teams
				tracker.offer(people, teams)
				yield* store.put(jobName(id), { ...state, phase: "waiting", failures: 0 })
				return IDLE
			}
			const phase = state.phase === "offer" || state.phase === "waiting" ? PAGED[0] : state.phase
			const page = yield* source.page(phase, state.after)
			const wrote = tracker.page(phase, page.items)
			const counts = { ...state.counts, [phase]: (state.counts[phase] ?? 0) + wrote.added }
			const done = state.done + page.items.length
			const following = PAGED[PAGED.indexOf(phase) + 1]
			if (page.next === null && following === undefined) {
				board.imports.progress(id, done, done)
				board.imports.finish(id, { counts }, at)
				yield* forget(id)
				return IDLE
			}
			board.imports.progress(id, done, done)
			yield* store.put(jobName(id), {
				phase: page.next === null ? (following ?? phase) : phase,
				after: page.next,
				failures: 0,
				done,
				counts,
			})
			return NOW
		}).pipe(
			Effect.catchCause(() =>
				Effect.gen(function* () {
					const state = yield* stateOf(id)
					const failures = state.failures + 1
					const wait = BACK_OFF[failures - 1]
					if (wait !== undefined) {
						yield* store.put(jobName(id), { ...state, failures })
						return { _tag: "After", ms: wait } satisfies Next
					}
					const running = board.imports.get(id)
					if (
						running !== undefined &&
						(running.state === "uploaded" || running.state === "running")
					) {
						board.imports.finish(id, { why: GAVE_UP }, at)
					}
					yield* forget(id)
					return IDLE
				}).pipe(Effect.orElseSucceed(() => IDLE)),
			),
		)

	return {
		step,
		/** Takes the key and starts the job. Refused when this import already holds a key. */
		begin: (id: string, key: string) =>
			Effect.gen(function* () {
				yield* store.put(keyName(id), key)
				yield* store.put(jobName(id), FIRST)
			}),
		holdsKey: (id: string) => Effect.map(keyOf(id), (key) => key !== undefined),
		forget,
	}
}
export type ImportJob = ReturnType<typeof makeImportJob>
