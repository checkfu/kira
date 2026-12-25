import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AppCommand } from "./AppCommand.ts"

// Whether a GitHub repository can be seen by anyone: asked of GitHub's public API from the page, at
// the moment a project of Code is made. A repository that is not seen may be misspelled or private; a
// private one works once the workspace holds GitHub access, so this only says what it saw.

/** Said when what was typed for a repository is not one's address. */
export const NOT_A_REPO = "A repository is its whole address, like https://github.com/owner/name."

/** What the check saw: the repository, or no sign of it; and `Unknown` where it could not ask. */
export const RepoSeen = Schema.Literals(["Seen", "NotSeen", "Unknown"])

/** The address of a repository's record in GitHub's API, from its web address; undefined if it is none. */
const apiAddressOf = (repo: string): string | undefined => {
	const found = /^https:\/\/github\.com\/([^/]+)\/([^/]+)$/u.exec(repo)
	return found === null ? undefined : `https://api.github.com/repos/${found[1]}/${found[2]}`
}

/**
 * Whether GitHub shows a repository, asked of its public API with a plain request: no header of
 * Effect's tracing goes with it, since a browser preflights any header it does not know and GitHub
 * refuses the preflight, which would read as "could not ask" for every repository.
 */
export const seenOf = (repo: string) => {
	const address = apiAddressOf(repo)
	return address === undefined
		? Effect.succeed("Unknown" as const)
		: Effect.flatMap(Effect.service(HttpClient.HttpClient), (http) =>
				http
					.execute(
						HttpClientRequest.get(address).pipe(
							HttpClientRequest.setHeader("Accept", "application/vnd.github+json"),
						),
					)
					.pipe(
						Effect.map((answer) =>
							answer.status === 200
								? ("Seen" as const)
								: answer.status === 404
									? ("NotSeen" as const)
									: ("Unknown" as const),
						),
						Effect.orElseSucceed(() => "Unknown" as const),
					),
			).pipe(Effect.provideService(HttpClient.TracerPropagationEnabled, false))
}

export class CheckRepo extends AppCommand.Service<CheckRepo>()("kira/CheckRepo", {
	args: { repo: Schema.String },
	success: RepoSeen,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ repo }) =>
					seenOf(repo).pipe(Effect.provideService(HttpClient.HttpClient, http)),
		),
	)
}
