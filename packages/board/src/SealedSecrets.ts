import { Schema } from "effect"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

/**
 * Secrets the server must read back, as sealed text: the board holds no key and can open none. What
 * seals and opens them is the server's (apps/server/src/Sealing.ts). A secret only ever compared is
 * kept as a digest instead, and one the agent service uses goes to its vault.
 */

/** Every secret kept so. No call, screen or agent is given one: a test holds who may name them. */
export type SealedName = "push_keys" | "github_app" | "picture_key" | GitHubPerson

/** A member's own sign-in to GitHub, by their address. */
type GitHubPerson = `github_person:${string}`
const PERSON = "github_person:"
export const gitHubPerson = (email: string): GitHubPerson => `${PERSON}${email}`
/** Every member's own sign-in to GitHub goes with the app they signed in to. */
export const dropGitHubPeople = (sql: Sql): void =>
	sql.run("DELETE FROM workspace_secrets WHERE name GLOB ?", `${PERSON}*`)

const Row = Schema.Struct({ sealed: Schema.String })

export const makeSealedSecrets = (sql: Sql) => ({
	read: (name: SealedName): string | undefined =>
		rows(sql, Row, "SELECT sealed FROM workspace_secrets WHERE name = ?", name)[0]?.sealed,
	keep: (name: SealedName, sealed: string, at: number): void => {
		// sealing takes a moment, in which a person may have been removed: nothing of theirs comes back
		if (
			name.startsWith(PERSON) &&
			!any(
				sql,
				"SELECT 1 FROM people WHERE email = ? AND state = 'active'",
				name.slice(PERSON.length),
			)
		) {
			return
		}
		sql.run(
			`INSERT INTO workspace_secrets (name, sealed, made_at) VALUES (?, ?, ?)
			ON CONFLICT DO UPDATE SET sealed = excluded.sealed, made_at = excluded.made_at`,
			name,
			sealed,
			at,
		)
	},
	drop: (name: SealedName): void => {
		sql.run("DELETE FROM workspace_secrets WHERE name = ?", name)
	},
})
