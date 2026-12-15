import { Option, Schema } from "effect"
import { CarryState } from "./CarryWords.ts"
import type { CarryFailed, CarryShown, CarryWanted } from "./CarryWords.ts"
import type { makeCodeSessions } from "./CodeSessions.ts"
import { TerminalAddress } from "./MachineWords.ts"
import type { SessionState, StandingDetail } from "./MachineWords.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

// Carrying on a session on its machine where its agent left it (CarryWords.ts). What its owner asked
// stays on the session until its machine says what came of it, and the session stays as it was till
// then: only a new terminal that is up puts it back to live. A start that fails takes nothing away.
//
// Neither what is asked nor that an agent was lost is history or in a backup: they say how it stands now.

const Row = Schema.Struct({ carry: Schema.NullOr(Schema.String), lost: Schema.Int })
const readState = Schema.decodeUnknownOption(Schema.fromJsonString(CarryState))

export const makeCodeCarry = (
	sql: Sql,
	records: Records,
	code: Pick<ReturnType<typeof makeCodeSessions>, "get" | "steered">,
	/** whether a person may type on a machine: its owner, and nobody else */
	steers: (machine: string, actor: Actor) => boolean,
) => {
	const kept = (id: string) => {
		const [row] = rows(
			sql,
			Row,
			"SELECT carry, agent_lost AS lost FROM code_sessions WHERE id = ?",
			id,
		)
		return { state: Option.getOrNull(readState(row?.carry)), lost: row?.lost === 1 }
	}
	const set = (id: string, state: CarryState | null) => {
		records.beat()
		sql.run(
			"UPDATE code_sessions SET carry = ? WHERE id = ?",
			state === null ? null : JSON.stringify(state),
			id,
		)
	}
	/** Why a session may be carried on now: it ended and its worktree stayed, or its agent is gone from its terminal. */
	const offered = (id: string): CarryShown["offered"] => {
		const session = code.get(id)
		if (session === undefined || session.archived) {
			return null
		}
		if (session.place?._tag !== "Worktree") {
			return null
		}
		if (session.life._tag === "Closed") {
			return "ended"
		}
		// not one its owner asked to end: it is over in a moment, and may be taken up again then
		return session.life._tag === "Terminal" && session.endAskedAt === null && kept(id).lost
			? "agent_lost"
			: null
	}
	const asked = (id: string): CarryWanted | null => {
		const { state } = kept(id)
		return state?._tag === "Asked" ? { id: state.id, how: state.how } : null
	}

	return {
		/** What its machine is asked to carry on; null for nothing. */
		wanted: asked,

		/**
		 * Its owner asks. The same id asked for again is the same ask. Answers the machine to tell.
		 * `can`: that machine is connected, and its connector can do this.
		 */
		ask: (session: string, { id, how }: CarryWanted, actor: Actor, can: boolean): string => {
			const { machine } = code.steered(session, actor)
			const before = asked(session)
			if (before?.id === id) {
				return machine
			}
			if (before !== null) {
				throw refusal("Changed", "It is being carried on already.")
			}
			if (offered(session) === null) {
				throw refusal(
					"Unavailable",
					"There is nothing to carry on here: its agent is running, or its worktree is gone.",
				)
			}
			if (!can) {
				throw refusal(
					"Unavailable",
					"Its machine isn't connected, or its connector is too old to do this. Start or update the connector there.",
				)
			}
			set(session, { _tag: "Asked", id, how })
			return machine
		},

		/** Its owner takes the ask back, while its machine has not answered it. */
		takeBack: (session: string, actor: Actor): string => {
			const { machine } = code.steered(session, actor)
			if (asked(session) !== null) {
				set(session, null)
			}
			return machine
		},

		/**
		 * Its machine started it: the same session, live again in another terminal. The caller has
		 * checked the session is that machine's. False for an ask that stands no more: the machine ends
		 * what it started.
		 */
		started: (session: string, id: string, terminal: string, actor: Actor): boolean => {
			const found = code.get(session)
			if (found === undefined || !Schema.is(TerminalAddress)(terminal)) {
				throw refusal("BadInput")
			}
			if (asked(session)?.id !== id || found.archived) {
				// said twice: it is there already
				return found.life._tag === "Terminal" && found.life.terminal === terminal
			}
			const key = `carried:${session}:${id}`
			sql.atomically(() => {
				records.set("code_session", session, "terminal", terminal, actor, key)
				sql.run(
					`UPDATE code_sessions SET carry = NULL, agent_lost = 0, state = NULL, standing_detail = NULL,
						start_failed = NULL, ended_why = NULL, end_asked_at = NULL, reviewed = 0
					WHERE id = ?`,
					session,
				)
				records.beat()
			})
			return true
		},

		/** Its machine could not. The session is as it was. */
		failed: (session: string, id: string, why: CarryFailed): void => {
			if (asked(session)?.id === id) {
				set(session, { _tag: "Failed", why })
			}
		},

		/**
		 * Its machine said how it stands: whether its agent is gone from its terminal. Another program
		 * there that says nothing of itself is taken for a shell, until one speaks.
		 */
		heard: (
			session: string,
			state: SessionState,
			detail: StandingDetail | undefined,
			restarted: boolean,
		): void => {
			const { lost } = kept(session)
			const isSilent = state !== "ended" && detail?.kind === "unknown"
			const now = isSilent && (lost || restarted)
			if (now !== lost) {
				records.beat()
				sql.run("UPDATE code_sessions SET agent_lost = ? WHERE id = ?", now ? 1 : 0, session)
			}
		},

		/** How it stands, for a page. */
		shown: (session: string, actor: Actor): CarryShown => {
			const found = code.get(session)
			const { state } = kept(session)
			const isOffered = offered(session)
			return {
				offered: isOffered,
				asked: state?._tag === "Asked",
				failed: state?._tag === "Failed" && isOffered !== null ? state.why : null,
				yours:
					found?.machine !== undefined &&
					found.machine !== null &&
					actor.kind === "person" &&
					found.owner === actor.by &&
					steers(found.machine, actor),
			}
		},
	}
}
