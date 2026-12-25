import { Option, Schema } from "effect"
import type { makeCodeSessions } from "./CodeSessions.ts"
import type { makeProjects } from "./Projects.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { LOOKS_ONLY } from "./People.ts"
import { isKeptPort, RunStands } from "./RunWords.ts"
import type { RunShown, RunState, RunWanted } from "./RunWords.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// A project's run script on the machine a session works on (RunWords.ts). A session has one run at
// most, so its row is the session's: what its owner wants, and what the machine last said of it.
//
// It says what is so now and is in no backup. A row goes when its run was stopped; one whose script
// ended by itself stays until the next, so its owner can read why.

export const NewRun = Schema.Struct({ id: Id })

/** The line of a session's history an agent's start or stop of a run leaves. */
const RAN = "run"

/** What an agent asks of a session's run. `can`: as for `start`. */
export type RunAsked =
	| { readonly do: "start"; readonly id: string; readonly can: boolean }
	| { readonly do: "stop" }

const Row = Schema.Struct({
	id: Schema.String,
	state: Schema.String,
	stopAskedAt: Schema.NullOr(Schema.Int),
	shared: Schema.Int,
})
const readState = Schema.decodeUnknownOption(Schema.fromJsonString(RunStands))
const SENT: RunStands = { _tag: "Sent" }

export const makeCodeScriptRuns = (
	sql: Sql,
	records: Records,
	code: Pick<ReturnType<typeof makeCodeSessions>, "get" | "steered" | "sayable">,
	projects: Pick<ReturnType<typeof makeProjects>, "get">,
	/** whether a person may type on a machine: its owner, and nobody else */
	steers: (machine: string, actor: Actor) => boolean,
	/** whether this address does work here now: a member, and no viewer */
	works: (email: string) => boolean,
) => {
	const of = (session: string) => {
		const [row] = rows(
			sql,
			Row,
			"SELECT id, state, stop_asked_at AS stopAskedAt, shared FROM code_script_runs WHERE session = ?",
			session,
		)
		return row === undefined
			? null
			: {
					id: row.id,
					stopping: row.stopAskedAt !== null,
					shared: row.shared === 1,
					// of one that can't be read, the machine says again how it stands
					state: Option.getOrElse(readState(row.state), () => SENT),
				}
	}
	const remove = (id: string) => {
		records.beat()
		sql.run("DELETE FROM code_script_runs WHERE id = ?", id)
	}
	const projectOf = (session: string) => {
		const project = code.get(session)?.project ?? null
		return project === null ? undefined : projects.get(project)
	}

	/** The session whose run goes on the same machine, where the project has one at a time. */
	const insteadOf = (session: string): RunShown["instead"] => {
		const machine = code.get(session)?.machine ?? null
		const project = projectOf(session)
		if (machine === null || project?.run_alone !== "yes") {
			return null
		}
		const [other] = rows(
			sql,
			Schema.Struct({ id: Schema.String, title: Schema.String }),
			`SELECT s.id, s.title FROM code_script_runs r JOIN code_sessions s ON s.id = r.session
			WHERE s.machine = ? AND s.project = ? AND s.id <> ? AND r.stop_asked_at IS NULL
				AND json_extract(r.state, '$._tag') IN ('Sent', 'Going')
			ORDER BY r.created_at DESC LIMIT 1`,
			machine,
			project.id,
			session,
		)
		return other ?? null
	}

	/** Refuses a start that can't be, in words; false for one asked for before under the same id. */
	const startable = (session: string, id: string, can: boolean): boolean => {
		const before = of(session)
		if (before?.id === id) {
			return false
		}
		if (before !== null && before.state._tag !== "Over") {
			throw refusal("Changed", "It runs already. Stop it first.")
		}
		if ((projectOf(session)?.run_script ?? null) === null) {
			throw refusal("NotAllowedHere", "This project has no run script. Add one on its page.")
		}
		if (!can) {
			throw refusal(
				"Unavailable",
				"Its machine isn't connected, or its connector is from before kira showed what a run writes. Update it there.",
			)
		}
		if (
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM code_script_runs WHERE id = ?",
				id,
			).length > 0
		) {
			throw refusal("IdTaken")
		}
		return true
	}
	const begin = (session: string, id: string, at: number) =>
		sql.atomically(() => {
			records.beat()
			sql.run("DELETE FROM code_script_runs WHERE session = ?", session)
			sql.run(
				"INSERT INTO code_script_runs (session, id, state, created_at) VALUES (?, ?, ?, ?)",
				session,
				id,
				JSON.stringify(SENT),
				at,
			)
		})
	/** Asks for its end; one that is over already is put out of sight. */
	const halt = (session: string, id: string, at: number) => {
		const run = of(session)
		if (run?.id === id && run.state._tag === "Over") {
			remove(id)
		} else if (run?.id === id && !run.stopping) {
			records.beat()
			sql.run("UPDATE code_script_runs SET stop_asked_at = ? WHERE id = ?", at, id)
		}
	}
	/** Refuses, in words, what an agent may not have done in its person's session. */
	const askable = (session: string, want: RunAsked, actor: Actor) => {
		code.sayable(session, actor)
		if ((code.get(session)?.machine ?? null) === null) {
			throw refusal(
				"NotAllowedHere",
				"This session is on kira's host, where a project's run script can't be run yet.",
			)
		}
		if (want.do === "start") {
			startable(session, want.id, want.can)
		} else if (of(session) === null) {
			throw refusal("NotFound", "Nothing runs in this session.")
		}
	}

	/** Whether a run in this session is this person's own: they started the session, on their machine. */
	const isTheirs = (session: string, actor: Actor): boolean => {
		const found = code.get(session)
		return (
			actor.kind === "person" &&
			found !== undefined &&
			found.machine !== null &&
			found.owner === actor.by &&
			steers(found.machine, actor)
		)
	}

	return {
		askable,

		/**
		 * The machine a run is on, for someone who may look at its app there: its owner, on any port the
		 * run listens on; and, where its owner shares it, every member, on the ports kept for it alone.
		 * Never a viewer, though it be their own: what is pressed in an app acts on its owner's computer.
		 * `picked`: the port is another than those. The machine checks the port once more.
		 */
		viewable: (
			session: string,
			id: string,
			{ port, picked }: { readonly port: number; readonly picked: boolean },
			actor: Actor,
		): string => {
			if (actor.kind !== "person" || !works(actor.by)) {
				throw refusal("NotYours", LOOKS_ONLY)
			}
			const found = code.get(session)
			// its machine may not have heard yet that an archived session's run is to stop
			const machine = found === undefined || found.archived ? null : found.machine
			const run = of(session)
			const mine = isTheirs(session, actor)
			if (machine === null || run?.id !== id) {
				throw refusal("NotFound", "That run is over. Open the preview from its session again.")
			}
			if (!mine && !run.shared) {
				throw refusal("NotYours", "Whoever runs this has not shared it with members.")
			}
			if (run.state._tag !== "Going" || run.stopping) {
				throw refusal("NotAllowedHere", "The app is not running now.")
			}
			if (!isKeptPort(run.state.port, port) && !(mine && picked)) {
				throw refusal("NotAllowedHere", "Only a port kept for this session is shown.")
			}
			return machine
		},

		/** Its owner lets members open its app, or no more. */
		share: (session: string, id: string, shared: boolean, actor: Actor): void => {
			code.steered(session, actor)
			if (of(session)?.id !== id) {
				throw refusal("NotFound", "That run is over.")
			}
			records.beat()
			sql.run("UPDATE code_script_runs SET shared = ? WHERE id = ?", shared ? 1 : 0, id)
		},

		/**
		 * Members open no app on a machine that was revoked, by its owner's hand or as they were
		 * lowered or removed: nobody could turn its sharing off after.
		 */
		unshareOn: (machine: string): void => {
			records.beat()
			sql.run(
				`UPDATE code_script_runs SET shared = 0
				WHERE shared = 1 AND session IN (SELECT id FROM code_sessions WHERE machine = ?)`,
				machine,
			)
		},

		/**
		 * An agent has it started or stopped in a session of the person it acts for, and the session's
		 * history says so. The script still runs only as its machine's owner allowed it there.
		 */
		asked: (session: string, want: RunAsked, actor: Actor, key: string): void => {
			records.once(key, () => {
				askable(session, want, actor)
				const run = of(session)
				if (want.do === "start") {
					begin(session, want.id, actor.at)
				} else if (run !== null) {
					halt(session, run.id, actor.at)
				}
				const now = want.do === "start" ? "started" : "stopped"
				records.noted("code_session", session, RAN, null, now, actor, key)
				return session
			})
		},

		/** The sessions whose machine has yet to hear of a start or a stop, by what it is to hear. */
		unheard: () =>
			rows(
				sql,
				Schema.Struct({ machine: Schema.String, run: Schema.String, stopping: Schema.Int }),
				`SELECT s.machine, r.id AS run, r.stop_asked_at IS NOT NULL AS stopping
				FROM code_script_runs r CROSS JOIN code_sessions s ON s.id = r.session
				WHERE s.machine IS NOT NULL
					AND (json_extract(r.state, '$._tag') = 'Sent' OR r.stop_asked_at IS NOT NULL)`,
			).map(({ machine, run, stopping }) => ({ machine, what: `${run}:${stopping}` })),

		/** Every run on a machine, and whether members may open its app. */
		sharing: () =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String, machine: Schema.String, shared: Schema.Int }),
				`SELECT r.id, s.machine, r.shared
				FROM code_script_runs r CROSS JOIN code_sessions s ON s.id = r.session
				WHERE s.machine IS NOT NULL`,
			),

		/** What its machine is told of a session's run; null for a session with none. */
		wanted: (session: string): RunWanted | null => {
			const run = of(session)
			if (run === null) {
				return null
			}
			const project = projectOf(session)
			return {
				id: run.id,
				stopping: run.stopping,
				state: run.state,
				script: project?.run_script ?? null,
				alone: project?.run_alone === "yes",
			}
		},

		/**
		 * Its owner starts it. The same id asked for again is the same run, and one that is over makes
		 * way. Answers the machine to tell. `can`: that machine is connected, and its connector knows of runs.
		 */
		start: (session: string, id: string, actor: Actor, at: number, can: boolean): string => {
			const { machine, over } = code.steered(
				session,
				actor,
				"Its agent has not started yet. Run this once it has.",
			)
			if (over || (code.get(session)?.endAskedAt ?? null) !== null) {
				throw refusal("NotAllowedHere", "This session has ended, so nothing is run in it.")
			}
			if (startable(session, id, can)) {
				begin(session, id, at)
			}
			return machine
		},

		/**
		 * Its owner stops it. Kept until its machine says it is over, so one that is away hears it when
		 * it is back. One that is over already is put out of sight. Another run's id changes nothing.
		 */
		stop: (session: string, id: string, actor: Actor, at: number): string => {
			const { machine } = code.steered(session, actor)
			halt(session, id, at)
			return machine
		},

		/** Its machine says how one stands; the caller has checked the session is that machine's. */
		told: (session: string, id: string, state: RunState): void => {
			const run = of(session)
			if (run?.id !== id) {
				return
			}
			// stopped is what was wanted, so there is nothing to say of it
			if (state._tag === "Over" && (state.why === "stopped" || run.stopping)) {
				remove(id)
				return
			}
			const text = JSON.stringify(state)
			if (JSON.stringify(run.state) !== text) {
				records.beat()
				sql.run("UPDATE code_script_runs SET state = ? WHERE id = ?", text, id)
			}
		},

		/**
		 * How it stands, for a page. What it wrote may quote a file of its person's computer, so once it
		 * is kept here only they are answered it.
		 */
		shown: (session: string, actor: Actor, away: boolean): RunShown => {
			const found = code.get(session)
			if (found === undefined || found.machine === null) {
				throw refusal("NotFound")
			}
			const yours = isTheirs(session, actor)
			const stands = of(session)
			// a viewer opens no app through kira, though it be their own: to them none is shared, or
			// shown on another device
			const run = stands && { ...stands, shared: stands.shared && works(actor.by) }
			return {
				script: projectOf(session)?.run_script ?? null,
				run:
					run === null || run.state._tag !== "Over" || yours
						? run
						: { ...run, state: { ...run.state, output: "" } },
				instead: insteadOf(session),
				yours,
				away: away && works(actor.by),
			}
		},
	}
}
