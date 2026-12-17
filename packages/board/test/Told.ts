import { Schema } from "effect"
import { rows } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"

/**
 * What a person was told, in the words each notice's latest live cause was told in, newest first.
 * The inbox holds only what waits on the person (InboxRules.ts), so what a bot or a session told
 * of itself and was heard in its chat shows in no inbox row; the board still writes it, and this
 * reads it from the rows. `subjectType` narrows it to one kind of subject.
 */
export const toldTo = (sql: Sql, person: string, subjectType?: string): ReadonlyArray<string> =>
	rows(
		sql,
		Schema.Struct({ why: Schema.String }),
		`SELECT cause.why AS why FROM notices AS n
		JOIN notice_causes AS cause ON cause.notice = n.id AND cause.live = 1
			AND cause.seq = (SELECT MAX(seq) FROM notice_causes WHERE notice = n.id AND live = 1)
		WHERE n.person = ?1 AND (?2 IS NULL OR n.subject_type = ?2) AND n.state != 'done'
			AND cause.why IS NOT NULL
		ORDER BY cause.at DESC, n.id DESC`,
		person,
		subjectType ?? null,
	).map((row) => row.why)
