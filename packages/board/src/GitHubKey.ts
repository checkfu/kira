// What an import from GitHub's issues takes as its key: the repositories, and the person's own
// token after a newline if they gave one. The screen writes it and the server's GitHub source
// reads it; it travels only in the import's start, never in an RPC, and is kept only while the
// import runs.

/** The most repositories one import reads. */
export const MOST_REPOS = 20

/** A repository as the import screen names it: owner/name. */
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/u

/**
 * What the import's key holds for GitHub: the repositories, one or more, and after a newline
 * the token, if the person gave one.
 */
export const githubKey = (repos: ReadonlyArray<string>, token: string) =>
	[repos.join(" "), token.trim()].filter((part) => part !== "").join("\n")

/** The repositories and token in an import's key; undefined if it names no repository rightly. */
export const readKey = (
	key: string,
): { readonly repos: ReadonlyArray<string>; readonly token: string | null } | undefined => {
	const [first = "", ...rest] = key.split("\n")
	const repos = [
		...new Set(
			first
				.split(/[\s,]+/u)
				.map((repo) =>
					repo
						.trim()
						.replace(/^https:\/\/github\.com\//u, "")
						.replace(/\.git$/u, ""),
				)
				.filter((repo) => repo !== ""),
		),
	]
	if (repos.length === 0 || repos.length > MOST_REPOS || !repos.every((repo) => REPO.test(repo))) {
		return undefined
	}
	const token = rest.join("").trim()
	return { repos, token: token === "" ? null : token }
}
