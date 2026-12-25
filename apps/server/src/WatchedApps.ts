import type { AppDue } from "@kira/board/BotWatches"
import type { Graph } from "@kira/board/AutomationGraph"
import { TOOL_CREDENTIAL_AT, TOOL_VAULT_AT, toolServerAt } from "@kira/board/AutomationTools"
import type { Board } from "@kira/board/Board"
import { answerText } from "@kira/board/WatchedPages"
import * as Clock_ from "effect/Clock"
import * as Effect from "effect/Effect"
import { stepsWhole } from "./AutomationBranches.ts"
import { endedHowOf, refusedWhy } from "./AutomationRunner.ts"
import { CheckfuError, forgets } from "./Checkfu.ts"
import type { Checkfu, CheckfuRun } from "./Checkfu.ts"
import { faultOf } from "./HostWhy.ts"
import type { Clock } from "./Scheduler.ts"
import { withTools } from "./ToolCredentials.ts"

// The connected apps bots watch: one tool that only reads, asked by the agent service with the
// connection's credential, as an automation of that one step. No model runs. kira's clock is the only
// schedule: it asks, looks for the answer a little later, and an answer that changed is a hit.

/** How many apps one ring asks. */
const APPS_A_RING = 5
/** How long until an answer is looked for, and how long it may take before the check failed. */
export const ANSWER_EVERY = 5000
export const ANSWER_MOST = 10 * 60_000

const STEP = "ask"

const graphOf = ({ connection, tool, input }: AppDue): Graph => ({
	start: STEP,
	nodes: {
		[STEP]: {
			type: "tool",
			target: { type: "mcp", url: toolServerAt(connection), name: tool },
			vault_id: TOOL_VAULT_AT,
			credential_id: TOOL_CREDENTIAL_AT,
			// it only reads: the service may ask again when an answer is lost
			idempotent: true,
			arguments: input,
			then: { out: null, error: null },
		},
	},
})

type Asks = Pick<
	Checkfu,
	"credentials" | "testTools" | "twin" | "runAutomation" | "automationRun" | "stepOutput"
>

export const watchedApps = (board: Board, checkfu: Asks): Clock => {
	/** Has the app asked: its copy on the service made or put right first, then one run of it. */
	const ask = (due: AppDue) =>
		Effect.gen(function* () {
			const as = board.hosted.onHost(due.bot)
			const filled = yield* withTools(board, checkfu, graphOf(due), {
				bot: due.bot,
				person: board.bots.get(due.bot)?.owner,
			})
			if ("why" in filled) {
				// said without the step's own name, which nobody outside this file knows
				const why = filled.why.startsWith(`${STEP}: `)
					? filled.why.slice(STEP.length + 2)
					: filled.why
				return board.watches.pageUnread(due.watch, why, yield* Clock_.currentTimeMillis)
			}
			const digest = JSON.stringify([filled.graph, as])
			let copy = due.copy
			if (copy === null || due.sent !== digest) {
				copy = yield* checkfu.twin({
					kiraId: due.watch,
					title: `Watch: ${due.tool}`,
					digest,
					checkfuId: due.copy,
					copiesGone: 0,
					graph: filled.graph,
					as,
				})
				board.watches.appCopied(due.watch, copy, digest)
			}
			// named by the time it was due: a check asked for again after a lost answer is the same run
			const run = yield* checkfu.runAutomation(copy, `${due.watch}-${due.due}`, {})
			const now = yield* Clock_.currentTimeMillis
			board.watches.appAsked(due.watch, run, now, now + ANSWER_EVERY)
		})

	const answered = (due: AppDue, run: CheckfuRun) =>
		Effect.gen(function* () {
			const how = endedHowOf(run)
			const now = yield* Clock_.currentTimeMillis
			if (how === undefined) {
				return now - (due.runAt ?? now) > ANSWER_MOST
					? board.watches.pageUnread(due.watch, "it took too long to answer", now)
					: board.watches.appWaits(due.watch, now + ANSWER_EVERY)
			}
			const step = (yield* stepsWhole(checkfu, run)).find(({ node }) => node === STEP)
			if (how !== "done" || step?.output === undefined) {
				const why =
					how === "done" && step?.stored_output !== undefined
						? "its answer is too long to compare"
						: (step?.error?.message ?? run.error?.message ?? "it did not answer")
				return board.watches.pageUnread(due.watch, why, now)
			}
			board.watches.pageRead(due.watch, answerText(step.output), false, now)
		})

	const tendOne = (due: AppDue) =>
		Effect.gen(function* () {
			if (due.refused !== undefined) {
				return board.watches.pageUnread(due.watch, due.refused, yield* Clock_.currentTimeMillis)
			}
			if (due.run === null) {
				const now = yield* Clock_.currentTimeMillis
				if (board.botBudgets.stopped(due.bot, now)) {
					// at its monthly limit nothing could start on an answer: it is asked at its next time
					return board.watches.appPutOff(due.watch, now)
				}
			}
			yield* due.run === null
				? ask(due)
				: Effect.flatMap(checkfu.automationRun(due.run), (run) => answered(due, run))
		}).pipe(
			// the service is away: nothing is held against the watch, but for what it will not have at all
			Effect.catchIf(
				(error): error is CheckfuError => error instanceof CheckfuError,
				(error) =>
					Effect.gen(function* () {
						yield* Effect.logWarning("bots: a watched app could not be asked", {
							watch: due.watch,
							...faultOf(error),
						})
						const now = yield* Clock_.currentTimeMillis
						if (due.run === null) {
							if (due.copy !== null && forgets(error, [due.copy])) {
								// a copy the service no longer knows is sent again, and so made again
								board.watches.appCopied(due.watch, due.copy, "")
								return board.watches.appWaits(due.watch, now + ANSWER_EVERY)
							}
							const as = board.hosted.onHost(due.bot)
							if (as !== null && forgets(error, [as.agent, as.vault])) {
								// the bot is made again there, and the app asked at its next time
								board.hosted.hostLost(due.bot, as.agent, now)
								return board.watches.appPutOff(due.watch, now)
							}
							const why = refusedWhy(error)
							if (why !== undefined) {
								return board.watches.pageUnread(due.watch, why, now)
							}
						}
						return due.run !== null && now - (due.runAt ?? now) <= ANSWER_MOST
							? board.watches.appWaits(due.watch, now + ANSWER_EVERY)
							: board.watches.appPutOff(due.watch, now)
					}),
			),
		)

	return {
		name: "watched apps",
		nextDue: () => Effect.sync(() => board.watches.appsDue(1)[0]?.due ?? null),
		tend: (now) =>
			Effect.forEach(
				board.watches.appsDue(APPS_A_RING).filter(({ due }) => due <= now),
				tendOne,
				{ discard: true, concurrency: APPS_A_RING },
			),
	}
}
