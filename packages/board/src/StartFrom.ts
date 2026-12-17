import { Schema } from "effect"
import { refusal } from "./Refused.ts"
import { repoName } from "./Projects.ts"
import { isRefName } from "./SessionBase.ts"
import type { SessionBase } from "./SessionBase.ts"
import type { Sql } from "./Sql.ts"
import { rows } from "./Sql.ts"

/** What a person picks to start a session from: a branch they name, or a pull request by its number. */
export const StartFrom = Schema.Union([
	Schema.Struct({
		kind: Schema.Literal("branch"),
		name: Schema.String.check(Schema.isMaxLength(200)),
	}),
	Schema.Struct({
		kind: Schema.Literal("pull"),
		number: Schema.Int.check(
			Schema.isGreaterThanOrEqualTo(1),
			Schema.isLessThanOrEqualTo(10_000_000),
		),
	}),
])
export type StartFrom = typeof StartFrom.Type

const Pull = Schema.Struct({
	state: Schema.String,
	head_branch: Schema.NullOr(Schema.String),
	fork: Schema.NullOr(Schema.Int),
})

/**
 * Where a session starts from, as it is kept, read from what a person picked. Nothing picked is
 * nothing kept: the session starts from its project's base branch. A branch must be a name git can
 * be given as an argument. A pull request must be an open one of the project's own repository whose
 * branch kira has kept; whether its head is in another repository is read as the code host said,
 * and where the host never said, it is taken for a fork: not told is not "from this repository".
 */
export const startFrom = (
	sql: Sql,
	project: string | null,
	picked: StartFrom | undefined,
): SessionBase | undefined => {
	if (picked === undefined) {
		return undefined
	}
	if (picked.kind === "branch") {
		if (!isRefName(picked.name)) {
			throw refusal("BadInput", "That is not a branch name a session can start from.")
		}
		return { kind: "branch", name: picked.name }
	}
	const repo =
		project === null
			? undefined
			: rows(
					sql,
					Schema.Struct({ repo: Schema.NullOr(Schema.String) }),
					"SELECT repo FROM projects WHERE id = ? AND archived = 0",
					project,
				)[0]?.repo
	if (repo === undefined || repo === null) {
		throw refusal(
			"BadInput",
			"A pull request can be started from only in a project with a repository.",
		)
	}
	const found = rows(
		sql,
		Pull,
		"SELECT state, head_branch, fork FROM code_changes WHERE id = ?",
		`${repoName(repo).toLowerCase()}#${picked.number}`,
	)[0]
	if (found === undefined) {
		throw refusal("NotFound", "kira has not heard of that pull request.")
	}
	if (found.state !== "open") {
		throw refusal("BadInput", "That pull request is not open.")
	}
	if (found.head_branch === null || !isRefName(found.head_branch)) {
		throw refusal("BadInput", "kira does not have that pull request's branch to start from.")
	}
	return {
		kind: "pull",
		number: picked.number,
		branch: found.head_branch,
		fork: found.fork !== 0,
	}
}
