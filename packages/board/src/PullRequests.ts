import { Schema } from "effect"
import { branchOf } from "./CodeSessions.ts"
import type { Issue, Status } from "./Issues.ts"
import { isRefused } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor, Change } from "./Values.ts"

// Pull requests on a project's repository, as the code host tells of them, and
// the moves they make: one whose body says it fixes an issue moves that issue
// forward when it opens and when it merges. Never backward, never out of triage,
// never a finished issue; a move names the status it expects, and an issue a
// person moved since the pull request opened is left as they put it.

/** The code host, as history names what it did. */
export const GITHUB = "github"

/** Who writes what the code host said: the host itself, never a person or a bot. */
export const githubActor = (at: number): Actor => ({
	by: GITHUB,
	kind: "system",
	for: null,
	door: "system",
	at,
})

export const PullRequestState = Schema.Literals(["open", "merged", "closed"])
export type PullRequestState = typeof PullRequestState.Type

/** A pull request as Kira keeps it. Its title is the code host's words: from outside. */
export const PullRequest = Schema.Struct({
	id: Schema.String,
	/** owner/name */
	repo: Schema.String,
	number: Schema.Int,
	title: Schema.String,
	url: Schema.String,
	state: PullRequestState,
	/** the coding session whose branch it is, when it is one */
	session: Schema.NullOr(Schema.String),
	/** what it says is always from outside: its author is whoever the code host let write */
	outside: Schema.Literal(true),
})
export type PullRequest = typeof PullRequest.Type

/** What the code host said of a pull request. Its title, body and branch are outside text. */
export interface PullRequestSeen {
	/** owner/name, as the host spells it */
	readonly repo: string
	readonly number: number
	readonly title: string
	readonly url: string
	readonly state: PullRequestState
	readonly body: string
	/** the branch it is from */
	readonly branch: string
}

/** The statuses a pull request's opening moves on to in progress. */
const OPENS: ReadonlyArray<Status> = ["backlog", "todo"]
/** The statuses its merging moves on to done. */
const MERGES: ReadonlyArray<Status> = ["backlog", "todo", "in_progress", "in_review"]

/** "Fixes KIR-12", "closes kir-3", "Resolved: KIR-4": the key's letters and number. */
const FIXES = /\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\b[\s:]+([a-z]+)-(\d+)\b/giu

/** The numbers of the issues a body says it fixes, under this workspace's prefix only. */
export const fixedIn = (body: string, prefix: string): ReadonlyArray<number> => [
	...new Set(
		[...body.matchAll(FIXES)].flatMap((match) =>
			match[1]?.toUpperCase() === prefix.toUpperCase() ? [Number(match[2])] : [],
		),
	),
]

/** The session a branch is, when it is one's own (CodeSessions' branchOf) and that session is here. */
const sessionOf = (branch: string, exists: (id: string) => boolean): string | null => {
	const id = branch.startsWith(branchOf("")) ? branch.slice(branchOf("").length) : ""
	return /^[0-9a-z_]{1,64}$/u.test(id) && exists(id) ? id : null
}

const Row = Schema.Struct({
	id: Schema.String,
	repo: Schema.String,
	number: Schema.Int,
	title: Schema.String,
	url: Schema.String,
	state: PullRequestState,
	session: Schema.NullOr(Schema.String),
	openedAt: Schema.Int,
})
const COLUMNS = "id, repo, number, title, url, state, session, opened_at AS openedAt"

const shown = ({ openedAt: _, ...row }: typeof Row.Type): PullRequest => ({ ...row, outside: true })

export const makePullRequests = (
	sql: Sql,
	board: {
		/** the standing projects' repositories, as owner/name */
		readonly projectsOn: (repo: string) => ReadonlyArray<string>
		readonly prefix: () => string
		readonly issueByNumber: (number: number) => Issue | undefined
		readonly issueHistory: (id: string) => ReadonlyArray<Change>
		readonly moveIssue: (id: string, was: Status, to: Status, actor: Actor, key: string) => void
		readonly sessionExists: (id: string) => boolean
		readonly beat: () => void
	},
) => {
	const read = (id: string) =>
		rows(sql, Row, `SELECT ${COLUMNS} FROM code_changes WHERE id = ?`, id)[0]
	return {
		/**
		 * What the code host said of a pull request. On a repository no
		 * project has, it is not kept and moves nothing. Said again, nothing
		 * moves twice: each move is keyed by the pull request, its state and
		 * the issue. Answers the moves made.
		 */
		seen: (
			given: PullRequestSeen,
			at: number,
		): ReadonlyArray<{ readonly issue: string; readonly to: Status }> =>
			sql.atomically(() => {
				const repo = given.repo.toLowerCase()
				const projects = board.projectsOn(repo)
				if (projects.length === 0) {
					return []
				}
				const id = `${repo}#${given.number}`
				const before = read(id)
				const session = sessionOf(given.branch, board.sessionExists)
				const openedAt = before?.openedAt ?? at
				sql.run(
					`INSERT INTO code_changes (id, repo, number, title, url, state, session, opened_at, at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
					ON CONFLICT (id) DO UPDATE SET title = excluded.title, url = excluded.url,
						state = excluded.state, session = excluded.session, at = excluded.at`,
					id,
					repo,
					given.number,
					given.title.slice(0, 300),
					given.url.slice(0, 500),
					given.state,
					session,
					openedAt,
					at,
				)
				// the issues it fixes, as its body says now: standing ones, in a project on this repository
				const fixed = fixedIn(given.body, board.prefix()).flatMap((number) => {
					const issue = board.issueByNumber(number)
					return issue !== undefined &&
						!issue.archived &&
						issue.project !== null &&
						projects.includes(issue.project)
						? [issue]
						: []
				})
				sql.run("DELETE FROM code_change_fixes WHERE change = ?", id)
				for (const issue of fixed) {
					sql.run("INSERT INTO code_change_fixes (change, issue) VALUES (?, ?)", id, issue.id)
				}
				board.beat()
				const target: Status | undefined =
					given.state === "open" ? "in_progress" : given.state === "merged" ? "done" : undefined
				const from = given.state === "open" ? OPENS : MERGES
				if (target === undefined) {
					return []
				}
				return fixed.flatMap((issue) => {
					if (!from.includes(issue.status)) {
						return []
					}
					// a person who moved it since the pull request opened has the last word
					const moved = board
						.issueHistory(issue.id)
						.some(
							(line) => line.field === "status" && line.kind !== "system" && line.at >= openedAt,
						)
					if (moved) {
						return []
					}
					try {
						board.moveIssue(
							issue.id,
							issue.status,
							target,
							githubActor(at),
							`github:${id}:${given.state}:${issue.id}`,
						)
					} catch (error) {
						// a move the board will not make is left, as a person's would be
						if (isRefused(error)) {
							return []
						}
						throw error
					}
					return [{ issue: issue.id, to: target }]
				})
			}),

		/** The pull requests that say they fix an issue, newest first. */
		fixing: (issue: string): ReadonlyArray<PullRequest> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM code_changes
				WHERE id IN (SELECT change FROM code_change_fixes WHERE issue = ?)
				ORDER BY opened_at DESC, id DESC LIMIT 20`,
				issue,
			).map(shown),

		/** The pull requests from a coding session's branch, newest first. */
		ofSession: (session: string): ReadonlyArray<PullRequest> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM code_changes WHERE session = ? ORDER BY opened_at DESC, id DESC LIMIT 20`,
				session,
			).map(shown),
	}
}
