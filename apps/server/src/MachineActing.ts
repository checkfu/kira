import type { Board } from "@kira/board/Board"
import type { FolderActAsked, FolderActTold } from "@kira/board/FolderWords"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { MachineHand } from "./MachineRoutes.ts"
import { recovering } from "./Recover.ts"
import type { LandAnswer } from "./Relay.ts"
import type { Clock as Timed } from "./Scheduler.ts"

/**
 * Has a bot's reads, writes and commands done in its person's folders, on their own computer: asks
 * the computer for each, once, and tells the board what came of it (MachineActs.ts). One whose answer
 * is lost is never asked for again, as it may have been done.
 */

/** How many seconds a bot's call waits: longer than a computer may take, less than the agent service waits for the call. */
const WAITS = 200

const refused = (why: string): FolderActTold => ({ _tag: "Refused", why })

/** What the board is told of an answer: null where nobody knows what came of it. */
const toldOf = (answer: LandAnswer<FolderActTold>): FolderActTold | null => {
	switch (answer._tag) {
		case "Answered":
			return answer.outcome
		case "Offline":
			return refused("That computer is not connected to kira, so nothing was done.")
		case "Outdated":
			return refused("The connector on that computer is too old for this. Nothing was done.")
		case "Unanswered":
			return null
	}
}

export const makeMachineActing = (
	board: Pick<Board, "machineActs">,
	hand: Pick<MachineHand, "folderAct">,
	/** runs work that outlives the call that began it */
	behind: (work: Effect.Effect<void>) => Effect.Effect<void>,
	/** tells every open page the pulse, if it moved */
	told: Effect.Effect<void>,
) => {
	const { machineActs } = board
	const send = (machine: string, asked: FolderActAsked) =>
		Effect.gen(function* () {
			const answer = yield* hand.folderAct(machine, asked)
			machineActs.settled(asked.id, toldOf(answer), yield* Clock.currentTimeMillis)
		})
	const act = (id: string): Effect.Effect<void> =>
		Effect.gen(function* () {
			const taken = machineActs.begin(id, yield* Clock.currentTimeMillis)
			if (taken !== undefined) {
				yield* send(taken.machine, taken.asked)
			}
		}).pipe(
			recovering("machine acts: one could not be asked for", undefined),
			Effect.andThen(told),
		)

	/** Starts every act that is asked for, each behind the call: one that is taken is taken once. */
	const tend = Effect.suspend(() =>
		Effect.forEach(machineActs.wanted(), (id) => behind(act(id)), { discard: true }),
	)

	const clock: Timed = {
		name: "machine-acts",
		nextDue: (now) => Effect.sync(() => machineActs.nextDue(now)),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => machineActs.tidy(now)),
				Effect.andThen(tend, told),
			),
	}

	return {
		tend,
		clock,
		/** Waits for one to be done, as long as a bot's call may, and says how it stands in words for the bot. */
		said: (id: string): Effect.Effect<string | undefined> =>
			Effect.gen(function* () {
				yield* tend
				for (let waited = 0; waited < WAITS && machineActs.isGoing(id); waited++) {
					yield* Effect.sleep("1 second")
				}
				return machineActs.said(id)
			}),
	}
}
export type MachineActing = ReturnType<typeof makeMachineActing>
