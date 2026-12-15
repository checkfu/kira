import { DATABASE_MOST, DATABASE_WARNS } from "@kira/board/WorkspaceSize"
import { Clock, Effect, Schema } from "effect"
import { recovering } from "./Recover.ts"

// The platform keeps thirty days of a workspace's database, to the write: a bookmark names a
// moment of it that the whole database can be taken back to. One is noted in the bucket before an
// upgrade changes the tables, so that moment can be found again by whoever deployed Kira.

/** Where bookmarks are noted. */
export const BOOKMARK_PREFIX = "bookmarks/"

/** The platform gave no bookmark: in local development it never does. */
class NoBookmark extends Schema.TaggedError<NoBookmark, { readonly brand: unique symbol }>()(
	"NoBookmark",
	{ cause: Schema.Unknown },
) {}

/** How long an upgrade waits for its bookmark to be noted: a workspace opens late, never not at all. */
const WAITED = "5 seconds"

/** What noting a bookmark needs of the object and its bucket. */
export interface BookmarkStore<E, R> {
	readonly current: () => Promise<string>
	readonly put: (key: string, text: string) => Effect.Effect<void, E, R>
}

/**
 * Notes where the database stands before an upgrade runs on it, in the log and in the bucket. Only
 * when there are steps to run and something for them to run on: a new workspace has nothing to go
 * back to. An upgrade never fails for want of it.
 */
export const keepBookmark = <E, R>(
	steps: { readonly from: number; readonly to: number },
	store: BookmarkStore<E, R>,
): Effect.Effect<void, never, R> =>
	steps.from === 0 || steps.from >= steps.to
		? Effect.void
		: Effect.gen(function* () {
				const bookmark = yield* Effect.tryPromise({
					try: () => store.current(),
					catch: (cause) => new NoBookmark({ cause }),
				})
				const at = yield* Clock.currentTimeMillis
				yield* Effect.logInfo(
					`upgrade: steps ${steps.from} to ${steps.to} run next; the database stood at bookmark ${bookmark}`,
				)
				yield* store.put(`${BOOKMARK_PREFIX}${at}-before-step-${steps.from}.txt`, bookmark)
			}).pipe(
				Effect.timeout(WAITED),
				recovering("upgrade: where the database stood could not be noted", undefined, "Warn"),
			)

/** Says in the log, each time the workspace wakes, that its database is past half of what it may hold. */
export const warnOfSize = (bytes: number): Effect.Effect<void> =>
	bytes < DATABASE_WARNS
		? Effect.void
		: Effect.logWarning(
				`database: it holds ${bytes} of ${DATABASE_MOST} bytes; when it is full, nothing more is saved`,
			)
