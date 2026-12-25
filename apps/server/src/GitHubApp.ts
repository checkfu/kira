import type { Board } from "@kira/board/Board"
import { GitHubApp } from "@kira/board/GitHubApps"
import type { GitHubRepo } from "@kira/board/GitHubApps"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import * as Struct from "effect/Struct"
import { appNote } from "./GitHubAppAuth.ts"
import { getWith, postWith } from "./GitHubApi.ts"
import { listedAs, PullSeen, seenOf } from "./GitHubHook.ts"
import { SourceError } from "./ImportJob.ts"
import type { Clock as Timed } from "./Scheduler.ts"
import type { Sealing } from "./Sealing.ts"

/**
 * The workspace's own app on GitHub, for whatever on the server needs a repository: a token for one
 * repository at a time, that lasts an hour and is kept nowhere, made with the app's private key. The
 * key and the secret its webhooks are signed with are sealed in the workspace.
 */

/** What only GitHub gave us, once: sealed whole. */
const Secrets = Schema.fromJsonString(
	Schema.Struct({ key: Schema.String, hook: Schema.String, client: Schema.String }),
)

/** What GitHub answers for the code a person came back with. */
const Made = Schema.Struct({
	id: Schema.Int,
	slug: GitHubApp.fields.slug,
	name: Schema.String,
	client_id: Schema.String,
	client_secret: Schema.String,
	webhook_secret: Schema.String.check(Schema.isMinLength(16)),
	pem: Schema.String,
})
const Installations = Schema.Array(
	Schema.Struct({
		id: Schema.Int,
		suspended_at: Schema.optional(Schema.NullOr(Schema.String)),
	}),
)
const Repositories = Schema.Struct({
	repositories: Schema.Array(Schema.Struct({ full_name: Schema.String, private: Schema.Boolean })),
})
const Token = Schema.Struct({ token: Schema.String, expires_at: Schema.String })
const Runs = Schema.Struct({
	check_runs: Schema.Array(
		Schema.Struct({
			name: Schema.String,
			status: Schema.String,
			conclusion: Schema.NullOr(Schema.String),
			html_url: Schema.NullOr(Schema.String),
		}),
	),
})

/** What a token may be used for: asked for each time, and never more than the app was given. */
type GitHubRights = Readonly<
	Partial<Record<"contents" | "pull_requests" | "checks" | "statuses" | "issues", "read" | "write">>
>

/** What each is called where an app's owner gives it on GitHub. */
const RIGHTS = {
	contents: "Contents",
	pull_requests: "Pull requests",
	checks: "Checks",
	statuses: "Commit statuses",
	issues: "Issues",
} as const satisfies Record<keyof GitHubRights, string>
/** What an installation may do, as whoever installed the app allowed it. */
const Granted = Schema.Struct({ permissions: Schema.Record(Schema.String, Schema.String) })

/** The rights asked for that were never given, each as its owner sets it; none when all were. */
const notGiven = (
	asked: GitHubRights,
	given: (typeof Granted.Type)["permissions"],
): ReadonlyArray<string> =>
	Struct.keys(asked).flatMap((right) => {
		const has = given[right]
		return has === undefined || (asked[right] === "write" && has === "read")
			? [`${RIGHTS[right]} to ${asked[right] === "write" ? "Read and write" : "Read-only"}`]
			: []
	})

/** GitHub's most for a page, and the most pages of repositories kira reads. */
const PAGE = 100
const PAGES_MOST = 10
/** The most open pull requests read of a repository as it is connected, with their checks: the newest. */
const PULLS_MOST = 30
/** Where what was written on a pull request is listed, by its kind. */
const TALK = [
	["review", (repo: string, number: number) => `/repos/${repo}/pulls/${number}/reviews`],
	["line", (repo: string, number: number) => `/repos/${repo}/pulls/${number}/comments`],
	["comment", (repo: string, number: number) => `/repos/${repo}/issues/${number}/comments`],
] as const
/** The most pages read of each kind, and the most pull requests read so at a time: the rest come next. */
const TALK_PAGES_MOST = 5
const TALKS_MOST = 5
/** A token is not used in its last minutes. */
const TOKEN_LEEWAY = 5 * 60 * 1000

const read = <A, I>(schema: Schema.Codec<A, I>, body: unknown) =>
	Effect.mapError(
		Schema.decodeUnknownEffect(schema)(body),
		() => new SourceError({ why: "GitHub answered in a shape it shouldn't." }),
	)

export const makeGitHubApp = (
	board: Pick<Board, "github" | "sealed" | "hookEvents" | "pullComments" | "pullRequests">,
	sealing: Sealing | undefined,
) => {
	/** What the app proves itself with, or undefined where it has none this deployment can open. */
	const secrets = Effect.suspend(() =>
		sealing === undefined || board.github.app() === undefined
			? Effect.undefined
			: Effect.map(sealing.read("github_app"), (text) =>
					text === undefined
						? undefined
						: Option.getOrUndefined(Schema.decodeOption(Secrets)(text)),
				),
	)

	/** The app's own voice, for the few things asked as the app and not on a repository. */
	const asApp = Effect.gen(function* () {
		const app = board.github.app()
		const kept = yield* secrets
		const note =
			app === undefined || kept === undefined
				? undefined
				: yield* appNote(app.id, kept.key, yield* Clock.currentTimeMillis)
		return note === undefined
			? yield* new SourceError({ why: "This workspace has no app on GitHub.", refused: true })
			: Redacted.make(note)
	})

	const tokens = new Map<string, { readonly token: Redacted.Redacted; readonly until: number }>()
	const tokenOf = (installation: number, asked: Schema.Json, lasting = 0) =>
		Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis
			// for this app alone: one made after it has installations of its own
			const key = JSON.stringify([board.github.app()?.id, installation, asked])
			const held = tokens.get(key)
			if (held !== undefined && held.until > now + lasting) {
				return held
			}
			const body = yield* postWith(yield* asApp)(
				`/app/installations/${installation}/access_tokens`,
				asked,
			)
			const given = yield* read(Token, body)
			const until = Date.parse(given.expires_at) - TOKEN_LEEWAY
			const token = Redacted.make(given.token)
			for (const [other, { until: ends }] of tokens) {
				if (ends <= now) {
					tokens.delete(other)
				}
			}
			if (until > now) {
				tokens.set(key, { token, until })
			}
			return { token, until }
		})

	/**
	 * Why GitHub gives no token with these rights, where it is that the app was not given them all:
	 * what to set, and where. Null when it was, or GitHub does not say.
	 */
	const lacking = (installation: number, asked: GitHubRights) =>
		Effect.gen(function* () {
			const { permissions } = yield* read(
				Granted,
				yield* getWith(yield* asApp)(`/app/installations/${installation}`),
			)
			const app = board.github.app()
			const missing = notGiven(asked, permissions)
			return app === undefined || missing.length === 0
				? null
				: `The app "${app.name}" on GitHub was not given all it needs for this. Its owner opens the app's settings on GitHub, sets ${missing.join(" and ")} under Permissions & events, and saves. Then whoever installed the app accepts the new permissions there.`
		}).pipe(Effect.orElseSucceed(() => null))

	/**
	 * A token for this repository (owner/name) alone, with these rights, good for `lasting` longer at
	 * least; undefined where the app is not on it.
	 */
	const tokenFor = (repo: string, permissions: GitHubRights, lasting = 0) =>
		Effect.suspend(() => {
			const installation = board.github.installationOf(repo)
			const [, name] = repo.split("/")
			return installation === undefined || name === undefined
				? Effect.undefined
				: tokenOf(installation, { repositories: [name], permissions }, lasting).pipe(
						Effect.catchTag("SourceError", (error) =>
							Effect.flatMap(
								error.declined === true ? lacking(installation, permissions) : Effect.succeed(null),
								(why) => Effect.fail(why === null ? error : new SourceError({ why })),
							),
						),
					)
		})

	const reposOf = (installation: number) =>
		Effect.gen(function* () {
			const { token } = yield* tokenOf(installation, { permissions: { metadata: "read" } })
			const all: Array<GitHubRepo> = []
			for (let page = 1; page <= PAGES_MOST; page += 1) {
				const { repositories } = yield* read(
					Repositories,
					yield* getWith(token)(`/installation/repositories?per_page=${PAGE}&page=${page}`),
				)
				for (const repo of repositories) {
					all.push({ name: repo.full_name, private: repo.private })
				}
				if (repositories.length < PAGE) {
					break
				}
			}
			return { installation, repos: all }
		})

	/**
	 * Asks GitHub which repositories the app is on. Its answer that there is no such app is kept; no
	 * answer changes nothing.
	 */
	const look: Effect.Effect<void> = Effect.gen(function* () {
		const app = board.github.app()
		if (app === undefined) {
			return
		}
		const get = getWith(yield* asApp)
		const found = yield* Effect.result(get("/app"))
		const now = yield* Clock.currentTimeMillis
		if (found._tag === "Failure") {
			if (found.failure.refused === true) {
				board.github.stands(false, now)
			}
			return
		}
		board.github.stands(true, now)
		const installations = yield* read(
			Installations,
			yield* get(`/app/installations?per_page=${PAGE}`),
		)
		const all = yield* Effect.forEach(
			installations.filter((each) => (each.suspended_at ?? null) === null),
			({ id }) => reposOf(id),
		)
		// another app may have been made while GitHub was asked about this one
		if (board.github.app()?.id === app.id) {
			board.github.listed(all)
		}
	}).pipe(
		Effect.catchTag("SourceError", ({ why }) =>
			Effect.logWarning("github: the app's repositories were not read", { why }),
		),
	)

	/** Reads a repository's open pull requests as they stand, and how the checks on each went. */
	const readPulls = (repo: string) =>
		Effect.gen(function* () {
			const given = yield* tokenFor(repo, { pull_requests: "read", checks: "read" })
			if (given === undefined) {
				return
			}
			const get = getWith(given.token)
			const pulls = yield* read(
				Schema.Array(PullSeen),
				yield* get(
					`/repos/${repo}/pulls?state=open&sort=created&direction=desc&per_page=${PULLS_MOST}`,
				),
			)
			for (const pull of pulls) {
				const at = yield* Clock.currentTimeMillis
				board.pullRequests.seen({ ...seenOf(repo, pull), found: true }, at)
				const { sha } = pull.head
				if (sha !== undefined && /^[0-9a-f]{40}$/u.test(sha)) {
					const { check_runs: runs } = yield* read(
						Runs,
						yield* get(`/repos/${repo}/commits/${sha}/check-runs?per_page=${PAGE}`),
					)
					for (const run of runs) {
						board.pullRequests.checked(
							{
								repo,
								sha,
								name: run.name,
								status: run.status,
								conclusion: run.conclusion,
								url: run.html_url,
								found: true,
							},
							at,
						)
					}
				}
			}
		})

	/** Reads the reviews and comments on an open pull request: one kira has already adds nothing. */
	const readTalk = (pull: ReturnType<typeof board.github.talkToRead>[number]) =>
		Effect.gen(function* () {
			const { repo, number } = pull
			const given = yield* tokenFor(repo, { pull_requests: "read" })
			if (given === undefined) {
				return
			}
			const get = getWith(given.token)
			for (const [kind, at] of TALK) {
				for (let page = 1; page <= TALK_PAGES_MOST; page += 1) {
					const listed = yield* read(
						Schema.Array(Schema.Json),
						yield* get(`${at(repo, number)}?per_page=${PAGE}&page=${page}`),
					)
					for (const each of listed) {
						const found = listedAs(kind, each, pull)
						if (found !== undefined) {
							board.pullComments.heard(found.seen, found.at)
						}
					}
					if (listed.length < PAGE) {
						break
					}
				}
			}
		})

	/** Webhooks tell only of what changes later: what was open before is read, once a project is on it. */
	const clock: Timed = {
		name: "pull requests of connected repositories",
		nextDue: () => Effect.sync(() => board.github.nextRead()),
		tend: () =>
			Effect.gen(function* () {
				const now = yield* Clock.currentTimeMillis
				yield* Effect.forEach(
					board.github.toRead(now),
					(repo) =>
						Effect.gen(function* () {
							const done = yield* Effect.result(readPulls(repo))
							if (done._tag === "Failure") {
								yield* Effect.logWarning("github: a repository's pull requests were not read", {
									repo,
									why: done.failure.why,
								})
							}
							board.github.read(repo, done._tag === "Success", now)
						}),
					{ discard: true },
				)
				// and then what was written on each of them
				yield* Effect.forEach(
					board.github.talkToRead(now, TALKS_MOST),
					(pull) =>
						Effect.gen(function* () {
							const done = yield* Effect.result(readTalk(pull))
							if (done._tag === "Failure") {
								yield* Effect.logWarning(
									"github: what was written on a pull request was not read",
									{
										pull: pull.id,
										why: done.failure.why,
									},
								)
							}
							board.github.talkRead(pull.id, done._tag === "Success", now)
						}),
					{ discard: true },
				)
			}),
	}

	const making = Semaphore.makeUnsafe(1)
	/** Takes the code a person came back from GitHub with, which works once, for the app it made. */
	const make = (code: string, person: string) =>
		Effect.gen(function* () {
			if (sealing === undefined) {
				return yield* new SourceError({ why: "This deployment has no key to seal secrets with." })
			}
			const made = yield* read(
				Made,
				yield* postWith(null)(`/app-manifests/${encodeURIComponent(code)}/conversions`, {}),
			)
			const at = yield* Clock.currentTimeMillis
			const words = yield* Effect.orDie(
				Schema.encodeEffect(Secrets)({
					key: made.pem,
					hook: made.webhook_secret,
					client: made.client_secret,
				}),
			)
			yield* sealing.keep("github_app", words)
			const app = {
				id: made.id,
				slug: made.slug,
				name: made.name,
				clientId: made.client_id,
				madeBy: person,
				madeAt: at,
			}
			board.github.made(app)
			return app
		}).pipe(making.withPermits(1))

	return {
		/** what its webhooks are signed with */
		hookSecret: Effect.map(secrets, (kept) => kept?.hook),
		/** what the app says it is as a person signs in to it */
		client: Effect.map(secrets, (kept) => {
			const id = board.github.app()?.clientId
			return kept === undefined || id === undefined ? undefined : { id, secret: kept.client }
		}),
		/** whether the app's key opens here */
		opens: Effect.map(secrets, (kept) => kept !== undefined),
		tokenFor,
		/** to read a repository with, wherever kira would go with no token */
		readToken: (rights: "issues" | "pull_requests" | "contents") => (repo: string) =>
			Effect.map(
				tokenFor(
					repo,
					rights === "issues"
						? { issues: "read" }
						: rights === "pull_requests"
							? { pull_requests: "read", checks: "read", statuses: "read" }
							: { contents: "read" },
				),
				(given) => given?.token,
			),
		look,
		clock,
		make,
	}
}
export type GitHubAppCalls = ReturnType<typeof makeGitHubApp>
