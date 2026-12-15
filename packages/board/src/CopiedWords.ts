import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// Words from outside stay marked when they are copied into a new record. A record filed whole by an
// untrusted writer is marked on its "created" line; one whose copied words are only partly from
// outside keeps the names of those fields on that line, under `copiedOutside`, until each is changed.

/** The key of a "created" line that lists the fields whose words were copied from outside. */
export const COPIED_OUTSIDE = "copiedOutside"

/**
 * The "created" lines (`c`) that name a copied field (`w.value`) nobody has changed since: what
 * follows SELECT, for a reader to add its own conditions to.
 */
export const COPIED_STILL = `FROM changes AS c, json_each(c.now, '$.${COPIED_OUTSIDE}') AS w
	WHERE c.field = 'created' AND NOT EXISTS (SELECT 1 FROM changes AS l
		WHERE l.type = c.type AND l.record = c.record AND l.field = w.value AND l.seq > c.seq)`

/** A "created" line's value with the copied fields that are from outside named on it. */
export const withCopied = (
	shown: { readonly [field: string]: Schema.Json },
	copied: ReadonlyArray<string>,
): Schema.Json => {
	// "created" is the line's own mark: see `Records.created`
	const named = copied.filter((field) => field !== "created")
	return named.length === 0 ? shown : { ...shown, [COPIED_OUTSIDE]: named }
}

const Latest = Schema.Struct({ field: Schema.String, outside: Schema.Int, named: Schema.Int })

/**
 * Which of these fields of a record hold words from outside, as a copy of them is to be marked:
 * the fields by name, or "created" where all of them still say what it was filed with. A field
 * whose history can't be found counts as from outside.
 */
export const wordsFromOutside = <Field extends string>(
	sql: Sql,
	type: string,
	record: string,
	fields: ReadonlyArray<Field>,
): ReadonlyArray<Field | "created"> => {
	const marked = fields.flatMap((field) => {
		const [latest] = rows(
			sql,
			Latest,
			`SELECT field, outside,
				EXISTS (SELECT 1 FROM json_each(now, '$.${COPIED_OUTSIDE}') WHERE value = ?) AS named
			FROM changes WHERE type = ? AND record = ? AND field IN (?, 'created')
			ORDER BY seq DESC LIMIT 1`,
			field,
			type,
			record,
			field,
		)
		if (latest === undefined) {
			return [{ field, whole: false }]
		}
		return latest.outside === 1
			? [{ field, whole: latest.field === "created" }]
			: latest.field === "created" && latest.named === 1
				? [{ field, whole: false }]
				: []
	})
	const whole = marked.length === fields.length && marked.some((each) => each.whole)
	return whole
		? ["created", ...marked.flatMap((each) => (each.whole ? [] : [each.field]))]
		: marked.map((each) => each.field)
}
