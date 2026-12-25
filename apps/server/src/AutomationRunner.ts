import { DOOR_SETUP } from "./DoorSetup.ts"
import { atItem, MORE } from "@kira/board/AutomationBotLoop"
import { FILTERED_NODE, hiddenOutput, keyedAs } from "@kira/board/AutomationGraph"
import { stepOfNode } from "@kira/board/AutomationGraphRules"
import { stepsWhole, waitingOnOf, waitsOf, wholeRun } from "./AutomationBranches.ts"
import type { Waiting, WholeRun } from "./AutomationBranches.ts"
import { hasTools, withTools } from "./ToolCredentials.ts"
import { withStepBots } from "./StepBots.ts"
import { runInput } from "@kira/board/AutomationFill"
import { resumed } from "@kira/board/AutomationResume"
import { actAddressOf, actProofOf, hasActs, newBoundary, withActs } from "./AutomationAct.ts"
import { ranStep } from "@kira/board/AutomationTrace"
import { isList, isRecord } from "@kira/board/JsonValues"
import { stoppedFor } from "@kira/board/Automations"
import type { DryStep, EndedHow, Resumes, TraceStep } from "@kira/board/Automations"
import type { Graph } from "@kira/board/AutomationGraph"
import type { Board as TheBoard } from "@kira/board/Board"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import { refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import { limitsFor, NOTHING, spendsOf, spentBy } from "./AutomationSpend.ts"
import { receiptsIn } from "./RunReceipts.ts"
import type { Spend } from "./AutomationSpend.ts"
import { forgets, hostSaid, hostWords } from "./Checkfu.ts"
import type { Checkfu, CheckfuError, CheckfuRun } from "./Checkfu.ts"
import { faultOf } from "./HostWhy.ts"
import { isGone } from "./CodeRuns.ts"
import { askedAgainAt, NEVER_MOVED } from "./HostMoved.ts"
import type { HostMoved as Moved } from "./HostMoved.ts"
import { RETRY_AFTER } from "./Scheduler.ts"
import { Board, Host, HostMoved } from "./Services.ts"

/**
 * Automations run on Checkfu. Each pass, in order: queued runs that will never start end; the live
 * version of each that is on goes to Checkfu if it lacks it; each one's oldest queued run starts;
 * and runs going are read and mirrored until they end. A run of one turned off is stopped, and so
 * is one past its budget. A call that fails is tried again on the next pass; a run Checkfu refuses
 * outright fails.
 */

/** How often a run that is going is read again. */
export const FOLLOW_EVERY = 15_000

/** The most copies archived on the host in one pass: the rest wait for the next. */
const ARCHIVES_A_PASS = 10

/**
 * The copies a pass asks the host to archive: at most ARCHIVES_A_PASS, those never tried first and then the
 * oldest tried, so ten the host will not archive cannot keep the rest from being asked.
 */
export const archivedInTurn = <A extends { readonly checkfuId: string }>(
	copies: ReadonlyArray<A>,
	tried: ReadonlyMap<string, number>,
): ReadonlyArray<A> =>
	copies
		.toSorted((a, b) => (tried.get(a.checkfuId) ?? 0) - (tried.get(b.checkfuId) ?? 0))
		.slice(0, ARCHIVES_A_PASS)

/** The longest between two asks to stop a run the host will not stop. */
const STOP_EVERY_MOST = 60 * 60_000

/** What a bot's step left undone when it asked for something and no step answers it. */
const NEEDS = "its bot needs something it couldn't get by itself."

/**
 * How a run Checkfu says is over ended; undefined while it goes. "skipped" is its word for a run
 * that ran out of steps with no end step: how the last of them ended says how the run did. SEEN on a
 * real deployment: a run whose every step was done was called stopped.
 */
export const endedHowOf = ({
	status,
	steps,
}: Pick<CheckfuRun, "status" | "steps">): EndedHow | undefined => {
	switch (status) {
		case "succeeded":
			return "done"
		case "failed":
			return "failed"
		case "cancelled":
			return "stopped"
		case "skipped": {
			switch (steps.at(-1)?.exit) {
				case "error":
				case "needs_action":
					return "failed"
				// a person said no, or nobody answered: nothing went wrong, and it went no further
				case "declined":
				case "timed_out":
					return "stopped"
				default:
					return "done"
			}
		}
		default:
			return undefined
	}
}

/**
 * The step whose bot asked for something, which no step answers: undefined when none did. In an
 * at-once branch the host takes that branch as done and goes on, so it can be any step of the run.
 */
const needyOf = (steps: CheckfuRun["steps"]) =>
	steps.findLast((step) => step.exit === "needs_action")

/**
 * The filter step that stopped a run: undefined when none did. Such a run is done, not failed: the
 * host ended it at the filter's own end.
 */
export const filteredStep = (run: CheckfuRun): string | undefined => {
	const step = run.steps.find((each) => each.node.endsWith(FILTERED_NODE))
	return step === undefined ? undefined : step.node.slice(0, -FILTERED_NODE.length)
}

/**
 * What is said of a step the host stopped for a limit on spending that is not its run's budget,
 * where its own words say only that the agent did not finish.
 */
const LIMIT_WORDS = new Map([
	[
		"budget_reached",
		"It was stopped at a spending limit that isn't this run's: its bot's monthly limit, which the bot's page shows, or one set on the agent service.",
	],
	[
		"budget_unavailable",
		"The agent service stopped it: a request had no price, so its spending limit can't be checked. If it ran as a bot, raise or remove the monthly limit on the bot's page.",
	],
])

/** Whether the host stopped a run at a limit on spending: the step it failed at says so. */
const stoppedAtLimit = (run: CheckfuRun): boolean =>
	run.steps.findLast((step) => step.error !== undefined)?.error?.type === "budget_reached"

/** Which item of its loop a bot failed at, in words: the step two before it is the one that took the item. */
const itemOf = (run: CheckfuRun): string | undefined => {
	const at = run.steps.findLastIndex((each) => each.error !== undefined)
	const took = run.steps[at - 2]
	if (run.steps[at - 1]?.node.endsWith(MORE) !== true || !isRecord(took?.output)) {
		return undefined
	}
	const { index, of } = took.output
	return typeof index === "number" && typeof of === "number" ? atItem(index + 1, of) : undefined
}

/**
 * Why a run the host ended failed: what kira refused the step that failed (`refusals`), else in the
 * host's words, the run's own error or its last failed step's.
 */
export const whyOf = (
	run: CheckfuRun,
	refusals: ReadonlyMap<string, string> = new Map(),
): string | undefined => {
	const step = run.steps.findLast((each) => each.error !== undefined)
	const needy = needyOf(run.steps)
	// an error a step before it went on from is not why the run failed
	if (needy !== undefined && run.error?.message === undefined) {
		return `${stepOfNode(needy.node)}: ${NEEDS}`
	}
	const said =
		LIMIT_WORDS.get(step?.error?.type ?? "") ??
		refusals.get(step?.node ?? "") ??
		run.error?.message ??
		step?.error?.message
	// the step is named when the host's words don't: which one failed is the first thing to know
	const named = step === undefined ? undefined : stepOfNode(step.node)
	const item = itemOf(run)
	if (said !== undefined && named !== undefined && item !== undefined) {
		return `${named}: ${item} ${said}`
	}
	return said === undefined || named === undefined || said.includes(named)
		? said
		: `${named}: ${said}`
}

/** How the reason a retry could not go on from the run it retries begins. */
const CANT_GO_ON = "It can't go on from where it failed: "

/** A graph the host cannot run, in a sentence: what is wrong, step by step. */
const problemsWords = (
	problems: ReadonlyArray<{ readonly step: string | null; readonly why: string }>,
) =>
	`It can't run: ${problems.map((each) => (each.step === null || each.step === "" ? each.why : `${each.step}: ${each.why}`)).join("; ")}`

const NO_ACT_DOOR = `${DOOR_SETUP} Once the door is reachable, turn the automation on again.`

/** What a person is told when the agent service takes no more automations: waiting does not help. */
export const FULL =
	"The agent service holds as many automations as it takes. Archive ones you no longer need, then try again."

/** The name of a setting of the agent service's own, as it writes one in what it says. */
const SETTING = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/u

/**
 * What the agent service said when it would not have something, for a person. One that names a
 * setting of its deployment is for whoever runs it, who finds it whole in the log: nobody who reads
 * it here can act on that name.
 */
const saidNo = (error: CheckfuError): string => {
	const words = hostWords(error)
	return SETTING.test(words)
		? "it isn't set up for one of these steps. Whoever runs the agent service can see which in kira's log."
		: words
}

/**
 * Why the agent service will not have it, when asking again will not change the answer; undefined
 * when it might. A 429 says to wait, but for one: it is full, and only archiving makes room.
 */
export const refusedWhy = (error: CheckfuError): string | undefined =>
	hostSaid(error)._tag === "Full"
		? FULL
		: error.status >= 400 && error.status < 500 && error.status !== 409 && error.status !== 429
			? `The agent service refused it: ${saidNo(error)}`
			: undefined

type Calls = Pick<
	Checkfu,
	| "twin"
	| "archiveAutomation"
	| "runAutomation"
	| "signal"
	| "automationRun"
	| "runSessions"
	| "stepOutput"
	| "agentVersion"
	| "decider"
	| "credentials"
	| "testTools"
	| "cancelRun"
	| "resolveApproval"
	| "sessionSpend"
	| "limitSpend"
	| "actAnswers"
>

/** What a dry run's stand-in for an outward step gives back. */
const readDry = Schema.decodeUnknownOption(
	Schema.Struct({
		dry: Schema.Literal(true),
		would_send: Schema.optional(Schema.Json),
	}),
)

/** What a dry run's outward steps answered they would have done; the board keeps it for a dry run only. */
export const dryResult = (run: CheckfuRun): ReadonlyArray<DryStep> =>
	run.steps.flatMap((step) =>
		// a loop answers with one for each item
		(isList(step.output) ? step.output : [step.output]).flatMap((output) =>
			Option.match(readDry(output), {
				onNone: () => [],
				onSome: (dry) => [{ step: step.node, would: dry.would_send ?? null }],
			}),
		),
	)

/**
 * A run's steps as the host ran them: what went wrong at each, what it gave back (whole but for
 * its credentials; it is cut as it is shown), how long it took, what it spent (`spends`, in the
 * steps' order) and which way it went. The host keeps no step's filled-in input, so none is given.
 */
export const traceOf = (run: CheckfuRun, spends: ReadonlyArray<Spend>): ReadonlyArray<TraceStep> =>
	run.steps.map((step, at) => {
		const { tokens, micros } = spends[at] ?? NOTHING
		return ranStep({
			step: step.node,
			failed: step.error?.message ?? null,
			output: step.output === undefined ? null : hiddenOutput(step.output),
			tookMs:
				step.started_at === undefined || step.finished_at === undefined
					? null
					: Math.max(0, Math.round(step.finished_at - step.started_at)),
			tokens: tokens > 0 ? Math.round(tokens) : null,
			micros: micros > 0 ? Math.round(micros) : null,
			went: step.exit ?? null,
			failedAs: step.error?.type ?? null,
		})
	})

/** A run's steps read from the host now, its branches' and what each spent with them. */
export const stepsOn =
	(checkfu: Checkfu) =>
	(checkfuRun: string): Effect.Effect<ReadonlyArray<TraceStep>, Refused> =>
		checkfu.automationRun(checkfuRun).pipe(
			Effect.flatMap((run) => wholeRun(checkfu, run, { outputs: true })),
			Effect.flatMap((run) => Effect.map(spendsOf(checkfu, run), (spends) => traceOf(run, spends))),
			Effect.mapError(() => refusal("Unavailable", "The agent service couldn't be read just now.")),
		)

/**
 * Automations' runs on the agent service: sent, started and followed while any is going. It reads the
 * board and, where the workspace has one, the host from the services it is made in.
 */
export const makeAutomationRunner = (
	/** the key an act step's proof is made with; none, no act step can be sent */
	actKey?: string,
) =>
	Effect.map(
		Effect.all([Board, Effect.serviceOption(Host), Effect.serviceOption(HostMoved)]),
		([board, host, moved]) =>
			runnerOf(
				board,
				Option.getOrUndefined(host),
				actKey,
				Option.getOrElse(moved, () => NEVER_MOVED),
			),
	)

/** What a runner is: when its next pass is due, and the pass. */
export type AutomationRunner = ReturnType<typeof runnerOf>

const runnerOf = (
	board: TheBoard,
	checkfu: Calls | undefined,
	actKey: string | undefined,
	/** when the agent service last said a session moved: runs going are read at once then */
	moved: Moved,
) => {
	// When the last pass ran. Runs going are read again FOLLOW_EVERY after it: counted from the time
	// of asking, the moment would slide each time the alarm asked, and never come due. Kept in
	// memory: a workspace that slept reads them at once.
	let passedAt = 0
	// When the host was last asked to stop each run it would not stop, in memory as `passedAt` is
	const stopAskedAt = new Map<string, number>()
	// When each copy nothing needs was last asked to be archived, and the host would not: in memory too
	const archiveTried = new Map<string, number>()
	// When each automation or run that could not be sent, started or stopped, and is not refused, is due again: in
	// memory too. Without it the next pass is due at once, and passes follow each other without end
	const heldUntil = new Map<string, number>()
	/** It could not go now: the pass it is due at is a while from now, not the next moment. */
	const hold = (id: string, wait = RETRY_AFTER) =>
		Effect.map(Clock.currentTimeMillis, (now) => void heldUntil.set(id, now + wait))
	/**
	 * When to ask again to stop a run: as long after the last ask as it had been going on by then,
	 * so the gap doubles, from FOLLOW_EVERY to STOP_EVERY_MOST. `at` for one not asked about since
	 * the workspace woke.
	 */
	const stopDue = (left: { readonly checkfuRun: string; readonly since: number }, at: number) => {
		const asked = stopAskedAt.get(left.checkfuRun)
		return asked === undefined
			? at
			: asked + Math.min(Math.max(asked - left.since, FOLLOW_EVERY), STOP_EVERY_MOST)
	}
	/** When the next pass is due: now with anything to send or start, soon with runs going. */
	const nextDue = (at: number): number | null => {
		if (checkfu === undefined) {
			return null
		}
		const work = board.automations.work()
		const wanted = [
			...work.send.map(({ id }) => id),
			...work.drySend.map(({ run }) => run),
			...work.start.map(({ run }) => run.id),
			// everything is paused: what still goes is stopped at once
			...(work.paused ? work.follow.map(({ run }) => run) : []),
		]
		// what is no longer to be sent, started or stopped is forgotten
		for (const id of heldUntil.keys()) {
			if (!wanted.includes(id)) {
				heldUntil.delete(id)
			}
		}
		const dues = [
			...wanted.map((id) => Math.max(at, heldUntil.get(id) ?? at)),
			...work.unstopped.map((left) => stopDue(left, at)),
		]
		if (work.follow.length > 0 || board.automations.copiesOver(at).length > 0) {
			dues.push(askedAgainAt(moved, passedAt, FOLLOW_EVERY))
		}
		return dues.length === 0 ? null : Math.min(...dues)
	}

	/**
	 * What is sent for the run that starts next: the graph as it is, or, for a retry, with what the
	 * run it goes on from had done kept. Undefined when it is not sent: a retry that can't go on has
	 * ended, in words, and one whose run can't be read just now is asked again next pass.
	 */
	const goingOn = (host: Calls, graph: Graph, resumes: Resumes | null) =>
		Effect.gen(function* () {
			if (resumes === null) {
				return graph
			}
			const read = yield* Effect.result(
				Effect.flatMap(host.automationRun(resumes.from), (failed) => stepsWhole(host, failed)),
			)
			if (read._tag === "Failure" && !isGone(read.failure)) {
				yield* Effect.logWarning("automations: the run a retry goes on from could not be read", {
					run: resumes.run,
					...faultOf(read.failure),
				})
				return undefined
			}
			const next =
				read._tag === "Failure"
					? { why: "The agent service no longer has that run." }
					: resumed(graph, read.success)
			if ("graph" in next) {
				return keyedAs(next.graph, resumes.keyedAs)
			}
			board.automations.ended(
				resumes.run,
				"failed",
				0,
				yield* Clock.currentTimeMillis,
				undefined,
				undefined,
				`${CANT_GO_ON}${next.why} Run it again from the start.`,
			)
			return undefined
		})

	const pass: Effect.Effect<void> = Effect.gen(function* () {
		if (checkfu === undefined) {
			return
		}
		passedAt = yield* Clock.currentTimeMillis
		board.automations.tidy(passedAt)
		// first, so there is room for what is sent next
		for (const { id, checkfuId } of archivedInTurn(
			board.automations.copiesOver(passedAt),
			archiveTried,
		)) {
			archiveTried.set(checkfuId, passedAt)
			const archived = yield* Effect.result(checkfu.archiveAutomation(checkfuId))
			if (archived._tag === "Success") {
				archiveTried.delete(checkfuId)
				board.automations.copyArchived(id, checkfuId)
			} else {
				yield* Effect.logWarning("automations: a copy nothing needs could not be archived", {
					automation: id,
					...faultOf(archived.failure),
				})
			}
		}
		for (const each of board.automations.work().send) {
			if ("problems" in each.translated) {
				board.automations.unsendable(
					each.id,
					each.translated.problems,
					yield* Clock.currentTimeMillis,
				)
				continue
			}
			const as = board.hosted.onHost(each.bot)
			// an action step reaches kira's door through the bot's own address, proved by a key and
			// framed by a boundary made now: both are put in as it is sent
			const door = board.hosted.doorOf(each.bot)
			const next = yield* goingOn(checkfu, each.translated.graph, each.resumes)
			if (next === undefined) {
				yield* hold(each.id)
				continue
			}
			let graph = next
			if (hasActs(graph.nodes)) {
				if (actKey === undefined || door === null) {
					board.automations.unsendable(
						each.id,
						[
							{
								step: null,
								why:
									door === null
										? NO_ACT_DOOR
										: "This workspace is not configured to authorize action steps. Ask whoever runs it to enable them.",
							},
						],
						yield* Clock.currentTimeMillis,
					)
					continue
				}
				graph = withActs(graph, {
					address: actAddressOf(door, each.id),
					proof: yield* actProofOf(actKey, each.id),
					boundary: yield* newBoundary,
				})
			}
			// a step done by another of the person's bots runs as that bot's own agent and vault
			const stepped = yield* Effect.result(withStepBots(board, checkfu, graph, each.bot))
			if (stepped._tag === "Failure") {
				yield* Effect.logWarning("automations: a run could not be sent", {
					run: each.id,
					...faultOf(stepped.failure),
				})
				yield* hold(each.id)
				continue
			}
			if ("why" in stepped.success) {
				// a bot still being made on the host: it is sent when it is there, and not turned off
				yield* Effect.logWarning("automations: a run waits", {
					run: each.id,
					why: stepped.success.why,
				})
				yield* hold(each.id, FOLLOW_EVERY)
				continue
			}
			graph = stepped.success.graph
			// a tool step is signed by the credential the host holds for its connection's server, found
			// now; and the host is asked whether it can reach the tool
			if (hasTools(graph)) {
				const toolled = yield* Effect.result(withTools(board, checkfu, graph, each))
				if (toolled._tag === "Failure") {
					yield* Effect.logWarning("automations: a run could not be sent", {
						run: each.id,
						...faultOf(toolled.failure),
					})
					yield* hold(each.id)
					continue
				}
				if ("why" in toolled.success) {
					board.automations.unsendable(
						each.id,
						[{ step: null, why: toolled.success.why }],
						yield* Clock.currentTimeMillis,
					)
					continue
				}
				graph = toolled.success.graph
			}
			const sent = yield* Effect.result(
				checkfu.twin({
					kiraId: each.id,
					title: each.title,
					digest: each.digest,
					checkfuId: each.checkfuId,
					copiesGone: each.copiesGone,
					graph,
					as,
				}),
			)
			if (sent._tag === "Success") {
				board.automations.sent(each.id, sent.success, each.digest)
				// the copy the host had no longer known there, so it was made again
				if (each.checkfuId !== null && sent.success !== each.checkfuId) {
					board.automations.remade(each.id, yield* Clock.currentTimeMillis)
				}
			} else if (as !== null && forgets(sent.failure, [as.agent, as.vault])) {
				// its bot's agent or vault the host no longer knows: the bot is made again, and this
				// is sent once it is. Nothing is refused
				board.hosted.hostLost(each.bot, as.agent, yield* Clock.currentTimeMillis)
			} else {
				yield* Effect.logWarning("automations: a run could not be sent", {
					run: each.id,
					...faultOf(sent.failure),
				})
				const why = refusedWhy(sent.failure)
				if (why === undefined) {
					yield* hold(each.id)
				} else {
					board.automations.unsendable(
						each.id,
						[{ step: null, why }],
						yield* Clock.currentTimeMillis,
					)
				}
			}
		}
		for (const each of board.automations.work().drySend) {
			if ("problems" in each.translated) {
				board.automations.ended(
					each.run,
					"failed",
					0,
					yield* Clock.currentTimeMillis,
					undefined,
					undefined,
					problemsWords(each.translated.problems),
				)
				continue
			}
			const as = board.hosted.onHost(each.bot)
			const next = yield* goingOn(checkfu, each.translated.graph, each.resumes)
			if (next === undefined) {
				yield* hold(each.run)
				continue
			}
			const stepped = yield* Effect.result(withStepBots(board, checkfu, next, each.bot))
			if (stepped._tag === "Failure") {
				yield* Effect.logWarning("automations: a run's dry twin could not be sent", {
					run: each.id,
					...faultOf(stepped.failure),
				})
				yield* hold(each.run)
				continue
			}
			if ("why" in stepped.success) {
				yield* Effect.logWarning("automations: a run's dry twin waits", {
					run: each.id,
					why: stepped.success.why,
				})
				yield* hold(each.run, FOLLOW_EVERY)
				continue
			}
			const sent = yield* Effect.result(
				checkfu.twin({
					kiraId: `${each.id}-dry`,
					title: `${each.title} (dry)`,
					digest: each.digest,
					checkfuId: each.checkfuId,
					copiesGone: each.copiesGone,
					graph: stepped.success.graph,
					as,
				}),
			)
			if (sent._tag === "Success") {
				board.automations.drySent(each.id, sent.success, each.digest)
			} else if (as !== null && forgets(sent.failure, [as.agent, as.vault])) {
				// as above: its bot is made again, and the try waits for it
				board.hosted.hostLost(each.bot, as.agent, yield* Clock.currentTimeMillis)
			} else {
				const why = refusedWhy(sent.failure)
				if (why === undefined) {
					yield* Effect.logWarning("automations: a run's dry twin could not be sent", {
						run: each.id,
						...faultOf(sent.failure),
					})
					yield* hold(each.run)
				} else {
					board.automations.ended(
						each.run,
						"failed",
						0,
						yield* Clock.currentTimeMillis,
						undefined,
						undefined,
						why,
					)
				}
			}
		}
		/**
		 * A run that is over is given what its agent steps changed, before it is said to have ended.
		 * A dry run changes nothing.
		 */
		const claim = (run: string, over: WholeRun) =>
			Effect.map(
				receiptsIn(checkfu, [
					...over.steps.flatMap((step) => (step.session_id === undefined ? [] : [step.session_id])),
					...over.working.map(({ id }) => id),
				]),
				(receipts) => board.automations.claimed(run, receipts),
			)
		/**
		 * Asks the host to stop a run. True once it is stopped there, or the host no longer has it
		 * (there is nothing left to stop). A hiccup is asked again at once, a few times: a run left
		 * going on the host spends for no one. Otherwise false, and said: it is asked again next pass.
		 */
		const cancel = (going: { readonly run: string; readonly checkfuRun: string }) =>
			checkfu.cancelRun(going.checkfuRun).pipe(
				Effect.retry({
					while: (error) => !isGone(error),
					schedule: Schedule.exponential("200 millis"),
					times: 3,
				}),
				// what it did before it was stopped is still its own
				Effect.andThen(
					checkfu.automationRun(going.checkfuRun).pipe(
						Effect.flatMap((over) => wholeRun(checkfu, over)),
						Effect.flatMap((over) => claim(going.run, over)),
						Effect.catch((error) =>
							Effect.logWarning("automations: what a run changed could not be read", {
								run: going.run,
								...faultOf(error),
							}),
						),
					),
				),
				Effect.as(true),
				Effect.catch((error) =>
					isGone(error)
						? Effect.succeed(true)
						: Effect.as(
								Effect.logWarning("automations: a run could not be stopped", {
									run: going.run,
									...faultOf(error),
								}),
								false,
							),
				),
			)
		for (const left of board.automations.work().unstopped) {
			const at = yield* Clock.currentTimeMillis
			if (stopDue(left, at) > at) {
				continue
			}
			stopAskedAt.set(left.checkfuRun, at)
			if (yield* cancel(left)) {
				board.automations.stoppedOnHost(left.checkfuRun)
				stopAskedAt.delete(left.checkfuRun)
			}
		}
		for (const { run, checkfuId, input: delivered } of board.automations.work().start) {
			// SEEN: a run on a new bug read its title as {{trigger.body.title}}, and found nothing
			const input = runInput(run, delivered)
			const queued = yield* Effect.result(checkfu.runAutomation(checkfuId, run.id, input))
			if (queued._tag === "Success") {
				if (!board.automations.started(run.id, queued.success, yield* Clock.currentTimeMillis)) {
					// stopped while it was being started: the board has ended it, so no later pass
					// follows it, and the host's run would go on for no one. It stops there too; one the
					// host would not stop is kept, and asked about again later
					if (!(yield* cancel({ run: run.id, checkfuRun: queued.success }))) {
						const at = yield* Clock.currentTimeMillis
						board.automations.leftOnHost(run.id, queued.success, at)
						stopAskedAt.set(queued.success, at)
					}
				}
			} else if (
				forgets(queued.failure, [checkfuId]) &&
				board.automations.hostLost(run.automation, checkfuId, yield* Clock.currentTimeMillis)
			) {
				// the host no longer knows its copy: it is sent again, as new, and this run waits for
				// it, counted as nothing
				yield* Effect.logWarning(
					"automations: an automation's copy is unknown to the host; it is made again",
					{ automation: run.automation },
				)
			} else if (refusedWhy(queued.failure) !== undefined) {
				yield* Effect.logWarning("automations: a run was refused as it started", {
					run: run.id,
					...faultOf(queued.failure),
				})
				// it never started: counted as a failure, so a run that can never start turns it off
				board.automations.ended(
					run.id,
					"failed",
					0,
					yield* Clock.currentTimeMillis,
					undefined,
					undefined,
					`The agent service would not start it: ${saidNo(queued.failure)}`,
				)
			} else {
				yield* Effect.logWarning("automations: a run could not start", {
					run: run.id,
					...faultOf(queued.failure),
				})
				yield* hold(run.id)
			}
		}
		/** A run ends as failed at a step, once the host has stopped it. True when it is over. */
		const fail = (
			going: { readonly run: string; readonly checkfuRun: string },
			spent: number,
			why: string,
		) =>
			Effect.gen(function* () {
				if (yield* cancel(going)) {
					board.automations.ended(
						going.run,
						"failed",
						spent,
						yield* Clock.currentTimeMillis,
						undefined,
						undefined,
						why,
					)
				}
				return true
			})
		/**
		 * One thing a run waits at, its own or a branch's: another automation is admitted and the run
		 * woken when that is done; a yes is asked for, and its answer handed back. True when the run
		 * can go no further and nothing more of it is tended this pass.
		 */
		const tendWait = (
			going: { readonly run: string; readonly checkfuRun: string },
			wait: Waiting,
			spent: number,
		) =>
			Effect.gen(function* () {
				if (wait.kind === "signal") {
					// another automation run as a step: kira admits it, then wakes this run when it is done
					const sub = board.automations.child(
						going.run,
						wait.node,
						wait.visit,
						yield* Clock.currentTimeMillis,
						wait.branch,
					)
					const child = sub.outcome === "admitted" ? board.automations.run(sub.run) : undefined
					if (
						sub.outcome !== "admitted" ||
						(child?.state === "ended" && child.endedHow !== "done")
					) {
						return yield* fail(
							going,
							spent,
							`${wait.node}: the automation it runs ${sub.outcome === "admitted" ? "didn't finish" : "couldn't start"}.`,
						)
					}
					if (child?.state === "ended") {
						const woke = yield* Effect.result(checkfu.signal(going.checkfuRun, wait))
						if (woke._tag === "Failure") {
							yield* Effect.logWarning("automations: a run could not be woken", {
								run: going.run,
								...faultOf(woke.failure),
							})
						}
					}
				}
				if (wait.kind === "approval") {
					const answer = board.automations.yesFor(going.run, wait, yield* Clock.currentTimeMillis)
					if (answer === "expired") {
						// nobody answered in time: the run fails rather than waiting for ever
						return yield* fail(
							going,
							spent,
							`${wait.node.replace(/__ask$/u, "")}: nobody answered in time.`,
						)
					}
					if (answer !== undefined) {
						const resolved = yield* Effect.result(
							checkfu.resolveApproval(going.checkfuRun, wait, answer),
						)
						if (resolved._tag === "Success") {
							board.automations.yesSent(going.run, wait)
						}
					}
				}
				return false
			})
		const following = board.automations.work()
		for (const going of following.follow) {
			// turned off, every automation paused, or a person stopped it: it stops, and a stop is not
			// counted as an error
			if (going.life._tag !== "Going") {
				if (yield* cancel(going)) {
					board.automations.ended(
						going.run,
						"stopped",
						0,
						yield* Clock.currentTimeMillis,
						stoppedFor(going.life),
					)
				} else {
					yield* hold(going.run, FOLLOW_EVERY)
				}
				continue
			}
			const read = yield* Effect.result(checkfu.automationRun(going.checkfuRun))
			if (read._tag === "Failure") {
				yield* Effect.logWarning("automations: a run could not be read", {
					run: going.run,
					...faultOf(read.failure),
				})
				// the host no longer has it: it will never be read, so it ends here as failed. Left
				// running, its automation would start no other run, ever
				if (isGone(read.failure)) {
					board.automations.ended(
						going.run,
						"failed",
						0,
						yield* Clock.currentTimeMillis,
						undefined,
						undefined,
						"The agent service no longer has this run.",
					)
				}
				continue
			}
			// what a try would have sent is kept once it is over, so then its long answers are read too
			const said = endedHowOf(read.success)
			const whole = yield* wholeRun(checkfu, read.success, { outputs: said !== undefined })
			const ended = said === "done" && needyOf(whole.steps) !== undefined ? "failed" : said
			const spend = yield* spentBy(checkfu, whole, (session, micros) =>
				board.runSpends.most(going.run, session, micros),
			)
			const spent = spend.cents
			// the host stops a session at what its run's budget leaves it, and the run then fails there
			const how =
				ended === "failed" && spent >= going.budget && stoppedAtLimit(whole) ? "over_budget" : ended
			if (how !== undefined) {
				yield* claim(going.run, whole)
				// its steps ran as bots, whose monthly limits count what they spent
				board.botBudgets.look(null, yield* Clock.currentTimeMillis)
				board.automations.ended(
					going.run,
					how,
					spent,
					yield* Clock.currentTimeMillis,
					undefined,
					dryResult(whole),
					how === "done" || how === "over_budget"
						? undefined
						: whyOf(whole, board.automations.refusalsOf(going.run)),
					// a filter in a branch ends that branch, not the run
					how === "done" ? filteredStep(read.success) : undefined,
				)
			} else if (spent > going.budget) {
				if (yield* cancel(going)) {
					board.automations.ended(going.run, "over_budget", spent, yield* Clock.currentTimeMillis)
				}
			} else {
				// the host holds each session at work to what is left, so none spends past it between looks
				for (const { session, limit } of limitsFor(spend, going.budget)) {
					yield* checkfu.limitSpend(session, limit).pipe(
						Effect.catch((error) =>
							Effect.logWarning("automations: a step could not be held to its run's budget", {
								run: going.run,
								...faultOf(error),
							}),
						),
					)
				}
				const waits = waitsOf(read.success)
				let over = false
				for (const wait of waits) {
					over = yield* tendWait(going, wait, spent)
					if (over) {
						break
					}
				}
				if (over) {
					continue
				}
				board.automations.mirrored(
					going.run,
					{ waitingOn: waitingOnOf(waits), spent },
					yield* Clock.currentTimeMillis,
				)
			}
		}
	})

	return { nextDue, pass }
}
