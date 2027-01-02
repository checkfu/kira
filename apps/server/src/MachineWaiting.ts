import type { Board } from "@kira/board/Board"
import { RESUME_LATE_MOST, saidByAgent, UNSURE_AFTER, waitingName } from "@kira/board/CodeWaiting"
import type { WaitingMessage } from "@kira/board/CodeWaiting"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { SayAsked } from "./Machine.ts"
import type { Said } from "./Relay.ts"
import { RETRY_AFTER } from "./Scheduler.ts"
import type { Clock as Timed } from "./Scheduler.ts"

// What waits for the agent of a session on a machine, sent as it comes to rest. kira holds the
// messages (CodeWaiting.ts), so their owner reads them and takes them back until they go. The
// machine is handed one when it can be typed in now, and turns it away otherwise.

/** What sending one needs of a machine. */
interface Hand {
	readonly online: (machine: string) => Effect.Effect<boolean>
	readonly say: (machine: string, session: string, said: Said) => Effect.Effect<SayAsked>
}

/** What came of sending one: what its machine made of it, or that it is on its way already. */
type WaitingSent = SayAsked | { readonly _tag: "OnItsWay" }

export const makeMachineWaiting = (
	board: Board,
	hand: Hand,
	/** runs work behind an answer */
	behind: (work: Effect.Effect<void>) => Effect.Effect<void>,
) => {
	/**
	 * Sends one message, under its own name. One turned away, or not handed over because the line is
	 * down or its connector too old, waits again as it did: a short drop, or a deploy, changes
	 * nothing. One for an agent its machine no longer runs is its owner's to send. One whose end is
	 * not known stays claimed, for its person to look and decide.
	 *
	 * One that goes with nobody pressing Send says so (`byItself`), and its machine then types it only
	 * to the agent kira knows of: one that was started again there may not know what it is about.
	 */
	const send = (
		machine: string,
		waiting: WaitingMessage,
		how: "pressed" | "byItself",
	): Effect.Effect<WaitingSent> =>
		Effect.gen(function* () {
			const at = yield* Clock.currentTimeMillis
			const claimed = board.codeWaiting.claim(waiting.id, at, how)
			if (claimed === undefined) {
				return { _tag: "OnItsWay" } as const
			}
			board.beat()
			const asked = yield* hand.say(machine, claimed.session, {
				text:
					claimed.by === board.code.get(claimed.session)?.owner
						? claimed.text
						: saidByAgent(board.botName(claimed.by) ?? "another program", claimed.text),
				mode: "rest",
				id: waitingName(claimed.id),
				...(claimed.sentWith?.attached === undefined
					? {}
					: { attached: claimed.sentWith.attached }),
				...(claimed.sentWith?.kira === undefined ? {} : { kira: claimed.sentWith.kira }),
				...(how === "byItself" ? { byItself: true } : {}),
			})
			if (asked._tag === "Offline" || asked._tag === "Outdated") {
				board.codeWaiting.putBack(claimed.id, claimed.sentBefore)
			} else if (asked._tag === "Answered") {
				switch (asked.outcome) {
					// queued: a connector from before kira held what waits has it, and types it later
					case "sent":
					case "steered":
					case "queued": {
						board.codeWaiting.delivered(claimed.id)
						break
					}
					case "busy":
					case "asks":
					case "full": {
						board.codeWaiting.putBack(claimed.id, claimed.sentBefore)
						break
					}
					case "no_terminal": {
						board.codeWaiting.putBack(claimed.id, claimed.sentBefore)
						board.codeWaiting.holdAll(claimed.session, "offline")
						break
					}
					case "failed": {
						break
					}
				}
			}
			board.beat()
			return asked
		})

	/** The machine of a session whose agent rests, and may be told something; undefined for any other. */
	const restsOn = (id: string): string | undefined => {
		const session = board.code.get(id)
		return session === undefined ||
			session.machine === null ||
			session.archived ||
			session.endAskedAt !== null ||
			session.life._tag !== "Terminal" ||
			session.life.standing !== "idle" ||
			session.doing?.kind === "unknown"
			? undefined
			: session.machine
	}

	/** When each session that goes on after its plan's limit was last tried: after a restart each is due at once. */
	const tried = new Map<string, number>()
	const resumeDue = ({
		id,
		notBefore,
		sendingAt,
	}: ReturnType<typeof board.codeWaiting.resumes>[number]): number =>
		Math.max(
			notBefore,
			(tried.get(id) ?? 0) + RETRY_AFTER,
			sendingAt === null ? 0 : sendingAt + UNSURE_AFTER,
		)

	/**
	 * Has each session that stopped at its plan's limit go on, once its time has come. Where its machine
	 * is away or did not answer it is tried again each minute, under the same name, which the machine
	 * takes once; after RESUME_LATE_MOST it is not, and its person is told.
	 */
	const resumes: Timed = {
		name: "sessions that go on after a plan's limit",
		nextDue: () =>
			Effect.sync(() => {
				const waiting = board.codeWaiting.resumes()
				return waiting.length === 0 ? null : Math.min(...waiting.map(resumeDue))
			}),
		tend: (now) =>
			Effect.suspend(() => {
				const waiting = board.codeWaiting.resumes()
				for (const id of tried.keys()) {
					if (!waiting.some((each) => each.id === id)) {
						tried.delete(id)
					}
				}
				return Effect.forEach(
					waiting.filter((each) => resumeDue(each) <= now),
					(each) => {
						if (now - each.notBefore > RESUME_LATE_MOST) {
							return behind(Effect.sync(() => board.codeWaiting.resumeMissed(each, now)))
						}
						tried.set(each.id, now)
						const machine = restsOn(each.session)
						return machine === undefined
							? Effect.void
							: behind(Effect.asVoid(send(machine, each, "byItself")))
					},
					{ discard: true },
				)
			}),
	}

	return {
		send,
		resumes,

		/**
		 * Sends the oldest that waits for a session's agent, if the agent rests, behind the answer.
		 * One at a time: the next goes the next time it is heard to rest. Never to a program that
		 * doesn't say how it stands: it may be asking something.
		 */
		deliver: (id: string): Effect.Effect<void> => {
			const machine = restsOn(id)
			if (machine === undefined) {
				return Effect.void
			}
			const next = board.codeWaiting.next(id)
			return next === undefined
				? Effect.void
				: behind(Effect.asVoid(send(machine, next, "byItself")))
		},
	}
}
