import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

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

const Line = Schema.Struct({ seq: Schema.Int, field: Schema.String, outside: Schema.Int })
const Left = Schema.Struct({ was: Schema.NullOr(Schema.String) })

/**
 * Whether what a field is put back to is from outside: words come back with the mark they had just
 * before the change `seq`, which they are put back from. `now` is the value as its line holds it,
 * and `parts` says the line holds only the parts that moved. Where other changes since are kept
 * beside what comes back, the mark the field has now counts too.
 */
export const putBackOutside = (
	sql: Sql,
	type: string,
	record: string,
	field: string,
	seq: number,
	now: string,
	parts: boolean,
): boolean => {
	// whether a record is archived is nobody's words, and a field put back to empty holds none
	if (field === "archived" || now === '""' || now === "null") {
		return false
	}
	const lineBefore = (end: number) =>
		rows(
			sql,
			Line,
			`SELECT seq, field, CASE WHEN outside = 1 OR (field = 'created' AND EXISTS (
				SELECT 1 FROM json_each(now, '$.${COPIED_OUTSIDE}') WHERE value = ?)) THEN 1 ELSE 0 END AS outside
			FROM changes WHERE type = ? AND record = ? AND field IN (?, 'created') AND seq < ?
			ORDER BY seq DESC LIMIT 1`,
			field,
			type,
			record,
			field,
			end,
		)[0]
	if (lineBefore(seq)?.outside === 1) {
		return true
	}
	const latest = lineBefore(Number.MAX_SAFE_INTEGER)
	const [left] = rows(sql, Left, "SELECT was FROM changes WHERE seq = ?", seq)
	const whole = latest?.seq === seq || (!parts && left?.was === now)
	return !whole && latest?.outside === 1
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

/** The attribute a design's copied HTML carries: the design it was copied from. */
const COPIED_FROM = "data-copied-from"

/** A design's HTML for the clipboard, saying which design it is from. */
export const copiedHtml = (html: string, design: string): string =>
	html.replace(/^<[a-z]+/u, (tag) => `${tag} ${COPIED_FROM}="${design}"`)

/** What a page of another site carries in its HTML once it is laid out: every word of it is a stranger's. */
const FROM_WEB = "<!--kira:from-web-->"
export const webHtml = (html: string): string => `${FROM_WEB}${html}`

/** Where HTML that is pasted came from: the designs it says it was copied from, and whether the web. */
export const PastedFrom = Schema.Struct({
	designs: Schema.Array(Schema.String),
	web: Schema.Boolean,
})
export type PastedFrom = typeof PastedFrom.Type
export const pastedFrom = (html: string): PastedFrom => ({
	designs: copiedFromIn(html),
	web: html.includes(FROM_WEB),
})

const COPIED = new RegExp(`${COPIED_FROM}="([\\w-]{1,200})"`, "gu")
/** The designs some pasted HTML says it was copied from. */
export const copiedFromIn = (html: string): ReadonlyArray<string> =>
	[...html.matchAll(COPIED)].flatMap((found) => found[1] ?? [])

/**
 * Who pastes what was copied from these designs or whiteboards: marked outside where what is drawn
 * on one of them is, or where it is a page of another site. Only a label on what is drawn: the paste is made all the same. An agent's
 * session is marked by what it reads, so this is for people.
 */
export const pasting = (sql: Sql, { designs, web }: PastedFrom, actor: Actor): Actor =>
	actor.kind === "person" &&
	(web ||
		[...new Set(designs)].some((doc) => wordsFromOutside(sql, "doc", doc, ["canvas"]).length > 0))
		? { ...actor, outside: true }
		: actor
