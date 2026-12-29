import { Clock, Data, Effect, Option, Schema } from "effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { recovering } from "./Recover.ts"
import { BOOKMARK_PREFIX } from "./Recovery.ts"

/**
 * Takes the workspace's database back to a moment its deployer names, from the thirty days the
 * platform keeps. Anyone may ask; it does something only when a request is left in the bucket,
 * which only the deployment's owner can write to, and each request is done once at most: it is
 * deleted before anything else. Where the database stood is noted first, so a rewind can itself
 * be taken back. Everything written since that moment goes; files in the bucket are not touched.
 */
export const REWIND_PATH = "/api/rewind"
export const REWIND_KEY = "rewind/ask.json"
export const NOTHING_TO_REWIND = "Nothing to rewind"

/** How far back the platform keeps a database. */
const KEPT_FOR = 30 * 24 * 60 * 60 * 1000

/** What is left in the bucket: the bookmark to go back to, or the moment (in ms since 1970). */
export const RewindAsk = Schema.Union([
	Schema.Struct({
		bookmark: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
	}),
	Schema.Struct({ at: Schema.Int }),
])

const RecoveryRequest = Schema.fromJsonString(
	Schema.Union([RewindAsk, Schema.Literal("checkpoint")]),
)

/** The platform would not say, or would not go back: in local development it never does. */
class NotRewound extends Data.TaggedError("NotRewound")<{ readonly cause: unknown }> {}

/** The object's database, as the platform takes it back. */
export interface Rewinding {
	readonly current: () => Promise<string>
	readonly at: (time: number) => Promise<string>
	/** Goes back to this bookmark when the object next starts; answers the one that undoes that. */
	readonly next: (bookmark: string) => Promise<string>
	/** Ends the object, once its answer has gone, so it starts again there. */
	readonly restart: Effect.Effect<void>
}

/** What a rewind needs of the bucket. */
export interface RewindBucket<E, R> {
	readonly get: (
		key: string,
	) => Effect.Effect<{ readonly text: () => Effect.Effect<string, E, R> } | null, E, R>
	readonly put: (key: string, text: string) => Effect.Effect<void, E, R>
	readonly delete: (key: string) => Effect.Effect<void, E, R>
}

const asked = <A>(work: () => Promise<A>) =>
	Effect.tryPromise({ try: work, catch: (cause) => new NotRewound({ cause }) })

export const makeRewindRoute = <E, R>(
	bucket: RewindBucket<E, R>,
	database: Rewinding,
	/** Sets the one alarm again: whether a rewind brings it back is not known. */
	wake: Effect.Effect<void>,
) => {
	/** A call is taking the database back: set and read with no turn between, as one object does one thing at a time. */
	let taking = false
	const rewinding = Effect.gen(function* () {
		const left = yield* bucket.get(REWIND_KEY)
		if (left === null) {
			// asked again after a rewind, this starts the clocks of the workspace as it is now
			yield* wake
			return HttpServerResponse.text(NOTHING_TO_REWIND, { status: 404 })
		}
		const ask = Option.getOrUndefined(Schema.decodeOption(RecoveryRequest)(yield* left.text()))
		// gone before anything is done: one that could not be deleted is not done, or every call
		// after it would rewind again
		yield* bucket.delete(REWIND_KEY)
		if (ask === undefined) {
			return HttpServerResponse.text("That is not a request to rewind", { status: 400 })
		}
		const now = yield* Clock.currentTimeMillis
		if (ask === "checkpoint") {
			const key = `${BOOKMARK_PREFIX}${now}-checkpoint.txt`
			yield* bucket.put(key, yield* asked(database.current))
			return HttpServerResponse.text(key)
		}
		if ("at" in ask && (ask.at >= now || ask.at < now - KEPT_FOR)) {
			return HttpServerResponse.text("Only a moment in the last thirty days can be gone back to", {
				status: 400,
			})
		}
		const to = "at" in ask ? yield* asked(() => database.at(ask.at)) : ask.bookmark
		// noted before the rewind is set, or it is not set: without it there is no way back
		const note = `${BOOKMARK_PREFIX}${now}-before-rewind.txt`
		const stood = yield* asked(database.current)
		yield* bucket.put(note, stood)
		const undo = yield* asked(() => database.next(to))
		yield* Effect.logWarning(
			`rewind: the database goes back to bookmark ${to}; ${undo} takes it back to how it stood`,
		)
		yield* bucket
			.put(note, undo)
			.pipe(
				recovering("rewind: the bookmark that undoes it is only in this log", undefined, "Warn"),
			)
		yield* database.restart
		return HttpServerResponse.text(
			`Rewinding. The bookmark that undoes it is in the bucket at ${note}. Ask again in a moment, to start the workspace's clocks.`,
			{ status: 200 },
		)
	}).pipe(
		recovering(
			"rewind: the database was not taken back",
			HttpServerResponse.text("It couldn't be rewound", { status: 502 }),
		),
	)
	return Effect.suspend(() => {
		// a second call while one is under way is told so: both would read the request before either deleted
		// it, and each would take the database back and note a way back that the other's overwrites
		if (taking) {
			return Effect.succeed(
				HttpServerResponse.text("A rewind is under way. Ask again in a moment.", { status: 409 }),
			)
		}
		taking = true
		return rewinding.pipe(
			Effect.ensuring(
				Effect.sync(() => {
					taking = false
				}),
			),
		)
	})
}
