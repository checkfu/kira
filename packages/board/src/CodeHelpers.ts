import { Schema } from "effect"
import { optionsIn } from "./CodeSessionRows.ts"
import { isOver, stateIn } from "./CodeSessionTypes.ts"
import type { CodeSession } from "./CodeSessionTypes.ts"
import { HELPERS_MOST } from "./CodeStarts.ts"
import type { Machines } from "./Machines.ts"
import type { AgentOptions } from "./MachineWords.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { isBefore } from "./Versions.ts"

// Sessions a session starts. Its person says a session may start others as they start it (`mayStart`);
// it does so with the key to kira's tools it holds on their machine. A helper is that person's session
// too, on the same machine, by the same agent, in the same project, working as its starter works. It is
// given no tools of kira's, so it starts none itself: a chain is two sessions long.

/** The first connector that starts a helper as its starter works, or not at all. */
const HELPERS_CONNECTOR = "0.2.1"

/** What a helper is given of the session that starts it. */
export interface Lead {
	readonly session: CodeSession
	readonly machine: { readonly id: string; readonly name: string }
	readonly agent: string
	/** how its agent works now: its mode, its model and the rest */
	readonly options: AgentOptions
}

export const makeCodeHelpers = (
	sql: Sql,
	code: { readonly get: (id: string) => CodeSession | undefined },
	machines: Machines,
) => {
	/** A session's helpers, the oldest first. */
	const of = (lead: string): ReadonlyArray<CodeSession> =>
		rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			"SELECT id FROM code_sessions WHERE started_by = ? ORDER BY created_at, id",
			lead,
		).flatMap(({ id }) => code.get(id) ?? [])

	return {
		of,

		/** The session, where it may start a helper now; refused in words where it may not. */
		lead: (id: string, actor: Actor): Lead => {
			const session = code.get(id)
			const [kept] = rows(
				sql,
				Schema.Struct({
					mayStart: Schema.Int,
					agent: Schema.NullOr(Schema.String),
					options: Schema.NullOr(Schema.String),
				}),
				"SELECT may_start AS mayStart, agent, agent_options AS options FROM code_sessions WHERE id = ?",
				id,
			)
			if (session === undefined || kept === undefined || session.owner !== personFor(actor)) {
				throw refusal("NotFound", "There is no coding session with that id.")
			}
			if ((session.startedBy ?? null) !== null) {
				throw refusal(
					"NotAllowedHere",
					"Another session started this one, so it starts none itself. Say in your answer what is left to do.",
				)
			}
			if (kept.mayStart !== 1) {
				throw refusal(
					"NotAllowedHere",
					"This session may not start others. Its person turns that on as they start a session.",
				)
			}
			if (session.archived || isOver(session.life) || session.endAskedAt !== null) {
				throw refusal("NotAllowedHere", "This session has ended, so it starts no others.")
			}
			const machine = machines.of(session.owner).find((each) => each.id === session.machine)
			if (machine === undefined || kept.agent === null) {
				throw refusal("NotAllowedHere", "A session starts others only on its person's own machine.")
			}
			if (isBefore(machine.connector ?? "0.0.0", HELPERS_CONNECTOR)) {
				throw refusal(
					"NotAllowedHere",
					`kira's connector on ${machine.name} is too old to start a session from a session. Its person updates it there.`,
				)
			}
			const options = optionsIn(kept.options)
			if (options === null) {
				throw refusal(
					"NotAllowedHere",
					"kira does not know yet how this session's agent works. Ask again in a minute.",
				)
			}
			const atWork = of(id).filter(
				(helper) => !helper.archived && !isOver(helper.life) && stateIn(helper.life) !== "idle",
			)
			if (atWork.length >= HELPERS_MOST) {
				throw refusal(
					"TooMany",
					`${HELPERS_MOST} sessions this one started are at work, the most at once. Start another when one has finished.`,
				)
			}
			return { session, machine, agent: kept.agent, options }
		},
	}
}
export type CodeHelpers = ReturnType<typeof makeCodeHelpers>
