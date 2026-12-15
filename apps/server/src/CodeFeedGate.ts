import type { Board } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { PLAN_TOOL, planOf, planProgress } from "@kira/board/CodeFeed"
import { REVIEW_TOOL } from "@kira/board/CodeReviews"
import { runIn } from "@kira/board/CodeSessions"
import type { EndedWhy } from "@kira/board/CodeSessions"
import { limitStopOf } from "@kira/board/SpendLimits"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { Answered, askBoard } from "./Answered.ts"
import type { Checkfu } from "./Checkfu.ts"
import { settleReview } from "./CodeReviewing.ts"
import type { ReviewHost } from "./CodeReviewing.ts"
import { stand, standingAfter } from "./CodeRuns.ts"
import { sendNext } from "./CodeWaitingSend.ts"
import { TERMINATED } from "./Feeds.ts"
import type { FeedGate } from "./Feeds.ts"
import { decided } from "./FileGate.ts"
import { recovering } from "./Recover.ts"
import { keepCosts } from "./SessionCosts.ts"

/** What the workspace does as a coding session's feed is read, whoever reads it (Feeds.ts). */
export const makeCodeFeedGate = (
	board: Board,
	checkfu: ReviewHost & Pick<Checkfu, "answerPlans" | "message" | "turnCosts">,
	/** runs after the board changed, so open pages read their lists again */
	told: Effect.Effect<void> = Effect.void,
): FeedGate<never, never> => {
	/** The run is over, by the host's word: it finished, or the host no longer has it. */
	const ended = (id: string, why: EndedWhy) =>
		Effect.flatMap(Clock.currentTimeMillis, (at) =>
			Effect.andThen(
				Effect.sync(() => board.code.finished(id, at, why)),
				told,
			),
		).pipe(
			Effect.catchCause((cause) => Effect.logWarning("Code: an ended run was not kept", cause)),
		)
	/** Its run as it is now, if it still has one. */
	const runNow = (id: string) => {
		const session = board.code.get(id)
		return session === undefined ? null : runIn(session.life)
	}
	/** Its agent came to rest: what waits for it goes, the oldest, once. One whose end is not known is left. */
	const atRest = (id: string) =>
		Effect.gen(function* () {
			const run = runNow(id)
			if (run === null) {
				return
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
	/** A turn ended, or stopped to ask: what it cost is kept, and its page reads it. */
	const stopped = (id: string) =>
		Effect.suspend(() => {
			const run = runNow(id)
			return run === null
				? Effect.void
				: Effect.flatMap(keepCosts(checkfu, board, id, run), (changed) =>
						changed ? told : Effect.void,
					)
		})
	/** A call that is answered as it is seen: the agent's turn goes on at once. */
	const called = (id: string, run: string, event: CodeEvent) => {
		const session = board.code.get(id)
		// a review's answer: its findings are on the changes as it gives them
		if (session !== undefined && session.reviews !== null && event.tool === REVIEW_TOOL) {
			return Effect.flatMap(Clock.currentTimeMillis, (at) =>
				settleReview(board, checkfu, session, run, at),
			).pipe(
				Effect.flatMap((taken) => (taken ? told : Effect.void)),
				recovering("code: a review's findings could not be taken yet", undefined),
				Effect.annotateLogs({ session: id }),
			)
		}
		if (event.tool !== PLAN_TOOL) {
			return Effect.void
		}
		// how far its plan is, kept for the session's row
		const plan = planOf([event])
		if (plan !== null) {
			const { done, all } = planProgress(plan)
			board.code.planned(id, done, all)
		}
		return Effect.ignore(checkfu.answerPlans(run))
	}
	return {
		following: (id, caller) =>
			decided(
				Effect.gen(function* () {
					const at = yield* Clock.currentTimeMillis
					// any member may read it: nothing in a workspace is private between its members
					yield* askBoard(() => board.bots.admit(caller, null, "screen", at))
					const session = board.code.get(id)
					if (session === undefined) {
						return yield* Effect.fail(new Answered({ status: 404, message: "No such session" }))
					}
					// a run that went away on the host would only be said to be gone again
					return { run: session.endedWhy === "failed" ? null : runIn(session.life) }
				}),
			),
		heard: (id, run, event) =>
			Effect.suspend(() => {
				if (event.type === TERMINATED) {
					return ended(id, "finished")
				}
				const standing = standingAfter(event)
				if (standing === undefined) {
					return called(id, run, event)
				}
				// how its agent stands, kept as it is seen: rows say it without opening the session
				return Effect.flatMap(Clock.currentTimeMillis, (at) =>
					Effect.sync(() =>
						stand(board, id, standing, at, "host", {
							stop: limitStopOf(event.text),
							at: Date.parse(event.at),
						}),
					),
				).pipe(
					Effect.andThen(told),
					Effect.andThen(standing === "working" ? Effect.void : stopped(id)),
					Effect.andThen(standing === "idle" ? atRest(id) : Effect.void),
				)
			}),
		gone: (id) => ended(id, "failed"),
	}
}
