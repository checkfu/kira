import { oneLine } from "@kira/wire/MachineApi"
import type { RunOver, RunState, RunWanted } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type { KiraError, MachineSession } from "./Bridge.ts"
import type { Core, CoreError, Terminal } from "./Core.ts"
import { OF_LABEL } from "./Extras.ts"
import type { Places } from "./Places.ts"
import { PORT_LABEL, portFor } from "./Ports.ts"
import type { Agreements } from "./Readying.ts"
import { outputOf } from "./Setup.ts"

// A project's run script, in a terminal of its own where a session's agent works. Kira says which
// session wants one, and each reading makes this machine so. The script is written in Kira, where
// anyone in the workspace may change it, so it runs only once this machine's owner said yes to that
// very text here (Allowing.ts). Nothing Kira says stands for that yes.
//
// Each run's terminal carries the run's id, and only a terminal that carries it is ever stopped for
// it: nothing else on this machine is touched, whatever port it is on.

/** The label a run's terminal carries: the run's id in Kira. */
export const SCRIPT_LABEL = "kira.script"
/** The project it is of, for one that has one run at a time. */
export const SCRIPT_OF_LABEL = "kira.script_of"

/** How many of the last lines are read for where the app answers, and once it is over. */
const LOOK_LINES = 400
const OUTPUT_LINES = 5000

/**
 * Where an output says last that its app answers on this computer. Only that: what follows the port may
 * hold a way in, and stays here.
 */
export const addressIn = (text: string): string | null => {
	const found = [
		...text.matchAll(
			/\b(https?):\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(:\d{1,5})?(?![\w.:@-])/giu,
		),
	].at(-1)
	if (found === undefined) {
		return null
	}
	const [, scheme = "http", host = "localhost", port = ""] = found
	return `${scheme.toLowerCase()}://${host === "127.0.0.1" ? host : "localhost"}${port}`
}

export type TellRun = (
	session: string,
	id: string,
	state: RunState,
) => Effect.Effect<void, KiraError>

export interface RunningOptions {
	readonly places: Pick<Places, "made"> | undefined
	readonly agreed: Agreements
	/** How large its terminal starts. */
	readonly size: () => { readonly cols: number; readonly rows: number }
	readonly log: (line: string) => Effect.Effect<void>
}

const over = (why: RunOver, code: number | null = null, output = ""): RunState => ({
	_tag: "Over",
	why,
	code,
	output,
})

export const makeRunning = (
	core: Pick<Core, "run" | "read" | "kill" | "remove" | "list" | "finished">,
	tell: TellRun,
	{ places, agreed, size, log }: RunningOptions,
) => {
	/** The runs stopped here for another of their project, until Kira knows. */
	const replaced = new Set<string>()

	/** Ends one, and says whether it is over. One that could not be ended is tried at the next reading. */
	const end = (terminal: Terminal) =>
		core.kill(terminal.address).pipe(
			Effect.as(true),
			Effect.catch((error) =>
				error.kind === "not_found" || error.kind === "finished"
					? Effect.succeed(true)
					: Effect.as(log(`Could not stop ${terminal.address}: ${error.message}`), false),
			),
		)
	const forget = (terminal: Terminal) => Effect.ignore(core.remove(terminal.address))

	/** Starts it, once its owner allowed the text here and what it takes is there. */
	const start = (session: MachineSession, run: RunWanted, cwd: string) =>
		Effect.gen(function* () {
			const { script } = run
			const project = session.project?.id ?? ""
			if (script === null) {
				return yield* tell(session.id, run.id, over("no_script"))
			}
			if (!(yield* agreed.is(project, { _tag: "Run", script }))) {
				if (run.state._tag !== "Asks") {
					yield* tell(session.id, run.id, { _tag: "Asks" })
					yield* log(
						`"${oneLine(session.title)}" waits: its project has a run script. To read it and allow it, run on this machine: kira-connector setup`,
					)
				}
				return
			}
			if (run.alone) {
				for (const other of yield* core.list) {
					const id = other.labels?.[SCRIPT_LABEL]
					if (id === undefined || id === run.id || other.labels?.[SCRIPT_OF_LABEL] !== project) {
						continue
					}
					if (!(yield* end(other))) {
						return
					}
					replaced.add(id)
				}
			}
			const port = yield* portFor(session.id, yield* core.list)
			if (port === undefined) {
				return yield* tell(session.id, run.id, over("no_ports"))
			}
			const place = yield* places?.made(session.id) ?? Effect.undefined
			const started = yield* core
				.run({
					argv: ["/bin/sh", "-c", script],
					cwd,
					labels: {
						[SCRIPT_LABEL]: run.id,
						[SCRIPT_OF_LABEL]: project,
						[OF_LABEL]: session.id,
						[PORT_LABEL]: String(port),
					},
					env: {
						KIRA_SESSION: session.id,
						KIRA_PORT: String(port),
						...(place === undefined
							? {}
							: {
									KIRA_WORKTREE: place.path,
									KIRA_ROOT: place.root,
									KIRA_BRANCH: place.branch,
									KIRA_BASE: place.base,
								}),
					},
					size: size(),
				})
				.pipe(
					Effect.catch((error) =>
						Effect.as(
							log(
								`Could not start the run script for "${oneLine(session.title)}": ${error.message}`,
							),
							null,
						),
					),
				)
			yield* tell(
				session.id,
				run.id,
				started === null
					? over("not_started")
					: { _tag: "Going", terminal: started.address, port, address: null },
			)
		})

	/** Makes one what Kira wants of it, and says how it stands where Kira has not heard. */
	const settle = (
		session: MachineSession,
		run: RunWanted,
		agent: Terminal | undefined,
		terminal: Terminal | undefined,
	) =>
		Effect.gen(function* () {
			const { state } = run
			const isOver =
				session.state === "ended" ||
				session.ending === true ||
				(session.terminal !== null && agent === undefined)
			if (isOver || run.stopping || state._tag === "Over") {
				if (terminal?.state === "live" && !(yield* end(terminal))) {
					return
				}
				if (state._tag !== "Over") {
					yield* tell(session.id, run.id, over("stopped"))
				}
				if (terminal !== undefined) {
					yield* forget(terminal)
				}
				return
			}
			if (terminal === undefined) {
				if (state._tag === "Going") {
					// its terminal is gone and nobody saw how it ended: the machine started again, say
					yield* tell(session.id, run.id, over("exited"))
				} else if (agent?.cwd !== undefined) {
					yield* start(session, run, agent.cwd)
				}
				return
			}
			const read = (lines: number) =>
				core.read(terminal.address, lines).pipe(Effect.map(({ text }) => text))
			if (terminal.state === "live") {
				const text = yield* Effect.orElseSucceed(read(LOOK_LINES), () => "")
				const port = Number(terminal.labels?.[PORT_LABEL] ?? "0")
				const before = state._tag === "Going" ? state.address : null
				// said once and scrolled away since, it still answers there
				const address = addressIn(text) ?? before
				if (
					state._tag !== "Going" ||
					state.terminal !== terminal.address ||
					state.address !== address
				) {
					yield* tell(session.id, run.id, {
						_tag: "Going",
						terminal: terminal.address,
						port,
						address,
					})
				}
				return
			}
			const wrote = yield* Effect.orElseSucceed(
				Effect.map(read(OUTPUT_LINES), outputOf),
				() => "[What it wrote could not be read.]",
			)
			// said before its terminal is forgotten, so a word that does not arrive is said again
			yield* tell(
				session.id,
				run.id,
				replaced.has(run.id)
					? over("replaced", null, wrote)
					: over(
							"exited",
							terminal.reason === "exited" ? (terminal.exit_code ?? null) : null,
							wrote,
						),
			)
			replaced.delete(run.id)
			yield* forget(terminal)
		})

	/**
	 * Reads every session's run against what Kira wants. `agentOf` finds a session's own terminal among
	 * the live ones.
	 */
	return (
		sessions: ReadonlyArray<MachineSession>,
		agentOf: (session: string) => Terminal | undefined,
	): Effect.Effect<void, CoreError | KiraError> =>
		Effect.gen(function* () {
			// a Kira from before runs names none, and nothing is judged by that
			const named = sessions.flatMap((session) =>
				session.run === undefined ? [] : [{ session, run: session.run }],
			)
			const there = [...(yield* core.list), ...(yield* core.finished)].filter(
				({ labels }) => labels?.[SCRIPT_LABEL] !== undefined,
			)
			// what Kira no longer wants of a session it named goes first: its ports are free for the next
			for (const terminal of there) {
				const of = named.find(({ session }) => session.id === terminal.labels?.[OF_LABEL])
				if (of === undefined || of.run?.id === terminal.labels?.[SCRIPT_LABEL]) {
					continue
				}
				if (terminal.state === "finished" || (yield* end(terminal))) {
					yield* forget(terminal)
				}
			}
			for (const { session, run } of named) {
				if (run !== null) {
					yield* settle(
						session,
						run,
						agentOf(session.id),
						there.find(({ labels }) => labels?.[SCRIPT_LABEL] === run.id),
					)
				}
			}
		})
}
