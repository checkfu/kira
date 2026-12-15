import { Option, Schema } from "effect"
import type { makeCodeSessions } from "./CodeSessions.ts"
import type { makeProjects } from "./Projects.ts"
import type { Records } from "./Records.ts"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { isSamePlan, SetupAnswer, SetupState } from "./SetupWords.ts"
import type { SetupPlan, SetupShown, SetupWanted } from "./SetupWords.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

// Making a new worktree ready on a machine, before its session's agent starts: what its machine last
// said of it and what the machine's owner answered (SetupWords.ts), both on the session. The plan is
// the project's, read as it is now. The machine keeps what was agreed to on its own disk and checks
// every yes against the text it was given: what is kept here alone never makes it run anything.
//
// Neither is history or in a backup: they say how one start went.

const Row = Schema.Struct({
	setup: Schema.NullOr(Schema.String),
	answer: Schema.NullOr(Schema.String),
})
const readState = Schema.decodeUnknownOption(Schema.fromJsonString(SetupState))
const readAnswer = Schema.decodeUnknownOption(Schema.fromJsonString(SetupAnswer))

/** The machine that waits for the answer. */
interface ToldTo {
	readonly machine: string
}

export const makeCodeSetup = (
	sql: Sql,
	records: Records,
	code: Pick<ReturnType<typeof makeCodeSessions>, "get">,
	projects: Pick<ReturnType<typeof makeProjects>, "get">,
	/** whether a person may type on a machine: its owner, and nobody else */
	steers: (machine: string, actor: Actor) => boolean,
) => {
	/** What is kept; one that can't be read is none, and the machine says it again. */
	const kept = (id: string) => {
		const [row] = rows(
			sql,
			Row,
			"SELECT setup, setup_answer AS answer FROM code_sessions WHERE id = ?",
			id,
		)
		return {
			state: Option.getOrNull(readState(row?.setup)),
			answer: Option.getOrNull(readAnswer(row?.answer)),
		}
	}
	const planOf = (project: string | null): SetupPlan => {
		const found = project === null ? undefined : projects.get(project)
		return { script: found?.setup_script ?? null, copy: found?.copy_files ?? null }
	}
	const onMachine = (id: string) => {
		const session = code.get(id)
		if (session === undefined || session.machine === null) {
			throw refusal("NotFound")
		}
		return { session, machine: session.machine }
	}

	return {
		/** What its machine reads of it, for a session whose agent has not started there. */
		wanted: (id: string): SetupWanted => {
			const { session } = onMachine(id)
			return { plan: planOf(session.project), ...kept(id) }
		},

		/** Its machine says how far it is; the caller has checked the session is that machine's. */
		told: (id: string, state: SetupState): void => {
			const text = JSON.stringify(state)
			if (JSON.stringify(kept(id).state) === text) {
				return
			}
			records.beat()
			sql.run("UPDATE code_sessions SET setup = ? WHERE id = ?", text, id)
		},

		/**
		 * The machine's owner answers, as a person: to the very text that is asked about, or to the run
		 * that failed. Anything that changed since they looked is refused, so they look again.
		 */
		answer: (id: string, answer: SetupAnswer, actor: Actor): ToldTo => {
			personOnly("Machine", actor)
			const { session, machine } = onMachine(id)
			if (session.owner !== actor.by || !steers(machine, actor)) {
				throw refusal("NotYours", "Only the person whose machine this is says what runs on it.")
			}
			const { state } = kept(id)
			if (session.archived || session.life._tag !== "Starting" || state === null) {
				throw refusal("Changed", "This is not asked any more.")
			}
			if (answer._tag === "Yes" || answer._tag === "No") {
				if (state._tag !== "Asks") {
					throw refusal("Changed", "This is not asked any more.")
				}
				if (!isSamePlan(answer.plan, planOf(session.project))) {
					throw refusal("Changed", "It was changed since you read it. Read it again first.")
				}
			} else if (state._tag !== "Failed" || state.run !== answer.run) {
				throw refusal("Changed", "This is not asked any more.")
			}
			records.beat()
			sql.run("UPDATE code_sessions SET setup_answer = ? WHERE id = ?", JSON.stringify(answer), id)
			return { machine }
		},

		/**
		 * How it stands, for a page. What a script wrote may quote a file of its person's computer, so
		 * only they are answered it, as with what their agent asks.
		 */
		shown: (id: string, actor: Actor): SetupShown => {
			const { session, machine } = onMachine(id)
			const isOwner =
				actor.kind === "person" && session.owner === actor.by && steers(machine, actor)
			const { state } = kept(id)
			return {
				state:
					state === null || state._tag === "Asks" || isOwner ? state : { ...state, output: "" },
				asked: isOwner && state?._tag === "Asks" ? planOf(session.project) : null,
				yours: isOwner,
			}
		},
	}
}
