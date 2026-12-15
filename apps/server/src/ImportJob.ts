import type { Board } from "@kira/board/Board"
import { makeTrackerImport, PAGED } from "@kira/board/TrackerImport"
import type { Paged, TrackerPerson, TrackerTeam } from "@kira/board/TrackerImport"
import { person } from "@kira/board/Values"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"

// The job behind an import: it reads the source a page at a time and writes each page to
// the board, one bounded step per delivery of the workspace's durable callback. Between wakes, what it has
// done is in the object's own key-value storage, never in a table: the source's key, and
// where the job is. Every page it writes is idempotent (ids come from the source), so a
// step that is cut off and run again adds nothing twice.

/** What a source could not do, in words that never hold its key. */
export class SourceError extends Data.TaggedError("SourceError")<{
	readonly why: string
	/** The source said no to the key itself: trying again won't help. */
	readonly refused?: boolean
	/** The person's own upload can't be brought in as it is: `why` is what they are told. */
	readonly unusable?: boolean
}> {}

/** How long a source may take over one read, answer and all, before it counts as not answering. */
export const SOURCE_ANSWERS_WITHIN = "45 seconds"

/**
 * Gives one read of a source its limit. A source that never answers would hold its import's
 * step for ever; out of time it is a failure like any other, which the job waits on and tries
 * again (and gives up on at the third in a row).
 */
export const inTime =
	(who: string) =>
	<A, R>(read: Effect.Effect<A, SourceError, R>): Effect.Effect<A, SourceError, R> =>
		read.pipe(
			Effect.timeoutOrElse({
				duration: SOURCE_ANSWERS_WITHIN,
				orElse: () => Effect.fail(new SourceError({ why: `${who} didn't answer in time.` })),
			}),
		)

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
export const BACK_OFF: ReadonlyArray<number> = [30_000, 120_000]

/** Said after a source's failure while the job waits to try it again. */
export const TRYING_AGAIN = "Kira will try again shortly."

/** What the importing person is told when the source stopped answering. */
const GAVE_UP = "The source stopped answering, three times in a row. What came in stays."
const UNCONFIRMED = "Nobody confirmed it within a day."
const KEY_REFUSED = "The source refused that key."
const KEY_GONE = "Kira no longer holds this import's key. Start it again."
const BROKE = "One record couldn't be brought in. What came in stays."

/** How long an import waits for the person's say before it ends and its key is let go. */
export const CONFIRM_WITHIN = 24 * 3_600_000

const JobState = Schema.Struct({
	/** offer: read people and teams; waiting: for the person's say; then each paged kind. */
	// "updates": a job kept from when a project's updates were brought in; it goes on to documents
	phase: Schema.Literals(["offer", "waiting", "updates", ...PAGED]),
	after: Schema.NullOr(Schema.String),
	failures: Schema.Int,
	done: Schema.Int,
	counts: Schema.Record(Schema.String, Schema.Int),
})
type JobState = typeof JobState.Type

const FIRST: JobState = { phase: "offer", after: null, failures: 0, done: 0, counts: {} }

/** The storage key that holds an import's source key. */
export const keyName = (id: string) => `import-key:${id}`
export const jobName = (id: string) => `import-job:${id}`

/** What kind of thing broke, by its name or tag alone: never its message, which may hold text. */
export const nameOf = (thing: unknown): string => {
	if (!Predicate.isObject(thing)) {
		return typeof thing
	}
	const tag =
		Predicate.hasProperty(thing, "_tag") && Predicate.isString(thing._tag) ? thing._tag : undefined
	const refusal =
		Predicate.hasProperty(thing, "tag") && Predicate.isString(thing.tag) ? thing.tag : undefined
	const made =
		Predicate.hasProperty(thing, "constructor") &&
		Predicate.hasProperty(thing.constructor, "name") &&
		Predicate.isString(thing.constructor.name)
			? thing.constructor.name
			: "object"
	return refusal ?? tag ?? made
}

export const makeImportJob = (board: Board, store: JobStore, sourceFor: SourceFor) => {
	const forget = (id: string) =>
		Effect.andThen(store.delete(keyName(id)), store.delete(jobName(id)))
	const stateOf = (id: string) =>
		Effect.map(store.get(jobName(id)), (found) =>
			Option.getOrElse(Schema.decodeUnknownOption(JobState)(found), () => FIRST),
		)
	const keyOf = (id: string) =>
		Effect.map(store.get(keyName(id)), (found) => (typeof found === "string" ? found : undefined))

	/** Fails an import that is still open, and lets its key go. */
	const end = (id: string, why: string, at: number) =>
		Effect.gen(function* () {
			const running = board.imports.get(id)
			if (running !== undefined && (running.state === "uploaded" || running.state === "running")) {
				board.imports.finish(id, { why }, at)
			}
			yield* forget(id)
			return IDLE
		})

	/** The source answered after not answering: what the import said of its wait is taken back. */
	const answered = (id: string, failures: number) => {
		if (failures > 0) {
			board.imports.waiting(id, null)
		}
	}

	/** One bounded piece of work for one import. It never fails: a failure is counted. */
	const step = (id: string, at: number): Effect.Effect<Next> =>
		Effect.gen(function* () {
			const running = board.imports.get(id)
			if (running === undefined || (running.state !== "uploaded" && running.state !== "running")) {
				yield* forget(id)
				return IDLE
			}
			if (running.state === "uploaded" && at - running.startedAt >= CONFIRM_WITHIN) {
				return yield* end(id, UNCONFIRMED, at)
			}
			const key = yield* keyOf(id)
			if (key === undefined) {
				// a restored backup, or storage lost: the import can't go on without its key
				return yield* end(id, KEY_GONE, at)
			}
			const source = Option.getOrUndefined(sourceFor(running.source, key))
			if (source === undefined) {
				return yield* end(id, "This workspace can't read from that source.", at)
			}
			const kept = yield* stateOf(id)
			// its place among the updates is no place among the documents
			const state =
				kept.phase === "updates"
					? { ...kept, phase: "documents" as const, after: null }
					: { ...kept, phase: kept.phase }
			const tracker = makeTrackerImport(board, id)
			if (running.state === "uploaded") {
				if (state.phase !== "offer") {
					return IDLE
				}
				const people = yield* source.people
				const teams = yield* source.teams
				answered(id, state.failures)
				tracker.offer(people, teams)
				// nobody to match and nothing private to tick in: starting it was the person's say
				if (people.length === 0 && !teams.some((team) => team.private)) {
					board.imports.confirm(id, {}, [], person(running.by, at))
					yield* store.put(jobName(id), { ...state, phase: PAGED[0], failures: 0 })
					return NOW
				}
				yield* store.put(jobName(id), { ...state, phase: "waiting", failures: 0 })
				return IDLE
			}
			// What a page added is the board's own count, so a page read again adds nothing to it.
			// `done` counts what was read: a page cut off after its write and before its state is
			// saved is read again and counted twice, so the screen can be a page ahead.
			const phase = state.phase === "offer" || state.phase === "waiting" ? PAGED[0] : state.phase
			const page = yield* source.page(phase, state.after)
			answered(id, state.failures)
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
			Effect.catchCause((cause) =>
				Effect.gen(function* () {
					const failure = Option.getOrUndefined(Cause.findErrorOption(cause))
					if (failure === undefined) {
						// our own fault, not the source's: say which kind, never the key or a record's text
						yield* Effect.logError("import step broke", {
							import: id,
							kind: Cause.hasDies(cause) ? "defect" : "interrupt",
							name: nameOf(Cause.squash(cause)),
						})
						return yield* end(id, BROKE, at)
					}
					if (failure.refused === true) {
						return yield* end(id, KEY_REFUSED, at)
					}
					if (failure.unusable === true) {
						return yield* end(id, failure.why, at)
					}
					const state = yield* stateOf(id)
					const failures = state.failures + 1
					// the source's failure in its own fixed words (never the key or a record's text):
					// without this line a source that keeps failing leaves no trace until it gives up
					yield* Effect.logWarning("import source failed", {
						import: id,
						why: failure.why,
						failures,
					})
					const wait = BACK_OFF[failures - 1]
					if (wait !== undefined) {
						// said on the import while it waits: the page shows it, so a source that is
						// not answering does not look like work going on
						board.imports.waiting(id, `${failure.why} ${TRYING_AGAIN}`)
						yield* store.put(jobName(id), { ...state, failures })
						return { _tag: "After", ms: wait } satisfies Next
					}
					return yield* end(id, GAVE_UP, at)
				}),
			),
			Effect.withSpan("ImportJob.step", { attributes: { "kira.import": id } }),
		)

	return {
		step,
		/** A day after the start: ends the import if nobody has confirmed it. Runs no step. */
		expire: (id: string, at: number) => {
			const waiting = board.imports.get(id)
			return waiting?.state === "uploaded" && at - waiting.startedAt >= CONFIRM_WITHIN
				? Effect.asVoid(end(id, UNCONFIRMED, at))
				: Effect.void
		},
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
