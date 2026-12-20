import { Schema } from "effect"
import { prefixHere } from "./Prefixes.ts"
import { refusal } from "./Refused.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

const IssueState = Schema.Struct({ number: Schema.Int, archived: Flag })

/**
 * Refuses naming an issue that is not here, or that is archived: that one by its key with the way
 * back, as `openProject` says it of a project (KIR-1424). An undo may name one archived since.
 */
export const openIssue = (sql: Sql, id: string, missing: string, back = false): void => {
	const [issue] = rows(sql, IssueState, "SELECT number, archived FROM issues WHERE id = ?", id)
	if (issue === undefined) {
		throw refusal("NotFound", missing)
	}
	if (issue.archived === 1 && !back) {
		throw refusal(
			"Archived",
			`${prefixHere(sql)}-${issue.number} is archived: restore it first (IssueRestore).`,
		)
	}
}
