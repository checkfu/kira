import { Effect, Schema } from "effect"
import { ruleMoves } from "./BuiltInRules.ts"
import type { BuiltInRule, RuleDoes } from "./BuiltInRules.ts"
import type { Happening } from "./AutomationEvents.ts"
import type { EventRow, Happened } from "./Automations.ts"
import { branchOf } from "./CodeSessions.ts"
import { isRefName } from "./SessionBase.ts"
import { IssueRef } from "./Issues.ts"
import type { Issue, Status } from "./Issues.ts"
import { STANDARD_MERGE } from "./PullMerge.ts"
import type { MergeMethod } from "./PullMerge.ts"
import { isRefused, refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor, Change } from "./Values.ts"

// Pull requests on a project's repository, as the code host tells of them, and
// the moves they make: one whose body says it fixes an issue moves that issue as
// the built-in rules say (BuiltInRules.ts): forward when it opens and when it
// merges, unless a person set them otherwise. Never out of triage, never a
// finished issue; a move names the status it expects, and an issue a person
// moved since the pull request opened is left as they put it.

/** The code host, as history names what it did. */
export const GITHUB = "github"

/** Who writes what the code host said: the host itself, never a person or a bot. */
const githubActor = (at: number): Actor => ({
	by: GITHUB,
	kind: "system",
	for: null,
	door: "system",
	at,
})

export const PullRequestState = Schema.Literals(["open", "merged", "closed"])
export type PullRequestState = typeof PullRequestState.Type

/** How one check on a pull request's head stands. */
const CheckState = Schema.Literals(["passed", "failed", "running"])
type CheckState = typeof CheckState.Type

/** The most checks a pull request lists. */
const CHECKS_SHOWN = 50

/** How the checks on a pull request's head stand together: failing if any failed, running while any runs, passing once all passed. */
const ChecksState = Schema.Literals(["passing", "failing", "running"])
type ChecksState = typeof ChecksState.Type

export const Checks = Schema.Struct({
	state: ChecksState,
	/** each by its name, which is the code host's words: from outside */
	runs: Schema.Array(
		Schema.Struct({ name: Schema.String, state: CheckState, url: Schema.NullOr(Schema.String) }),
	),
})
export type Checks = typeof Checks.Type

/** A pull request as kira keeps it. Its title is the code host's words: from outside. */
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

/** How many open pull requests one read lists: those that changed last. */
const PULLS_SHOWN = 100
const readCursor = Schema.decodeUnknownOption(
	Schema.fromJsonString(
		Schema.Struct({
			changedAt: Schema.Int,
			id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
		}),
	),
)

/** What its reviewers say of a pull request together: the last verdict of each who may merge there. */
const PullReviewed = Schema.Literals(["approved", "changes_requested"])
type PullReviewed = typeof PullReviewed.Type

/** A pull request as the page of the open ones lists it, and as its own page is headed. */
export const PullListed = Schema.Struct({
	pullRequest: PullRequest,
	/** who opened it, by the code host's name for them; null where it has not said */
	author: Schema.NullOr(Schema.String),
	/** when it last changed at the code host, or kira last heard of it where the host gave no time */
	changedAt: Schema.Int,
	/** the coding session whose branch it is, when it is one */
	from: Schema.NullOr(
		Schema.Struct({ id: Schema.String, title: Schema.String, owner: Schema.String }),
	),
	/** as they stand; one purged since is left out */
	fixes: Schema.Array(IssueRef),
	/** a project a session can start in to work on it; null where none can */
	startsIn: Schema.NullOr(Schema.String),
	/** what its reviewers say of it, as far as kira was told; null while none approved it or asked for changes */
	review: Schema.NullOr(PullReviewed).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type PullListed = typeof PullListed.Type

/** The open pull request from a session's own branch, as a row of the session says it: where the code host shows it, and how its checks stand. */
export const SessionPull = Schema.Struct({
	/** the coding session whose branch it is from */
	session: Schema.String,
	number: Schema.Int,
	url: Schema.String,
	/** how the checks on its head stand; null before the code host told of any */
	checks: Schema.NullOr(ChecksState),
})
export type SessionPull = typeof SessionPull.Type

/** The most pull requests a start is offered: the newest. */
const STARTS_SHOWN = 100

/** An open pull request a session can start from. Its title, author and branch are the code host's words: from outside. */
export const PullToStart = Schema.Struct({
	number: Schema.Int,
	title: Schema.String,
	/** who opened it, by the code host's name for them; null where it has not said */
	author: Schema.NullOr(Schema.String),
	branch: Schema.String,
	/** its head is in another repository, or may be: the session is given nothing of the project */
	fork: Schema.Boolean,
	/** how the checks on its head stand; null before the code host told of any */
	checks: Schema.NullOr(ChecksState),
})
export type PullToStart = typeof PullToStart.Type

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
	/** read as it stands, not told of as it happened: it starts no automation */
	readonly found?: boolean
}

/** How a check stands from what the code host said of it. */
export const checkState = (status: string, conclusion: string | null): CheckState =>
	status !== "completed"
		? "running"
		: conclusion === "success" || conclusion === "neutral" || conclusion === "skipped"
			? "passed"
			: "failed"

/** An address on the code host itself, or nothing: a check's link is shown only if it goes there. */
export const onGitHub = (url: string | null): string | null =>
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
	/** who opened it, when the host said */
	readonly author?: string
	/** the commit at its head, when the host said */
	readonly head?: string
	/** whether its head is in another repository, when the host said: left out, it is not known */
	readonly fork?: boolean
	/** when the host last changed it, by the host's own clock, when it said: what tells a late delivery */
	readonly told?: number
	/** the host is telling that it was a draft and now asks for a review */
	readonly ready?: boolean
	/** read as it stands, not told of as it happened: it starts no automation and moves no issue */
	readonly found?: boolean
}

/** What happened to a pull request that now stands this way. */
const STANDS_AS = {
	open: "opened",
	merged: "merged",
	closed: "closed",
} as const satisfies Record<PullRequestState, Happening>

/** "Fixes KIR-12", "closes kir-3", "Resolved: KIR-4": the key's letters and number. */
const FIXES = /\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\b[\s:]+([a-z]+)-(\d+)\b/giu

/**
 * The numbers of the issues a body says it fixes, under a prefix this workspace has or had: a
 * pull request written before the prefix changed still fixes its issue.
 */
export const fixedIn = (body: string, has: (letters: string) => boolean): ReadonlyArray<number> => [
	...new Set(
		[...body.matchAll(FIXES)].flatMap((match) =>
			match[1] !== undefined && has(match[1]) ? [Number(match[2])] : [],
		),
	),
]

/** The session a branch is, when it is one's own (CodeSessions' branchOf) and is here, or that went on in it. */
const sessionOf = (branch: string, heldBy: (id: string) => string | null): string | null => {
	const id = branch.startsWith(branchOf("")) ? branch.slice(branchOf("").length) : ""
	return /^[0-9a-z_]{1,64}$/u.test(id) ? heldBy(id) : null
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
	/** when the host had last changed it, as of the newest delivery taken; null before one said */
	toldAt: Schema.NullOr(Schema.Int),
})
const COLUMNS =
	"id, repo, number, title, url, state, session, opened_at AS openedAt, told_at AS toldAt"

/**
 * Whether what the host says now is older than what is kept: deliveries come in no promised order.
 * One that merged stays merged, whatever else is said of it.
 */
const isLate = (given: PullRequestSeen, before: typeof Row.Type | undefined): boolean =>
	before !== undefined &&
	((before.state === "merged" && given.state !== "merged") ||
		(given.told !== undefined && before.toldAt !== null && given.told < before.toldAt))

export const makePullRequests = (
	sql: Sql,
	board: {
		/** the standing projects' repositories, as owner/name */
		readonly projectsOn: (repo: string) => ReadonlyArray<string>
		/** a standing project set up for Code on a repository, as owner/name, when there is one */
		readonly codeOn: (repo: string) => string | undefined
		/** how a project's pull requests are merged; nothing where it never picked */
		readonly mergesBy: (project: string) => MergeMethod | null | undefined
		/** a standing project's repository, as owner/name; nothing where it has none */
		readonly repoOf: (project: string) => string | undefined
		/** Whether letters are a prefix the workspace has or had. */
		readonly hasPrefix: (letters: string) => boolean
		readonly issueByNumber: (number: number) => Issue | undefined
		readonly issueHistory: (id: string) => ReadonlyArray<Change>
		readonly moveIssue: (id: string, was: Status, to: Status, actor: Actor, key: string) => void
		readonly branchHeldBy: (id: string) => string | null
		/** what a built-in rule does for an issue in this project */
		readonly ruleDoes: (rule: BuiltInRule, project: string | null) => RuleDoes
		readonly beat: () => void
		/** Tells automations of what happened to a pull request. */
		readonly happened: (it: Happened) => void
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
	/** What the code host said happened is from outside: anyone it lets write there can cause it. */
	const happened = (
		record: string,
		event: Happening,
		key: string,
		at: number,
		about: EventRow = {},
	) =>
		board.happened({
			on: "pull_request",
			record,
			event,
			key,
			about,
			actor: { ...githubActor(at), outside: true },
		})
	const shown = ({ openedAt: _, toldAt: __, ...row }: typeof Row.Type): PullRequest => ({
		...row,
		checks: checksOf(row.id),
		outside: true,
	})
	/**
	 * Whether another open pull request says it fixes an issue, from this session's branches where one
	 * is named: one closed beside it stops nothing, nor one on a repository no project has any more,
	 * as no news of that one is taken and it would stay open here for good.
	 */
	const fixedElsewhere = (issue: string, change: string, session: string | null = null): boolean =>
		rows(
			sql,
			Schema.Struct({ repo: Schema.String }),
			`SELECT DISTINCT c.repo FROM code_change_fixes AS f JOIN code_changes AS c ON c.id = f.change
			WHERE f.issue = ? AND c.id != ? AND c.state = 'open' AND c.session IS coalesce(?, c.session)`,
			issue,
			change,
			session,
		).some(({ repo }) => board.projectsOn(repo).length > 0)
	/** Whether another of a session's pull requests that fixes an issue merged since one opened, and so waited for it. */
	const mergedBeside = (issue: string, change: string, session: string, openedAt: number) =>
		any(
			sql,
			`SELECT 1 FROM code_change_fixes AS f JOIN code_changes AS c ON c.id = f.change
			WHERE f.issue = ? AND c.id != ? AND c.session = ? AND c.state = 'merged' AND c.merged_at >= ?`,
			issue,
			change,
			session,
			openedAt,
		)
	/**
	 * The rule news of a pull request is for, for one issue's project, and the news' own name in the
	 * key of its move: the same news again moves nothing twice. Closing is news only of one that was
	 * open, and one opened again is news of its own.
	 */
	const ruleFor = (
		given: PullRequestSeen,
		before: PullRequestState | undefined,
		project: string | null,
		at: number,
	): { readonly rule: BuiltInRule; readonly news: string } | undefined => {
		switch (given.state) {
			case "merged":
				return { rule: "pr_merged", news: "merged" }
			case "closed":
				return before === "open" ? { rule: "pr_closed", news: `closed:${at}` } : undefined
			case "open":
				// one nobody set a rule for being ready is still one that is open
				return given.ready === true && board.ruleDoes("pr_ready", project)._tag === "Move"
					? { rule: "pr_ready", news: "ready" }
					: { rule: "pr_opened", news: before === "closed" ? `open:${at}` : "open" }
		}
	}
	/** What the members among its reviewers say of each of these: one who asks for changes outweighs the rest. */
	const reviewsOf = (which: string, args: ReadonlyArray<string | number>) => {
		const last = new Map<string, Map<string, PullReviewed>>()
		for (const { change, author, verdict } of rows(
			sql,
			Schema.Struct({ change: Schema.String, author: Schema.String, verdict: PullReviewed }),
			`SELECT r.change, r.author, r.verdict FROM code_change_comments r
			JOIN code_changes c ON c.id = r.change
			WHERE ${which} AND r.writer = 'member' AND r.verdict IN ('approved', 'changes_requested')
			ORDER BY r.at, r.id`,
			...args,
		)) {
			last.set(change, (last.get(change) ?? new Map<string, PullReviewed>()).set(author, verdict))
		}
		return (change: string): PullReviewed | null => {
			const said = [...(last.get(change)?.values() ?? [])]
			return said.includes("changes_requested") ? "changes_requested" : (said[0] ?? null)
		}
	}
	/** Pull requests as a page shows them, the last changed first: those `which` picks of code_changes, called c. */
	const listing = (
		which: string,
		args: ReadonlyArray<string | number>,
		most: number,
	): Array<PullListed> => {
		const found = rows(
			sql,
			Schema.Struct({
				...Row.fields,
				author: Schema.NullOr(Schema.String),
				changedAt: Schema.Int,
				branch: Schema.NullOr(Schema.String),
				sessionTitle: Schema.NullOr(Schema.String),
				sessionOwner: Schema.NullOr(Schema.String),
			}),
			`SELECT c.id, c.repo, c.number, c.title, c.url, c.state, c.session, c.opened_at AS openedAt,
				c.told_at AS toldAt, c.author, coalesce(c.told_at, c.at) AS changedAt, c.head_branch AS branch,
				s.title AS sessionTitle, s.owner AS sessionOwner
			FROM code_changes c LEFT JOIN code_sessions s ON s.id = c.session
			WHERE ${which} ORDER BY changedAt DESC, c.id DESC LIMIT ${most}`,
			...args,
		)
		const fixes = Map.groupBy(
			rows(
				sql,
				Schema.Struct({ change: Schema.String, ...IssueRef.fields }),
				`SELECT f.change, i.id, i.number, i.title FROM code_change_fixes f
				JOIN issues i ON i.id = f.issue JOIN code_changes c ON c.id = f.change
				WHERE ${which} ORDER BY i.number`,
				...args,
			),
			({ change }) => change,
		)
		const projects = new Map(
			[...new Set(found.map(({ repo }) => repo))].map((repo) => [repo, board.codeOn(repo)]),
		)
		const reviewOf = reviewsOf(which, args)
		return found.map(
			({ author, changedAt, branch, sessionTitle, sessionOwner, ...row }) =>
				({
					pullRequest: shown(row),
					author,
					changedAt,
					from:
						row.session === null || sessionTitle === null || sessionOwner === null
							? null
							: { id: row.session, title: sessionTitle, owner: sessionOwner },
					fixes: (fixes.get(row.id) ?? []).map(({ change: _, ...issue }) => issue),
					startsIn: branch === null ? null : (projects.get(row.repo) ?? null),
					review: reviewOf(row.id),
				}) satisfies PullListed,
		)
	}
	return {
		/**
		 * What the code host said of a pull request. On a repository no
		 * project has, it is not kept and moves nothing. Said again, nothing
		 * moves twice: each move is keyed by the pull request, its state and
		 * the issue. One that comes late, after what was said since, is not taken. Answers the moves made.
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
				if (isLate(given, before)) {
					return []
				}
				const session = sessionOf(given.branch, board.branchHeldBy)
				const openedAt = before?.openedAt ?? at
				const head =
					given.head !== undefined && /^[0-9a-f]{40}$/u.test(given.head) ? given.head : null
				sql.run(
					`INSERT INTO code_changes (id, repo, number, title, url, state, session, opened_at, at, head, merged_at, head_branch, fork, told_at, author)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'merged' THEN ? END, ?, ?, ?, ?)
					ON CONFLICT (id) DO UPDATE SET title = excluded.title, url = excluded.url,
						state = excluded.state, session = excluded.session, at = excluded.at,
						head = coalesce(excluded.head, head), merged_at = coalesce(merged_at, excluded.merged_at),
						head_branch = coalesce(excluded.head_branch, head_branch), fork = coalesce(excluded.fork, fork),
						told_at = coalesce(excluded.told_at, told_at), author = coalesce(excluded.author, author)`,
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
					// outside text: kept only as a name git can be given
					isRefName(given.branch) ? given.branch : null,
					given.fork === undefined ? null : given.fork ? 1 : 0,
					given.told ?? null,
					given.author?.slice(0, 100) ?? null,
				)
				// a new head: checks on the old one are not its checks
				if (head !== null) {
					sql.run("DELETE FROM code_change_checks WHERE change = ? AND sha != ?", id, head)
				}
				// the issues it fixes, as its body says now: standing ones, in a project on this repository
				const fixed = fixedIn(given.body, board.hasPrefix).flatMap((number) => {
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
				// told as it comes to stand another way, so one the host sends again starts nothing
				if (given.found === true) {
					return []
				}
				if (before?.state !== given.state) {
					happened(id, STANDS_AS[given.state], String(at), at)
				}
				return fixed.flatMap((issue) => {
					const news = ruleFor(given, before?.state, issue.project, at)
					// of several a session opened, one in each repository, the last to be open no more moves
					// the issue: as merged where any of them was
					const found =
						news?.rule === "pr_closed" &&
						session !== null &&
						mergedBeside(issue.id, id, session, openedAt)
							? { ...news, rule: "pr_merged" as const }
							: news
					if (found === undefined) {
						return []
					}
					const does = board.ruleDoes(found.rule, issue.project)
					if (does._tag === "Off" || !ruleMoves(found.rule, issue.status, does.to)) {
						return []
					}
					if (found.rule === "pr_closed" && fixedElsewhere(issue.id, id)) {
						return []
					}
					if (
						found.rule === "pr_merged" &&
						session !== null &&
						fixedElsewhere(issue.id, id, session)
					) {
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
							does.to,
							githubActor(at),
							`github:${id}:${found.news}:${issue.id}`,
						)
					} catch (error) {
						// a move the board will not make is left, as a person's would be
						if (isRefused(error)) {
							return []
						}
						throw error
					}
					return [{ issue: issue.id, to: does.to }]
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
				const state = checkState(given.status, given.conclusion)
				const name = given.name.slice(0, 200)
				for (const change of changes) {
					// how this check last stood, on which commit, and when the host said so
					const last = rows(
						sql,
						Schema.Struct({
							sha: Schema.String,
							status: Schema.String,
							conclusion: Schema.NullOr(Schema.String),
							at: Schema.Int,
						}),
						"SELECT sha, status, conclusion, at FROM code_change_checks WHERE change = ? AND name = ?",
						change.id,
						name,
					)[0]
					sql.run(
						`INSERT INTO code_change_checks (change, name, sha, status, conclusion, url, at)
						VALUES (?, ?, ?, ?, ?, ?, ?)
						ON CONFLICT (change, name) DO UPDATE SET sha = excluded.sha, status = excluded.status,
							conclusion = excluded.conclusion, url = excluded.url, at = excluded.at
						WHERE excluded.at >= code_change_checks.at`,
						change.id,
						name,
						given.sha,
						given.status.slice(0, 40),
						given.conclusion === null ? null : given.conclusion.slice(0, 40),
						onGitHub(given.url),
						at,
					)
					// older than what is kept, or the same said again: nothing happened
					const same =
						last !== undefined &&
						(last.at > at ||
							(last.sha === given.sha && checkState(last.status, last.conclusion) === state))
					if (state !== "running" && !same && given.found !== true) {
						happened(
							change.id,
							state === "failed" ? "check_failed" : "check_passed",
							`${name}:${at}`,
							at,
							{ check: name, check_url: onGitHub(given.url) },
						)
					}
				}
				if (changes.length > 0) {
					board.beat()
				}
				return changes.length
			}),

		checksOf,

		/** One pull request, when it is from this session's branch. */
		ofTheSession: (id: string, session: string): PullRequest | undefined => {
			const row = read(id)
			return row === undefined || row.session !== session ? undefined : shown(row)
		},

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

		/** The open pull requests on every project's repository, the last changed first, and whether there are more. */
		listed: (after?: string) => {
			let which = "c.state = 'open'"
			const args: Array<string | number> = []
			if (after !== undefined) {
				const cursor = readCursor(after)
				if (cursor._tag === "None") {
					throw refusal("BadInput", "Use the cursor from the previous page of pull requests.")
				}
				which += " AND (coalesce(c.told_at, c.at), c.id) < (?, ?)"
				args.push(cursor.value.changedAt, cursor.value.id)
			}
			const found = listing(which, args, PULLS_SHOWN + 1)
			const open = found.slice(0, PULLS_SHOWN)
			const last = open.at(-1)
			return found.length > PULLS_SHOWN && last !== undefined
				? {
						open,
						more: true,
						cursor: JSON.stringify({ changedAt: last.changedAt, id: last.pullRequest.id }),
					}
				: { open, more: false }
		},

		/** One pull request the code host told of, open or not, by its id: "owner/name#7". */
		one: (id: string): PullListed | undefined => listing("c.id = ?", [id.toLowerCase()], 1)[0],

		/** How a repository's pull requests are merged from their own page: as its project for Code says, or its first. */
		mergedBy: (repo: string): MergeMethod => {
			const project = board.codeOn(repo) ?? board.projectsOn(repo)[0]
			return (project === undefined ? null : board.mergesBy(project)) ?? STANDARD_MERGE
		},

		/** The open pull requests on a project's repository that a session can start from, newest first (StartFrom.ts). */
		toStartFrom: (project: string): ReadonlyArray<PullToStart> => {
			const repo = board.repoOf(project)
			return repo === undefined
				? []
				: rows(
						sql,
						Schema.Struct({
							id: Schema.String,
							number: Schema.Int,
							title: Schema.String,
							author: Schema.NullOr(Schema.String),
							branch: Schema.String,
							fork: Schema.NullOr(Schema.Int),
						}),
						`SELECT id, number, title, author, head_branch AS branch, fork FROM code_changes
						WHERE repo = ? AND state = 'open' AND head_branch IS NOT NULL
						ORDER BY opened_at DESC, number DESC LIMIT ${STARTS_SHOWN}`,
						repo.toLowerCase(),
					).map(({ id, fork, ...pull }) => ({
						...pull,
						// not told is not "from this repository", as the start itself takes it
						fork: fork !== 0,
						checks: checksOf(id)?.state ?? null,
					}))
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

		/**
		 * The open pull requests from a session's own branch, newest first, one
		 * each: what a row of the session says of it. The newest PULLS_SHOWN.
		 */
		sessionPulls: (): ReadonlyArray<SessionPull> =>
			rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					session: Schema.String,
					number: Schema.Int,
					url: Schema.String,
				}),
				`SELECT id, session, number, url FROM code_changes WHERE state = 'open' AND session IS NOT NULL
				ORDER BY opened_at DESC, id DESC LIMIT ${PULLS_SHOWN}`,
			).map(({ id, session, number, url }) => ({
				session,
				number,
				url,
				checks: checksOf(id)?.state ?? null,
			})),
	}
}
