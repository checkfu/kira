import type { ExtraState, ExtraTerminal } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type { KiraError, MachineSession } from "./Bridge.ts"
import type { Core, CoreError, Terminal } from "./Core.ts"
import { standingOf } from "./Standing.ts"

// The terminals a session has besides its agent's: a shell where it works, or another agent there.
// Kira says which are wanted and which are to be closed, and each reading makes this machine so.
// They carry a label of their own and never the session's, so nothing that looks for a session's
// agent finds one of these, in this connector or in an older one.

/** The label such a terminal carries: its id in Kira. */
export const EXTRA_LABEL = "kira.terminal"
/** The session it belongs to, beside that. */
export const OF_LABEL = "kira.of"

export interface ExtrasOptions {
	/** The program of a coding tool, when this machine starts it. */
	readonly commandOf: (tool: string) => Effect.Effect<ReadonlyArray<string> | undefined>
	/** The person's own shell. */
	readonly shell: ReadonlyArray<string>
	/** How large one starts. */
	readonly size: () => { readonly cols: number; readonly rows: number }
	readonly log: (line: string) => Effect.Effect<void>
}

export type TellExtra = (
	session: string,
	id: string,
	terminal: string | null,
	state: ExtraState,
) => Effect.Effect<void, KiraError>

export const makeExtras = (
	core: Pick<Core, "run" | "kill" | "remove" | "finished">,
	tell: TellExtra,
	{ commandOf, shell, size, log }: ExtrasOptions,
) => {
	/** Ends one. One already gone is ended; one that could not be is tried again at the next reading. */
	const end = (terminal: Terminal): Effect.Effect<"ended" | "still_there"> =>
		core.kill(terminal.address).pipe(
			Effect.as("ended" as const),
			Effect.catch((error) =>
				error.kind === "not_found" || error.kind === "finished"
					? Effect.succeed("ended" as const)
					: Effect.as(
							log(`Could not end ${terminal.address}: ${error.message}`),
							"still_there" as const,
						),
			),
		)

	/** Starts one where the session's agent works. */
	const start = (session: MachineSession, extra: ExtraTerminal, cwd: string) =>
		Effect.gen(function* () {
			const argv = extra.tool === null ? shell : yield* commandOf(extra.tool)
			if (argv === undefined) {
				return yield* tell(session.id, extra.id, null, "failed")
			}
			const started = yield* core
				.run({
					argv,
					cwd,
					labels: { [EXTRA_LABEL]: extra.id, [OF_LABEL]: session.id },
					keep: true,
					size: size(),
				})
				.pipe(
					Effect.catch((error) =>
						Effect.as(
							log(`Could not start a terminal for "${session.title}": ${error.message}`),
							null,
						),
					),
				)
			yield* started === null
				? tell(session.id, extra.id, null, "failed")
				: tell(session.id, extra.id, started.address, "idle")
		})

	/** Makes one what Kira wants of it, and says how it stands where Kira has not heard. */
	const settle = (
		session: MachineSession,
		extra: ExtraTerminal,
		agent: Terminal | undefined,
		live: Terminal | undefined,
	) =>
		Effect.gen(function* () {
			const isOver = session.state === "ended" || (session.terminal !== null && agent === undefined)
			if (isOver || extra.closing || extra.state === "ended") {
				if (live !== undefined && (yield* end(live)) === "still_there") {
					return
				}
				if (extra.state !== "ended") {
					yield* tell(session.id, extra.id, extra.terminal, "ended")
				}
				return
			}
			if (live === undefined) {
				if (extra.terminal !== null) {
					// its program ended by itself: a shell its person left, say
					yield* tell(session.id, extra.id, extra.terminal, "ended")
				} else if (agent?.cwd !== undefined && extra.state !== "failed") {
					yield* start(session, extra, agent.cwd)
				}
				return
			}
			// a shell says nothing of how it stands
			const state = extra.tool === null ? "idle" : standingOf(live).state
			if (extra.terminal !== live.address || extra.state !== state) {
				yield* tell(session.id, extra.id, live.address, state)
			}
		})

	/**
	 * Reads every session's other terminals against what Kira wants. `terminals` are the live ones
	 * on this machine, and `agentOf` finds a session's own among them.
	 */
	return (
		sessions: ReadonlyArray<MachineSession>,
		terminals: ReadonlyArray<Terminal>,
		agentOf: (session: string) => Terminal | undefined,
	): Effect.Effect<void, CoreError | KiraError> =>
		Effect.gen(function* () {
			const wanted = new Set<string>()
			for (const session of sessions) {
				for (const extra of session.terminals ?? []) {
					wanted.add(extra.id)
					yield* settle(
						session,
						extra,
						agentOf(session.id),
						terminals.find((each) => each.labels?.[EXTRA_LABEL] === extra.id),
					)
				}
			}
			/** Whether Kira named its session and no longer wants it. One of a session it did not name is not judged. */
			const isDropped = ({ labels }: Terminal) =>
				labels?.[EXTRA_LABEL] !== undefined &&
				!wanted.has(labels[EXTRA_LABEL]) &&
				sessions.some(({ id, terminals: named }) => id === labels[OF_LABEL] && named !== undefined)
			for (const terminal of terminals.filter(isDropped)) {
				yield* end(terminal)
			}
			// one that is over leaves nothing to read: it is removed, so they do not pile up here
			for (const terminal of yield* core.finished) {
				if (
					terminal.labels?.[EXTRA_LABEL] !== undefined &&
					sessions.some(({ id }) => id === terminal.labels?.[OF_LABEL]) &&
					(terminal.reason === "exited" || terminal.reason === "killed")
				) {
					yield* Effect.ignore(core.remove(terminal.address))
				}
			}
		})
}
