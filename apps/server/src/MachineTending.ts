import type { Board } from "@kira/board/Board"
import * as Effect from "effect/Effect"

/** What tending needs of a machine's object: to drop its lines, and to be told to look. */
interface MachineLine<E> {
	readonly drop: (why: string) => Effect.Effect<void, E>
	readonly poke: () => Effect.Effect<void, E>
}

/**
 * Keeps the machines in step with the board. It remembers what it last saw,
 * so it is made once for a workspace and run after every change.
 */
export const makeMachineTending = <E>(
	board: Board,
	machines: { readonly getByName: (id: string) => MachineLine<E> },
) => {
	/** Who is a member, and which sessions stand on which machines, as last looked. */
	const standing = () => ({
		members: new Set(
			board.people
				.list()
				.filter((each) => each.state === "active")
				.map((each) => each.email),
		),
		sessions: board.code.liveOnMachines(),
	})
	let stood = standing()
	/** The sessions whose machine has been told they wait for a terminal. */
	let poked = new Set<string>()
	/**
	 * Keeps the machines in step with the board, read after every change
	 * so it holds however the change was made.
	 *
	 * A new session that waits for its terminal: its machine is told. A
	 * machine that is away reads its sessions when it is back.
	 *
	 * A session archived, a machine revoked, a member removed: lines opened
	 * before may no longer be allowed, so the machines they touch drop
	 * theirs, and whoever still may comes back through the gate.
	 */
	return Effect.suspend(() => {
		const now = standing()
		const lostMember = [...stood.members].some((member) => !now.members.has(member))
		const still = new Set(now.sessions.map(({ session }) => session))
		const drops = new Set(
			stood.sessions
				.filter(({ session }) => lostMember || !still.has(session))
				.map(({ machine }) => machine),
		)
		const owed = now.sessions.filter(({ terminal }) => terminal === null)
		const fresh = new Set(
			owed.filter(({ session }) => !poked.has(session)).map(({ machine }) => machine),
		)
		stood = now
		poked = new Set(owed.map(({ session }) => session))
		return Effect.andThen(
			Effect.forEach(
				drops,
				(machine) => Effect.ignore(machines.getByName(machine).drop("Access to this changed")),
				{ discard: true },
			),
			Effect.forEach(fresh, (machine) => Effect.ignore(machines.getByName(machine).poke()), {
				discard: true,
			}),
		)
	})
}
