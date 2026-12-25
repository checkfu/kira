import { Schema } from "effect"
import { reposOf } from "./ProjectRepos.ts"
import { repoName } from "./Projects.ts"
import { dropGitHubPeople } from "./SealedSecrets.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// The workspace's own app on GitHub: made there by a member from a manifest, and installed on the
// repositories its owner picks. Here is what names it and which repositories it opens. Its private
// key and its webhook's secret are in SealedSecrets, never in these rows.

/** An app's name in an address, which kira opens a page of GitHub's by. */
const Slug = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/u))

export const GitHubApp = Schema.Struct({
	id: Schema.Int,
	slug: Slug,
	name: Schema.String,
	clientId: Schema.String,
	madeBy: Schema.String,
	madeAt: Schema.Int,
	/** when GitHub first said there is no such app any more: null while it stands */
	lostAt: Schema.NullOr(Schema.Int),
})
export type GitHubApp = typeof GitHubApp.Type

/** A repository the app is installed on. */
export const GitHubRepo = Schema.Struct({
	/** owner/name, as GitHub spells it */
	name: Schema.String,
	private: Schema.Boolean,
})
export type GitHubRepo = typeof GitHubRepo.Type

/** What a person left for GitHub's own pages to do. */
type GitHubErrand = "make" | "sign-in"

/** How long a person may take on GitHub's pages. */
const ERRAND_LASTS = 60 * 60 * 1000
/** How long after a failed read of a repository's pull requests it is tried again. */
const READ_AGAIN = 10 * 60 * 1000

const RepoRow = Schema.Struct({
	name: Schema.String,
	private: Schema.Int,
	installation: Schema.Int,
})

/** An open pull request whose reviews and comments were not read yet. */
const PullToRead = Schema.Struct({
	id: Schema.String,
	repo: Schema.String,
	number: Schema.Int,
	/** who opened it, by the code host's name for them */
	author: Schema.NullOr(Schema.String),
})
type PullToRead = typeof PullToRead.Type

const Lent = Schema.Struct({
	project: Schema.String,
	/** the repository's whole address, as its project had it */
	repo: Schema.String,
	vault: Schema.String,
	credential: Schema.String,
	until: Schema.Int,
})
type Lent = typeof Lent.Type

export const makeGitHubApps = (
	sql: Sql,
	/** the app is on this repository, and tells of every event kira reads */
	connected: (repo: string) => void,
) => {
	const add = (installation: number, repos: ReadonlyArray<GitHubRepo>) => {
		for (const repo of repos) {
			sql.run(
				`INSERT INTO github_repos (repo, name, installation, private) VALUES (?, ?, ?, ?)
				ON CONFLICT (repo) DO UPDATE SET name = excluded.name,
					installation = excluded.installation, private = excluded.private`,
				repo.name.toLowerCase(),
				repo.name,
				installation,
				repo.private ? 1 : 0,
			)
			connected(repo.name)
		}
	}
	/** The repositories standing projects are on. */
	const used = () =>
		new Set(
			rows(
				sql,
				Schema.Struct({ repo: Schema.String, more_repos: Schema.NullOr(Schema.String) }),
				"SELECT repo, more_repos FROM projects WHERE archived = 0 AND repo IS NOT NULL",
			).flatMap((project) => reposOf(project).map(({ repo }) => repoName(repo).toLowerCase())),
		)
	/** Those of them whose open pull requests were not read since they were connected. */
	const unread = () => {
		const projects = used()
		return rows(
			sql,
			Schema.Struct({
				repo: Schema.String,
				retryAt: Schema.NullOr(Schema.Int),
			}),
			"SELECT repo, retry_at AS retryAt FROM github_repos WHERE read_at IS NULL",
		).filter(({ repo }) => projects.has(repo))
	}
	return {
		/** A person leaves for GitHub: what they come back with is taken once, from them alone. */
		leave: (digest: string, person: string, errand: GitHubErrand, at: number): void =>
			sql.atomically(() => {
				sql.run("DELETE FROM github_errands WHERE at < ?", at - ERRAND_LASTS)
				sql.run(
					"INSERT INTO github_errands (digest, person, errand, at) VALUES (?, ?, ?, ?)",
					digest,
					person,
					errand,
					at,
				)
			}),
		/** Whether this is the person who left on that errand, not too long ago. Asked once, it is over. */
		back: (digest: string, person: string, errand: GitHubErrand, at: number): boolean =>
			sql.atomically(() => {
				const theirs = any(
					sql,
					"SELECT 1 FROM github_errands WHERE digest = ? AND person = ? AND errand = ? AND at >= ?",
					digest,
					person,
					errand,
					at - ERRAND_LASTS,
				)
				if (theirs) {
					sql.run("DELETE FROM github_errands WHERE digest = ?", digest)
				}
				return theirs
			}),
		app: (): GitHubApp | undefined =>
			rows(
				sql,
				GitHubApp,
				`SELECT id, slug, name, client_id AS clientId, made_by AS madeBy, made_at AS madeAt,
					lost_at AS lostAt FROM github_app`,
			)[0],
		/** The app a member just made. One kept before it, and what that one opened, is gone. */
		made: (app: Omit<GitHubApp, "lostAt">): void =>
			sql.atomically(() => {
				sql.run("DELETE FROM github_app")
				sql.run("DELETE FROM github_repos")
				dropGitHubPeople(sql)
				sql.run(
					`INSERT INTO github_app (id, slug, name, client_id, made_by, made_at)
					VALUES (?, ?, ?, ?, ?, ?)`,
					app.id,
					app.slug,
					app.name,
					app.clientId,
					app.madeBy,
					app.madeAt,
				)
			}),
		/** kira lets go of the app: what is on GitHub stays until its owner deletes it there. */
		forget: (): void =>
			sql.atomically(() => {
				sql.run("DELETE FROM github_app")
				sql.run("DELETE FROM github_repos")
				sql.run("DELETE FROM github_lent")
				dropGitHubPeople(sql)
			}),
		/** GitHub says there is no such app, or there is again. With none, no repository is connected. */
		stands: (is: boolean, at: number): void =>
			sql.atomically(() => {
				if (is) {
					sql.run("UPDATE github_app SET lost_at = NULL")
					return
				}
				sql.run("UPDATE github_app SET lost_at = coalesce(lost_at, ?)", at)
				sql.run("DELETE FROM github_repos")
			}),
		/** The app was put on these repositories, beside those it was on. */
		added: (installation: number, repos: ReadonlyArray<GitHubRepo>): void =>
			sql.atomically(() => {
				add(installation, repos)
			}),
		/** The app was taken off these. */
		removed: (names: ReadonlyArray<string>): void =>
			sql.atomically(() => {
				for (const name of names) {
					sql.run("DELETE FROM github_repos WHERE repo = ?", name.toLowerCase())
				}
			}),
		/** A whole installation was removed, or stopped by its owner. */
		uninstalled: (installation: number): void =>
			sql.run("DELETE FROM github_repos WHERE installation = ?", installation),
		/** Every repository the app is on, as GitHub lists them now. */
		listed: (
			all: ReadonlyArray<{
				readonly installation: number
				readonly repos: ReadonlyArray<GitHubRepo>
			}>,
		): void =>
			sql.atomically(() => {
				const now = all.flatMap(({ repos }) => repos.map(({ name }) => name.toLowerCase()))
				sql.run(
					"DELETE FROM github_repos WHERE repo NOT IN (SELECT value FROM json_each(?))",
					JSON.stringify(now),
				)
				for (const { installation, repos } of all) {
					add(installation, repos)
				}
			}),
		repos: (): ReadonlyArray<GitHubRepo & { readonly used: boolean }> => {
			const projects = used()
			return rows(
				sql,
				RepoRow,
				"SELECT name, private, installation FROM github_repos ORDER BY repo",
			).map((row) => ({
				name: row.name,
				private: row.private === 1,
				used: projects.has(row.name.toLowerCase()),
			}))
		},
		/** The installation that opens a repository (owner/name), or undefined where the app is not on it. */
		installationOf: (repo: string): number | undefined =>
			rows(
				sql,
				RepoRow,
				"SELECT name, private, installation FROM github_repos WHERE repo = ?",
				repo.toLowerCase(),
			)[0]?.installation,
		/** The repositories whose open pull requests are to be read now. */
		toRead: (now: number): ReadonlyArray<string> =>
			unread()
				.filter(({ retryAt }) => retryAt === null || retryAt <= now)
				.map(({ repo }) => repo),
		/**
		 * The open pull requests, as many as `most`, whose reviews and comments are to be read now: once
		 * each, since the code host tells only of what is written after kira is connected.
		 */
		talkToRead: (now: number, most: number): ReadonlyArray<PullToRead> =>
			rows(
				sql,
				PullToRead,
				`SELECT c.id, c.repo, c.number, c.author FROM code_changes c
				JOIN github_repos g ON g.repo = c.repo
				WHERE c.state = 'open' AND c.talk_due <= ? ORDER BY c.at DESC, c.id LIMIT ?`,
				now,
				most,
			),
		/** They were read, or could not be and are tried again later. */
		talkRead: (id: string, well: boolean, at: number): void =>
			sql.run(
				"UPDATE code_changes SET talk_due = ? WHERE id = ?",
				well ? null : at + READ_AGAIN,
				id,
			),
		/** When the next repository or pull request is due to be read; null while none is. */
		nextRead: (): number | null => {
			const [talk] = rows(
				sql,
				Schema.Struct({ due: Schema.NullOr(Schema.Int) }),
				`SELECT min(c.talk_due) AS due FROM github_repos g
				CROSS JOIN code_changes c ON c.repo = g.repo WHERE c.state = 'open'`,
			)
			const due = [
				...unread().map(({ retryAt }) => retryAt ?? 0),
				...(talk === undefined || talk.due === null ? [] : [talk.due]),
			]
			return due.length === 0 ? null : Math.min(...due)
		},
		/** The token the app gave a project's hosted sessions: where the agent service holds it, and until when. */
		lent: (project: string): Lent | undefined =>
			rows(
				sql,
				Lent,
				"SELECT project, repo, vault, credential, until FROM github_lent WHERE project = ?",
				project,
			)[0],
		lend: ({ project, repo, vault, credential, until }: Lent): void =>
			sql.run(
				`INSERT INTO github_lent (project, repo, vault, credential, until) VALUES (?, ?, ?, ?, ?)
				ON CONFLICT (project) DO UPDATE SET repo = excluded.repo, vault = excluded.vault,
					credential = excluded.credential, until = excluded.until`,
				project,
				repo,
				vault,
				credential,
				until,
			),
		/** It is no longer kept fresh: a pasted token took its place, or it was taken away. */
		unlend: (project: string): void =>
			sql.run("DELETE FROM github_lent WHERE project = ?", project),
		/** A repository's pull requests were read, or could not be and are tried again later. */
		read: (repo: string, well: boolean, at: number): void =>
			sql.run(
				well
					? "UPDATE github_repos SET read_at = ?, retry_at = NULL WHERE repo = ?"
					: "UPDATE github_repos SET retry_at = ? WHERE repo = ?",
				well ? at : at + READ_AGAIN,
				repo.toLowerCase(),
			),
	}
}
export type GitHubApps = ReturnType<typeof makeGitHubApps>
