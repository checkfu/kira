import type { Board as TheBoard } from "@kira/board/Board"
import { asking } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Checkfu } from "./Checkfu.ts"
import { stand } from "./CodeRuns.ts"
import { recovering } from "./Recover.ts"
import { NothingDone } from "./Scheduler.ts"
import type { Clock } from "./Scheduler.ts"
import { Board, Host } from "./Services.ts"

/** How long after a start that was not answered the host is asked whether it began after all. */
export const LATE_AFTER = 2 * 60_000
/** How old a start may be and still be asked about: a host is not away for longer than this. */
const LATE_FOR = 24 * 60 * 60_000
/** How many starts one ring asks about. */
const LATE_A_RING = 5

/**
 * The clock that finds a run the host started after kira stopped waiting for its answer. The
 * session says the host could not be reached, so nothing here would count its deadline or its
 * spending, or let its person stop it. The host is asked once it answers, by the session's id,
 * which every start carries: a run found is kept as the session's own, and one whose session was
 * put away or replaced meanwhile is ended. None is started here: only its person tries again.
 *
 * Which were asked about is kept in memory: after a restart each is asked about once more.
 */
export const makeCodeLateStarts = (told: Effect.Effect<void>) =>
	Effect.map(
		Effect.all([Board, Effect.serviceOption(Host)]),
		([board, host]): ReadonlyArray<Clock> =>
			Option.match(host, {
				onNone: () => [],
				onSome: (checkfu) => [lateStartsOf(board, checkfu, told)],
			}),
	)

const lateStartsOf = (
	board: TheBoard,
	checkfu: Pick<Checkfu, "startedFor" | "end">,
	told: Effect.Effect<void>,
): Clock => {
	/** Each start asked about, by its session and when it failed: tried again and failed again, it is another. */
	const asked = new Set<string>()
	const waiting = (now: number) => {
		const all = board.code
			.unreached(now - LATE_FOR)
			.map((session) => ({ session, name: `${session.id}@${session.updatedAt}` }))
		const names = new Set(all.map(({ name }) => name))
		for (const name of asked) {
			if (!names.has(name)) {
				asked.delete(name)
			}
		}
		return all.filter(({ name }) => !asked.has(name))
	}
	return {
		name: "code late starts",
		nextDue: (now) =>
			Effect.sync(() => {
				const [oldest] = waiting(now)
				return oldest === undefined ? null : oldest.session.updatedAt + LATE_AFTER
			}),
		tend: (now) =>
			Effect.gen(function* () {
				const due = waiting(now)
					.filter(({ session }) => session.updatedAt + LATE_AFTER <= now)
					.slice(0, LATE_A_RING)
				let answered = 0
				let changed = false
				for (const { session, name } of due) {
					const found = yield* Effect.option(checkfu.startedFor(session.id))
					if (Option.isNone(found)) {
						continue
					}
					const run = found.value
					// its person may have tried again, or put it away, while the host was asked
					const current = board.code.get(session.id)
					let mustEnd =
						current === undefined || current.archived || !board.people.works(current.owner)
					if (run !== null && !mustEnd && current?.life._tag === "NotStarted") {
						const actor = person(session.owner, now)
						const attached = yield* asking(() =>
							board.code.attach(session.id, run, actor, `run:${run}:late`),
						).pipe(
							// Another session took this thread while the host was away.
							Effect.catch((error) =>
								error.tag === "IdTaken" ? Effect.succeed(null) : Effect.die(error),
							),
						)
						mustEnd = attached === null
						if (!mustEnd) {
							stand(board, session.id, "working", now)
							changed = true
						}
					}
					if (run !== null && mustEnd) {
						const ended = yield* checkfu
							.end(run)
							.pipe(
								Effect.as(true),
								recovering("code: could not end a displaced late run", false, "Warn"),
							)
						if (!ended) {
							continue
						}
					}
					asked.add(name)
					answered += 1
				}
				if (changed) {
					yield* told
				}
				if (due.length > 0 && answered === 0) {
					return yield* new NothingDone({ why: "the agent service could not be asked" })
				}
			}),
	}
}
