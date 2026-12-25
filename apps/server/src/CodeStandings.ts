import type { Board as TheBoard } from "@kira/board/Board"
import { isAtRest, liveRunIn, standingIn } from "@kira/board/CodeSessions"
import type { CodeLife, CodeSession } from "@kira/board/CodeSessions"
import type { HookHearing } from "@kira/board/HostHook"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Checkfu } from "./Checkfu.ts"
import { isGone, look, stand } from "./CodeRuns.ts"
import { settleMoves } from "./CodeLeeway.ts"
import { sendNext } from "./CodeWaitingSend.ts"
import { Board, Host } from "./Services.ts"
import { keepCosts } from "./SessionCosts.ts"
import { NothingDone } from "./Scheduler.ts"
import type { Clock } from "./Scheduler.ts"

/** What the host is asked for in a look and what follows it. */
export type CodeLooks = Pick<
	Checkfu,
	| "latest"
	| "wanted"
	| "interrupt"
	| "capRead"
	| "carryOn"
	| "message"
	| "answerPlans"
	| "turnCosts"
	| "allow"
	| "credentials"
	| "runOn"
	| "tellContext"
	| "end"
>

/** How long between two looks at a run whose agent is at work, or not yet seen to stand any way. */
export const LOOK_AT_WORK_EVERY = 60_000
/**
 * How long between two looks at a run something was just written to, to go when its agent rests
 * (`goingSoon`): with no page open and no call heard from the host, this is what sees it rest.
 */
const LOOK_FOR_REST_EVERY = 5000
/** How long between two looks at a run that rests: it moves only when someone says something. */
export const LOOK_AT_REST_EVERY = 5 * 60_000
/** How many runs one ring asks the host about. */
export const STANDINGS_A_RING = 20
/** The most live sessions read at once to find the next one due. */
const LIVE_READ = 500

// One that waits on a yes is looked at as often as one at rest: its person answers it on its page,
// which moves its row, and a look only stops it once its time to be answered is up. While the agent
// service's webhook is being heard (`HookHearing`), a signed call brings each look at once and the
// timer only backs it up, as slowly as for one at rest; in any other state it is as it always was.
const every = (life: CodeLife, hearing: HookHearing): number =>
	hearing === "hearing" || life._tag === "Idle" || life._tag === "Waiting"
		? LOOK_AT_REST_EVERY
		: LOOK_AT_WORK_EVERY

/** Archived with its agent at work, or waiting on a yes: its turn is to be stopped. */
const isPutAway = (session: CodeSession): boolean => session.archived && !isAtRest(session.life)

/**
 * One look at one live session on the host, with what follows it: what waits for its agent goes
 * once it is found at rest, and what a turn cost is kept. "down": the host could not be asked;
 * "moved": the session's row or its costs changed; "same": it stands as it did. The timer and a
 * signed call from the host both come here.
 */
export const lookAtSession = (
	board: TheBoard,
	checkfu: CodeLooks,
	session: CodeSession,
	now: number,
): Effect.Effect<"down" | "moved" | "same"> => {
	const run = liveRunIn(session.life)
	if (run === null) {
		return Effect.succeed("same")
	}
	if (!board.people.works(session.owner)) {
		// removed, or made a viewer: nothing of theirs goes on running, or spending
		return checkfu.end(run).pipe(
			Effect.catchIf(
				(error) => isGone(error) || error.status === 409,
				() => Effect.void,
			),
			Effect.map(() => {
				board.code.finished(session.id, now, "stopped")
				return "moved" as const
			}),
			Effect.orElseSucceed(() => "down" as const),
		)
	}
	if (isPutAway(session)) {
		// put away with its agent at work: its turn is stopped, as its owner's Stop would. The run and its
		// files stay, for whoever restores it
		return checkfu.interrupt(run).pipe(
			Effect.andThen(
				Effect.sync(() =>
					stand(board, session.id, "idle", Math.max(now, session.updatedAt), "owner"),
				),
			),
			Effect.andThen(keepCosts(checkfu, board, session.id, run)),
			Effect.as("moved" as const),
			Effect.catchIf(isGone, () =>
				Effect.sync(() => {
					board.code.finished(session.id, now, "failed")
					return "moved" as const
				}),
			),
			Effect.orElseSucceed(() => "down" as const),
		)
	}
	const before = session.life._tag
	return look(board, checkfu, session, run, now).pipe(
		// found at rest: it is given what its person moved it to, then what waits for its agent goes, the
		// oldest, once
		Effect.tap((looked) =>
			looked._tag === "Stands" && looked.standing === "idle"
				? Effect.flatMap(settleMoves(board, checkfu, session.id), (settled) =>
						settled ? sendNext(board, checkfu, session.id, run, now) : Effect.void,
					)
				: Effect.void,
		),
		// a turn ended since the last look, or none was ever counted: what it cost is kept
		Effect.flatMap((looked) =>
			looked._tag === "Stands" &&
			looked.standing !== "working" &&
			(looked.standing !== standingIn(session.life) || board.costs.lastTurn(session.id) === null)
				? Effect.map(keepCosts(checkfu, board, session.id, run), (counted) => ({
						looked,
						counted,
					}))
				: Effect.succeed({ looked, counted: false }),
		),
		Effect.map(({ looked, counted }) =>
			looked._tag === "Down"
				? ("down" as const)
				: counted || board.code.get(session.id)?.life._tag !== before
					? ("moved" as const)
					: ("same" as const),
		),
	)
}

/**
 * The clock that keeps how each live session stands with nobody watching. A page that follows a
 * session's feed keeps its standing as events come; with none open, the board would go on saying
 * what it last heard until the run's deadline, an hour on. So each live run is asked about on the
 * host: every minute while its agent is at work, every five while it rests. One the host says
 * ended is finished, one it no longer has failed, and neither is asked about again. One whose turn
 * rests on a yes waits for its person, and unanswered in time is stopped there (see `look`), and
 * rests. With no
 * live session the clock wants nothing, and the alarm is not set for it.
 *
 * When each was last asked about is kept here, in memory: it is when we asked, not a fact about
 * the session. A session whose row moved since (a page saw it change) counts from then. After a
 * restart nothing is remembered and every live session is due, but a ring still asks about
 * `STANDINGS_A_RING` at most, the longest unmoved first.
 *
 * It ends the run of a person who no longer works here, and no other: deadlines are the deadline
 * clock's. A session archived with its agent at work has its turn stopped at once, and its run
 * kept. `told` runs after any of them changed.
 */
export const makeCodeStandings = (told: Effect.Effect<void>) =>
	Effect.map(Effect.all([Board, Effect.serviceOption(Host)]), ([board, host]) =>
		codeStandingsOf(board, Option.getOrUndefined(host), told),
	)

const codeStandingsOf = (
	board: TheBoard,
	checkfu: CodeLooks | undefined,
	told: Effect.Effect<void>,
): ReadonlyArray<Clock> => {
	if (checkfu === undefined) {
		return []
	}
	const asked = new Map<string, number>()
	/** When the host last took no stop of one kira is to stop: it is asked again a while after, not at once. */
	const unstopped = new Map<string, number>()
	/** Whether kira itself is to stop it: due at once, and no news of the host's when it is. */
	const toStop = (session: CodeSession): boolean =>
		!board.people.works(session.owner) || isPutAway(session)
	/** When each is next due, as things stand `now`. */
	const dues = (now: number) => {
		const soon = board.codeWaiting.goingSoon(now)
		const hearing = board.hostHook.hearing()
		return (session: CodeSession): number => {
			if (toStop(session)) {
				const tried = unstopped.get(session.id)
				return tried === undefined ? now : tried + LOOK_AT_WORK_EVERY
			}
			return (
				Math.max(asked.get(session.id) ?? 0, session.updatedAt) +
				(hearing !== "hearing" && soon.has(session.id)
					? LOOK_FOR_REST_EVERY
					: every(session.life, hearing))
			)
		}
	}
	const live = () => {
		const sessions = board.code.live(LIVE_READ)
		// one that is over is forgotten
		const ids = new Set(sessions.map((session) => session.id))
		for (const id of asked.keys()) {
			if (!ids.has(id)) {
				asked.delete(id)
			}
		}
		// one no longer to be stopped is due at once if it is to be stopped again
		const stopping = new Set(sessions.filter(toStop).map((session) => session.id))
		for (const id of unstopped.keys()) {
			if (!stopping.has(id)) {
				unstopped.delete(id)
			}
		}
		return sessions
	}
	const standings: Clock = {
		name: "code standings",
		nextDue: (now) =>
			Effect.sync(() => {
				const dueAt = dues(now)
				return live().reduce<number | null>(
					(soonest, session) =>
						soonest === null ? dueAt(session) : Math.min(soonest, dueAt(session)),
					null,
				)
			}),
		tend: (now) => {
			const dueAt = dues(now)
			return Effect.forEach(
				live()
					.filter((session) => dueAt(session) <= now)
					.slice(0, STANDINGS_A_RING),
				(session) =>
					lookAtSession(board, checkfu, session, now).pipe(
						Effect.map((looked) => {
							// a host that could not be asked is asked again when the clock next rings
							if (looked === "down") {
								if (toStop(session)) {
									unstopped.set(session.id, now)
								}
								return looked
							}
							asked.set(session.id, now)
							// the timer found a session had moved with no call about it: calls are not to be
							// leaned on until one comes again
							if (
								looked === "moved" &&
								!toStop(session) &&
								board.hostHook.hearing() === "hearing"
							) {
								board.hostHook.missed(now)
							}
							return looked
						}),
					),
				{ concurrency: 4 },
			).pipe(
				Effect.flatMap((looks) =>
					looks.length > 0 && looks.every((looked) => looked === "down")
						? Effect.fail(new NothingDone({ why: "the agent service could not be asked" }))
						: looks.includes("moved")
							? told
							: Effect.void,
				),
			)
		},
	}
	return [standings]
}
