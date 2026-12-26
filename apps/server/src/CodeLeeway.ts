import type { Board } from "@kira/board/Board"
import { heldTo, leewayOf, runIn } from "@kira/board/CodeSessions"
import type { CodeSession, LeewayWhileGoing } from "@kira/board/CodeSessions"
import { person } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Semaphore from "effect/Semaphore"
import { CheckfuError } from "./Checkfu.ts"
import type { Checkfu } from "./Checkfu.ts"
import { AFTER_A_YES } from "./CheckfuTools.ts"
import { hostedToolsOf } from "./HostedTools.ts"
import { faultOf } from "./HostWhy.ts"

// How much a session may do by itself, and the model it runs on, changed while it goes. The host takes
// either only between turns, so a change made in one is kept (`nextLeeway`, `nextModel`) and made as it
// ends, before anything that waits is sent: no turn begins with more than its person said, or on
// another model.

type Told = Pick<Checkfu, "allow" | "tellContext" | "runOn" | "credentials">

/** Whether its person moved it to something the host does not have yet. */
export const isMoving = ({
	nextLeeway,
	nextModel,
}: Pick<CodeSession, "nextLeeway" | "nextModel">) => nextLeeway !== null || nextModel !== null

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

const settlingBy = (session: string) => (error: CheckfuError) =>
	Effect.as(
		Effect.logWarning("Code: what a session's person moved it to was not changed yet", {
			session,
			...faultOf(error),
		}),
		settledBy(error),
	)

const settleModel = (board: Board, checkfu: Told, id: string): Effect.Effect<Settled> =>
	Effect.gen(function* () {
		const session = board.code.get(id)
		const run = session === undefined ? null : runIn(session.life)
		if (session === undefined || session.nextModel === null || run === null) {
			return "stands" as const
		}
		const settled = yield* checkfu
			.runOn(run, session.nextModel)
			.pipe(Effect.as("stands" as const), Effect.catch(settlingBy(id)))
		if (settled === "stands" || settled === "refused") {
			const at = yield* Clock.currentTimeMillis
			board.code.modelMoved(id, session.nextModel, settled === "stands", person(session.owner, at))
		}
		return settled
	})

const settle = (board: Board, checkfu: Told, id: string): Effect.Effect<Settled> =>
	Effect.gen(function* () {
		const session = board.code.get(id)
		const next = session?.nextLeeway ?? null
		const run = session === undefined ? null : runIn(session.life)
		if (session === undefined || next === null || run === null) {
			return "stands" as const
		}
		const may = heldTo(next)
		yield* checkfu.allow(run, may, yield* hostedToolsOf(board, checkfu, session, may.mode))
		const at = yield* Clock.currentTimeMillis
		board.code.moved(id, next, at)
		// the tools hold whether or not the agent was told of them
		yield* Effect.ignore(checkfu.tellContext(run, TOLD[next], `kira-leeway-${id}-${at}`))
		return "stands" as const
	}).pipe(Effect.catch(settlingBy(id)))

/** Both, how much it may do first. A model the host refuses holds nothing up: the one it had goes on. */
const settleAll = (board: Board, checkfu: Told, id: string): Effect.Effect<Settled> =>
	Effect.gen(function* () {
		const settled = yield* settle(board, checkfu, id)
		if (settled !== "stands") {
			return settled
		}
		const model = yield* settleModel(board, checkfu, id)
		return model === "refused" ? "stands" : model
	})

/** Whether a session stands as its person last said: true also where there was nothing to change. */
export const settleMoves = (board: Board, checkfu: Told, id: string): Effect.Effect<boolean> =>
	Effect.map(oneAtATime(board)(settleAll(board, checkfu, id)), (settled) => settled === "stands")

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

/**
 * Its person moves a session to another model. At rest the host has it at once, and false says it would
 * not take it. While a turn runs, or where the host did not say, it is kept, and holds from the next turn.
 */
export const moveModel = (
	board: Board,
	checkfu: Told,
	id: string,
	to: string,
): Effect.Effect<boolean> =>
	Effect.gen(function* () {
		const session = board.code.get(id)
		if (session === undefined) {
			return false
		}
		board.code.modelNext(id, to === session.model ? null : to)
		if (session.life._tag !== "Idle") {
			return true
		}
		const settled = yield* settleModel(board, checkfu, id)
		return settled !== "refused" && settled !== "gone"
	}).pipe(oneAtATime(board))

/** What kira says when the host did not take how much a session may do. */
export const LEEWAY_NOT_SET = "The agent service did not change what it may do. Try again."
const AFTER_THIS_TURN =
	"What you changed holds once this turn is over, and this would start the next one. Send it then."
const NOT_MOVED = "The agent service did not make the change you asked for. Try again."

/** Nothing of the message was sent: a status every sender reads as turned away. */
const NOT_SENT = 424
const notSent = (message: string) =>
	new CheckfuError({ status: NOT_SENT, message, unanswered: true })

/** kira itself began no turn, for what the session's person moved it to does not hold yet. */
export const isHeldBack = (error: CheckfuError) =>
	error.status === NOT_SENT && error.unanswered === true

/**
 * The host, where nothing begins a turn of a session before what its person moved it to holds: every
 * message kira sends goes through here, whoever sends it, and so does the word that carries a session
 * on after a turn that ended at the service's cap.
 */
export const withLeeway = <H extends Told & Pick<Checkfu, "message" | "carryOn">>(
	board: Board,
	host: H,
): H => {
	const held = (run: string, whileRunning?: Parameters<Checkfu["message"]>[4]) =>
		Effect.gen(function* () {
			const session = board.code.onRun(run)
			// one that waits on a yes takes no message, or goes on with the turn it is in; one that is
			// gone is found to be so by the message itself
			if (session !== undefined && isMoving(session) && session.life._tag !== "Waiting") {
				const settled = yield* oneAtATime(board)(settleAll(board, host, session.id))
				if (settled === "running" && whileRunning !== "steer") {
					return yield* notSent(AFTER_THIS_TURN)
				}
				if (settled === "refused" || settled === "unsure") {
					return yield* notSent(NOT_MOVED)
				}
			}
		})
	return {
		...host,
		message: (...said: Parameters<Checkfu["message"]>) =>
			Effect.andThen(held(said[0], said[4]), host.message(...said)),
		carryOn: (...said: Parameters<Checkfu["carryOn"]>) =>
			Effect.andThen(held(said[0]), host.carryOn(...said)),
	}
}
