import { Effect, Schema } from "effect"
import { branchOf } from "./CodeSessions.ts"
import { IssueRef } from "./Issues.ts"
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

/** How one check on a pull request's head stands. */
export const CheckState = Schema.Literals(["passed", "failed", "running"])
export type CheckState = typeof CheckState.Type

/** The most checks a pull request lists. */
export const CHECKS_SHOWN = 50

/** The checks the code host ran on a pull request's head, and how they stand together. */
export const Checks = Schema.Struct({
	/** failing if any failed, running while any runs, passing once all passed */
	state: Schema.Literals(["passing", "failing", "running"]),
	/** each by its name, which is the code host's words: from outside */
	runs: Schema.Array(
		Schema.Struct({ name: Schema.String, state: CheckState, url: Schema.NullOr(Schema.String) }),
	),
})
export type Checks = typeof Checks.Type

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
	/** the checks on its head, once the code host told of one; null before */
	checks: Schema.NullOr(Checks).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** what it says is always from outside: its author is whoever the code host let write */
	outside: Schema.Literal(true),
})
export type PullRequest = typeof PullRequest.Type

/** How many open pull requests Reviews shows: the newest. */
export const REVIEWS_SHOWN = 100

/** An open pull request waiting on a person, with the issues it says it fixes. */
export const Review = Schema.Struct({
	pullRequest: PullRequest,
	/** as they stand; one purged since is left out */
	fixes: Schema.Array(IssueRef),
})
export type Review = typeof Review.Type

/** What the code host said of one check run. Its name is outside text. */
export interface CheckSeen {
	/** owner/name, as the host spells it */
	readonly repo: string
	/** the commit it ran on */
	readonly sha: string
	readonly name: string
	/** queued, in_progress, completed, and the like */
	readonly status: string
	/** once completed: success, failure, neutral, skipped, cancelled, timed_out, action_required */
	readonly conclusion: string | null
	/** where the code host shows it */
	readonly url: string | null
}

/** How a check stands from what the code host said of it. */
export const checkState = (status: string, conclusion: string | null): CheckState =>
	status !== "completed"
		? "running"
		: conclusion === "success" || conclusion === "neutral" || conclusion === "skipped"
			? "passed"
			: "failed"

/** An address on the code host itself, or nothing: a check's link is shown only if it goes there. */
const onGitHub = (url: string | null): string | null =>
	url !== null && url.startsWith("https://github.com/") ? url.slice(0, 500) : null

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
	/** the commit at its head, when the host said */
	readonly head?: string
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
	/** The checks on a pull request's head, once there is one. */
	const checksOf = (change: string): Checks | null => {
		const runs = rows(
			sql,
			Schema.Struct({
				name: Schema.String,
				status: Schema.String,
				conclusion: Schema.NullOr(Schema.String),
				url: Schema.NullOr(Schema.String),
			}),
			`SELECT name, status, conclusion, url FROM code_change_checks
			WHERE change = ? AND sha = (SELECT head FROM code_changes WHERE id = ?)
			ORDER BY name LIMIT ${CHECKS_SHOWN}`,
			change,
			change,
		).map((run) => ({
			name: run.name,
			state: checkState(run.status, run.conclusion),
			url: run.url,
		}))
		if (runs.length === 0) {
			return null
		}
		const states = new Set(runs.map((run) => run.state))
		return {
			state: states.has("failed") ? "failing" : states.has("running") ? "running" : "passing",
			runs,
		}
	}
	const shown = ({ openedAt: _, ...row }: typeof Row.Type): PullRequest => ({
		...row,
		checks: checksOf(row.id),
		outside: true,
	})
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
				const head =
					given.head !== undefined && /^[0-9a-f]{40}$/u.test(given.head) ? given.head : null
				sql.run(
					`INSERT INTO code_changes (id, repo, number, title, url, state, session, opened_at, at, head, merged_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'merged' THEN ? END)
					ON CONFLICT (id) DO UPDATE SET title = excluded.title, url = excluded.url,
						state = excluded.state, session = excluded.session, at = excluded.at,
						head = coalesce(excluded.head, head), merged_at = coalesce(merged_at, excluded.merged_at)`,
					id,
					repo,
					given.number,
					given.title.slice(0, 300),
					given.url.slice(0, 500),
					given.state,
					session,
					openedAt,
					at,
					head,
					given.state,
					at,
				)
				// a new head: checks on the old one are not its checks
				if (head !== null) {
					sql.run("DELETE FROM code_change_checks WHERE change = ? AND sha != ?", id, head)
				}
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

		/**
		 * What the code host said of a check run: kept on each pull request on
		 * that repository whose head it ran on, as a reading. One on another
		 * commit, or a repository no project has, is not kept. Answers how many
		 * pull requests it was kept on.
		 */
		checked: (given: CheckSeen, at: number): number =>
			sql.atomically(() => {
				const repo = given.repo.toLowerCase()
				if (board.projectsOn(repo).length === 0 || !/^[0-9a-f]{40}$/u.test(given.sha)) {
					return 0
				}
				const changes = rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM code_changes WHERE repo = ? AND head = ?",
					repo,
					given.sha,
				)
				for (const change of changes) {
					sql.run(
						`INSERT INTO code_change_checks (change, name, sha, status, conclusion, url, at)
						VALUES (?, ?, ?, ?, ?, ?, ?)
						ON CONFLICT (change, name) DO UPDATE SET sha = excluded.sha, status = excluded.status,
							conclusion = excluded.conclusion, url = excluded.url, at = excluded.at
						WHERE excluded.at >= code_change_checks.at`,
						change.id,
						given.name.slice(0, 200),
						given.sha,
						given.status.slice(0, 40),
						given.conclusion === null ? null : given.conclusion.slice(0, 40),
						onGitHub(given.url),
						at,
					)
				}
				if (changes.length > 0) {
					board.beat()
				}
				return changes.length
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

		/**
		 * The open pull requests on the workspace's repositories, newest first,
		 * each with the issues it says it fixes: what waits on a person. The
		 * newest REVIEWS_SHOWN.
		 */
		open: (): ReadonlyArray<Review> => {
			const open = rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM code_changes WHERE state = 'open'
				ORDER BY opened_at DESC, id DESC LIMIT ${REVIEWS_SHOWN}`,
			)
			const fixes = new Map<string, Array<IssueRef>>()
			for (const row of rows(
				sql,
				Schema.Struct({ change: Schema.String, ...IssueRef.fields }),
				`SELECT f.change, i.id, i.number, i.title FROM code_change_fixes f
				JOIN issues i ON i.id = f.issue
				WHERE f.change IN (SELECT id FROM code_changes WHERE state = 'open'
					ORDER BY opened_at DESC, id DESC LIMIT ${REVIEWS_SHOWN})
				ORDER BY i.number`,
			)) {
				const { change, ...issue } = row
				fixes.set(change, [...(fixes.get(change) ?? []), issue])
			}
			return open.map((row) => ({ pullRequest: shown(row), fixes: fixes.get(row.id) ?? [] }))
		},

		/** How many pull requests the code host has told of, open or not. */
		told: (): number =>
			rows(sql, Schema.Struct({ n: Schema.Int }), "SELECT count(*) AS n FROM code_changes")[0]?.n ??
			0,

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
