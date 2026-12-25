import type { CodeSession } from "@kira/board/CodeSessions"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Layer from "effect/Layer"
import type { Board as TheBoard } from "@kira/board/Board"
import { CheckfuError } from "../src/Checkfu.ts"
import { makeCodeStandings } from "../src/CodeStandings.ts"
import { Board, Host } from "../src/Services.ts"
import type { TurnCost } from "@kira/board/Costs"
import type { Checkfu, HostTurn, StoredEvent } from "../src/Checkfu.ts"
import type { HostRunDiff } from "../src/HostWork.ts"

/** For a host in a test that reads no changes and forks nothing: a session of it changed nothing. */
export const nothingChanged = {
	credentials: () => Effect.succeed([]),
	fork: () => Effect.die("no session is forked here"),
	startedFor: () => Effect.succeed(null),
	hasRoute: () => Effect.succeed(true),
	runs: () => Effect.succeed([]),
	runDiff: () => Effect.succeed({ files: [], file_count: 0, patch: "", patch_truncated: false }),
	workspaceFile: () => Effect.succeedNone,
}

const gone = (run: string) => new CheckfuError({ status: 404, message: `no run ${run}` })

/**
 * The agents' host, scripted: it makes a run for each start it is asked for, and says of a run
 * what the test last told it to. It keeps what it was asked, so a story can read both sides.
 * A run it was never asked for, or that was ended, is gone (404), as on the host.
 */
export const scriptedHost = () => {
	const runs = new Map<string, { turn: HostTurn; readonly asked: StartAsked }>()
	const heard: Array<{ readonly run: string; readonly text: string }> = []
	const allowed: Array<
		Pick<CodeSession, "mode" | "asks"> & { readonly run: string; readonly before: number }
	> = []
	const ended: Array<string> = []
	const looked: Array<string> = []
	const interrupted: Array<string> = []
	const wants = new Map<string, string>()
	/** what the host's events say of a turn that ended at `retries_exhausted`, by run */
	const caps = new Map<string, { readonly capped: boolean; readonly carried: number }>()
	/** the carry-on messages the host took, one per run and turn: it takes a key once */
	const carriedOn: Array<{ readonly run: string; readonly turn: number }> = []
	/** the calls of the plan tool a run's agent made that nothing has answered yet, by run */
	const plans = new Map<string, number>()
	/** each time the plan calls of a run were answered, with how many */
	const answeredPlans: Array<{ readonly run: string; readonly calls: number }> = []
	/** what each run's turns cost, as the host would say it now */
	const costs = new Map<string, ReadonlyArray<TurnCost>>()
	/** each reading of a run's costs: from which turn on */
	const costsRead: Array<{ readonly run: string; readonly from: number | null }> = []
	/** what each turn of a run changed, the oldest first, and the files of its workspace now */
	const turns = new Map<string, ReadonlyArray<HostRunDiff>>()
	const files = new Map<string, Readonly<Record<string, string>>>()
	/** the calls of kira's own tools that nothing has answered, and each answer given */
	const calls = new Map<string, ReadonlyArray<typeof StoredEvent.Type>>()
	const answers: Array<{ readonly run: string; readonly call: string; readonly text: string }> = []
	/** each time it was told the most a run may spend */
	const limits: Array<{ readonly run: string; readonly limit: number | null }> = []
	let deaf = false
	let down = false
	let old = false
	return {
		// what the server's pieces ask of the host
		models: Effect.succeed(["first"]),
		environments: Effect.succeed([]),
		vaults: Effect.succeed([]),
		credentials: () => Effect.succeed([]),
		fork: () => Effect.die("no session is forked here"),
		startedFor: () => Effect.succeed(null),
		start: (options: StartAsked) =>
			Effect.sync(() => {
				// one run per attempt, however often it is asked
				const run = `run_${options.attempt}`
				if (!runs.has(run)) {
					runs.set(run, {
						turn: { turn: "working", said: null, asks: false },
						asked: options,
					})
				}
				return run
			}),
		message: (run: string, text: string) =>
			runs.has(run)
				? Effect.sync(() => {
						heard.push({ run, text })
						return "asked" as const
					})
				: Effect.fail(gone(run)),
		/** What a run's agent may do from its next turn. It is not taken while a turn runs, as on the host. */
		allow: (run: string, { mode, asks }: Pick<CodeSession, "mode" | "asks">) =>
			Effect.suspend(() => {
				const found = runs.get(run)
				if (found === undefined) {
					return Effect.fail(gone(run))
				}
				if (down || found.turn.turn === "working") {
					return Effect.fail(new CheckfuError({ status: down ? 503 : 409, message: "busy" }))
				}
				allowed.push({ run, mode, asks, before: heard.length })
				return Effect.void
			}),
		runOn: () => Effect.void,
		compact: () => Effect.succeed(true),
		/** each time that was set, and how many messages it had heard by then */
		allowed,
		tellContext: () => Effect.void,
		/** The most a run may spend from now on, or none. */
		limitSpend: (run: string, limit: number | null) =>
			Effect.suspend(() => {
				if (down) {
					return Effect.fail(new CheckfuError({ status: 503, message: "down" }))
				}
				return runs.has(run)
					? Effect.sync(() => void limits.push({ run, limit }))
					: Effect.fail(gone(run))
			}),
		limits,
		latest: (run: string) =>
			Effect.suspend(() => {
				if (down) {
					return Effect.fail(new CheckfuError({ status: 503, message: "down" }))
				}
				looked.push(run)
				const found = runs.get(run)
				return found === undefined ? Effect.fail(gone(run)) : Effect.succeed(found.turn)
			}),
		end: (run: string) =>
			runs.delete(run) ? Effect.sync(() => void ended.push(run)) : Effect.fail(gone(run)),
		/** The tool a run's agent last called, when the story said one. */
		wanted: (run: string) =>
			Effect.suspend(() =>
				runs.has(run) ? Effect.succeed(wants.get(run) ?? null) : Effect.fail(gone(run)),
			),
		/** Stops a run's turn, as a person's Stop does: it rests, and no longer asks for a yes. */
		interrupt: (run: string) =>
			Effect.suspend(() => {
				const found = runs.get(run)
				if (found === undefined) {
					return Effect.fail(gone(run))
				}
				if (deaf) {
					return Effect.fail(new CheckfuError({ status: 503, message: "no stop" }))
				}
				interrupted.push(run)
				found.turn = { ...found.turn, turn: "ready", asks: false }
				return Effect.void
			}),
		turnCosts: (run: string, from: number | null) =>
			Effect.suspend(() => {
				costsRead.push({ run, from })
				return runs.has(run)
					? Effect.succeed(
							(costs.get(run) ?? []).filter((each) => from === null || each.turn >= from),
						)
					: Effect.fail(gone(run))
			}),
		// what a story tells it, and reads of it
		/** What a run's turns cost from now on. */
		costs: (run: string, turns: ReadonlyArray<TurnCost>) => void costs.set(run, turns),
		costsRead,
		/** What this release can do: everything, unless it is an old one. */
		hasRoute: () => Effect.sync(() => !old),
		/** A run's turns, each by its place: all over. */
		runs: (run: string) =>
			Effect.sync(() =>
				(turns.get(run) ?? []).map((_, at) => ({ id: `turn_${at}`, status: "completed" })),
			),
		runDiff: (run: string, turn: string) =>
			Effect.suspend(() => {
				const diff = turns.get(run)?.[Number(turn.slice("turn_".length))]
				return diff === undefined ? Effect.fail(gone(run)) : Effect.succeed(diff)
			}),
		workspaceFile: (run: string, path: string) =>
			Effect.sync(() =>
				Option.map(Option.fromUndefinedOr(files.get(run)?.[path]), (content) => ({
					encoding: "utf8" as const,
					content,
				})),
			),
		unanswered: (run: string, tool: string) =>
			Effect.sync(() => (calls.get(run) ?? []).filter(({ name }) => name === tool)),
		answerQuestion: (run: string, call: string, text: string) =>
			Effect.sync(() => {
				calls.set(
					run,
					(calls.get(run) ?? []).filter(({ id }) => id !== call),
				)
				answers.push({ run, call, text })
			}),
		// what a story tells it, and reads of it
		/** Its release has no call for what a run changed. */
		isOld: () => {
			old = true
		},
		/** What a run's turns changed, the oldest first, and its files as the last left them. */
		changed: (
			run: string,
			diffs: ReadonlyArray<HostRunDiff>,
			now: Readonly<Record<string, string>>,
		) => {
			turns.set(run, diffs)
			files.set(run, now)
		},
		/** A run's agent calls one of kira's own tools, and waits on its answer. */
		toolCalled: (run: string, id: string, name: string, input: unknown) =>
			void calls.set(run, [
				{ id, seq: 1, type: "agent.custom_tool_use", name, input },
				...(calls.get(run) ?? []),
			]),
		answers,
		/** How a run stands from now on, as its agent moved. */
		moves: (run: string, turn: HostTurn) => {
			const found = runs.get(run)
			if (found === undefined) {
				throw new Error(`no run ${run}`)
			}
			found.turn = turn
		},
		/** What each run was started with. */
		asked: () => [...runs].map(([run, { asked }]) => ({ run, ...asked })),
		/** The host cannot be reached from now on, or can again. */
		goes: (to: "down" | "up") => {
			down = to === "down"
		},
		/** What a turn that ended `retries_exhausted` was: at the host's cap or not, and how many carried on. */
		capRead: (run: string) =>
			runs.has(run)
				? Effect.succeed(caps.get(run) ?? { capped: false, carried: 0 })
				: Effect.fail(gone(run)),
		/** Carries a run on after a capped turn: once for each turn, as the host takes a key once. */
		carryOn: (run: string, turn: number) =>
			runs.has(run)
				? Effect.sync(() => {
						if (!carriedOn.some((each) => each.run === run && each.turn === turn)) {
							carriedOn.push({ run, turn })
						}
					})
				: Effect.fail(gone(run)),
		/** Answers the plan calls waiting on a run with an empty success: how many it answered. */
		answerPlans: (run: string) =>
			runs.has(run)
				? Effect.sync(() => {
						const calls = plans.get(run) ?? 0
						plans.delete(run)
						if (calls > 0) {
							answeredPlans.push({ run, calls })
						}
						return { answered: calls, plan: calls > 0 ? { done: 1, all: 3 } : null }
					})
				: Effect.fail(gone(run)),
		/** The plan calls a run's agent has made that wait on an answer, from now on. */
		planned: (run: string, calls: number) => void plans.set(run, calls),
		answeredPlans,
		/** What `capRead` says of a run from now on. */
		capped: (run: string, read: { readonly capped: boolean; readonly carried: number }) =>
			void caps.set(run, read),
		/** The tool a run's agent called last, as `wanted` says it from now on. */
		called: (run: string, tool: string) => void wants.set(run, tool),
		/** The host takes no stop from now on, or does again. */
		stops: (to: "refused" | "taken") => {
			deaf = to === "refused"
		},
		/** Forgets a run, as the host does one it no longer has. */
		forgets: (run: string) => void runs.delete(run),
		heard,
		carriedOn,
		ended,
		/** Each run whose turn was stopped, in the order asked. */
		interrupted,
		/** Each run it was asked how it stands, in the order asked. */
		looked,
	}
}

interface StartAsked {
	readonly kiraId: string
	readonly attempt: string
	readonly model: string
	readonly title: string
	readonly text: string
	readonly repo?: string | undefined
	readonly environment?: string | undefined
	readonly vaults?: ReadonlyArray<string> | undefined
	readonly branch?: string | undefined
	readonly project?: string | undefined
	readonly bare?: true | undefined
	readonly spendLimit?: number | undefined
	readonly effort?: string | undefined
}

/** All a start tells an agent, in the order it is told: what kira says, what is asked, what is given. */
export const toldOf = (
	start:
		| {
				readonly about?: string | undefined
				readonly text: string
		  }
		| undefined,
): string => [start?.about ?? "", start?.text ?? ""].join("\n\n")

/** The standings clock over a board and a scripted host, as the workspace makes it from its services. */
export const standingsClocks = (
	board: TheBoard,
	host: Partial<Checkfu> | undefined,
	told: Effect.Effect<void> = Effect.void,
) =>
	Effect.runSync(
		makeCodeStandings(told).pipe(
			Effect.provide([
				Layer.succeed(Board, board),
				host === undefined ? Layer.empty : Layer.mock(Host)(host),
			]),
		),
	)
