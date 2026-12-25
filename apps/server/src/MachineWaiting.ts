import type { Board } from "@kira/board/Board"
import { saidByAgent, waitingName } from "@kira/board/CodeWaiting"
import type { WaitingMessage } from "@kira/board/CodeWaiting"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { SayAsked } from "./Machine.ts"
import type { Said } from "./Relay.ts"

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

	return {
		send,

		/**
		 * Sends the oldest that waits for a session's agent, if the agent rests, behind the answer.
		 * One at a time: the next goes the next time it is heard to rest. Never to a program that
		 * doesn't say how it stands: it may be asking something.
		 */
		deliver: (id: string): Effect.Effect<void> => {
			const session = board.code.get(id)
			if (
				session === undefined ||
				session.machine === null ||
				session.archived ||
				session.endAskedAt !== null ||
				session.life._tag !== "Terminal" ||
				session.life.standing !== "idle" ||
				session.doing?.kind === "unknown"
			) {
				return Effect.void
			}
			const next = board.codeWaiting.next(id)
			return next === undefined
				? Effect.void
				: behind(Effect.asVoid(send(session.machine, next, "byItself")))
		},
	}
}
