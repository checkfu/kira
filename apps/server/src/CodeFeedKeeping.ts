import type { Board } from "@kira/board/Board"
import { runIn } from "@kira/board/CodeSessions"
import type { CodeSession, EndedWhy } from "@kira/board/CodeSessions"
import { PLAN_TOOL, planOf, planProgress } from "@kira/board/CodeFeed"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import { REVIEW_TOOL } from "@kira/board/CodeReviews"
import { limitStopOf } from "@kira/board/SpendLimits"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import { CheckfuError } from "./Checkfu.ts"
import type { Checkfu } from "./CodeRoutes.ts"
import { stand, standingAfter } from "./CodeRuns.ts"
import { settleReview } from "./CodeReviewing.ts"
import { sendNext } from "./CodeWaitingSend.ts"
import { recovering } from "./Recover.ts"
import { keepCosts } from "./SessionCosts.ts"

// What the board keeps as a session's feed goes by: how its agent stands, its turn's end and cost,
// its plan's progress, a review's findings, a run the host no longer has. It is kept by whoever reads
// the feed: the workspace's own route, or the server's Worker through the workspace (CodeFeedGate.ts).

/** The host's event that a run is over for good. */
const TERMINATED = "session.status_terminated"
/** How old an event may be and still say how a session stands now. */
const FRESH = 60_000

/**
 * Whether an item of a feed says anything the board keeps: the host's end of a run, how its agent
 * stands, or a call of the feed's own tools. The rest of a feed passes without a word.
 */
export const feedMatters = (item: CodeFeedItem) =>
	item._tag === "Event" &&
	(item.event.type === TERMINATED ||
		standingAfter(item.event) !== undefined ||
		item.event.type === "agent.custom_tool_use")

/**
 * What the board keeps of a run's feed, an item at a time, and when the host no longer has the run:
 * the board is told when the host says the run is over, by its event or by no longer having the run.
 * `told` runs after, so open pages read their lists again. Whoever reads the feed, the board keeps it.
 */
export const keepingOf = (
	board: Board,
	told: Effect.Effect<void> = Effect.void,
	/** the session's agent came to rest, by the host's word: what waits for it can go */
	atRest: (id: string, restedAt: number) => Effect.Effect<void> = () => Effect.void,
	/** its turn ended, or stopped to ask its person: what it cost so far can be read */
	stopped: (id: string) => Effect.Effect<void> = () => Effect.void,
) => {
	// the host's word that the run is over: it finished; a run the host no longer has failed
	const ended = (id: string, why: EndedWhy) =>
		Effect.flatMap(Clock.currentTimeMillis, (at) =>
			Effect.andThen(
				Effect.sync(() => board.code.finished(id, at, why)),
				told,
			),
		).pipe(
			Effect.catchCause((cause) => Effect.logWarning("Code: an ended run was not kept", cause)),
		)
	return {
		item: (id: string, item: CodeFeedItem) => {
			if (item._tag !== "Event") {
				return Effect.void
			}
			if (item.event.type === TERMINATED) {
				return ended(id, "finished")
			}
			// how its agent stands, kept as it is seen: rows say it without opening the session
			const standing = standingAfter(item.event)
			return standing === undefined
				? Effect.void
				: Effect.flatMap(Clock.currentTimeMillis, (at) =>
						// a page that opens replays the session from its start: only a readable time, new now, counts
						!(Date.parse(item.event.at) >= at - FRESH)
							? Effect.void
							: Effect.andThen(
									Effect.sync(() =>
										stand(board, id, standing, at, "host", {
											stop: limitStopOf(item.event.text),
											at: Date.parse(item.event.at),
										}),
									),
									told,
								).pipe(
									Effect.andThen(standing === "working" ? Effect.void : stopped(id)),
									Effect.andThen(
										standing === "idle" ? atRest(id, Date.parse(item.event.at)) : Effect.void,
									),
								),
					)
		},
		/** The host no longer has the run. */
		gone: (id: string) => ended(id, "failed"),
	}
}

/** A run's feed, kept as `keepingOf` keeps it. */
export const keepingEnd = (
	board: Board,
	told: Effect.Effect<void> = Effect.void,
	atRest: (id: string, restedAt: number) => Effect.Effect<void> = () => Effect.void,
	stopped: (id: string) => Effect.Effect<void> = () => Effect.void,
) => {
	const keeping = keepingOf(board, told, atRest, stopped)
	return <E extends { readonly _tag: string }, R>(
		id: string,
		feed: Stream.Stream<CodeFeedItem, E, R>,
	) =>
		feed.pipe(
			Stream.tap((item) => keeping.item(id, item)),
			Stream.tapError((error) => (isGone(error) ? keeping.gone(id) : Effect.void)),
		)
}

/** The host no longer has the run. */
export const isGone = (error: { readonly _tag: string }) =>
	error instanceof CheckfuError && (error.status === 404 || error.status === 410)

/**
 * What the board keeps of the feed's own tools: a review's findings, taken as the agent gives its
 * answer; and how far its plan is, the plan's call answered as the feed sees it, so the agent's turn
 * goes on at once.
 */
export const keepingPlan =
	(board: Board, checkfu: Checkfu, told: Effect.Effect<void>) =>
	(id: string, session: CodeSession, run: string, item: CodeFeedItem) => {
		if (item._tag !== "Event" || item.event.type !== "agent.custom_tool_use") {
			return Effect.void
		}
		// so is a review's answer: its findings are on the changes as it gives them
		if (session.reviews !== null && item.event.tool === REVIEW_TOOL) {
			return Effect.flatMap(Clock.currentTimeMillis, (at) =>
				settleReview(board, checkfu, session, run, at),
			).pipe(
				Effect.flatMap((taken) => (taken ? told : Effect.void)),
				recovering("code: a review's findings could not be taken yet", undefined),
				Effect.annotateLogs({ session: id }),
			)
		}
		if (item.event.tool !== PLAN_TOOL) {
			return Effect.void
		}
		const plan = planOf([item.event])
		if (plan !== null) {
			const { done, all } = planProgress(plan)
			board.code.planned(id, done, all)
		}
		return Effect.ignore(checkfu.answerPlans(run))
	}

/** What keeps a run's feed, built once for a workspace: see `keepingOf` and `keepingPlan`. */
export const makeFeedKeeping = (board: Board, checkfu: Checkfu, told: Effect.Effect<void>) => {
	/**
	 * The agent of a session came to rest: what waits for it goes, the oldest, once. A message whose
	 * end is not known is left as it is. One written after that rest may have found the agent at work
	 * again (a page that opens reads earlier rests over), so the host is asked first.
	 */
	const atRest = (id: string, restedAt: number) =>
		Effect.gen(function* () {
			const session = board.code.get(id)
			const run = session === undefined ? null : runIn(session.life)
			if (run === null) {
				return
			}
			const next = board.codeWaiting.next(id)
			if (next === undefined) {
				return
			}
			if (next.at > restedAt) {
				const now = yield* checkfu.latest(run)
				if (now.turn !== "ready" || now.asks) {
					return
				}
			}
			const at = yield* Clock.currentTimeMillis
			if ((yield* sendNext(board, checkfu, id, run, at)) !== "none") {
				yield* told
			}
		}).pipe(
			Effect.catchCause((cause) =>
				Effect.logWarning("Code: a waiting message was not sent", cause),
			),
		)
	/** A turn of a session ended, or stopped to ask: what it cost is kept, and its page reads it. */
	const stopped = (id: string) =>
		Effect.suspend(() => {
			const session = board.code.get(id)
			const run = session === undefined ? null : runIn(session.life)
			return run === null
				? Effect.void
				: Effect.flatMap(keepCosts(checkfu, board, id, run), (changed) =>
						changed ? told : Effect.void,
					)
		})
	const keeping = keepingOf(board, told, atRest, stopped)
	return {
		atRest,
		stopped,
		item: keeping.item,
		gone: keeping.gone,
		kept: keepingEnd(board, told, atRest, stopped),
		plan: keepingPlan(board, checkfu, told),
	}
}
