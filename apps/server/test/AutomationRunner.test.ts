import { makeBoard } from "@kira/board/Board"
import { startingPolicies, TRY_KEPT } from "@kira/board/Automations"
import type { Definition } from "@kira/board/Automations"
import { makeDoor } from "@kira/board/Door"
import { ACT_RUN_HEADER } from "@kira/board/AutomationActWire"
import { isRecord } from "@kira/board/JsonValues"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import {
	dryResult,
	filteredStep,
	FOLLOW_EVERY,
	FULL,
	archivedInTurn,
	makeAutomationRunner,
	traceOf,
	whyOf,
} from "../src/AutomationRunner.ts"
import { runInput } from "@kira/board/AutomationFill"
import { SECRET_SHOWN } from "@kira/board/AutomationGraph"
import type { Graph } from "@kira/board/AutomationGraph"
import { actAddressOf } from "../src/AutomationAct.ts"
import * as Schema from "effect/Schema"
import { CheckfuError, failureOf, CheckfuRun as CheckfuRunSchema } from "../src/Checkfu.ts"
import type { Checkfu, CheckfuRun, OfRun, WaitAt } from "../src/Checkfu.ts"
import { Board, Host, HostMoved } from "../src/Services.ts"
import { makeHostMoved } from "../src/HostMoved.ts"
import { RETRY_AFTER } from "../src/Scheduler.ts"
import * as Layer from "effect/Layer"
import { wholeRun } from "../src/AutomationBranches.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// Automations run on Checkfu: the runner sends the live version, starts runs with their own id as
// the idempotency key, and mirrors them until they end, stopping one past its budget.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

const morning: Definition = {
	trigger: { kind: "manual" },
	start: "summarize",
	steps: { summarize: { kind: "agent", prompt: "Summarize yesterday.", next: null } },
	bot: BOT,
	budget: 10,
}

/** A board with one automation on, and a Checkfu that keeps what it was asked and answers as told. */
/** The host's own answer that it doesn't know a thing, as it words one. */
const notFound = (what: string, id: string) =>
	failureOf(
		404,
		JSON.stringify({
			type: "error",
			error: { type: "not_found_error", message: `${what} ${id} not found.` },
		}),
	)

const inBranch = (at: WaitAt) => (at.branch === undefined ? "" : ` in ${at.branch}`)

/** A runner made as the workspace makes it: from the services it reads, the host a partial one. */
const runnerOf = (
	board: ReturnType<typeof makeBoard>,
	host: Layer.PartialEffectful<Checkfu>,
	actKey?: string,
	/** what the agent service has said moved: nothing, unless a test says so */
	heardFrom = makeHostMoved(),
) =>
	Effect.runSync(
		makeAutomationRunner(actKey).pipe(
			Effect.provide([
				Layer.succeed(Board, board),
				Layer.succeed(HostMoved, heardFrom.moved),
				Layer.mock(Host)(host),
			]),
		),
	)

const setUp = (heardFrom = makeHostMoved()) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
	board.automations.create({ id: "a1", title: "Morning" }, person(ADA, 3), "a1")
	const saved = board.automations.saveDraft("a1", 0, morning, person(ADA, 4), "d1")
	board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
	const asked: Array<string> = []
	const runs = new Map<string, CheckfuRun>()
	/** The steps each at-once branch ran, by the host's id of it. */
	const branches = new Map<string, CheckfuRun["steps"]>()
	/** The sessions each run opened, as the host lists them, and the branch each is in. */
	const sessions = new Map<string, ReadonlyArray<OfRun>>()
	let refuseStart = false
	let startsUnheard = false
	const gone = new Set<string>()
	/** Copies of automations, and bots' agents, a replaced host no longer knows. */
	const forgotten = new Set<string>()
	/** Ids a 404 answers for that is not the host's own "not found": a route missing, a proxy. */
	const bare = new Set<string>()
	let twins = 0
	/** the host holds as many automations as it takes */
	let full = false
	let down = false
	/** What happens on the board while the host is being asked to start a run, before it answers. */
	let onStart: ((run: string) => void) | null = null
	/** How many cancels from now the host fails, as a hiccup: unreached, not "no such run". */
	let cancelsFailing = 0
	/** The host's answer for a run it no longer has, or when it cannot be reached. */
	const unless = (checkfuRun: string) =>
		down
			? Effect.fail(new CheckfuError({ status: 503, message: "down" }))
			: gone.has(checkfuRun)
				? Effect.fail(new CheckfuError({ status: 404, message: "no such run" }))
				: Effect.void
	const sent = new Map<string, Graph>()
	/** what each vault holds, and what the host says of the tools it is asked about */
	const credentials = new Map<
		string,
		ReadonlyArray<{
			readonly id: string
			readonly auth: {
				readonly mcp_server_url?: string
				readonly scope?: {
					readonly match: "exact" | "prefix"
					readonly targets: ReadonlyArray<string>
				}
			}
		}>
	>()
	const toolsAsked: Array<Graph> = []
	let toolsChecked: number | undefined
	let toolProblems: ReadonlyArray<{ readonly node: string; readonly problem: string }> = []
	const checkfu = {
		twin: (options: {
			readonly kiraId: string
			readonly checkfuId: string | null
			readonly graph: Graph
			readonly as: { readonly agent: string; readonly vault: string } | null
		}) =>
			options.as !== null && forgotten.has(options.as.agent)
				? Effect.fail(notFound("Agent", options.as.agent))
				: full
					? Effect.fail(
							failureOf(
								429,
								JSON.stringify({
									type: "error",
									error: {
										type: "rate_limit_error",
										code: "automation_capacity_reached",
										message: "This workspace has 100 live automations.",
									},
								}),
							),
						)
					: Effect.sync(() => {
							sent.set(options.kiraId, options.graph)
							asked.push(
								`twin ${options.kiraId} ${options.checkfuId ?? "new"}${options.as === null ? "" : ` as ${options.as.agent} ${options.as.vault}`}`,
							)
							// aut_1, as ever; once the host forgot a copy, each one made is new: aut_2, aut_3
							if (
								forgotten.size === 0 ||
								(options.checkfuId !== null && !forgotten.has(options.checkfuId))
							) {
								return "aut_1"
							}
							twins += 1
							return `aut_${twins + 1}`
						}),
		archiveAutomation: (checkfuId: string) =>
			Effect.sync(() => {
				asked.push(`archive ${checkfuId}`)
			}),
		runAutomation: (checkfuId: string, run: string, input: unknown) =>
			startsUnheard
				? Effect.fail(new CheckfuError({ status: 502, message: "away", unanswered: true }))
				: forgotten.has(checkfuId)
					? Effect.fail(notFound("Automation", checkfuId))
					: bare.has(checkfuId)
						? Effect.fail(new CheckfuError({ status: 404, message: "Not Found" }))
						: refuseStart
							? Effect.fail(new CheckfuError({ status: 400, message: "bad input" }))
							: Effect.sync(() => {
									onStart?.(run)
									asked.push(`run ${checkfuId} ${run} ${JSON.stringify(input)}`)
									runs.set(`cr_${run}`, { id: `cr_${run}`, status: "running", steps: [] })
									return `cr_${run}`
								}),
		signal: (checkfuRun: string, at: WaitAt) =>
			Effect.sync(() => {
				asked.push(`signal ${checkfuRun} ${at.node} ${at.visit}${inBranch(at)}`)
			}),
		agentVersion: (_agent: string) => Effect.succeed(3),
		decider: (model: string | null) =>
			Effect.succeed({ agent: `agent_decides_${model ?? "first"}`, version: 2 }),
		credentials: (vault: string) =>
			Effect.succeed(
				(credentials.get(vault) ?? []).map(({ id, auth }) => ({
					id,
					auth: { type: "static_bearer", ...auth },
				})),
			),
		testTools: (graph: Graph) =>
			Effect.sync(() => {
				toolsAsked.push(graph)
				return { checked: toolsChecked ?? Object.keys(graph.nodes).length, problems: toolProblems }
			}),
		automationRun: (checkfuRun: string, branch?: string) =>
			Effect.andThen(
				unless(checkfuRun),
				Effect.sync((): CheckfuRun => {
					const run = runs.get(checkfuRun) ?? { id: checkfuRun, status: "running", steps: [] }
					return branch === undefined
						? run
						: { ...run, branch_steps: { branch_id: branch, steps: branches.get(branch) ?? [] } }
				}),
			),
		stepOutput: () => Effect.fail(new CheckfuError({ status: 404, message: "none here" })),
		runSessions: (run: { readonly id: string }) => Effect.sync(() => sessions.get(run.id) ?? []),
		cancelRun: (checkfuRun: string) =>
			Effect.andThen(
				unless(checkfuRun),
				Effect.suspend(() => {
					if (cancelsFailing > 0) {
						cancelsFailing -= 1
						asked.push(`cancel ${checkfuRun} failed`)
						return Effect.fail(new CheckfuError({ status: 503, message: "hiccup" }))
					}
					asked.push(`cancel ${checkfuRun}`)
					return Effect.void
				}),
			),
		resolveApproval: (checkfuRun: string, wait: WaitAt, resolution: "approved" | "declined") =>
			Effect.sync(() => {
				asked.push(`${resolution} ${checkfuRun} ${wait.node} ${wait.visit}${inBranch(wait)}`)
			}),
	}
	/** What each session spent, in cents; null where it can't be read. */
	const spent = new Map<string, number | null>()
	/** sessions that made a request the host had no price for */
	const unpricedSessions = new Set<string>()
	const limitSpend = (session: string, limit: number | null) =>
		Effect.sync(() => {
			asked.push(`limit ${session} ${limit ?? "none"}`)
			for (const [run, all] of sessions) {
				sessions.set(
					run,
					all.map((each) => (each.id === session ? { ...each, limit } : each)),
				)
			}
		})
	const sessionSpend = (session: string) =>
		Effect.suspend(() => {
			const cents = spent.get(session) ?? null
			return cents === null
				? Effect.fail(new CheckfuError({ status: 503, message: "down" }))
				: Effect.succeed({
						tokens: 1000,
						micros: cents * 10_000,
						priced: !unpricedSessions.has(session),
					})
		})
	/** What each session's acts were answered. */
	const answers = new Map<string, ReadonlyArray<string>>()
	const actAnswers = (session: string) => Effect.sync(() => answers.get(session) ?? [])
	const host = { ...checkfu, sessionSpend, limitSpend, actAnswers }
	const runner = runnerOf(board, host, undefined, heardFrom)
	return {
		board,
		host,
		runner,
		answers,
		asked,
		sent,
		credentials,
		toolsAsked,
		toolsCount: (n: number) => void (toolsChecked = n),
		toolsSay: (problems: typeof toolProblems) => void (toolProblems = problems),
		runs,
		branches,
		sessions,
		unpriced: (session: string) => void unpricedSessions.add(session),
		spends: (session: string, cents: number | null) => void spent.set(session, cents),
		refuse: () => void (refuseStart = true),
		startsGo: (to: "heard" | "unheard") => void (startsUnheard = to === "unheard"),
		fills: (to: boolean) => void (full = to),
		/** The host forgets a run: it answers 404 for it from now on. */
		forgets: (checkfuRun: string) => void gone.add(checkfuRun),
		/** A replaced host: it answers 404 for this copy of an automation, or this bot's agent. */
		forgetsCopy: (id: string) => void forgotten.add(id),
		/** A 404 for this copy that is not the host's own answer: a wrong address, a route missing. */
		bare404: (id: string) => void bare.add(id),
		/** The host cannot be reached, or can again. */
		goes: (to: "down" | "up") => void (down = to === "down"),
		/** Something lands on the board while the host is being asked to start a run. */
		whileStarting: (then: (run: string) => void) => void (onStart = then),
		/** The host fails the next `times` cancels with a hiccup. */
		failsCancels: (times: number) => void (cancelsFailing = times),
		/** Time passes, as the runner counts it. */
		later: (by: number) => TestClock.adjust(by),
		now: Clock.currentTimeMillis,
	}
}

/** A run stopped while it was being started, whose stop the host failed at every ask. */
const leftGoing = () =>
	Effect.gen(function* () {
		yield* TestClock.setTime(100)
		const made = setUp()
		const { board, runner, whileStarting, failsCancels } = made
		whileStarting((run) => void board.automations.stop(run, person(ADA, 11), "s1"))
		// the ask and each of its three tries again
		failsCancels(4)
		board.automations.runNow("a1", person(ADA, 10), "k1")
		const passing = yield* Effect.forkChild(runner.pass)
		yield* TestClock.adjust("10 seconds")
		yield* Fiber.join(passing)
		return made
	})

/** a1 again, on with a budget of so many cents. */
const budgeted = (board: ReturnType<typeof setUp>["board"], budget: number) => {
	const saved = board.automations.saveDraft("a1", 1, { ...morning, budget }, person(ADA, 6), "b2")
	board.automations.turnOn("a1", 2, saved.digest, {}, person(ADA, 7), "b-on")
}

/** a1 runs a2 as a step; a2 is on. */
const withChild = () => {
	const made = setUp()
	const { board } = made
	board.automations.create({ id: "a2", title: "Child" }, person(ADA, 6), "a2")
	const child = board.automations.saveDraft("a2", 0, morning, person(ADA, 7), "c1")
	board.automations.turnOn("a2", 1, child.digest, {}, person(ADA, 8), "c-on")
	return made
}
const parentOn = (board: ReturnType<typeof setUp>["board"]) => {
	const parent = board.automations.saveDraft(
		"a1",
		1,
		{
			...morning,
			// a step that needs the agent service, or kira would run the flow itself
			start: "say",
			steps: {
				say: { kind: "agent", prompt: "Say hi.", next: "child" },
				child: { kind: "sub", automation: "a2", next: null },
			},
		},
		person(ADA, 9),
		"p2",
	)
	board.automations.turnOn("a1", 2, parent.digest, {}, person(ADA, 9), "p-on")
}

const on = (board: ReturnType<typeof setUp>["board"]) =>
	board.automations.list().find((each) => each.id === "a3")?.on

describe("running automations on Checkfu", () => {
	// The workspace's one alarm asks each clock when it is due and tends those due by now. A run
	// that is going is read again FOLLOW_EVERY after the last pass, not after whenever it is asked:
	// asked at the ring, "15 seconds from now" is never due, and the run would be read never again.
	it.effect(
		"is due to read a going run again a while after its last pass, however often it is asked",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner } = setUp()
				board.automations.runNow("a1", person(ADA, 10), "k1")
				yield* runner.pass
				assert.strictEqual(board.automations.run("a1.1")?.state, "running")
				const after = runner.nextDue(1000)
				assert.isNotNull(after)
				// asked again later, it is still due at the same moment: by then it is due
				assert.strictEqual(runner.nextDue(after ?? 0), after)
				assert.isAtMost(after ?? Infinity, 1000 + FOLLOW_EVERY)
			}),
	)

	// The agent service calls when a session moves: a run going is read at once, not at its timer.
	it.effect("reads a going run again at once when the host said a session moved", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const heardFrom = makeHostMoved()
			const { board, runner } = setUp(heardFrom)
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			const passed = 100
			assert.strictEqual(runner.nextDue(1000), passed + FOLLOW_EVERY)
			heardFrom.said(5000)
			assert.strictEqual(runner.nextDue(5000), 5000)
			// read again, it is back on its timer
			yield* TestClock.setTime(6000)
			yield* runner.pass
			assert.strictEqual(runner.nextDue(6000), 6000 + FOLLOW_EVERY)
		}),
	)

	// An automation's agent steps are sessions of its bot. A bot that lives in kira has its own agent
	// on the host, with the vault its door key is in: the steps run as it, so they can work in kira.
	it.effect(
		"sends an automation whose bot lives in kira to run its steps as that bot's own agent",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, asked } = setUp()
				const MAX = `agent_${"d".repeat(32)}`
				board.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(ADA, 20),
					"https://door",
				)
				board.hosted.made(MAX, { agent: "agent_host_max", vault: "vlt_max", keyDigest: "d1" }, 21)
				board.automations.create({ id: "a3", title: "Daily list" }, person(ADA, 22), "a3")
				const saved = board.automations.saveDraft(
					"a3",
					0,
					{ ...morning, bot: MAX },
					person(ADA, 23),
					"d3",
				)
				board.automations.turnOn("a3", 1, saved.digest, {}, person(ADA, 24), "on3")
				yield* runner.pass
				assert.include(asked, "twin a3 new as agent_host_max vlt_max")
				// a bot that connects from outside has no agent on the host: its steps run as kira's own
				assert.include(asked, "twin a1 new")
			}),
	)

	// What an agent step changed is its run's once the run is over, however it ended.
	it.effect("says what a run's sessions changed is the run's, done or stopped", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, runs, answers } = setUp()
			const bot = board.bots.admit(ADA, BOT, "mcp", 9)
			const filedIn = (session: string, number: number) => {
				const from = board.lastLine() + 1
				board.issues.file({ id: `i${number}`, title: "Filed" }, bot, `f${number}`)
				answers.set(session, [`{"receipt":"${from}-${board.lastLine()}","done":"Filed."}`])
			}
			const runsOf = (id: string) => [
				...new Set(board.activity("issue", id).map((line) => line.run?.id ?? null)),
			]
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			filedIn("s1", 1)
			const steps = [{ node: "summarize", session_id: "s1" }]
			runs.set("cr_a1.1", { id: "cr_a1.1", status: "succeeded", steps })
			yield* runner.pass
			assert.deepStrictEqual(runsOf("i1"), ["a1.1"])

			board.automations.runNow("a1", person(ADA, 20), "k2")
			yield* runner.pass
			filedIn("s2", 2)
			runs.set("cr_a1.2", {
				id: "cr_a1.2",
				status: "running",
				steps: [{ node: "summarize", session_id: "s2" }],
			})
			board.automations.stop("a1.2", person(ADA, 21), "stop")
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.2")?.endedHow, "stopped")
			assert.deepStrictEqual(runsOf("i2"), ["a1.2"])
		}),
	)

	// SEEN on a real deployment: the host says "skipped" of a run that ran out of steps with no end
	// step, though each of them was done, and kira called it stopped
	it.effect("ends a run the host calls skipped by how its last step ended", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, runs } = setUp()
			const ends = [
				[{ node: "summarize", exit: "done" }, "done", null],
				[
					{ node: "summarize", exit: "error", error: { message: "It broke." } },
					"failed",
					"summarize: It broke.",
				],
				[
					{ node: "summarize", exit: "needs_action" },
					"failed",
					"summarize: its bot needs something it couldn't get by itself.",
				],
				[{ node: "ok__ask", exit: "declined" }, "stopped", null],
				[{ node: "ok__ask", exit: "timed_out" }, "stopped", null],
			] as const
			for (const [index, [step, how, why]] of ends.entries()) {
				const number = index + 1
				board.automations.runNow("a1", person(ADA, 10 * number), `k${number}`)
				yield* runner.pass
				runs.set(`cr_a1.${number}`, { id: `cr_a1.${number}`, status: "skipped", steps: [step] })
				yield* runner.pass
				const run = board.automations.run(`a1.${number}`)
				assert.deepStrictEqual([run?.endedHow, run?.why ?? null], [how, why])
			}
		}),
	)

	// the agent service joins a branch that ran out of steps as one that did well, and goes on
	it.effect("ends a run as failed when a branch's bot needed something, whatever came after", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, runs, branches } = setUp()
			branches.set("wfbranch_1", [{ node: "left", exit: "needs_action" }])
			branches.set("wfbranch_2", [{ node: "right", exit: "done" }])
			const fork = {
				node: "fork",
				exit: "out",
				branch_runs: { left: "wfbranch_1", right: "wfbranch_2" },
			}
			const ends = [
				["skipped", [fork]],
				["skipped", [fork, { node: "last", exit: "done" }]],
				["succeeded", [fork, { node: "stop" }]],
			] as const
			for (const [index, [status, steps]] of ends.entries()) {
				const number = index + 1
				board.automations.runNow("a1", person(ADA, 10 * number), `k${number}`)
				yield* runner.pass
				runs.set(`cr_a1.${number}`, { id: `cr_a1.${number}`, status, steps })
				yield* runner.pass
				const run = board.automations.run(`a1.${number}`)
				assert.deepStrictEqual(
					[run?.endedHow, run?.why],
					["failed", "left: its bot needs something it couldn't get by itself."],
				)
			}
		}),
	)

	// An action step is a request to kira's door, at the address the bot's own door has.
	for (const door of [null, "https://door"]) {
		it.effect(
			door === null
				? "explains how to connect a local door for an action step"
				: "sends an action step to its bot's own door",
			() =>
				Effect.gen(function* () {
					yield* TestClock.setTime(100)
					const { board, host, sent } = setUp()
					const runner = runnerOf(board, host, "the-act-key")
					const MAX = `agent_${"d".repeat(32)}`
					board.hosted.make(
						{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
						person(ADA, 20),
						door,
					)
					board.hosted.made(MAX, { agent: "agent_host_max", vault: "vlt_max", keyDigest: "d1" }, 21)
					board.automations.create({ id: "a3", title: "Starts Morning" }, person(ADA, 22), "a3")
					const acting: Definition = {
						...morning,
						bot: MAX,
						// a step that needs the agent service, or kira would run the flow itself
						start: "say",
						steps: {
							say: { kind: "agent", prompt: "Say hi.", next: "go" },
							go: {
								kind: "act",
								command: "AutomationRun",
								input: { automation: "a1" },
								next: null,
							},
						},
					}
					const saved = board.automations.saveDraft("a3", 0, acting, person(ADA, 23), "d3")
					assert.deepStrictEqual(saved.problems, [])
					board.automations.turnOn(
						"a3",
						1,
						saved.digest,
						startingPolicies(acting),
						person(ADA, 24),
						"on3",
					)
					yield* runner.pass
					if (door === null) {
						assert.isFalse(sent.has("a3"))
						assert.include(board.automations.offWhy("a3") ?? "", "KIRA_DOOR_URL")
						return
					}
					assert.strictEqual(sent.get("a3")?.nodes["go"]?.["url"], actAddressOf(door, "a3"))
					assert.isTrue(board.automations.list().some((each) => each.id === "a3" && each.on))
				}),
		)
	}
	// SEEN on a real deployment: "Set TYPESAFE_API_KEY on the deployment to use decide nodes", which
	// only the person who runs the host can do. A decision is asked of a bot's model instead.
	it.effect("has a decision answered by its bot's model, by an agent with no tools", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, sent } = setUp()
			const MAX = `agent_${"d".repeat(32)}`
			board.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "", model: "model-9" },
				person(ADA, 20),
				"https://door",
			)
			board.hosted.made(MAX, { agent: "agent_host_max", vault: "vlt_max", keyDigest: "d1" }, 21)
			board.automations.create({ id: "a3", title: "Sort" }, person(ADA, 22), "a3")
			const sort: Definition = {
				...morning,
				bot: MAX,
				start: "urgent",
				steps: {
					urgent: { kind: "decide", question: "Urgent?", paths: { Yes: "page", No: null } },
					page: { kind: "agent", prompt: "Page them.", next: null },
				},
			}
			const saved = board.automations.saveDraft("a3", 0, sort, person(ADA, 23), "d3")
			assert.deepStrictEqual(saved.problems, [])
			board.automations.turnOn("a3", 1, saved.digest, {}, person(ADA, 24), "on3")
			yield* runner.pass
			const nodes = Object.values(sent.get("a3")?.nodes ?? {})
			assert.notInclude(
				nodes.map((node) => node["type"]),
				"decide",
			)
			const judge = sent.get("a3")?.nodes["urgent__judge"]
			assert.deepStrictEqual(judge?.["agent"], {
				type: "agent",
				id: "agent_decides_model-9",
				version: 2,
			})
			assert.deepStrictEqual(judge?.["vault_ids"], [])
		}),
	)

	it.effect("never tells a person the name of a setting of the agent service's own", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, host } = setUp()
			const runner = runnerOf(board, {
				...host,
				twin: () =>
					Effect.fail(
						new CheckfuError({
							status: 400,
							message: "Set SOME_API_KEY on the deployment to use these nodes.",
						}),
					),
			})
			yield* runner.pass
			const why = board.automations.offWhy("a1") ?? ""
			assert.include(why, "it isn't set up for one of these steps")
			assert.notInclude(why, "SOME_API_KEY")
		}),
	)

	// A step may be done by another of the person's bots: its node names that bot's own agent, at the
	// version the host has, and its vault alone; a bot not on the host yet holds the send back.
	it.effect("sends a step done by another bot as that bot's own agent and vault", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, sent } = setUp()
			const MAX = `agent_${"d".repeat(32)}`
			const EVE = `agent_${"e".repeat(32)}`
			for (const [bot, name] of [
				[MAX, "Max"],
				[EVE, "Eve"],
			] as const) {
				board.hosted.make(
					{ id: bot, name, emoji: "🦊", instructions: "" },
					person(ADA, 20),
					"https://door",
				)
			}
			board.hosted.made(MAX, { agent: "agent_host_max", vault: "vlt_max", keyDigest: "d1" }, 21)
			board.automations.create({ id: "a3", title: "Two bots" }, person(ADA, 22), "a3")
			const two: Definition = {
				...morning,
				bot: MAX,
				start: "first",
				steps: {
					first: { kind: "agent", prompt: "Triage.", next: "second" },
					second: { kind: "agent", prompt: "Code it.", bot: EVE, next: null },
				},
			}
			const saved = board.automations.saveDraft("a3", 0, two, person(ADA, 23), "d3")
			assert.deepStrictEqual(saved.problems, [])
			board.automations.turnOn("a3", 1, saved.digest, {}, person(ADA, 24), "on3")
			// Eve is not on the agent service yet: nothing is sent, it waits, and it stays on
			yield* runner.pass
			assert.notInclude(asked.join("\n"), "twin a3")
			assert.isTrue(board.automations.list().some((each) => each.id === "a3" && each.on))
			// she is: the first step runs as Max (the twin's own agent), the second as Eve alone
			board.hosted.made(EVE, { agent: "agent_host_eve", vault: "vlt_eve", keyDigest: "d2" }, 30)
			yield* runner.pass
			assert.include(asked, "twin a3 new as agent_host_max vlt_max")
			const nodes = sent.get("a3")?.nodes
			assert.isUndefined(nodes?.["first"]?.["agent"])
			assert.deepStrictEqual(nodes?.["second"]?.["agent"], {
				type: "agent",
				id: "agent_host_eve",
				version: 3,
			})
			assert.deepStrictEqual(nodes?.["second"]?.["vault_ids"], ["vlt_eve"])
			// she is edited: her agent will be a newer version, so the twin pinned to the old one is
			// due again, and waits until the host has heard her before it reads the version
			const sentTimes = () => asked.filter((line) => line.startsWith("twin a3")).length
			const before = sentTimes()
			board.hosted.edit(EVE, { instructions: "Be brief." }, person(ADA, 40))
			yield* runner.pass
			assert.strictEqual(sentTimes(), before)
			board.hosted.heard(EVE, 40)
			yield* runner.pass
			assert.strictEqual(sentTimes(), before + 1)
			// and nothing is sent again while nothing has changed
			yield* runner.pass
			assert.strictEqual(sentTimes(), before + 1)
		}),
	)

	// A tool step is signed by a credential the host holds for its connection's server: found when it
	// is sent, by the server's address, with exactly one to choose; the host is then asked whether it
	// can reach the tool. Nothing of the credential is kept.
	describe("a tool step", () => {
		const SERVER = "https://tools.example.com/mcp"
		const tooled = (fixed = false) => {
			const made = setUp()
			const { board } = made
			const MAX = `agent_${"d".repeat(32)}`
			board.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(ADA, 20),
				"https://door",
			)
			board.hosted.made(MAX, { agent: "agent_host_max", vault: "vlt_max", keyDigest: "d1" }, 21)
			board.connections.start({ id: "c1", owner: MAX, server: SERVER }, person(ADA, 22), "k-c")
			board.connections.checked(
				"c1",
				{
					attempt: 1,
					ok: true,
					tools: [{ name: "search", description: "Finds.", readOnly: true }],
				},
				23,
			)
			board.connections.confirm(
				"c1",
				board.connections.get("c1")?.foundDigest ?? "",
				["search"],
				person(ADA, 24),
				"k-confirm",
			)
			if (fixed) {
				// a person let this tool run without asking
				board.connections.setPolicy("c1", "search", "ask", "always", person(ADA, 24), "k-free")
			}
			board.automations.create({ id: "a3", title: "Searches" }, person(ADA, 25), "a3")
			const calling: Definition = {
				...morning,
				bot: MAX,
				start: "call",
				steps: {
					call: {
						kind: "tool",
						connection: "c1",
						tool: "search",
						input: { query: fixed ? "fixed" : "{{trigger.body.q}}" },
						next: null,
					},
				},
			}
			const saved = board.automations.saveDraft("a3", 0, calling, person(ADA, 26), "d3")
			assert.deepStrictEqual(saved.problems, [])
			board.automations.turnOn(
				"a3",
				1,
				saved.digest,
				startingPolicies(calling),
				person(ADA, 27),
				"on3",
			)
			return { ...made, MAX }
		}

		it.effect("is given the one credential for its server's address, and the host is asked", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, sent, credentials, toolsAsked } = tooled()
				credentials.set("vlt_max", [
					{
						id: "cred_other",
						auth: { scope: { match: "prefix", targets: ["https://tools.example.com.other.net"] } },
					},
					{
						id: "cred_right",
						auth: { scope: { match: "prefix", targets: ["https://tools.example.com"] } },
					},
				])
				yield* runner.pass
				const node = sent.get("a3")?.nodes["call"]
				assert.strictEqual(node?.["credential_id"], "cred_right")
				assert.strictEqual(node?.["vault_id"], "vlt_max")
				assert.deepStrictEqual(node?.["target"], { type: "mcp", url: SERVER, name: "search" })
				// the host was asked of the tool alone, with the credential in it
				assert.deepStrictEqual(Object.keys(toolsAsked.at(0)?.nodes ?? {}), ["call"])
				assert.isTrue(on(board))
			}),
		)

		it.effect("is not sent, and says so in words, with no credential for its server or two", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const none = tooled()
				none.credentials.set("vlt_max", [
					{ id: "cred_other", auth: { mcp_server_url: "https://tools.example.com.other.net" } },
				])
				yield* none.runner.pass
				assert.isUndefined(none.sent.get("a3"))
				assert.isFalse(on(none.board))
				const two = tooled()
				two.credentials.set("vlt_max", [
					{ id: "cred_1", auth: { mcp_server_url: SERVER } },
					{
						id: "cred_2",
						auth: { scope: { match: "prefix", targets: ["https://tools.example.com"] } },
					},
				])
				yield* two.runner.pass
				assert.isUndefined(two.sent.get("a3"))
				assert.isFalse(on(two.board))
			}),
		)

		it.effect("is taken off when its connection stops working, at the next pass", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const sentOne = tooled()
				sentOne.credentials.set("vlt_max", [{ id: "cred_1", auth: { mcp_server_url: SERVER } }])
				yield* sentOne.runner.pass
				assert.isDefined(sentOne.sent.get("a3"))
				assert.isTrue(on(sentOne.board))
				// disconnected after it was sent: the next pass takes it off, in words
				sentOne.board.connections.disconnect("c1", person(ADA, 40), "k-gone")
				yield* sentOne.runner.pass
				assert.isFalse(on(sentOne.board))
			}),
		)

		it.effect("is sent again with the ask when its tool is tightened after turn-on", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const made = tooled(true)
				made.credentials.set("vlt_max", [{ id: "cred_1", auth: { mcp_server_url: SERVER } }])
				yield* made.runner.pass
				assert.isUndefined(made.sent.get("a3")?.nodes["call__ask"])
				// the tool's own policy is "ask" now: a call without asking must not go on
				const was = made.board.connections
					.get("c1")
					?.tools.find((each) => each.name === "search")?.policy
				made.board.connections.setPolicy(
					"c1",
					"search",
					was ?? "each",
					"ask",
					person(ADA, 41),
					"k-ask",
				)
				yield* made.runner.pass
				assert.strictEqual(made.sent.get("a3")?.nodes["call__ask"]?.["type"], "approve")
			}),
		)

		it.effect("is not sent when the host checked none of the tools it was sent", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const none = tooled()
				none.credentials.set("vlt_max", [{ id: "cred_1", auth: { mcp_server_url: SERVER } }])
				none.toolsCount(0)
				yield* none.runner.pass
				assert.isUndefined(none.sent.get("a3"))
				assert.isFalse(on(none.board))
			}),
		)

		it.effect("is not sent when the host cannot reach the tool, and says which", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const bad = tooled()
				bad.credentials.set("vlt_max", [{ id: "cred_1", auth: { mcp_server_url: SERVER } }])
				bad.toolsSay([{ node: "call", problem: "the credential was refused" }])
				yield* bad.runner.pass
				assert.isUndefined(bad.sent.get("a3"))
				assert.isFalse(on(bad.board))
			}),
		)
	})

	// A twin sent before its bot had an agent on the host, or before steps ran as their bot, ran as
	// kira's own coding agent. The agent a twin runs as is part of what was sent: once the bot has
	// one, the twin and its dry twin are sent again; an outside bot's are not.
	it.effect("sends a twin again once its bot has its own agent on the host, and a try's too", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs } = setUp()
			const MAX = `agent_${"d".repeat(32)}`
			board.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(ADA, 20),
				"https://door",
			)
			board.automations.create({ id: "a3", title: "Daily list" }, person(ADA, 22), "a3")
			const saved = board.automations.saveDraft(
				"a3",
				0,
				{ ...morning, bot: MAX },
				person(ADA, 23),
				"d3",
			)
			board.automations.turnOn("a3", 1, saved.digest, {}, person(ADA, 24), "on3")
			board.automations.runNow("a3", person(ADA, 25), "k3", { dry: true })
			yield* runner.pass
			assert.includeMembers(asked, ["twin a3 new", "twin a3-dry new"])
			runs.set("cr_a3.1", { id: "cr_a3.1", status: "succeeded", steps: [] })
			yield* runner.pass
			board.hosted.made(MAX, { agent: "agent_host_max", vault: "vlt_max", keyDigest: "d1" }, 30)
			board.automations.runNow("a3", person(ADA, 31), "k4", { dry: true })
			asked.length = 0
			yield* runner.pass
			assert.includeMembers(asked, [
				"twin a3 aut_1 as agent_host_max vlt_max",
				"twin a3-dry aut_1 as agent_host_max vlt_max",
			])
			assert.isFalse(asked.some((line) => line.startsWith("twin a1 ")))
			asked.length = 0
			yield* runner.pass
			assert.isFalse(asked.some((line) => line.startsWith("twin ")))
		}),
	)

	it.effect("sends it, starts its run keyed by the run's id, and mirrors it to its end", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs } = setUp()
			// just turned on: Checkfu lacks it, so it is sent at once, before any run
			assert.strictEqual(runner.nextDue(50), 50)
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			assert.deepStrictEqual(asked, [
				"twin a1 new",
				'run aut_1 a1.1 {"run":"a1.1","automation":"a1","cause":{"kind":"manual"},"for":"ada@example.com","outside":false}',
			])
			assert.strictEqual(board.automations.run("a1.1")?.state, "running")
			// going: read again soon after this pass
			const due = runner.nextDue(50)
			assert.isNotNull(due)
			assert.isAtMost(due ?? Infinity, 200 + 15_000)
			runs.set("cr_a1.1", {
				id: "cr_a1.1",
				status: "waiting",
				wait: { node: "summarize", kind: "approval" },
				steps: [],
			})
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.state, "waiting")
			runs.set("cr_a1.1", {
				id: "cr_a1.1",
				status: "succeeded",
				steps: [{ node: "summarize", input_tokens: 20_000 }],
			})
			yield* runner.pass
			const ended = board.automations.run("a1.1")
			assert.deepStrictEqual([ended?.state, ended?.endedHow, ended?.spent], ["ended", "done", 6])
			assert.strictEqual(runner.nextDue(50), null)
			// sent once: the same digest is never sent again
			assert.strictEqual(asked.filter((line) => line.startsWith("twin")).length, 1)
		}),
	)

	it.effect("stops a run past its budget, and one whose automation was turned off", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			runs.set("cr_a1.1", {
				id: "cr_a1.1",
				status: "running",
				steps: [{ node: "summarize", input_tokens: 40_000 }],
			})
			yield* runner.pass
			assert.deepStrictEqual(asked.at(-1), "cancel cr_a1.1")
			assert.strictEqual(board.automations.run("a1.1")?.endedHow, "over_budget")
			board.automations.runNow("a1", person(ADA, 11), "k2")
			yield* runner.pass
			board.automations.turnOff("a1", person(ADA, 12), "off")
			yield* runner.pass
			assert.deepStrictEqual(asked.at(-1), "cancel cr_a1.2")
			assert.strictEqual(board.automations.run("a1.2")?.endedHow, "stopped")
		}),
	)

	it.effect("stops a run a person asked to stop, for them, counting no error", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			runs.set("cr_a1.1", { id: "cr_a1.1", status: "running", steps: [] })
			board.automations.stop("a1.1", person(ADA, 11), "s1")
			yield* runner.pass
			assert.deepStrictEqual(asked.at(-1), "cancel cr_a1.1")
			const run = board.automations.run("a1.1")
			assert.deepStrictEqual([run?.state, run?.endedHow], ["ended", "stopped"])
			assert.strictEqual(board.automations.get("a1")?.errorsInRow, 0)
		}),
	)

	// The workspace takes other requests while it waits on the host, so a stop can land between
	// asking the host to start a run and writing down that it started.
	it.effect("stops at the host a run a person stopped while it was being started", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, whileStarting } = setUp()
			whileStarting((run) => void board.automations.stop(run, person(ADA, 11), "s1"))
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			// the host started it all the same: it is stopped there, not left running for no one
			assert.isTrue(asked.includes("cancel cr_a1.1"))
			const run = board.automations.run("a1.1")
			assert.deepStrictEqual([run?.state, run?.endedHow], ["ended", "stopped"])
			assert.strictEqual(board.automations.get("a1")?.errorsInRow, 0)
			// and once: the next pass has nothing left of it to stop
			yield* runner.pass
			assert.strictEqual(asked.filter((line) => line === "cancel cr_a1.1").length, 1)
		}),
	)

	it.effect("asks the host again when its cancel of a run stopped while starting fails", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, whileStarting, failsCancels } = setUp()
			whileStarting((run) => void board.automations.stop(run, person(ADA, 11), "s1"))
			failsCancels(1)
			board.automations.runNow("a1", person(ADA, 10), "k1")
			const passing = yield* Effect.forkChild(runner.pass)
			yield* TestClock.adjust("1 second")
			yield* Fiber.join(passing)
			// the first cancel failed with a hiccup; asked again, the host's run is stopped
			assert.deepStrictEqual(
				asked.filter((line) => line.startsWith("cancel cr_a1.1")),
				["cancel cr_a1.1 failed", "cancel cr_a1.1"],
			)
			const run = board.automations.run("a1.1")
			assert.deepStrictEqual([run?.state, run?.endedHow], ["ended", "stopped"])
		}),
	)

	it.effect("keeps a run the host would not stop, says so, and wakes to ask again", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked } = yield* leftGoing()
			assert.strictEqual(asked.filter((line) => line === "cancel cr_a1.1 failed").length, 4)
			const read = board.automations.runRead("a1.1")
			assert.deepStrictEqual(
				[read.run.state, read.run.endedHow, read.stillOnHost],
				["ended", "stopped", true],
			)
			// nothing else is going: the clock still has a next time
			assert.isNotNull(runner.nextDue(100))
		}),
	)

	it.effect("asks again on the next pass, and once it is stopped has nothing left to ask", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, later } = yield* leftGoing()
			const before = board.pulse()
			yield* later(FOLLOW_EVERY)
			yield* runner.pass
			assert.strictEqual(asked.at(-1), "cancel cr_a1.1")
			assert.isFalse(board.automations.runRead("a1.1").stillOnHost)
			// a page that shows it reads again
			assert.isAbove(board.pulse(), before)
			assert.isNull(runner.nextDue(100))
			yield* runner.pass
			assert.strictEqual(asked.filter((line) => line === "cancel cr_a1.1").length, 1)
		}),
	)

	it.effect(
		"asks less and less often about one that is never stopped, and at least once an hour",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { runner, failsCancels, asked, later, now } = yield* leftGoing()
				failsCancels(1000)
				const gaps: Array<number> = []
				for (let ask = 0; ask < 12; ask += 1) {
					const due = runner.nextDue(yield* now)
					assert.isNotNull(due)
					const gap = (due ?? 0) - (yield* now)
					// to the nearest five seconds
					gaps.push(Math.round(gap / 5000) * 5)
					// a pass that comes sooner, for something else, does not ask
					const before = asked.length
					yield* runner.pass
					assert.strictEqual(asked.length, before)
					yield* later(gap)
					const passing = yield* Effect.forkChild(runner.pass)
					yield* TestClock.adjust("10 seconds")
					yield* Fiber.join(passing)
					assert.strictEqual(asked.length, before + 4)
				}
				// each gap is counted from when the last ask ended, 10 seconds after it began (its retries), so
				// from ask to ask they are 15, 15, 30, 60 ... and at most an hour
				assert.deepStrictEqual(gaps, [5, 5, 20, 50, 110, 230, 470, 950, 1910, 3590, 3590, 3590])
			}),
	)

	it.effect("asks no more about one the host no longer has", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, forgets, later } = yield* leftGoing()
			forgets("cr_a1.1")
			yield* later(FOLLOW_EVERY)
			yield* runner.pass
			assert.isFalse(board.automations.runRead("a1.1").stillOnHost)
			assert.isNull(runner.nextDue(100))
		}),
	)

	it.effect("ends a run the host no longer has, so its automation runs again", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, forgets, asked } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			board.automations.runNow("a1", person(ADA, 11), "k2")
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.state, "running")
			// the host has no such run any more: it is never going to be read
			forgets("cr_a1.1")
			yield* runner.pass
			const run = board.automations.run("a1.1")
			assert.deepStrictEqual([run?.state, run?.endedHow], ["ended", "failed"])
			assert.strictEqual(run?.why, "The agent service no longer has this run.")
			// and the run queued behind it starts: the automation is not stuck behind a ghost
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.2")?.state, "running")
			assert.isTrue(asked.some((line) => line.startsWith("run aut_1 a1.2")))
		}),
	)

	it.effect("leaves a run going while the host cannot be reached, and reads it once it can", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, runs, goes } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			goes("down")
			yield* runner.pass
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.state, "running")
			goes("up")
			runs.set("cr_a1.1", { id: "cr_a1.1", status: "succeeded", steps: [] })
			yield* runner.pass
			assert.deepStrictEqual(
				[board.automations.run("a1.1")?.state, board.automations.run("a1.1")?.endedHow],
				["ended", "done"],
			)
		}),
	)

	it.effect("lands a person's stop on a run the host no longer has", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, forgets } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			forgets("cr_a1.1")
			board.automations.stop("a1.1", person(ADA, 11), "s1")
			yield* runner.pass
			const run = board.automations.run("a1.1")
			// nothing is left to stop on the host: it ends stopped, for her, and counts no error
			assert.deepStrictEqual([run?.state, run?.endedHow], ["ended", "stopped"])
			assert.strictEqual(board.automations.get("a1")?.errorsInRow, 0)
		}),
	)

	// A host replaced has none of the copies kira keeps the ids of. Before this, each run on one
	// failed as refused, and the errors turned the automation off
	it.effect(
		"sends again a copy the host forgot, and starts the waiting run on it, counting nothing",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, asked, forgetsCopy } = setUp()
				yield* runner.pass
				forgetsCopy("aut_1")
				board.automations.runNow("a1", person(ADA, 10), "k1")
				yield* runner.pass
				// not failed: it waits for a copy the host knows
				assert.strictEqual(board.automations.run("a1.1")?.state, "queued")
				yield* runner.pass
				assert.include(asked, "twin a1 new")
				assert.isTrue(asked.some((line) => line.startsWith("run aut_2 a1.1 ")))
				assert.strictEqual(board.automations.run("a1.1")?.state, "running")
				assert.isTrue(board.automations.get("a1")?.on)
				assert.isNotNull(board.automations.remadeAt("a1"))
			}),
	)

	// a wrong address or a proxy answers 404 too: the copy is kept, and the run fails as before
	it.effect("keeps its copy on a 404 that isn't the host saying it doesn't know it", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, bare404 } = setUp()
			yield* runner.pass
			bare404("aut_1")
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.endedHow, "failed")
			assert.isNull(board.automations.remadeAt("a1"))
			assert.strictEqual(asked.filter((line) => line.startsWith("twin a1")).length, 1)
		}),
	)

	it.effect("fails the run as refused when the host forgets the copy again soon after", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, forgets, forgetsCopy } = setUp()
			yield* runner.pass
			forgetsCopy("aut_1")
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			yield* runner.pass
			forgetsCopy("aut_2")
			board.automations.runNow("a1", person(ADA, 11), "k2")
			// a1.1 ends first (the host lost it too); then a1.2 starts, and is not held again
			forgets("cr_a1.1")
			yield* runner.pass
			yield* runner.pass
			const run = board.automations.run("a1.2")
			assert.strictEqual(run?.endedHow, "failed")
			assert.match(run?.why ?? "", /^The agent service would not start it/u)
		}),
	)

	it.effect(
		"makes again a bot whose agent the host forgot, then sends its automation as the new one",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, asked, forgetsCopy } = setUp()
				const MAX = `agent_${"d".repeat(32)}`
				board.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(ADA, 20),
					"https://door",
				)
				board.hosted.made(MAX, { agent: "agent_host_max", vault: "vlt_max", keyDigest: "d1" }, 21)
				forgetsCopy("agent_host_max")
				board.automations.create({ id: "a3", title: "Daily list" }, person(ADA, 22), "a3")
				const saved = board.automations.saveDraft(
					"a3",
					0,
					{ ...morning, bot: MAX },
					person(ADA, 23),
					"d3",
				)
				board.automations.turnOn("a3", 1, saved.digest, {}, person(ADA, 24), "on3")
				yield* runner.pass
				// the bot lets go of what the host forgot, to be made again; nothing is refused
				assert.isNull(board.hosted.onHost(MAX))
				assert.strictEqual(board.hosted.get(MAX)?.state, "making")
				assert.isTrue(board.automations.get("a3")?.on)
				board.hosted.made(MAX, { agent: "agent_host_max2", vault: "vlt_max2", keyDigest: "d2" }, 30)
				yield* runner.pass
				assert.include(asked, "twin a3 new as agent_host_max2 vlt_max2")
			}),
	)

	it.effect("fails a run Checkfu refuses outright", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, refuse } = setUp()
			refuse()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			const run = board.automations.run("a1.1")
			assert.deepStrictEqual([run?.state, run?.endedHow], ["ended", "failed"])
			assert.strictEqual(run?.why, "The agent service would not start it: bad input")
			assert.strictEqual(board.automations.get("a1")?.on, true)
		}),
	)

	// The reference shows a failed run with its reason. kira keeps what the host said: the run's own
	// error, else the step that failed; a run that ended well keeps none.
	it.effect(
		"keeps why a run the host failed failed, in the host's words, and none for one that ended well",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, runs } = setUp()
				board.automations.runNow("a1", person(ADA, 10), "k1")
				yield* runner.pass
				runs.set("cr_a1.1", {
					id: "cr_a1.1",
					status: "failed",
					error: { message: "Recovery strike budget exhausted (3 strikes in 15 minutes)." },
					steps: [{ node: "summarize", error: { message: "The model refused." } }],
				})
				yield* runner.pass
				assert.strictEqual(
					board.automations.run("a1.1")?.why,
					"summarize: Recovery strike budget exhausted (3 strikes in 15 minutes).",
				)
				board.automations.runNow("a1", person(ADA, 11), "k2")
				yield* runner.pass
				runs.set("cr_a1.2", {
					id: "cr_a1.2",
					status: "failed",
					steps: [{ node: "summarize", error: { message: "The model refused." } }],
				})
				yield* runner.pass
				assert.strictEqual(board.automations.run("a1.2")?.why, "summarize: The model refused.")
				board.automations.runNow("a1", person(ADA, 12), "k3")
				yield* runner.pass
				runs.set("cr_a1.3", { id: "cr_a1.3", status: "succeeded", steps: [] })
				yield* runner.pass
				assert.isNull(board.automations.run("a1.3")?.why)
			}),
	)

	// a budget is compared with what is known of every session, not with what could be read this time
	for (const [how, answer] of [
		["could not be read", null],
		["is gone from the agent service", 0],
		["reads lower than before", 2],
	] as const) {
		it.effect(`stops a run past its budget when a session of it ${how}`, () =>
			Effect.gen(function* () {
				const { board, runner, asked, runs, spends } = setUp()
				board.automations.runNow("a1", person(ADA, 10), "k1")
				yield* runner.pass
				const steps = [
					{ node: "summarize", session_id: "sesn_1" },
					{ node: "reply", session_id: "sesn_2" },
				]
				runs.set("cr_a1.1", { id: "cr_a1.1", status: "running", steps })
				spends("sesn_1", 6)
				spends("sesn_2", 1)
				yield* runner.pass
				assert.strictEqual(board.automations.run("a1.1")?.spent, 7)
				assert.strictEqual(board.automations.run("a1.1")?.endedHow, null)
				// the other session goes on spending: 6 and 5 is past its 10 cents
				spends("sesn_1", answer)
				spends("sesn_2", 5)
				yield* runner.pass
				assert.strictEqual(board.automations.run("a1.1")?.endedHow, "over_budget")
				assert.strictEqual(board.automations.run("a1.1")?.spent, 11)
				assert.include(asked, "cancel cr_a1.1")
			}),
		)
	}

	it.effect("stops a run whose bot spent past its budget, by what its session cost", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs, spends } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			const step = { node: "summarize", session_id: "sesn_1" }
			runs.set("cr_a1.1", { id: "cr_a1.1", status: "running", steps: [step] })
			spends("sesn_1", 9)
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.spent, 9)
			assert.strictEqual(board.automations.run("a1.1")?.endedHow, null)
			// not read just now: what was read stands
			spends("sesn_1", null)
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.spent, 9)
			assert.strictEqual(board.automations.run("a1.1")?.endedHow, null)
			spends("sesn_1", 11)
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.endedHow, "over_budget")
			assert.include(asked, "cancel cr_a1.1")
		}),
	)

	it.effect(
		"story 35: of two outward steps, the one always allowed runs; the other waits for a yes showing the exact reply",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, asked, runs } = setUp()
				const replying: Definition = {
					trigger: { kind: "webhook" },
					start: "ping",
					steps: {
						ping: {
							kind: "web",
							method: "POST",
							url: "https://status.example.com/seen",
							next: "reply",
						},
						reply: {
							kind: "web",
							method: "POST",
							url: "https://chat.example.com/reply",
							body: "{{trigger.body.body.text}}",
							next: null,
						},
					},
					bot: BOT,
					budget: 100,
				}
				board.automations.create({ id: "a2", title: "Answer" }, person(ADA, 20), "a2")
				const saved = board.automations.saveDraft("a2", 0, replying, person(ADA, 21), "d2")
				board.automations.turnOn(
					"a2",
					1,
					saved.digest,
					startingPolicies(replying),
					person(ADA, 22),
					"on2",
				)
				const sending = board.automations.work().send.find((each) => each.id === "a2")
				assert.ok(sending !== undefined && "graph" in sending.translated)
				const graph = "graph" in sending.translated ? sending.translated.graph : undefined
				// the fixed step goes straight on; the one with a filled-in body asks on a marked run
				assert.deepStrictEqual(graph?.nodes["ping"]?.["then"], { out: "reply__gate", error: null })
				assert.deepStrictEqual(graph?.nodes["reply__ask"], {
					type: "approve",
					message: "POST https://chat.example.com/reply\n\n{{trigger.body.body.text}}",
					then: { approved: "reply", declined: null, timed_out: null },
				})
				board.automations.delivered(
					"a2",
					{ _tag: "Carried", digest: "1" },
					JSON.stringify({ text: "hello" }),
					30,
				)
				yield* runner.pass
				const run = board.automations.runs("a2")[0]?.id ?? ""
				runs.set(`cr_${run}`, {
					id: `cr_${run}`,
					status: "waiting",
					wait: {
						node: "reply__ask",
						kind: "approval",
						visit: 1,
						message: "POST https://chat.example.com/reply\n\nhello",
					},
					steps: [],
				})
				yield* runner.pass
				yield* runner.pass
				const open = board.approvals.open(40)
				assert.strictEqual(open.length, 1)
				assert.ok(open[0]?.shown.endsWith("POST https://chat.example.com/reply\n\nhello"))
				assert.ok(open[0]?.shown.includes("(marked outside)"))
				makeDoor(board).answer(open[0]?.id ?? "", true, person(ADA, 41))
				yield* runner.pass
				yield* runner.pass
				assert.deepStrictEqual(
					asked.filter((line) => line.startsWith("approved")),
					[`approved cr_${run} reply__ask 1`],
				)
			}),
	)

	it.effect(
		"asks again a minute on, not at once, for a run the service was not there to start",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, asked, startsGo } = setUp()
				startsGo("unheard")
				board.automations.runNow("a1", person(ADA, 10), "k1")
				yield* runner.pass
				assert.strictEqual(board.automations.run("a1.1")?.state, "queued")
				assert.strictEqual(runner.nextDue(200), 100 + RETRY_AFTER)
				startsGo("heard")
				yield* TestClock.setTime(100 + RETRY_AFTER)
				yield* runner.pass
				assert.strictEqual(board.automations.run("a1.1")?.state, "running")
				assert.lengthOf(
					asked.filter((line) => line.startsWith("run ")),
					1,
				)
			}),
	)

	it.effect("stops runs going when automations are paused, without counting them as failures", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			board.automations.pause(true, person(ADA, 11), "pause")
			assert.strictEqual(runner.nextDue(50), 50)
			yield* runner.pass
			assert.deepStrictEqual(asked.at(-1), "cancel cr_a1.1")
			assert.strictEqual(board.automations.run("a1.1")?.endedHow, "stopped")
			assert.strictEqual(board.automations.get("a1")?.on, true)
			// history says who it was stopped for, and the switch how many it stopped
			assert.deepInclude(board.automations.pausing(), { _tag: "Paused", stopped: 1 })
			assert.strictEqual(board.records.history("automation_run", "a1.1").at(-1)?.for, ADA)
		}),
	)

	it.effect(
		"asks again a while on, not at once, to stop a run the service would not stop as all are paused",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, asked, failsCancels, later, now } = setUp()
				board.automations.runNow("a1", person(ADA, 10), "k1")
				yield* runner.pass
				board.automations.pause(true, person(ADA, 11), "pause")
				// the ask and each of its three tries again
				failsCancels(4)
				const passing = yield* Effect.forkChild(runner.pass)
				yield* later(10_000)
				yield* Fiber.join(passing)
				assert.strictEqual(board.automations.run("a1.1")?.state, "running")
				const at = yield* now
				const due = runner.nextDue(at) ?? 0
				assert.isAbove(due, at)
				assert.isAtMost(due, at + FOLLOW_EVERY)
				yield* later(due - at)
				yield* runner.pass
				assert.strictEqual(asked.at(-1), "cancel cr_a1.1")
				assert.strictEqual(board.automations.run("a1.1")?.endedHow, "stopped")
			}),
	)

	it.effect("retries a failed run from the step that failed, on Checkfu's run of it", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			runs.set("cr_a1.1", {
				id: "cr_a1.1",
				status: "failed",
				steps: [{ node: "summarize", error: { message: "the model was down" } }],
			})
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.endedHow, "failed")
			const retry = board.automations.retry("a1.1", person(ADA, 20), "r1")
			yield* runner.pass
			assert.deepStrictEqual(
				asked.slice(-2).map((each) => each.split(" ").slice(0, 3).join(" ")),
				["twin a1 aut_1", `run aut_1 ${retry}`],
			)
			assert.strictEqual(board.automations.run(retry)?.state, "running")
		}),
	)

	// KIR-337: a retry after item 6 of a loop of kira's actions repeats none of 1 to 5. The door does
	// a change key once, so each retry of a run asks under the keys that run asked under
	it.effect(
		"retries a loop of actions under the first run's keys, and a changed one under its own",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, host, runs, sent } = setUp()
				const runner = runnerOf(board, host, "the-act-key")
				const MAX = `agent_${"d".repeat(32)}`
				board.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(ADA, 5),
					"https://door",
				)
				board.hosted.made(MAX, { agent: "agent_host_max", vault: "vlt_max", keyDigest: "d1" }, 5)
				const posting: Definition = {
					...morning,
					bot: MAX,
					start: "each",
					steps: {
						each: {
							kind: "loop",
							items: "{{trigger.body.names}}",
							max: 5,
							each: "post",
							next: null,
						},
						post: {
							kind: "act",
							command: "IssueFile",
							input: { title: "Hi {{trigger.item}}" },
							next: null,
						},
					},
				}
				const turnOn = (was: number) => {
					const saved = board.automations.saveDraft(
						"a1",
						was,
						posting,
						person(ADA, 6),
						`post:d${was}`,
					)
					assert.deepStrictEqual(saved.problems, [])
					board.automations.turnOn("a1", was + 1, saved.digest, {}, person(ADA, 7), `post:on${was}`)
				}
				const keys = () => {
					const inner = sent.get("a1")?.nodes["each"]?.["do"]
					const headers = isRecord(inner) ? inner["headers"] : undefined
					return isRecord(headers) ? [headers["Idempotency-Key"], headers[ACT_RUN_HEADER]] : []
				}
				const fails = (run: string) =>
					runs.set(`cr_${run}`, {
						id: `cr_${run}`,
						status: "failed",
						steps: [{ node: "each", exit: "error", error: { message: "item 2" } }],
					})
				turnOn(1)
				board.automations.runNow("a1", person(ADA, 10), "k1")
				yield* runner.pass
				const own = ["kira-{{trigger.body.run}}-post-{{trigger.index}}", "{{trigger.body.run}}"]
				assert.deepStrictEqual(keys(), own)
				fails("a1.1")
				yield* runner.pass
				const first = board.automations.retry("a1.1", person(ADA, 20), "r1")
				yield* runner.pass
				const kept = ["kira-a1.1-post-{{trigger.index}}", "{{trigger.body.run}}"]
				assert.deepStrictEqual(keys(), kept)
				// a retry of that retry is still the first run's work
				fails(first)
				yield* runner.pass
				const second = board.automations.retry(first, person(ADA, 30), "r2")
				yield* runner.pass
				assert.deepStrictEqual(keys(), kept)
				// changed since: the step may be another action now, so what it asks is new
				fails(second)
				yield* runner.pass
				turnOn(2)
				const third = board.automations.retry(second, person(ADA, 40), "r3")
				yield* runner.pass
				assert.deepStrictEqual(keys(), [`kira-${third}-post-{{trigger.index}}`, own[1]])
			}),
	)

	it.effect("sends a retry what the steps before had answered, and its copy as it was after", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, runs, sent, forgets } = setUp()
			const two = {
				...morning,
				steps: {
					summarize: { kind: "agent", prompt: "Summarize.", next: "tell" },
					tell: { kind: "agent", prompt: "Tell {{nodes.summarize.output.text}}", next: null },
				},
			} satisfies Definition
			const saved = board.automations.saveDraft("a1", 1, two, person(ADA, 6), "d2")
			board.automations.turnOn("a1", 2, saved.digest, {}, person(ADA, 7), "on2")
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			const whole = sent.get("a1")
			const failed = {
				status: "failed",
				steps: [
					{ node: "summarize", exit: "done", output: { text: "Two closed." } },
					{ node: "tell", exit: "error", error: { message: "the model was down" } },
				],
			}
			runs.set("cr_a1.1", { id: "cr_a1.1", ...failed })
			yield* runner.pass
			const retry = board.automations.retry("a1.1", person(ADA, 20), "r1")
			yield* runner.pass
			assert.deepStrictEqual(sent.get("a1")?.nodes["summarize"], {
				type: "code",
				script: 'return {"text":"Two closed."};',
				then: { out: "tell", error: null },
			})
			assert.deepStrictEqual(sent.get("a1")?.nodes["tell"], whole?.nodes["tell"])
			assert.strictEqual(board.automations.run(retry)?.state, "running")
			yield* runner.pass
			assert.deepStrictEqual(sent.get("a1"), whole)
			// the run it would go on from is gone there: it says so, and runs nothing from its start
			runs.set(`cr_${retry}`, { id: `cr_${retry}`, ...failed })
			yield* runner.pass
			const second = board.automations.retry(retry, person(ADA, 30), "r2")
			forgets(`cr_${retry}`)
			yield* runner.pass
			assert.deepStrictEqual(
				[board.automations.run(second)?.endedHow, board.automations.run(second)?.why],
				[
					"failed",
					"It can't go on from where it failed: The agent service no longer has that run. Run it again from the start.",
				],
			)
			assert.isFalse(runs.has(`cr_${second}`))
		}),
	)

	it.effect(
		"sends a dry run's version to the dry twin, starts it there, and keeps what it would have sent",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, asked, runs } = setUp()
				yield* runner.pass
				board.automations.runNow("a1", person(ADA, 10), "k1", { dry: true })
				yield* runner.pass
				assert.deepStrictEqual(asked.slice(-2), [
					"twin a1-dry new",
					'run aut_1 a1.1 {"run":"a1.1","automation":"a1","cause":{"kind":"manual"},"for":"ada@example.com","outside":false}',
				])
				assert.strictEqual(board.automations.run("a1.1")?.dry, true)
				runs.set("cr_a1.1", {
					id: "cr_a1.1",
					status: "succeeded",
					steps: [
						{ node: "summarize", output: "Two issues closed." },
						{
							node: "post",
							output: { dry: true, would_send: { method: "POST", url: "https://x" } },
						},
					],
				})
				yield* runner.pass
				assert.deepStrictEqual(board.automations.run("a1.1")?.result, [
					{ step: "post", would: { method: "POST", url: "https://x" } },
				])
			}),
	)

	it.effect(
		"runs another automation as a step through admit, and wakes the run when it is done",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, asked, runs } = withChild()
				yield* runner.pass
				parentOn(board)
				board.automations.runNow("a1", person(ADA, 10), "k1")
				yield* runner.pass
				runs.set("cr_a1.1", {
					id: "cr_a1.1",
					status: "waiting",
					wait: { node: "child", kind: "signal", visit: 1 },
					steps: [],
				})
				yield* runner.pass
				const child = board.automations.run("a2.1")
				assert.deepStrictEqual([child?.cause, child?.depth], [{ kind: "run", run: "a1.1" }, 1])
				yield* runner.pass
				runs.set("cr_a2.1", { id: "cr_a2.1", status: "succeeded", steps: [] })
				yield* runner.pass
				yield* runner.pass
				assert.ok(asked.includes("signal cr_a1.1 child 1"))
				assert.strictEqual(asked.filter((each) => each.startsWith("run aut_1 a2.")).length, 1)
			}),
	)

	it("asks the oldest tried copy first, so ten the host will not archive cannot keep the rest from being asked", () => {
		const copies = Array.from({ length: 12 }, (_, at) => ({ id: `a${at}`, checkfuId: `aut_${at}` }))
		// the first ten were tried and refused, in order; the last two were never tried
		const tried = new Map(copies.slice(0, 10).map((each, at) => [each.checkfuId, 100 + at]))
		assert.deepStrictEqual(
			archivedInTurn(copies, tried).map((each) => each.id),
			["a10", "a11", "a0", "a1", "a2", "a3", "a4", "a5", "a6", "a7"],
		)
		// asked again, those tried the pass before come last
		const next = new Map([
			...tried,
			["aut_10", 200],
			["aut_11", 200],
			["aut_0", 200],
			["aut_1", 200],
		])
		assert.deepStrictEqual(
			archivedInTurn(copies, next)
				.map((each) => each.id)
				.slice(0, 4),
			["a2", "a3", "a4", "a5"],
		)
		// none beyond the pass's share
		assert.lengthOf(archivedInTurn(copies, new Map()), 10)
	})

	// The host holds a hundred automations at once: what nothing needs is archived there.
	it.effect("archives both its copies on the host once it is archived, and asks no more", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs } = setUp()
			yield* runner.pass
			board.automations.runNow("a1", person(ADA, 10), "k1", { dry: true })
			yield* runner.pass
			board.automations.drySent("a1", "aut_dry", "d")
			board.automations.edit("a1", "archived", false, true, person(ADA, 20), "x1")
			runs.set("cr_a1.1", { id: "cr_a1.1", status: "cancelled", steps: [] })
			yield* runner.pass
			yield* runner.pass
			yield* runner.pass
			assert.deepStrictEqual(asked.filter((line) => line.startsWith("archive")).toSorted(), [
				"archive aut_1",
				"archive aut_dry",
			])
			assert.deepStrictEqual(board.automations.copiesOver(100), [])
		}),
	)

	it.effect("makes a new copy for one restored and turned on, never the one it let go", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked } = setUp()
			yield* runner.pass
			board.automations.edit("a1", "archived", false, true, person(ADA, 20), "x1")
			yield* runner.pass
			assert.include(asked, "archive aut_1")
			board.automations.edit("a1", "archived", true, false, person(ADA, 30), "x2")
			const digest = board.automations.version("a1", 1)?.digest ?? ""
			board.automations.turnOn("a1", 1, digest, {}, person(ADA, 40), "on-again")
			// sent as one the host has never had, and said to be another copy
			assert.deepStrictEqual(
				board.automations.work().send.map((each) => [each.checkfuId, each.copiesGone]),
				[[null, 1]],
			)
			const before = asked.length
			board.automations.runNow("a1", person(ADA, 50), "k1")
			yield* runner.pass
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.state, "running")
			assert.notInclude(asked.slice(before), "archive aut_1")
		}),
	)

	it.effect("leaves a copy alone while a run of it goes on, and archives it once that ends", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs, failsCancels } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			// the host will not stop it yet, so it goes on there after its automation is archived
			failsCancels(1000)
			board.automations.edit("a1", "archived", false, true, person(ADA, 20), "x1")
			const passes = yield* Effect.forkChild(runner.pass)
			yield* TestClock.adjust("1 minute")
			yield* Fiber.join(passes)
			assert.notStrictEqual(board.automations.run("a1.1")?.state, "ended")
			assert.notInclude(asked, "archive aut_1")
			failsCancels(0)
			runs.set("cr_a1.1", { id: "cr_a1.1", status: "cancelled", steps: [] })
			yield* TestClock.adjust("1 hour")
			yield* runner.pass
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.state, "ended")
			assert.include(asked, "archive aut_1")
		}),
	)

	it.effect(
		"archives a try's copy once the try is done, and keeps a failed one's for its retry",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(100)
				const { board, runner, asked, runs } = setUp()
				board.automations.runNow("a1", person(ADA, 10), "k1", { dry: true })
				yield* runner.pass
				runs.set("cr_a1.1", {
					id: "cr_a1.1",
					status: "failed",
					steps: [{ node: "summarize", error: { message: "It broke." } }],
				})
				yield* runner.pass
				yield* runner.pass
				assert.notInclude(asked, "archive aut_1")
				yield* TestClock.adjust(TRY_KEPT + 1)
				yield* runner.pass
				assert.strictEqual(asked.filter((line) => line === "archive aut_1").length, 1)
				// the next try is sent as new, and said to be another copy
				board.automations.runNow("a1", person(ADA, 30), "k2", { dry: true })
				assert.deepStrictEqual(
					board.automations.work().drySend.map((each) => [each.checkfuId, each.copiesGone]),
					[[null, 1]],
				)
			}),
	)

	it.effect("turns one off in words, once, when the host holds as many as it takes", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, fills } = setUp()
			fills(true)
			yield* runner.pass
			assert.strictEqual(board.automations.get("a1")?.on, false)
			assert.strictEqual(
				board.automations.offWhy("a1"),
				`It turned itself off. The agent service cannot run it: ${FULL}`,
			)
			assert.isNull(runner.nextDue(200))
			// room made, a person turns it on again, and it is sent
			fills(false)
			const digest = board.automations.version("a1", 1)?.digest ?? ""
			board.automations.turnOn("a1", 1, digest, {}, person(ADA, 30), "on-again")
			yield* runner.pass
			assert.deepStrictEqual(board.automations.work().send, [])
		}),
	)

	// The host runs each at-once branch apart, and says what a branch waits at and did apart too.
	it.effect("asks for each branch's yes by itself, and hands its answer to that branch", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs } = setUp()
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			const wait = (node: string, branch_id: string) => ({
				node,
				kind: "approval",
				visit: 1,
				message: `Send ${node}`,
				branch_id,
			})
			runs.set("cr_a1.1", {
				id: "cr_a1.1",
				status: "waiting",
				branch_waits: [wait("left", "wfbranch_1"), wait("right", "wfbranch_2")],
				steps: [],
			})
			yield* runner.pass
			yield* runner.pass
			const open = board.approvals.open(40)
			assert.deepStrictEqual(
				open.map((each) => each.shown.split("\n").at(-1)),
				["Send left", "Send right"],
			)
			const run = board.automations.run("a1.1")
			assert.strictEqual(run?.state, "waiting")
			makeDoor(board).answer(open[1]?.id ?? "", true, person(ADA, 41))
			yield* runner.pass
			assert.deepStrictEqual(
				asked.filter((line) => line.startsWith("approved")),
				["approved cr_a1.1 right 1 in wfbranch_2"],
			)
			// the other's question still stands, until its run ends
			assert.lengthOf(board.approvals.open(42), 1)
			board.automations.stop("a1.1", person(ADA, 43), "s1")
			yield* runner.pass
			assert.lengthOf(board.approvals.open(44), 0)
		}),
	)

	it.effect("wakes the branch that waits for another automation", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs } = withChild()
			yield* runner.pass
			parentOn(board)
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			runs.set("cr_a1.1", {
				id: "cr_a1.1",
				status: "waiting",
				branch_waits: [{ node: "child", kind: "signal", visit: 1, branch_id: "wfbranch_1" }],
				steps: [],
			})
			yield* runner.pass
			yield* runner.pass
			runs.set("cr_a2.1", { id: "cr_a2.1", status: "succeeded", steps: [] })
			yield* runner.pass
			yield* runner.pass
			assert.include(asked, "signal cr_a1.1 child 1 in wfbranch_1")
			assert.strictEqual(asked.filter((each) => each.startsWith("run aut_1 a2.")).length, 1)
		}),
	)

	it.effect("counts what a run's branches spent, and stops it past its budget", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs, branches, sessions, spends } = setUp()
			budgeted(board, 200)
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* TestClock.adjust(1)
			yield* runner.pass
			// one branch's step is over and listed; the other is still at work, known by its session
			runs.set("cr_a1.1", { id: "cr_a1.1", status: "running", steps: [] })
			branches.set("wfbranch_1", [{ node: "left", session_id: "sesn_1" }])
			sessions.set("cr_a1.1", [
				{ id: "sesn_1", branch: "wfbranch_1", limit: null },
				{ id: "sesn_2", branch: "wfbranch_2", limit: null },
			])
			spends("sesn_1", 90)
			spends("sesn_2", 100)
			yield* TestClock.adjust(1)
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.spent, 190)
			assert.strictEqual(board.automations.run("a1.1")?.state, "running")
			assert.strictEqual(board.automations.run("a1.1")?.state, "running")
			spends("sesn_2", 111)
			yield* TestClock.adjust(1)
			yield* runner.pass
			assert.strictEqual(board.automations.run("a1.1")?.endedHow, "over_budget")
			assert.include(asked, "cancel cr_a1.1")
		}),
	)

	it.effect("has the host hold each session at work to what its run's budget leaves", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs, sessions, spends, unpriced } = setUp()
			budgeted(board, 200)
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* TestClock.adjust(1)
			yield* runner.pass
			const told = () => asked.filter((line) => line.startsWith("limit "))
			// 2 dollars: 50 cents are gone at a step before, and nothing is priced of the one at work
			const before = { node: "summarize", session_id: "sesn_1" }
			runs.set("cr_a1.1", { id: "cr_a1.1", status: "running", steps: [before] })
			sessions.set("cr_a1.1", [
				{ id: "sesn_1", branch: null, limit: null },
				{ id: "sesn_2", branch: null, limit: null },
			])
			spends("sesn_1", 50)
			yield* TestClock.adjust(1)
			yield* runner.pass
			assert.deepStrictEqual(told(), [])
			spends("sesn_2", 10)
			yield* TestClock.adjust(1)
			yield* runner.pass
			assert.deepStrictEqual(told(), [])
			// from half the budget on it is held; what it spends itself leaves its limit as it is
			spends("sesn_2", 60)
			yield* TestClock.adjust(1)
			yield* runner.pass
			spends("sesn_2", 70)
			yield* TestClock.adjust(1)
			yield* runner.pass
			assert.deepStrictEqual(told(), ["limit sesn_2 1500000"])
			// the host would refuse it all once a request has no price: it is let go, and kira counts
			unpriced("sesn_2")
			yield* TestClock.adjust(1)
			yield* runner.pass
			assert.deepStrictEqual(told(), ["limit sesn_2 1500000", "limit sesn_2 none"])
		}),
	)

	it.effect("says a run the host stopped at its budget went over it, and no other limit's", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, runs, spends } = setUp()
			const error = { type: "budget_reached", message: "The agent did not finish the turn." }
			const ends = (id: string, cents: number) => {
				spends("sesn_1", cents)
				runs.set(`cr_${id}`, {
					id: `cr_${id}`,
					status: "failed",
					error: { message: error.message },
					steps: [{ node: "summarize", session_id: "sesn_1", error }],
				})
			}
			budgeted(board, 200)
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			ends("a1.1", 200)
			yield* runner.pass
			const over = board.automations.run("a1.1")
			assert.deepStrictEqual([over?.endedHow, over?.spent, over?.why], ["over_budget", 200, null])
			board.automations.runNow("a1", person(ADA, 11), "k2")
			yield* runner.pass
			ends("a1.2", 20)
			yield* runner.pass
			const other = board.automations.run("a1.2")
			assert.deepStrictEqual(
				[other?.endedHow, other?.why],
				[
					"failed",
					"summarize: It was stopped at a spending limit that isn't this run's: its bot's monthly limit, which the bot's page shows, or one set on the agent service.",
				],
			)
		}),
	)

	it.effect("puts each branch's steps after the step that started it, branches within too", () =>
		Effect.gen(function* () {
			const { host, branches } = setUp()
			branches.set("wfbranch_1", [
				{ node: "left", output: "one" },
				{ node: "inner", branch_runs: { deep: "wfbranch_3" } },
			])
			branches.set("wfbranch_2", [{ node: "right", error: { message: "It broke." } }])
			branches.set("wfbranch_3", [{ node: "deep" }])
			const whole = yield* wholeRun(host, {
				id: "cr_1",
				status: "failed",
				steps: [
					{ node: "fork", branch_runs: { left: "wfbranch_1", right: "wfbranch_2" } },
					{ node: "join" },
				],
			})
			assert.deepStrictEqual(
				whole.steps.map((step) => step.node),
				["fork", "left", "inner", "deep", "right", "join"],
			)
		}),
	)

	// the host keeps an answer of more than 2 KB apart from its run, and says how it begins
	it.effect("reads the answers kept apart from a run, a branch's too, only when asked", () =>
		Effect.gen(function* () {
			const { host, branches } = setUp()
			const apart = (size_bytes: number) => ({ size_bytes, preview: "[{" })
			branches.set("wfbranch_1", [{ node: "left", stored_output: apart(3000) }])
			const run: CheckfuRun = {
				id: "cr_1",
				status: "succeeded",
				steps: [
					{ node: "fork", branch_runs: { left: "wfbranch_1" }, output: "ok" },
					{ node: "each", stored_output: apart(4000) },
					{ node: "huge", stored_output: apart(9_000_000) },
				],
			}
			const asks: Array<string> = []
			const reads = {
				...host,
				stepOutput: (id: string, place: number, branch?: string) =>
					Effect.sync(() => {
						asks.push(`${id} ${place} ${branch ?? "-"}`)
						return [{ status: 200 }]
					}),
			}
			const plain = yield* wholeRun(reads, run)
			assert.deepStrictEqual([asks, plain.steps[1]?.output], [[], undefined])
			const whole = yield* wholeRun(reads, run, { outputs: true })
			assert.deepStrictEqual(
				whole.steps.map((step) => [step.node, step.output]),
				[
					["fork", "ok"],
					["left", [{ status: 200 }]],
					["each", [{ status: 200 }]],
					["huge", "[{…"],
				],
			)
			assert.deepStrictEqual(asks.toSorted(), ["cr_1 1 wfbranch_1", "cr_1 2 -"])
		}),
	)

	it("says what a try's loop would have sent, for each item", () => {
		const would = (url: string) => ({ dry: true, would_send: { url } })
		assert.deepStrictEqual(
			dryResult({
				id: "cr_1",
				status: "succeeded",
				steps: [{ node: "each", output: [would("a"), would("b")] }],
			}),
			[
				{ step: "each", would: { url: "a" } },
				{ step: "each", would: { url: "b" } },
			],
		)
	})

	it.effect("fails the run when the automation it runs as a step fails", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(100)
			const { board, runner, asked, runs } = withChild()
			yield* runner.pass
			parentOn(board)
			board.automations.runNow("a1", person(ADA, 10), "k1")
			yield* runner.pass
			runs.set("cr_a1.1", {
				id: "cr_a1.1",
				status: "waiting",
				wait: { node: "child", kind: "signal", visit: 1 },
				steps: [],
			})
			yield* runner.pass
			yield* runner.pass
			runs.set("cr_a2.1", { id: "cr_a2.1", status: "failed", steps: [] })
			yield* runner.pass
			yield* runner.pass
			assert.ok(asked.includes("cancel cr_a1.1"))
			assert.strictEqual(board.automations.run("a1.1")?.endedHow, "failed")
		}),
	)
})

describe("a host run's steps as a trace gives them", () => {
	it("says which item a loop's bot failed at, and none for a step in no loop", () => {
		const failed = { type: "x", message: "No." }
		const why = (steps: CheckfuRun["steps"]) => whyOf({ id: "cr_1", status: "failed", steps })
		const item = (index: number) => ({ node: "each__item", output: { index, of: 7, going: true } })
		assert.strictEqual(
			why([
				item(2),
				{ node: "each__more" },
				{ node: "ask" },
				{ node: "each__back" },
				item(3),
				{ node: "each__more" },
				{ node: "ask", error: failed },
			]),
			"ask: At item 4 of 7. No.",
		)
		assert.strictEqual(
			why([item(6), { node: "each" }, { node: "file", error: failed }]),
			"file: No.",
		)
	})

	it("carries what the host says of each step, and no input, which the host does not keep", () => {
		// as the host answers a run: each step with its way out and its times, in milliseconds
		const run = Schema.decodeUnknownSync(CheckfuRunSchema)({
			id: "cr_1",
			status: "failed",
			steps: [
				{
					node: "read",
					type: "agent",
					exit: "out",
					started_at: 1000,
					finished_at: 2250,
					input_tokens: 300,
					guard: { answer: "run", probabilities: {}, input_tokens: 20 },
					output: { text: "A bug.", api_key: "sk-live-123" },
				},
				{
					node: "file",
					type: "http",
					exit: null,
					error: { type: "http_error", message: "The host answered 500." },
				},
			],
		})
		assert.deepStrictEqual(traceOf(run, [{ tokens: 320, micros: 960 }]), [
			{
				step: "read",
				failed: null,
				// a credential's value is hidden by its name before it leaves the server
				output: { text: "A bug.", api_key: SECRET_SHOWN },
				kind: null,
				written: null,
				filled: null,
				reached: true,
				tookMs: 1250,
				tokens: 320,
				micros: 960,
				went: "out",
				failedAs: null,
				within: null,
				item: null,
			},
			{
				step: "file",
				failed: "The host answered 500.",
				output: null,
				kind: null,
				written: null,
				filled: null,
				reached: true,
				tookMs: null,
				tokens: null,
				micros: null,
				went: null,
				failedAs: "http_error",
				within: null,
				item: null,
			},
		])
	})

	it("reads a run from a host that times nothing, as before", () => {
		const run = Schema.decodeSync(CheckfuRunSchema)({
			id: "cr_1",
			status: "running",
			steps: [{ node: "read", output: "ok" }],
		})
		assert.deepStrictEqual(
			traceOf(run, []).map(({ step, output, tookMs, went }) => [step, output, tookMs, went]),
			[["read", "ok", null, null]],
		)
	})
})

// SEEN: a run on a new bug read its title as {{trigger.body.title}}, and found nothing: what was
// delivered sat one level down, under body
describe("what a run is started with", () => {
	const run = {
		id: "a1.3",
		automation: "a1",
		cause: { kind: "webhook" },
		forPerson: "ada@example.com",
		outside: true,
	}

	it("gives what was delivered field by field, and whole as its body", () => {
		// read as the host reads it: any JSON
		const input: unknown = runInput(run, '{"title":"Crash","key":"KIR-7"}')
		assert.deepStrictEqual(input, {
			title: "Crash",
			key: "KIR-7",
			run: "a1.3",
			automation: "a1",
			cause: { kind: "webhook" },
			for: "ada@example.com",
			outside: true,
			body: { title: "Crash", key: "KIR-7" },
		})
	})

	it("never lets a delivery say it is another run, or came from inside", () => {
		const input = runInput(run, '{"run":"other","outside":false,"for":"eve@example.com"}')
		assert.strictEqual(input.run, "a1.3")
		assert.strictEqual(input.outside, true)
		assert.strictEqual(input.for, "ada@example.com")
	})

	it("keeps text or a list that isn't an object only as its body, and nothing with none", () => {
		assert.deepStrictEqual(runInput(run, "plain words").body, "plain words")
		assert.deepStrictEqual(runInput(run, "[1,2]").body, [1, 2])
		assert.notProperty(runInput(run, null), "body")
	})
})

// KIR-334: a run the host ended at a filter's own end is done, and says which filter stopped it
describe("a run a filter stopped", () => {
	it("is told from the end node the host ran, by its filter's name", () => {
		const stopped: CheckfuRun = {
			id: "cr_1",
			status: "succeeded",
			steps: [{ node: "only_big" }, { node: "only_big__filtered" }],
		}
		assert.strictEqual(filteredStep(stopped), "only_big")
		const ran: CheckfuRun = {
			id: "cr_2",
			status: "succeeded",
			steps: [{ node: "only_big" }, { node: "say" }],
		}
		assert.isUndefined(filteredStep(ran))
	})
})
