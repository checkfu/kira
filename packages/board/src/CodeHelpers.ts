import { Schema } from "effect"
import type { Happening } from "./AutomationEvents.ts"
import { optionsIn, writeBase } from "./CodeSessionRows.ts"
import { isAtRest, isOver, stateIn } from "./CodeSessionTypes.ts"
import type { CodeSession } from "./CodeSessionTypes.ts"
import { HELPERS_MOST } from "./CodeStarts.ts"
import type { Machines } from "./Machines.ts"
import type { AgentOptions } from "./MachineWords.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { isBefore } from "./Versions.ts"

// Sessions a session starts. Its person says a session may start others as they start it (`mayStart`);
// it does so with the key to kira's tools it holds on their machine. A helper is that person's session
// too, on the same machine, by the same agent, in the same project, working as its starter works. It is
// given no tools of kira's, so it starts none itself: a chain is two sessions long.
// The one that started it may say more to it, and is told when it rests, asks or ends.

/** The first connector that starts a helper as its starter works, or not at all. */
const HELPERS_CONNECTOR = "0.2.1"

/** How long the same start, asked again without a key, is read as the one that was made. */
export const SAME_START = 10 * 60_000

/** What a helper is given of the session that starts it. */
export interface Lead {
	readonly session: CodeSession
	readonly machine: { readonly id: string; readonly name: string }
	readonly agent: string
	/** how its agent works now: its mode, its model and the rest */
	readonly options: AgentOptions
}

/** How far an agent goes by itself, as it says it: all it is set to but its model and its effort. */
const freedomIn = ({ modes, options }: AgentOptions): string =>
	JSON.stringify([
		modes?.current ?? null,
		options
			.flatMap(({ id, kind, current }) => (kind === "other" ? [[id, current] as const] : []))
			.toSorted(([one], [other]) => one.localeCompare(other)),
	])

/** What a session that started another is told as that one stands otherwise: kira's words alone. */
export const helperWords = (
	{ id, title }: Pick<CodeSession, "id" | "title">,
	events: ReadonlyArray<Happening>,
): string => {
	const how = events.includes("failed")
		? "failed, or never started."
		: events.includes("ended")
			? "ended."
			: events.includes("asked")
				? "waits on its person: only they answer it, so don't wait on it yourself."
				: "finished its turn and rests: CodeSay asks more of it."
	return `"${title}", a session you started, ${how} get with code "${id}" reads how it stands and its latest reply.`
}

const baseText = (base: CodeSession["base"]) => (base === null ? null : writeBase(base))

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

	/** What a session's agent was set to when its machine last said; null where it never did. */
	const optionsOf = (id: string): AgentOptions | null =>
		optionsIn(
			rows(
				sql,
				Schema.Struct({ options: Schema.NullOr(Schema.String) }),
				"SELECT agent_options AS options FROM code_sessions WHERE id = ?",
				id,
			)[0]?.options ?? null,
		)

	/** The session, where its person let it start others and it still goes on; refused in words if not. */
	const leading = (id: string, actor: Actor): CodeSession => {
		const session = code.get(id)
		if (session === undefined || session.owner !== personFor(actor)) {
			throw refusal("NotFound", "There is no coding session with that id.")
		}
		if ((session.startedBy ?? null) !== null) {
			throw refusal(
				"NotAllowedHere",
				"Another session started this one, so it starts none itself and says nothing to others. Say in your answer what is left to do.",
			)
		}
		if (!any(sql, "SELECT 1 FROM code_sessions WHERE id = ? AND may_start = 1", id)) {
			throw refusal(
				"NotAllowedHere",
				"This session may not start others. Its person turns that on as they start a session.",
			)
		}
		if (session.archived || isOver(session.life) || session.endAskedAt !== null) {
			throw refusal(
				"NotAllowedHere",
				"This session has ended, so it starts no others and says nothing to them.",
			)
		}
		return session
	}

	/** Refused where as many of its helpers are at work as may be at once; one that rests is not. */
	const roomIn = (id: string): void => {
		const atWork = of(id).filter((helper) => !helper.archived && !isAtRest(helper.life))
		if (atWork.length >= HELPERS_MOST) {
			throw refusal(
				"TooMany",
				`${HELPERS_MOST} sessions this one started are at work, the most at once. Go on when one has finished.`,
			)
		}
	}

	return {
		of,

		/**
		 * The helper a session started a moment ago from these very words, if it still goes on. Whoever
		 * hears no answer asks again, and a second agent would do the same work beside the first.
		 */
		alike: (
			id: string,
			asked: Pick<CodeSession, "title" | "prompt" | "base" | "issue">,
			actor: Actor,
		): CodeSession | undefined => {
			leading(id, actor)
			return of(id).find(
				(helper) =>
					helper.prompt === asked.prompt &&
					helper.title === asked.title &&
					helper.issue === asked.issue &&
					baseText(helper.base) === baseText(asked.base) &&
					actor.at - helper.createdAt < SAME_START &&
					!helper.archived &&
					helper.endAskedAt === null &&
					helper.life._tag !== "NotStarted" &&
					!isOver(helper.life),
			)
		},

		/** The session, where it may start a helper now; refused in words where it may not. */
		lead: (id: string, actor: Actor): Lead => {
			const session = leading(id, actor)
			const [kept] = rows(
				sql,
				Schema.Struct({ agent: Schema.NullOr(Schema.String) }),
				"SELECT agent FROM code_sessions WHERE id = ?",
				id,
			)
			const agent = kept?.agent ?? null
			const machine = machines.of(session.owner).find((each) => each.id === session.machine)
			if (machine === undefined || agent === null) {
				throw refusal("NotAllowedHere", "A session starts others only on its person's own machine.")
			}
			if (isBefore(machine.connector ?? "0.0.0", HELPERS_CONNECTOR)) {
				throw refusal(
					"NotAllowedHere",
					`kira's connector on ${machine.name} is too old to start a session from a session. Its person updates it there.`,
				)
			}
			const options = optionsOf(id)
			if (options === null) {
				throw refusal(
					"NotAllowedHere",
					"kira does not know yet how this session's agent works. Ask again in a minute.",
				)
			}
			roomIn(id)
			return { session, machine, agent, options }
		},

		/**
		 * The helper a session would say something to: one it started itself, and no other. `asLead` is
		 * whether it works as that one does now. Its person may have moved either since, and what may do
		 * more than its starter is told nothing by it without their yes.
		 */
		helper: (id: string, lead: string, actor: Actor) => {
			leading(lead, actor)
			const session = code.get(id)
			if (session === undefined || session.startedBy !== lead) {
				throw refusal("NotAllowedHere", "A session says something only to the ones it started.")
			}
			// one at rest goes to work on what it is told
			if (stateIn(session.life) === "idle") {
				roomIn(lead)
			}
			const [own, its] = [optionsOf(lead), optionsOf(id)]
			return {
				session,
				asLead: own !== null && its !== null && freedomIn(own) === freedomIn(its),
			}
		},

		/** The bot a session's words are its: its machine's, which its key acts as. */
		botOf: (id: string): string | undefined =>
			rows(
				sql,
				Schema.Struct({ bot: Schema.NullOr(Schema.String) }),
				"SELECT m.bot FROM code_sessions s JOIN machines m ON m.id = s.machine WHERE s.id = ?",
				id,
			)[0]?.bot ?? undefined,

		/** Whether a helper's starter is still there to be told how it stands. */
		hears: (lead: string): boolean => {
			const session = code.get(lead)
			return (
				session !== undefined &&
				!session.archived &&
				!isOver(session.life) &&
				session.endAskedAt === null
			)
		},
	}
}
