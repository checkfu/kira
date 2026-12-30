import { IMPORT_KEY_GONE } from "@kira/board/Imports"
import type { Import, LeftBehind } from "@kira/board/Imports"
import type { Board } from "@kira/board/Board"
import { makeTrackerImport, PAGED } from "@kira/board/TrackerImport"
import type { Paged, TrackerPerson, TrackerTeam } from "@kira/board/TrackerImport"
import { person } from "@kira/board/Values"
import * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"

// The job behind an import: it reads the source a page at a time and writes each page to
// the board, one bounded step per delivery of the workspace's durable callback. The source's key
// and cursor stay in the object's key-value storage. The board commits each page with its counts.

/** What a source could not do, in words that never hold its key. */
export class SourceError extends Data.TaggedError("SourceError")<{
	readonly why: string
	/** The source said no to the key itself: trying again won't help. */
	readonly refused?: boolean
	/** The person's own upload can't be brought in as it is: `why` is what they are told. */
	readonly unusable?: boolean
	/** It understood what was asked and won't give it as asked: GitHub's 422. */
	readonly declined?: boolean
}> {}

/** How long a source may take over one read, answer and all, before it counts as not answering. */
const SOURCE_ANSWERS_WITHIN = "45 seconds"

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
	/** what the source itself left behind on the way to this page */
	readonly left?: ReadonlyArray<LeftBehind>
}

/** Where an import reads from. The real one talks to a tracker; tests script one. */
export interface TrackerSource {
	readonly people: Effect.Effect<ReadonlyArray<TrackerPerson>, SourceError>
	readonly teams: Effect.Effect<ReadonlyArray<TrackerTeam>, SourceError>
	readonly page: (
		kind: Paged,
		after: string | null,
		/** Private conversations selected for this import, even if an earlier import created more. */
		ticked?: ReadonlyArray<string>,
	) => Effect.Effect<SourcePage, SourceError>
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
	/** Another delivery owns the next wake and the stored cursor. */
	| { readonly _tag: "Superseded" }
	| { readonly _tag: "After"; readonly ms: number }

const IDLE: Next = { _tag: "Idle" }
const NOW: Next = { _tag: "Now" }

/** Waits after the first and the second failure in a row; the third fails the import. */
export const BACK_OFF: ReadonlyArray<number> = [30_000, 120_000]

/** Said after a source's failure while the job waits to try it again. */
export const TRYING_AGAIN = "kira will try again shortly."

/** What the importing person is told when the source stopped answering. */
const GAVE_UP = "The source stopped answering, three times in a row. What came in stays."
const UNCONFIRMED = "Nobody confirmed it within a day."
const KEY_REFUSED = "The source refused that key."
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

interface Delivery {
	readonly next: Next
	readonly save?: JobState
}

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
	const end = (running: Import, why: string, at: number) =>
		Effect.gen(function* () {
			const result = board.imports.commit(running, () =>
				board.imports.finish(running.id, { why }, at),
			)
			if (result._tag === "Superseded") {
				return result
			}
			yield* forget(running.id)
			return IDLE
		})

	/** One bounded piece of work for one import. It never fails: a failure is counted. */
	const deliver = (running: Import, at: number): Effect.Effect<Next> =>
		Effect.gen(function* () {
			const id = running.id
			if (running.state === "uploaded" && at - running.startedAt >= CONFIRM_WITHIN) {
				return yield* end(running, UNCONFIRMED, at)
			}
			const key = yield* keyOf(id)
			if (key === undefined) {
				return yield* end(running, IMPORT_KEY_GONE, at)
			}
			const source = Option.getOrUndefined(sourceFor(running.source, key))
			if (source === undefined) {
				return yield* end(running, "This workspace can't read from that source.", at)
			}
			const kept = yield* stateOf(id)
			const state =
				kept.phase === "updates"
					? { ...kept, phase: "documents" as const, after: null }
					: { ...kept, phase: kept.phase }
			if (running.state === "uploaded" && state.phase !== "offer") {
				return IDLE
			}
			const read = yield* Effect.exit(
				Effect.gen(function* () {
					if (running.state === "uploaded") {
						const people = yield* source.people
						const teams = yield* source.teams
						return { _tag: "Offer", people, teams } as const
					}
					const phase =
						state.phase === "offer" || state.phase === "waiting" ? PAGED[0] : state.phase
					const page = yield* source.page(phase, state.after, running.ticked)
					return { _tag: "Page", phase, page } as const
				}),
			)
			// Empty pages and retries change only the cursor. A crash may leave it behind
			// the board, so compare to what this delivery read, never to the board's count.
			const latest = yield* stateOf(id)
			const result = board.imports.commit(running, (): Delivery => {
				if (!Equal.equals(kept, latest)) {
					return { next: { _tag: "Superseded" } }
				}
				if (read._tag === "Failure") {
					const failure = Option.getOrUndefined(Cause.findErrorOption(read.cause))
					if (failure === undefined) {
						throw Cause.squash(read.cause)
					}
					const wait = BACK_OFF[state.failures]
					if (failure.refused === true || failure.unusable === true || wait === undefined) {
						board.imports.finish(
							id,
							{
								why:
									failure.refused === true
										? KEY_REFUSED
										: failure.unusable === true
											? failure.why
											: GAVE_UP,
							},
							at,
						)
						return { next: IDLE }
					}
					board.imports.waiting(id, `${failure.why} ${TRYING_AGAIN}`)
					return {
						next: { _tag: "After", ms: wait },
						save: { ...state, failures: state.failures + 1 },
					}
				}
				if (state.failures > 0) {
					board.imports.waiting(id, null)
				}
				const tracker = makeTrackerImport(board, id, at)
				if (read.value._tag === "Offer") {
					const { people, teams } = read.value
					tracker.offer(people, teams)
					if (people.length === 0 && !teams.some((team) => team.private)) {
						board.imports.confirm(id, {}, [], person(running.by, at))
						return { next: NOW, save: { ...state, phase: PAGED[0], failures: 0 } }
					}
					return { next: IDLE, save: { ...state, phase: "waiting", failures: 0 } }
				}
				const { phase, page } = read.value
				// The board may have committed before the cursor was saved. Older jobs kept
				// counts only in the cursor. A live source may add records even on a replay.
				const wrote = tracker.page(phase, page.items)
				const counts = { ...state.counts, ...running.counts }
				for (const [kind, added] of Object.entries(wrote.counts)) {
					counts[kind] = (counts[kind] ?? 0) + added
				}
				board.imports.leave(id, [...(page.left ?? []), ...wrote.left])
				const done = state.done + page.items.length
				board.imports.progress(id, done, done, counts)
				const following = PAGED[PAGED.indexOf(phase) + 1]
				if (page.next === null && following === undefined) {
					board.imports.finish(id, { counts }, at)
					return { next: IDLE }
				}
				return {
					next: NOW,
					save: {
						phase: page.next === null ? (following ?? phase) : phase,
						after: page.next,
						failures: 0,
						done,
						counts,
					},
				}
			})
			if (result._tag === "Superseded") {
				return result
			}
			if (result._tag === "Terminal") {
				yield* forget(id)
				return IDLE
			}
			const { next, save } = result.value
			if (save !== undefined) {
				yield* store.put(jobName(id), save)
			} else if (next._tag === "Idle") {
				yield* forget(id)
			}
			if (read._tag === "Failure" && next._tag === "After") {
				yield* Effect.logWarning("import source failed", {
					import: id,
					why: Option.getOrUndefined(Cause.findErrorOption(read.cause))?.why,
					failures: state.failures + 1,
				})
			}
			return next
		}).pipe(
			Effect.catchCause((cause) =>
				Effect.gen(function* () {
					yield* Effect.logError("import step broke", {
						import: running.id,
						kind: Cause.hasDies(cause) ? "defect" : "interrupt",
						name: nameOf(Cause.squash(cause)),
					})
					return yield* end(running, BROKE, at)
				}),
			),
		)

	const step = (id: string, at: number): Effect.Effect<Next> =>
		Effect.gen(function* () {
			const running = board.imports.get(id)
			if (running === undefined || (running.state !== "uploaded" && running.state !== "running")) {
				yield* forget(id)
				return IDLE
			}
			return yield* deliver(running, at)
		}).pipe(Effect.withSpan("ImportJob.step", { attributes: { "kira.import": id } }))

	return {
		step,
		/** A day after the start: ends the import if nobody has confirmed it. Runs no step. */
		expire: (id: string, at: number) => {
			const waiting = board.imports.get(id)
			return waiting?.state === "uploaded" && at - waiting.startedAt >= CONFIRM_WITHIN
				? Effect.asVoid(end(waiting, UNCONFIRMED, at))
				: // stopped before any step saw it, as its person's role was lowered: its key goes too
					waiting === undefined || waiting.endedAt !== null
					? forget(id)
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
