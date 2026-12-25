import type { Board as TheBoard } from "@kira/board/Board"
import { hasRole } from "@kira/board/People"
import * as Effect from "effect/Effect"
import { recovering } from "./Recover.ts"
import { Board } from "./Services.ts"

/** What tending needs of a machine's object: to drop its lines, and to be told to look. */
interface MachineLine<E> {
	readonly drop: (why: string) => Effect.Effect<void, E>
	readonly poke: () => Effect.Effect<void, E>
}

/**
 * Keeps the machines in step with the board. It remembers what it last saw,
 * so it is made once for a workspace and run after every change.
 */
export const makeMachineTending = <E>(machines: {
	readonly getByName: (id: string) => MachineLine<E>
}) => Effect.map(Board, (board) => machineTendingOf(board, machines))

const machineTendingOf = <E>(
	board: TheBoard,
	machines: { readonly getByName: (id: string) => MachineLine<E> },
) => {
	/**
	 * Who may have a line to their machine (a viewer has none), and which sessions stand on which
	 * machines, as last looked.
	 */
	const standing = () => ({
		members: new Set(
			board.people
				.list()
				.filter((each) => each.state === "active" && hasRole(each.role, "member"))
				.map((each) => each.email),
		),
		sessions: [...board.code.liveOnMachines(), ...board.botMachines.live()],
		runs: board.codeScriptRuns.sharing(),
	})
	let stood = standing()
	/** The sessions whose machine has been told they wait for a terminal. */
	let poked = new Set<string>()
	/** The starts and stops of runs whose machine has been told to look. */
	let runsPoked = new Set<string>()
	/**
	 * The machines still owed a drop: one whose drop failed keeps a line open that may no longer
	 * be allowed, so it is asked again after the next change until it answers.
	 */
	const owedDrop = new Set<string>()
	/**
	 * Keeps the machines in step with the board, read after every change
	 * so it holds however the change was made.
	 *
	 * A new session that waits for its terminal, one that is back, or a run to start or stop: its
	 * machine is told. A machine that is away reads its sessions when it is back.
	 *
	 * A session archived, a machine revoked, a member removed or made a viewer,
	 * a running app no longer shared: lines opened before may no longer be
	 * allowed, so the machines they touch drop theirs, and whoever still may
	 * comes back through the gate.
	 */
	return Effect.suspend(() => {
		const now = standing()
		const lostMember = [...stood.members].some((member) => !now.members.has(member))
		const still = new Set(now.sessions.map(({ session }) => session))
		for (const { session, machine } of stood.sessions) {
			if (lostMember || !still.has(session)) {
				owedDrop.add(machine)
			}
		}
		const wasShared = new Set(stood.runs.filter((run) => run.shared === 1).map(({ id }) => id))
		for (const { id, machine, shared } of now.runs) {
			if (shared === 0 && wasShared.has(id)) {
				owedDrop.add(machine)
			}
		}
		const were = new Set(stood.sessions.map(({ session }) => session))
		// one that waits for its terminal, or is back: a bot that was paused goes on where it was
		const owed = now.sessions.filter(
			({ session, terminal }) => terminal === null || !were.has(session),
		)
		const fresh = new Set(
			owed.filter(({ session }) => !poked.has(session)).map(({ machine }) => machine),
		)
		const runs = board.codeScriptRuns.unheard()
		for (const { machine, what } of runs) {
			if (!runsPoked.has(what)) {
				fresh.add(machine)
			}
		}
		stood = now
		poked = new Set(owed.map(({ session }) => session))
		runsPoked = new Set(runs.map(({ what }) => what))
		return Effect.andThen(
			Effect.forEach(
				[...owedDrop],
				(machine) =>
					machines
						.getByName(machine)
						.drop("Access to this changed")
						.pipe(
							// only a drop that was heard is done with
							Effect.andThen(Effect.sync(() => void owedDrop.delete(machine))),
							recovering("machines: a machine could not be told to drop its lines", undefined),
						),
				{ discard: true },
			),
			Effect.forEach(
				fresh,
				(machine) =>
					machines
						.getByName(machine)
						.poke()
						// a machine that is away reads its sessions when it is back
						.pipe(recovering("machines: a machine could not be told to look", undefined, "Warn")),
				{ discard: true },
			),
		)
	})
}
