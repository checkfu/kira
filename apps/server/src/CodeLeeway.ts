import type { Board } from "@kira/board/Board"
import { leewayOf, runIn } from "@kira/board/CodeSessions"
import type { LeewayWhileGoing } from "@kira/board/CodeSessions"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Semaphore from "effect/Semaphore"
import { CheckfuError } from "./Checkfu.ts"
import type { Checkfu } from "./Checkfu.ts"
import { AFTER_A_YES } from "./CheckfuTools.ts"
import { faultOf } from "./HostWhy.ts"

// How much a session may do by itself, changed while it goes. The host takes a new list of tools only
// between turns, so a change made in one is kept (`nextLeeway`) and made as it ends, before anything
// that waits is sent: no turn begins with more than its person said.

type Told = Pick<Checkfu, "allow" | "tellContext">

/** What the agent is told of it, as context for its next turn. */
const TOLD: Readonly<Record<LeewayWhileGoing, string>> = {
	works:
		"Your person changed how you work: you may now run commands and change files without asking first.",
	asks_first:
		"Your person changed how you work: each command and file change now waits for their yes before it runs.",
	plans_first: `Your person changed how you work: plan first. You can now only read and search. Explore what you need, then call propose_plan with your plan and wait for the answer. ${AFTER_A_YES}`,
}

/** One at a time in a workspace: two changes on their way at once could reach the host in the other order. */
const turns = new WeakMap<Board, Semaphore.Semaphore>()
const oneAtATime = (board: Board) => {
	const turn = turns.get(board) ?? Semaphore.makeUnsafe(1)
	turns.set(board, turn)
	return turn.withPermits(1)
}

/**
 * What came of having the host hold a session to what its person last said. `stands`: it does, or
 * there was nothing to change. `running`: a turn runs, so not yet. `refused`: the host did not take
 * it. `gone`: the host has no such session any more. `unsure`: nobody can say whether it took it.
 */
type Settled = "stands" | "running" | "refused" | "gone" | "unsure"

const settledBy = ({ status }: CheckfuError): Settled =>
	status === 409
		? "running"
		: status === 404 || status === 410
			? "gone"
			: status >= 400 && status < 500 && status !== 408
				? "refused"
				: "unsure"

const settle = (board: Board, checkfu: Told, id: string): Effect.Effect<Settled> =>
	Effect.gen(function* () {
		const session = board.code.get(id)
		const next = session?.nextLeeway ?? null
		const run = session === undefined ? null : runIn(session.life)
		if (next === null || run === null) {
			return "stands" as const
		}
		yield* checkfu.allow(run, {
			mode: next === "plans_first" ? "plans_first" : "works",
			asks: next === "asks_first" ? "commands_and_files" : "never",
		})
		const at = yield* Clock.currentTimeMillis
		board.code.moved(id, next, at)
		// the tools hold whether or not the agent was told of them
		yield* Effect.ignore(checkfu.tellContext(run, TOLD[next], `kira-leeway-${id}-${at}`))
		return "stands" as const
	}).pipe(
		Effect.catch((error) =>
			Effect.as(
				Effect.logWarning("Code: how much a session may do was not changed yet", {
					session: id,
					...faultOf(error),
				}),
				settledBy(error),
			),
		),
	)

/** Whether a session stands as its person last said: true also where there was nothing to change. */
export const settleLeeway = (board: Board, checkfu: Told, id: string): Effect.Effect<boolean> =>
	Effect.map(oneAtATime(board)(settle(board, checkfu, id)), (settled) => settled === "stands")

/**
 * Its person says how much a session may do. At rest the host has it at once, and false says it was
 * not changed; while a turn runs, or rests on a yes, it is kept until that turn is over.
 */
export const moveLeeway = (
	board: Board,
	checkfu: Told,
	id: string,
	to: LeewayWhileGoing,
): Effect.Effect<boolean> =>
	Effect.gen(function* () {
		const session = board.code.get(id)
		if (session === undefined) {
			return false
		}
		const stands = leewayOf(session)
		if (session.life._tag !== "Idle") {
			board.code.moveNext(id, to === stands ? null : to)
			return true
		}
		board.code.moveNext(id, to)
		const settled = yield* settle(board, checkfu, id)
		if (settled === "stands") {
			return true
		}
		// what it was to be before still is. Where the host may have taken this one, it is held to how it
		// stood again before its next turn
		board.code.moveNext(
			id,
			session.nextLeeway ?? (settled === "unsure" && stands !== "only_asks" ? stands : null),
		)
		return false
	}).pipe(oneAtATime(board))

/** What kira says when the host did not take how much a session may do. */
export const LEEWAY_NOT_SET = "The agent service did not change what it may do. Try again."
const AFTER_THIS_TURN =
	"What it may do changes once this turn is over, and this would start the next one. Send it then."

/** Nothing of the message was sent: a status every sender reads as turned away. */
const notSent = (message: string) => new CheckfuError({ status: 424, message, unanswered: true })

/**
 * The host, where no message begins a turn of a session before what its person moved it to holds.
 * Every message kira sends goes through here, whoever sends it.
 */
export const withLeeway = <H extends Told & Pick<Checkfu, "message">>(
	board: Board,
	host: H,
): H => ({
	...host,
	message: (...said: Parameters<Checkfu["message"]>) =>
		Effect.gen(function* () {
			const [run, , , , whileRunning] = said
			const session = board.code.onRun(run)
			// one that waits on a yes takes no message, or goes on with the turn it is in; one that is
			// gone is found to be so by the message itself
			if (session !== undefined && session.nextLeeway !== null && session.life._tag !== "Waiting") {
				const settled = yield* oneAtATime(board)(settle(board, host, session.id))
				if (settled === "running" && whileRunning !== "steer") {
					return yield* notSent(AFTER_THIS_TURN)
				}
				if (settled === "refused" || settled === "unsure") {
					return yield* notSent(LEEWAY_NOT_SET)
				}
			}
			return yield* host.message(...said)
		}),
})
