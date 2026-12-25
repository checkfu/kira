import type { Board } from "@kira/board/Board"
import { backupsAfter } from "@kira/board/BotBackups"
import { modelGaveOut } from "@kira/board/CarryOn"
import * as Effect from "effect/Effect"
import type { CarryingOn } from "./CarryOnLook.ts"
import type { Checkfu, CheckfuError, FailedTurn } from "./Checkfu.ts"
import { isGone } from "./CodeRuns.ts"
import { faultOf } from "./HostWhy.ts"
import type { Clock } from "./Scheduler.ts"

/** How many conversations one ring takes back to their own model. */
const BACK_A_RING = 10
/** How long until one that could not go back is tried again: its bot was at work, or the host was away. */
export const BACK_AGAIN = 5 * 60_000

type Host = Pick<Checkfu, "runsOn" | "runOn" | "goOnWith" | "modelsBeside" | "prices">

/**
 * A conversation whose turn failed because its model gave out goes over to its bot's next backup,
 * and does that turn there. Where it goes is kept before the host is asked, and the host takes the
 * turn's message once, so a lost answer and another look end in the same place. "not": it is another
 * kind of failure, or nothing is left to go over to, and its person is told as before.
 */
export const onBackup =
	(board: Board, host: Host, chat: { readonly chat: string; readonly run: string }, now: number) =>
	(failed: FailedTurn, turn: number): Effect.Effect<CarryingOn, CheckfuError> =>
		Effect.gen(function* () {
			if (!modelGaveOut(failed.kind, failed.said)) {
				return "not"
			}
			const { backups, limited } = board.botBackups.forSession(chat.chat, now)
			if (backups.length === 0) {
				return "not"
			}
			const decided = board.botBackups.moveFor(chat.chat, turn)
			const was = decided?.was ?? (yield* host.runsOn(chat.run))
			const left = backupsAfter(backups, was)
			if (left.length === 0) {
				return "not"
			}
			const beside = yield* host.modelsBeside(was)
			// what a model with no price costs could not be held to a limit
			const prices = limited ? yield* host.prices : undefined
			const usable = left.filter(
				(model) =>
					beside.includes(model) && (prices === undefined || typeof prices.get(model) === "number"),
			)
			const from = decided === undefined ? 0 : Math.max(0, usable.indexOf(decided.model))
			for (const model of usable.slice(from)) {
				const move = { was, model }
				board.botBackups.moves(chat.chat, turn, move, now)
				const took = yield* host.runOn(chat.run, model).pipe(
					Effect.as("on" as const),
					Effect.catchIf(
						({ status }) => status === 409,
						// at work already: this turn's message arrived, or its person wrote since
						() => Effect.succeed("working" as const),
					),
					Effect.catchIf(
						({ status }) => status === 400,
						(error) =>
							Effect.as(
								Effect.logWarning("bots: the agent service would not have a backup model", {
									conversation: chat.chat,
									model,
									...faultOf(error),
								}),
								"refused" as const,
							),
					),
				)
				if (took === "refused") {
					board.botBackups.stays(chat.chat, turn)
					continue
				}
				if (took === "on") {
					yield* host.goOnWith(chat.run, turn, move)
				} else if (decided === undefined) {
					board.botBackups.stays(chat.chat, turn)
				}
				return "carried"
			}
			return "not"
		})

/** Takes each conversation back to its own model once its hour on a backup is over, between turns. */
export const backClock = (board: Board, host: Pick<Checkfu, "runOn" | "latest">): Clock => ({
	name: "bots back on their own models",
	nextDue: () => Effect.sync(() => board.botBackups.nextBack()),
	tend: (now) =>
		Effect.forEach(
			board.botBackups.toGoBack(now, BACK_A_RING),
			({ session, run, was }) => {
				const settled = Effect.sync(() => board.botBackups.wentBack(session))
				const later = Effect.sync(() => board.botBackups.backLater(session, now + BACK_AGAIN))
				return run === null
					? settled
					: host.runOn(run, was).pipe(
							Effect.andThen(settled),
							Effect.catch((error) =>
								// the run is gone, or its own model is no longer to be had: it stays where it is
								isGone(error) || error.status === 400
									? settled
									: error.status === 409
										? // at work, or closed for good
											Effect.flatMap(host.latest(run), ({ turn }) =>
												turn === "ended" ? settled : later,
											)
										: later,
							),
							Effect.catch(() => later),
						)
			},
			{ discard: true, concurrency: 4 },
		),
})
