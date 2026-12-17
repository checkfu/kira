import type { CarryFailed, CarryOutcome, CarryWanted } from "@kira/wire/MachineApi"
import { oneLine } from "@kira/wire/MachineApi"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type { KiraError, MachineSession } from "./Bridge.ts"
import type { Core, Terminal } from "./Core.ts"
import type { Places } from "./Places.ts"
import { mayBeShell, startedAs } from "./Program.ts"
import { launchOf, SESSION_LABEL } from "./Starting.ts"
import type { Launch } from "./Starting.ts"

// Carrying on a session where its agent left it: another terminal in the worktree it has, for the same
// session. The new one is up before the old one goes, so a start that fails takes nothing away. It runs
// this machine's own command for the session's tool, with that tool's own words for going on; nothing of
// the command comes from kira but the first words of a fresh start, which are words to the tool.

/** On a terminal started for an ask: the ask's id, so one is started for it once. */
const CARRIED_LABEL = "kira.carried"

/** How each tool is told to go on with its last conversation in the folder it starts in. */
const GOES_ON: ReadonlyMap<string, ReadonlyArray<string>> = new Map([
	["claude-code", ["--continue"]],
	["codex", ["resume", "--last"]],
])

/** Says what came of an ask. Answers whether it still stood: what was started for one taken back is ended. */
export type TellCarried = (
	session: string,
	id: string,
	outcome: CarryOutcome,
) => Effect.Effect<boolean, KiraError>

const isLive = ({ state }: Terminal) => state !== "finished"

export const makeCarrying = (
	core: Core,
	tell: TellCarried,
	options: {
		readonly places: Pick<Places, "reopen">
		/** what a tool is started with here, on the model its owner set */
		readonly commandOf: (tool: string) => Effect.Effect<ReadonlyArray<string> | undefined>
		readonly size: () => { readonly cols: number; readonly rows: number }
		/** how long a tool told to go on is given to find it has nothing to go on with */
		readonly continuesIn: Duration.Input
		readonly log: (line: string) => Effect.Effect<void>
	},
) => {
	const { places, commandOf, size, continuesIn, log } = options
	const everyTerminal = Effect.gen(function* () {
		return [...(yield* core.list), ...(yield* core.finished)]
	})
	/** Ends a terminal and takes it away. One that will not go is left: the next look says so again. */
	const clear = (terminal: Terminal) =>
		Effect.gen(function* () {
			if (isLive(terminal)) {
				yield* core.kill(terminal.address)
			}
			yield* core.remove(terminal.address)
		}).pipe(
			Effect.catch((error) =>
				error.kind === "not_found"
					? Effect.void
					: log(`Could not end ${terminal.address}: ${error.message}`),
			),
		)

	const start = (
		{ id, harness }: MachineSession,
		{ id: ask, how }: CarryWanted,
		argv: ReadonlyArray<string>,
		cwd: string,
	) =>
		Effect.gen(function* () {
			const run = ({ argv: command, env }: Launch) =>
				core.run({
					argv: command,
					...(env === undefined ? {} : { env }),
					cwd,
					labels: { [SESSION_LABEL]: id, [CARRIED_LABEL]: ask },
					keep: true,
					size: size(),
				})
			if (how._tag === "Fresh") {
				return yield* run(launchOf(harness, argv, how.prompt))
			}
			const words = GOES_ON.get(harness)
			if (words === undefined) {
				return yield* run({ argv })
			}
			const going = yield* run({ argv: [...argv, ...words] })
			yield* Effect.sleep(continuesIn)
			if ((yield* core.list).some(({ address }) => address === going.address)) {
				return going
			}
			// it ended at once: no conversation to go on with, or it does not know those words
			yield* log(`${harness} had nothing to go on with, so it starts fresh (${id})`)
			yield* clear(going)
			return yield* run({ argv })
		})

	const carry = (session: MachineSession, wanted: CarryWanted) =>
		Effect.gen(function* () {
			const of = (yield* everyTerminal).filter(
				({ labels }) => labels?.[SESSION_LABEL] === session.id,
			)
			const failed = (why: CarryFailed) =>
				Effect.asVoid(tell(session.id, wanted.id, { _tag: "Failed", why }))
			const made = of.find(({ labels }) => labels?.[CARRIED_LABEL] === wanted.id)
			// its agent may have been taken up again by itself: then that is where the session goes on
			const there = of.find((each) => isLive(each) && !mayBeShell(each))
			if (made === undefined && there !== undefined && wanted.how._tag === "Fresh") {
				return yield* failed("agent_there")
			}
			const before = made ?? there
			if (before !== undefined) {
				yield* tell(session.id, wanted.id, { _tag: "Started", terminal: before.address })
				return
			}
			const argv = yield* commandOf(session.harness)
			if (argv === undefined) {
				return yield* failed("tool_missing")
			}
			const cwd = yield* places.reopen(session.id)
			if (cwd === undefined) {
				yield* log(`"${oneLine(session.title)}" was not carried on: its worktree is gone`)
				return yield* failed("worktree_missing")
			}
			const started = yield* start(session, wanted, argv, cwd).pipe(
				Effect.catch((error) =>
					Effect.as(
						log(`Could not carry on "${oneLine(session.title)}": ${error.message}`),
						error.kind === "spawn_failed" ? ("tool_missing" as const) : ("other" as const),
					),
				),
			)
			if (typeof started === "string") {
				return yield* failed(started)
			}
			const program = startedAs(started)
			if (program !== null) {
				yield* Effect.ignore(core.label(started.address, program))
			}
			// the shell in its agent's place, and what is left of the ones before
			yield* Effect.forEach(of, clear)
			yield* log(`Carried on "${oneLine(session.title)}" in ${started.address}, in ${cwd}`)
			if (!(yield* tell(session.id, wanted.id, { _tag: "Started", terminal: started.address }))) {
				yield* clear(started)
			}
		})

	/**
	 * Carries on every session that is to be. One that could not be said to kira is said at the next
	 * look, and one started for an ask that was taken back meanwhile is ended.
	 */
	return (sessions: ReadonlyArray<MachineSession>, archived: ReadonlyArray<string>) =>
		Effect.gen(function* () {
			for (const terminal of yield* core.list) {
				const ask = terminal.labels?.[CARRIED_LABEL]
				const id = terminal.labels?.[SESSION_LABEL]
				const session = sessions.find((each) => each.id === id)
				const isItsOwn = session?.terminal === terminal.address || session?.carry?.id === ask
				// one of a session this kira says nothing of is not this kira's to end
				const isKnownHere = session !== undefined || (id !== undefined && archived.includes(id))
				if (ask !== undefined && !isItsOwn && isKnownHere) {
					yield* clear(terminal)
				}
			}
			for (const session of sessions) {
				if (session.carry !== undefined) {
					yield* carry(session, session.carry).pipe(
						Effect.catch((error) =>
							log(`Could not carry on "${oneLine(session.title)}": ${error.message}`),
						),
					)
				}
			}
		})
}
