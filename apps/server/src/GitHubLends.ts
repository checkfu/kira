import type { Board } from "@kira/board/Board"
import { repoName } from "@kira/board/Projects"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type * as Redacted from "effect/Redacted"
import type { Checkfu } from "./Checkfu.ts"
import type { GitHubAppCalls } from "./GitHubApp.ts"
import type { SourceError } from "./ImportJob.ts"
import type { Clock as Timed } from "./Scheduler.ts"

/**
 * A project's hosted sessions given their repository by the workspace's app on GitHub, in place of a
 * token somebody pasted. The token is for that repository's code alone and ends within the hour, so
 * the one the agent service holds is replaced: before a session starts, and while one is going.
 */

type Host = Pick<Checkfu, "replaceSecret">

/** A start is given a token with this long left at least, and one that has less is replaced. */
const LEFT_AT_LEAST = 30 * 60 * 1000
/** After a token could not be replaced, how long until it is tried again. */
const TRY_AGAIN = 5 * 60 * 1000
/** How many going sessions are looked at for the projects they are of. */
const LIVE_READ = 200

export const makeGitHubLends = (
	board: Pick<Board, "github" | "code" | "projects">,
	app: Pick<GitHubAppCalls, "tokenFor">,
	host: Host | undefined,
) => {
	/** A new token for a repository's code, by its address; undefined where the app is not on it. */
	const tokenFor = (
		repo: string,
	): Effect.Effect<
		{ readonly token: Redacted.Redacted; readonly until: number } | undefined,
		SourceError
	> => app.tokenFor(repoName(repo), { contents: "write" }, LEFT_AT_LEAST)

	/** Replaces a project's token when little of it is left. One the app can't replace runs out. */
	const freshen = (project: string): Effect.Effect<void> =>
		Effect.gen(function* () {
			const lent = board.github.lent(project)
			const now = yield* Clock.currentTimeMillis
			if (lent === undefined || host === undefined || lent.until - now > LEFT_AT_LEAST) {
				return
			}
			const made =
				board.projects.get(project)?.repo === lent.repo ? yield* tokenFor(lent.repo) : undefined
			// taken away on the agent service, or no longer the app's to give: nothing to keep fresh
			if (made === undefined || !(yield* host.replaceSecret(lent, made.token))) {
				board.github.unlend(project)
				return
			}
			board.github.lend({ ...lent, until: made.until })
		}).pipe(
			Effect.catch(() =>
				Effect.logWarning("github: a project's token was not replaced", { project }),
			),
		)

	/** The projects that hold a lent token and have a session going. */
	const going = () => [
		...new Set(board.code.live(LIVE_READ).flatMap(({ project }) => project ?? [])),
	]
	let failedUntil = 0
	const clock: Timed = {
		name: "repository tokens of going sessions",
		nextDue: () =>
			Effect.sync(() => {
				const ends = going().flatMap((project) => board.github.lent(project)?.until ?? [])
				return ends.length === 0 ? null : Math.max(Math.min(...ends) - LEFT_AT_LEAST, failedUntil)
			}),
		tend: (now) =>
			Effect.gen(function* () {
				yield* Effect.forEach(going(), freshen, { discard: true })
				failedUntil = going().some(
					(project) => (board.github.lent(project)?.until ?? Infinity) - now <= LEFT_AT_LEAST,
				)
					? now + TRY_AGAIN
					: 0
			}),
	}
	return { tokenFor, freshen, clock }
}
export type GitHubLends = ReturnType<typeof makeGitHubLends>

/** The host with a session's project's token made fresh before it starts, or starts again. */
export const withLentTokens = <H extends Pick<Checkfu, "start">>(
	host: H,
	freshen: GitHubLends["freshen"],
) => ({
	...host,
	start: ((options) =>
		Effect.andThen(
			options.project === undefined ? Effect.void : freshen(options.project),
			host.start(options),
		)) satisfies Checkfu["start"],
})
