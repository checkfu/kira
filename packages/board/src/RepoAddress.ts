import * as Schema from "effect/Schema"

// A repository's address as a project keeps it, in a file of its own: schemas only, so a connector
// takes it without taking the board.

/**
 * Where a project's code is kept: a repository's address, whole, and nothing
 * else. Coding sessions of the project work on it.
 */
export const Repo = Schema.String.check(
	Schema.isPattern(
		/^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/u,
	),
	Schema.makeFilter((repo: string) => !repo.endsWith(".git") && !/\/\.{1,2}$/u.test(repo)),
)
export type Repo = typeof Repo.Type
