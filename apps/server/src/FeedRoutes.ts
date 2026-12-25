// Matched by hand, like FileRoutes.ts (SRV-7): the route is shared with KiraServer, and its body is
// a stream the Worker carries, which a router's handlers do not build.
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import * as Stream from "effect/Stream"
import { Answered } from "./Answered.ts"
import { chatFeedMatters } from "./BotFeedKeeping.ts"
import { feedBody } from "./Checkfu.ts"
import { feedMatters, isGone } from "./CodeFeedKeeping.ts"
import type { Decided, GateUnanswered } from "./FileGate.ts"
import { answeringFault } from "./Recover.ts"

/**
 *   GET /api/code/sessions/:id/feed?after=   a session's feed (server-sent events), to a member
 *   GET /api/bots/chats/:id/feed?after=      a bot chat's feed, to its person
 *
 * The workspace says whether the member may follow it and which run (CodeFeedGate.ts, BotFeedGate.ts).
 * The Worker then follows the host's stream itself and carries it on, so the workspace is not held
 * awake while anyone watches. What the board keeps of the feed (how its agent stands, its plan, a
 * review's findings, a run the host no longer has) is sent back to it, an item at a time, and only
 * the items that say something: a feed is mostly words the board does not keep. This is the one way
 * a feed is followed.
 *
 * A feed may stay open for as long as its run goes, and who follows it may be removed from the
 * workspace, or the bot no longer shared with them, meanwhile. So the workspace is asked again as the
 * feed goes on, and the feed ends once it says no.
 */

/** How long the workspace's yes to a feed is good for: what comes after waits until it is asked again. */
const YES_LASTS = Duration.toMillis("5 seconds")

/** What the feed routes ask of the workspace. */
export interface FeedGate {
	/** Whether this member may follow the feed, and the run to follow; none when there is nothing to. */
	readonly opening: (
		id: string,
		caller: string,
	) => Effect.Effect<
		/**
		 * `after`: the run's events up to it are another's; absent, all are its own.
		 * `own`: the caller is whose it is, and is sent the whole of what its agent asks; absent, they are not.
		 */
		Decided<{ readonly run: string | null; readonly after?: number; readonly own?: boolean }>,
		GateUnanswered
	>
	/** An item that says something the board keeps. */
	readonly saw: (id: string, item: CodeFeedItem) => Effect.Effect<void, GateUnanswered>
	/** The host no longer has the run. */
	readonly gone: (id: string) => Effect.Effect<void, GateUnanswered>
}

/** One kind of feed: where its route is, who the workspace asks, and which of its items matter. */
interface FeedKind {
	/** its path, the first group of which is the id */
	readonly path: RegExp
	/** whose feed it is, as the log says it */
	readonly whose: string
	readonly gate: FeedGate
	readonly matters: (item: CodeFeedItem) => boolean
}

/** The host's stream of a run's events, after one. */
interface FeedHost<E> {
	readonly follow: (
		run: string,
		after: number,
		/** with what the agent thinks as it comes, for a page that asked */
		thoughts: boolean,
		/** for whose run it is: with the whole of what its agent asks them */
		own: boolean,
	) => Stream.Stream<CodeFeedItem, E & { readonly _tag: string }>
}

/** The routes of the feeds of Code's sessions and of a bot's chats. */
export const feedKinds = (code: FeedGate, bots: FeedGate): ReadonlyArray<FeedKind> => [
	{
		path: /^\/api\/code\/sessions\/(code_[0-9a-z_]{1,190})\/feed$/u,
		whose: "code: the feed",
		gate: code,
		matters: feedMatters,
	},
	{
		path: /^\/api\/bots\/chats\/(chat_[0-9a-z]{8,64})\/feed$/u,
		whose: "bots: the feed",
		gate: bots,
		matters: chatFeedMatters,
	},
]

/** A word of the feed's own, for the log: what was kept is the workspace's. */
const told = (what: string, id: string) =>
	Effect.catchCause((cause: unknown) => Effect.logWarning(what, { session: id, cause }))

/** What is answered while the workspace is from before it could be asked this: a deploy under way. */
const UPDATING = "kira is being updated. Try again in a moment."

export const makeFeedRoutes = <E>(kinds: ReadonlyArray<FeedKind>, host: FeedHost<E>) => {
	const feed = ({ whose, gate, matters }: FeedKind, id: string) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const caller = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
			if (caller === undefined) {
				return yield* new Answered({ status: 401, message: "Signed out" })
			}
			const opened = yield* gate.opening(id, caller)
			if (!opened.ok) {
				return yield* new Answered({ status: opened.status, message: opened.message })
			}
			const { run, after: begins = 0, own = false } = opened.value
			// Nothing to follow: it has no run yet, or its run went away on the host
			if (run === null) {
				return HttpServerResponse.stream(Stream.empty, { contentType: "text/event-stream" })
			}
			// the body is read after this has answered, where no clock but this one is at hand
			const clock = yield* Clock.Clock
			const yesAt = yield* Ref.make(yield* clock.currentTimeMillis)
			/** Whether it is still theirs to follow. Nobody is asked while the feed is quiet: nothing is sent then. */
			const isStillTheirs = Effect.gen(function* () {
				const now = yield* clock.currentTimeMillis
				if (now - (yield* Ref.get(yesAt)) < YES_LASTS) {
					return true
				}
				yield* Ref.set(yesAt, now)
				return (yield* gate.opening(id, caller)).ok
			})
			const asked = new URL(request.url, "http://kira").searchParams
			const after = Number(asked.get("after") ?? "0")
			return HttpServerResponse.stream(
				feedBody(
					whose,
					id,
					host
						.follow(
							run,
							Math.max(begins, Number.isSafeInteger(after) ? after : 0),
							asked.has("thoughts"),
							own,
						)
						.pipe(
							Stream.tap((item) =>
								matters(item)
									? gate.saw(id, item).pipe(told(`${whose}: an item could not be kept`, id))
									: Effect.void,
							),
							Stream.tapError((error) =>
								isGone(error)
									? gate
											.gone(id)
											.pipe(told(`${whose}: a run gone from the host could not be kept`, id))
									: Effect.void,
							),
							// where the workspace can't be asked the feed breaks, and its page asks for it again
							Stream.takeWhileEffect(() => isStillTheirs),
						),
				),
				{
					contentType: "text/event-stream",
					headers: { "cache-control": "no-cache, no-transform" },
				},
			)
		})

	return {
		/** Answers a feed route, or None when the path is not one. */
		route: (path: string, method: string) => {
			if (method !== "GET") {
				return Option.none()
			}
			for (const kind of kinds) {
				const [, id] = kind.path.exec(path) ?? []
				if (id !== undefined) {
					return Option.some(
						feed(kind, id).pipe(
							Effect.catchTags({
								Answered: (refused) =>
									Effect.succeed(
										HttpServerResponse.jsonUnsafe(
											{ error: refused.message },
											{ status: refused.status },
										),
									),
								GateUnanswered: (why) =>
									Effect.logWarning(
										`${kind.whose}: the workspace could not be asked`,
										why.cause,
									).pipe(
										Effect.as(HttpServerResponse.jsonUnsafe({ error: UPDATING }, { status: 503 })),
									),
							}),
							answeringFault(`${kind.whose} failed`, "kira couldn't do that.", { method, path }),
						),
					)
				}
			}
			return Option.none()
		},
	}
}
