import type { CodeEvent, CodeFeedItem } from "@kira/board/CodeFeed"
import { PLAN_TOOL } from "@kira/board/CodeFeed"
import { REVIEW_TOOL } from "@kira/board/CodeReviews"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { Answered } from "./Answered.ts"
import { CheckfuError, feedBody } from "./Checkfu.ts"
import { standingAfter } from "./CodeRuns.ts"
import type { Decided } from "./FileGate.ts"

// The feed of a run on the agents' host, as a page follows it: of a coding session, or of a chat
// with a bot. The server's Worker carries it from the host to the page, so a workspace is not kept
// awake by whoever watches. The workspace says whose run may be followed, and is told the few
// events it acts on, each before the page reads it.

/** What a feed needs of the workspace. An `E` is the workspace not answering. */
export interface FeedGate<E, R> {
	/** The run this member may follow: null while there is none to follow. */
	readonly following: (
		id: string,
		caller: string,
	) => Effect.Effect<Decided<{ readonly run: string | null }>, E, R>
	/** An event the workspace acts on (`boardHears`). */
	readonly heard: (id: string, run: string, event: CodeEvent) => Effect.Effect<void, E, R>
	/** The host no longer has the run. */
	readonly gone: (id: string) => Effect.Effect<void, E, R>
}

/** The host's event that a run is over for good. */
export const TERMINATED = "session.status_terminated"
/** How old an event may be and still say how a run stands now. */
const FRESH = 60_000

/**
 * Whether the workspace acts on an event: the run's end, how it stands, and the calls that are
 * answered as they are seen. A page that opens replays the run from its start, so how it stood
 * counts only with a readable time that is new now.
 */
export const boardHears = (event: CodeEvent, at: number): boolean =>
	event.type === TERMINATED ||
	(event.type === "agent.custom_tool_use" &&
		(event.tool === PLAN_TOOL || event.tool === REVIEW_TOOL)) ||
	(standingAfter(event) !== undefined && Date.parse(event.at) >= at - FRESH)

/** The host no longer has the run. */
export const isGone = (error: { readonly _tag: string }) =>
	error instanceof CheckfuError && (error.status === 404 || error.status === 410)

/**
 * A run's feed, with the workspace told what it acts on as it passes. An event it could not be told
 * ends the feed before the page has it, so the page asks again from the one before.
 */
export const telling = <E extends { readonly _tag: string }, R, EG, RG>(
	gate: Pick<FeedGate<EG, RG>, "heard" | "gone">,
	id: string,
	run: string,
	feed: Stream.Stream<CodeFeedItem, E, R>,
): Stream.Stream<CodeFeedItem, E | EG, R | RG> =>
	feed.pipe(
		Stream.tapError((error) => (isGone(error) ? gate.gone(id) : Effect.void)),
		Stream.tap((item) =>
			item._tag !== "Event"
				? Effect.void
				: Effect.flatMap(Clock.currentTimeMillis, (at) =>
						boardHears(item.event, at) ? gate.heard(id, run, item.event) : Effect.void,
					),
		),
	)

/** A feed's answer (server-sent events), from after `?after=`: empty while there is nothing to follow. */
export const feedAnswer = <E, R>(
	/** whose feed it is, as the log says it when it breaks */
	whose: string,
	gate: FeedGate<E, R>,
	follow: (run: string, after: number) => Stream.Stream<CodeFeedItem, CheckfuError>,
	id: string,
) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const caller = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const said = yield* gate.following(id, caller)
		if (!said.ok) {
			return yield* Effect.fail(new Answered({ status: said.status, message: said.message }))
		}
		const { run } = said.value
		if (run === null) {
			return HttpServerResponse.stream(Stream.empty, { contentType: "text/event-stream" })
		}
		const after = Number(new URL(request.url, "http://kira").searchParams.get("after") ?? "0")
		const context = yield* Effect.context<R>()
		return HttpServerResponse.stream(
			// a feed the host will not give says so in its last line, and the screen asks less often
			feedBody(
				whose,
				id,
				telling(gate, id, run, follow(run, Number.isSafeInteger(after) ? after : 0)),
			).pipe(Stream.provideContext(context)),
			{
				contentType: "text/event-stream",
				headers: { "cache-control": "no-cache, no-transform" },
			},
		)
	})

/** Whose a feed is: a coding session's, or a chat's with a bot. */
export type FeedOf = "code" | "chat"

/** How the log names each feed when it breaks. */
export const CODE_FEED = "code: the feed"
export const CHAT_FEED = "bots: the feed"

const CODE_ROUTE = /^\/api\/code\/sessions\/(code_[0-9a-z_]{1,190})\/feed$/u
const CHAT_ROUTE = /^\/api\/bots\/chats\/(chat_[0-9a-z]{8,64})\/feed$/u

/** Whose feed a path asks for, if it asks for one. */
export const feedOf = (
	path: string,
	method: string,
): Option.Option<{ readonly of: FeedOf; readonly id: string }> => {
	if (method !== "GET") {
		return Option.none()
	}
	const [, session] = CODE_ROUTE.exec(path) ?? []
	const [, chat] = CHAT_ROUTE.exec(path) ?? []
	return session !== undefined
		? Option.some({ of: "code", id: session })
		: chat !== undefined
			? Option.some({ of: "chat", id: chat })
			: Option.none()
}
