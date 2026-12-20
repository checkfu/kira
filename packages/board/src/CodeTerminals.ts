import { Schema } from "effect"
import type { CodeSession, CodeTerminal, makeCodeSessions } from "./CodeSessions.ts"
import { ExtraState, ExtraTerminal, MachineTool, TerminalAddress } from "./MachineWords.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// The terminals a session on a machine has besides its agent's: a shell where it works, or another
// agent there. The session's own terminal stays on the session, and nothing here moves how the
// session stands or ends it.
//
// A row is what its owner wants and what the machine last said of it. It says only what is true now,
// so it goes when the terminal is over, writes no history and is in no backup.

/** TERMINALS_A_SESSION: the most terminals a session has besides its agent's. */
export const TERMINALS_A_SESSION = 8

/** One of them as a page shows it: what its machine is told, and what it is called. */
export const SessionTerminal = Schema.Struct({
	...ExtraTerminal.fields,
	title: Schema.String,
})
export type SessionTerminal = typeof SessionTerminal.Type

export const NewSessionTerminal = Schema.Struct({
	id: Id,
	/** The coding tool to run in it; null for the owner's own shell. */
	tool: Schema.NullOr(MachineTool),
})
export type NewSessionTerminal = typeof NewSessionTerminal.Type

const Row = Schema.Struct({
	id: Schema.String,
	tool: Schema.NullOr(MachineTool),
	title: Schema.String,
	terminal: Schema.NullOr(TerminalAddress),
	state: Schema.NullOr(ExtraState),
	closeAskedAt: Schema.NullOr(Schema.Int),
})

const TITLES = {
	"claude-code": "Claude Code",
	codex: "Codex",
	acp: "Agent (ACP)",
	other: "Other command",
} satisfies Readonly<Record<MachineTool, string>>
/** What a new one is called: its tool, or "Terminal", numbered past the ones already called that. */
const titled = (tool: MachineTool | null, taken: ReadonlyArray<string>, agent: string): string => {
	const name = tool === null ? "Terminal" : TITLES[tool]
	// the session's own agent is the first of its tool
	const used = new Set(tool !== null && tool === agent ? [...taken, name] : taken)
	if (!used.has(name)) {
		return name
	}
	let number = 2
	while (used.has(`${name} ${number}`)) {
		number += 1
	}
	return `${name} ${number}`
}

/** A session that goes, and the machine it is on. */
interface Going {
	readonly machine: string
	readonly of: CodeSession
}

export const makeCodeTerminals = (
	sql: Sql,
	records: Records,
	code: Pick<ReturnType<typeof makeCodeSessions>, "get" | "steered" | "terminalOf">,
) => {
	const of = (session: string): ReadonlyArray<SessionTerminal> =>
		rows(
			sql,
			Row,
			`SELECT id, tool, title, terminal, state, close_asked_at AS closeAskedAt
			FROM code_terminals WHERE session = ? ORDER BY created_at, id`,
			session,
		).map(({ closeAskedAt, ...row }) => ({ ...row, closing: closeAskedAt !== null }))
	const one = (session: string, id: string) => of(session).find((each) => each.id === id)
	const remove = (id: string) => {
		records.beat()
		sql.run("DELETE FROM code_terminals WHERE id = ?", id)
	}
	/** The session, for who may type in it and while it goes: the rule its own terminal has. */
	const going = (session: string, actor: Actor): Going => {
		const { machine, over } = code.steered(
			session,
			actor,
			"Its terminal is not open yet. Open another once it is.",
		)
		const found = code.get(session)
		if (over || found === undefined || found.endAskedAt !== null) {
			throw refusal("NotAllowedHere", "This session has ended, so it opens no more terminals.")
		}
		return { machine, of: found }
	}

	return {
		of,

		/** How many each of these sessions has; one with none is left out. */
		counts: (sessions: ReadonlyArray<string>): ReadonlyMap<string, number> =>
			sessions.length === 0
				? new Map()
				: new Map(
						rows(
							sql,
							Schema.Struct({ session: Schema.String, many: Schema.Int }),
							"SELECT session, count(*) AS many FROM code_terminals GROUP BY session",
						).flatMap(({ session, many }) =>
							sessions.includes(session) ? [[session, many] as const] : [],
						),
					),

		/** Its owner wants another. The same id asked for again is the same one. */
		add: ({ id, tool }: NewSessionTerminal, session: string, actor: Actor, at: number): string => {
			const { machine, of: found } = going(session, actor)
			const before = of(session)
			if (before.some((each) => each.id === id)) {
				return machine
			}
			if (before.length >= TERMINALS_A_SESSION) {
				throw refusal(
					"TooMany",
					`A session has ${TERMINALS_A_SESSION} terminals beside its agent's at most. Close one first.`,
				)
			}
			if (
				rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM code_terminals WHERE id = ?",
					id,
				).length > 0
			) {
				throw refusal("IdTaken")
			}
			records.beat()
			sql.run(
				"INSERT INTO code_terminals (id, session, role, tool, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
				id,
				session,
				tool === null ? "shell" : "agent",
				tool,
				titled(
					tool,
					before.map((each) => each.title),
					found.harness,
				),
				at,
				at,
			)
			return machine
		},

		/**
		 * Its owner closes one. Kept until its machine says it is over, so a machine that is away
		 * hears it when it is back. One that never started has nothing to close there.
		 */
		close: (id: string, session: string, actor: Actor, at: number): string => {
			const { machine } = code.steered(session, actor)
			const found = one(session, id)
			if (found?.state === "failed") {
				remove(id)
			} else if (found?.closing === false) {
				records.beat()
				sql.run(
					"UPDATE code_terminals SET close_asked_at = ?, updated_at = ? WHERE id = ?",
					at,
					at,
					id,
				)
			}
			return machine
		},

		/**
		 * Its machine says where one is and how it stands; the caller has checked the session is that
		 * machine's. One that is over goes. A word on one that is gone already changes nothing: the
		 * machine reads that at its next look.
		 */
		told: (
			id: string,
			session: string,
			terminal: string | null,
			state: ExtraState,
			at: number,
		): void => {
			const found = one(session, id)
			if (found === undefined) {
				return
			}
			if (state === "ended") {
				remove(id)
				return
			}
			if (found.terminal !== terminal || found.state !== state) {
				records.beat()
				sql.run(
					"UPDATE code_terminals SET terminal = ?, state = ?, updated_at = ? WHERE id = ?",
					terminal,
					state,
					at,
					id,
				)
			}
		},

		/** The way to one, for whoever may open the session's own terminal, typing where they may there. */
		reach: (id: string, session: string, actor: Actor): CodeTerminal => {
			const own = code.terminalOf(session, actor)
			const found = one(session, id)
			if (found === undefined) {
				throw refusal("NotFound", "This terminal is closed.")
			}
			if (found.terminal === null) {
				throw refusal("Unavailable", "This terminal is still starting.")
			}
			return { ...own, terminal: found.terminal }
		},
	}
}
