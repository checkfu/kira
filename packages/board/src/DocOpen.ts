import { Schema } from "effect"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

const KindRow = Schema.Struct({ kind: Schema.String })

/** The title of the highest archived doc above this one, when one is: restoring it brings this back. */
export const archivedAbove = (sql: Sql, id: string): string | undefined =>
	rows(
		sql,
		Schema.Struct({ title: Schema.String }),
		`WITH RECURSIVE above(id, level) AS (
			SELECT substr(home, 5), 1 FROM docs WHERE id = ? AND home LIKE 'doc:%'
			UNION ALL SELECT substr(d.home, 5), above.level + 1 FROM docs AS d JOIN above ON d.id = above.id
				WHERE d.home LIKE 'doc:%'
		)
		SELECT docs.title FROM above JOIN docs ON docs.id = above.id WHERE docs.archived = 1
		ORDER BY above.level DESC LIMIT 1`,
		id,
	)[0]?.title

/** A destination must be a page a person can still open and edit. */
export const openDoc = (sql: Sql, id: string, missing: string): void => {
	const [holder] = rows(sql, KindRow, "SELECT kind FROM docs WHERE id = ? AND archived = 0", id)
	if (holder === undefined) {
		throw refusal("NotFound", missing)
	}
	if (holder.kind !== "doc") {
		throw refusal(
			"NotAllowedHere",
			`Nothing goes under a ${holder.kind === "design" ? "design file" : holder.kind}.`,
		)
	}
	const above = archivedAbove(sql, id)
	if (above !== undefined) {
		throw refusal("Archived", `Restore ${above} before adding anything to a doc inside it.`)
	}
}
