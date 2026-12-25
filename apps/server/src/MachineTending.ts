import type { Board as TheBoard } from "@kira/board/Board"
import { hasRole } from "@kira/board/People"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type { HeldLine, Holder } from "./LineHolder.ts"
import type { Leave } from "./OnItsLine.ts"
import type { Grant } from "./PreviewKeys.ts"
import { recovering } from "./Recover.ts"
import { NothingDone } from "./Scheduler.ts"
import type { Clock as Timed } from "./Scheduler.ts"
import { Board } from "./Services.ts"

/** What a line is closed with once whoever has it may not. */
const CHANGED = "Access to this changed"
/** One revoked longer ago than this is told no more: until then it is told each time this is made. */
const REVOKED_LATELY = Duration.toMillis("1 day")

/** The gates that let lines to a machine open, asked again of one that is. */
interface Gates {
	readonly shellReach: (session: string, person: string, at: number) => Leave
	readonly looks: (grant: Grant, at: number) => Leave
}

/** What tending needs of a machine's object: to end its lines, and to be told to look. */
interface MachineLine<E> {
	readonly drop: (why: string) => Effect.Effect<void, E>
	readonly poke: () => Effect.Effect<void, E>
	readonly holding: () => Effect.Effect<ReadonlyArray<HeldLine>, E>
	readonly end: (lines: ReadonlyArray<HeldLine>, why: string) => Effect.Effect<void, E>
}

/**
 * Keeps the machines in step with the board. It remembers what it last saw,
 * so it is made once for a workspace and `tend` is run after every change.
 *
 * What it remembers goes when the workspace's object stops, and with it which machines were still
 * to be told. That is written nowhere: each time it is made, `clock` looks once at the lines every
 * machine has open, and ends those the board would not let open now. A drop that failed leaves the
 * clock due, so the object's alarm is set, and the alarm outlives the object.
 */
export const makeMachineTending = <E>(
	machines: { readonly getByName: (id: string) => MachineLine<E> },
	gates: Gates,
) =>
	Effect.gen(function* () {
		const board = yield* Board
		const now = yield* Clock.currentTimeMillis
		return machineTendingOf(board, machines, gates, now)
	})

const machineTendingOf = <E>(
	board: TheBoard,
	machines: { readonly getByName: (id: string) => MachineLine<E> },
	gates: Gates,
	made: number,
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
	 * be allowed, so it is asked again after the next change, and by the clock, until it answers.
	 */
	const owedDrop = new Set<string>()
	/** The machines whose open lines are still to be looked at, since this was made. */
	const unlooked = new Set<string>()
	for (const { id, revoked } of board.machines.standingSince(made - REVOKED_LATELY)) {
		const waiting = revoked === 1 ? owedDrop : unlooked
		waiting.add(id)
	}

	const dropOwed = Effect.suspend(() =>
		Effect.forEach(
			[...owedDrop],
			(machine) =>
				machines
					.getByName(machine)
					.drop(CHANGED)
					.pipe(
						// only a drop that was heard is done with
						Effect.andThen(Effect.sync(() => void owedDrop.delete(machine))),
						recovering("machines: a machine could not be told to drop its lines", undefined),
					),
			{ discard: true },
		),
	)

	const leaveOf = (holder: Holder, at: number) =>
		holder._tag === "Owner"
			? gates.shellReach(holder.session, holder.person, at)
			: gates.looks(holder.grant, at)
	/** Ends the lines of a machine that would not be let open now, and no others: work goes on there. */
	const lookAt = (machine: string) =>
		Effect.gen(function* () {
			const line = machines.getByName(machine)
			const held = yield* line.holding()
			const at = yield* Clock.currentTimeMillis
			const over: Array<HeldLine> = []
			let isUnread = false
			for (const each of held) {
				const leave = each.holder === null ? undefined : leaveOf(each.holder, at)
				if (leave === undefined || (leave.ok ? leave.machine !== machine : leave.status < 500)) {
					over.push(each)
				} else if (!leave.ok) {
					// the board broke, and said nothing of whether they may
					isUnread = true
				}
			}
			if (over.length > 0) {
				yield* line.end(over, CHANGED)
			}
			if (isUnread) {
				return yield* new NothingDone({ why: "the board could not say who may have a line" })
			}
			unlooked.delete(machine)
		}).pipe(recovering("machines: a machine's open lines could not be looked at", undefined))

	const clock: Timed = {
		name: "machines' open lines",
		nextDue: (now) => Effect.sync(() => (owedDrop.size + unlooked.size > 0 ? now : null)),
		tend: () =>
			Effect.gen(function* () {
				const before = owedDrop.size + unlooked.size
				yield* dropOwed
				yield* Effect.forEach([...unlooked], lookAt, { discard: true })
				const left = owedDrop.size + unlooked.size
				if (left > 0 && left >= before) {
					return yield* new NothingDone({ why: "no machine could be told to end its lines" })
				}
			}),
	}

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
	const tend = Effect.suspend(() => {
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
			dropOwed,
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

	return { tend, clock }
}
