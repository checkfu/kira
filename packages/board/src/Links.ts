import { Schema } from "effect"
import { prefixHere } from "./Prefixes.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor, Change } from "./Values.ts"

/**
 * What a link says. `blocks`: an issue that must be done before another.
 * `refs`: a loose pointer between two records, the same read from either end.
 */
const LinkKind = Schema.Literals(["blocks", "refs"])
type LinkKind = typeof LinkKind.Type

/** The records a link may join. */
export const LinkEndType = Schema.Literals(["issue", "project"])
export type LinkEndType = typeof LinkEndType.Type

export const NewLink = Schema.Struct({
	sourceType: LinkEndType,
	source: Id,
	kind: LinkKind,
	targetType: LinkEndType,
	target: Id,
})
export type NewLink = typeof NewLink.Type

/** A link as one of its ends sees it. */
export const LinkShown = Schema.Struct({
	id: Schema.String,
	kind: LinkKind,
	/** "out": this record is the source (it blocks the other); "in": the target. */
	direction: Schema.Literals(["out", "in"]),
	/** Off once unlinked: kept so history can still name the other end. */
	on: Schema.Boolean,
	other: Schema.Struct({
		type: LinkEndType,
		id: Schema.String,
		title: Schema.String,
		/** An issue's number, for its key; null for a project. */
		number: Schema.NullOr(Schema.Int),
		status: Schema.String,
		archived: Schema.Boolean,
	}),
})
export type LinkShown = typeof LinkShown.Type

const TABLES = { issue: "issues", project: "projects" } as const
/** Which ends each kind may join. */
const ALLOWED: Record<LinkKind, (source: LinkEndType, target: LinkEndType) => boolean> = {
	blocks: (source, target) => source === "issue" && target === "issue",
	refs: () => true,
}

/** A refs link is stored once, whichever end it was made from. */
const normal = (link: NewLink): NewLink =>
	link.kind === "refs" && `${link.targetType}:${link.target}` < `${link.sourceType}:${link.source}`
		? {
				sourceType: link.targetType,
				source: link.target,
				kind: link.kind,
				targetType: link.sourceType,
				target: link.source,
			}
		: link

/**
 * A link's id says what it joins, ends' types and all (an issue and a project
 * may share an id), so linking the same two records the same way again finds
 * the one row and turns it back on.
 */
const linkId = (link: NewLink) => {
	const { sourceType, source, kind, targetType, target } = normal(link)
	return `${sourceType}:${source}>${kind}>${targetType}:${target}`
}

const LinkRow = Schema.Struct({
	source_type: LinkEndType,
	source: Schema.String,
	kind: LinkKind,
	target_type: LinkEndType,
	target: Schema.String,
	archived: Flag,
})
const linkOfRow = (row: typeof LinkRow.Type): NewLink => ({
	sourceType: row.source_type,
	source: row.source,
	kind: row.kind,
	targetType: row.target_type,
	target: row.target,
})

const NumberRow = Schema.Struct({ number: Schema.Int })

/** The rules a link must meet each time it is turned on. */
const checkOn = (sql: Sql, link: NewLink) => {
	if (!ALLOWED[link.kind](link.sourceType, link.targetType)) {
		throw refusal(
			"BadInput",
			`A ${link.kind} link can't join a ${link.sourceType} and a ${link.targetType}.`,
		)
	}
	if (link.sourceType === link.targetType && link.source === link.target) {
		throw refusal("BadInput", "A record can't be linked to itself.")
	}
	for (const [type, id] of [
		[link.sourceType, link.source],
		[link.targetType, link.target],
	] as const) {
		const [end] = rows(
			sql,
			Schema.Struct({ archived: Flag }),
			`SELECT archived FROM ${TABLES[type]} WHERE id = ?`,
			id,
		)
		if (end === undefined) {
			throw refusal("NotFound", `That ${type} isn't here.`)
		}
		if (end.archived === 1) {
			throw refusal("Archived", `That ${type} is archived. Restore it to link it.`)
		}
	}
	// only the two issues at hand: a longer loop is not looked for
	if (
		link.kind === "blocks" &&
		any(
			sql,
			"SELECT 1 FROM links WHERE id = ? AND archived = 0",
			linkId({ ...link, source: link.target, target: link.source }),
		)
	) {
		// named by keys, which way it already goes: a blocked_by is asked as the blocks it means
		const keyOf = (id: string) => {
			const [issue] = rows(sql, NumberRow, "SELECT number FROM issues WHERE id = ?", id)
			return issue === undefined ? id : `${prefixHere(sql)}-${issue.number}`
		}
		throw refusal(
			"BlockingBothWays",
			`${keyOf(link.target)} already blocks ${keyOf(link.source)}: two issues can't block each other.`,
		)
	}
}

export const linkType = (sql: Sql): RecordType => ({
	name: "link",
	table: "links",
	// nothing changes on a link but whether it is on
	fields: {},
	checkChange: (row, field, to) => {
		if (field === "archived" && to === false) {
			checkOn(sql, linkOfRow(Schema.decodeUnknownSync(LinkRow)(row)))
		}
	},
	// purging either end erases its links
	belongingTo: (typeName, id) =>
		typeName === "issue" || typeName === "project"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM links WHERE (source_type = ? AND source = ?) OR (target_type = ? AND target = ?)",
					typeName,
					id,
					typeName,
					id,
				).map((row) => row.id)
			: [],
})

const ShownRow = Schema.Struct({
	id: Schema.String,
	kind: LinkKind,
	direction: Schema.Literals(["out", "in"]),
	archived: Flag,
	otherType: LinkEndType,
	otherId: Schema.String,
	title: Schema.String,
	number: Schema.NullOr(Schema.Int),
	status: Schema.String,
	otherArchived: Flag,
})

export const makeLinks = (sql: Sql, records: Records) => {
	const read = (id: string) => rows(sql, LinkRow, "SELECT * FROM links WHERE id = ?", id)[0]
	/** Every link a record is an end of, on and off, in the order they were first made. */
	const of = (type: LinkEndType, id: string): ReadonlyArray<LinkShown> =>
		rows(
			sql,
			ShownRow,
			`WITH ends AS (
				SELECT id, kind, 'out' AS direction, archived, target_type AS otherType, target AS otherId, rowid AS made
					FROM links WHERE source_type = ? AND source = ?
				UNION ALL
				SELECT id, kind, 'in', archived, source_type, source, rowid
					FROM links WHERE target_type = ? AND target = ?
			)
			SELECT ends.id, ends.kind, ends.direction, ends.archived, ends.otherType, ends.otherId,
				COALESCE(issues.title, projects.title) AS title, issues.number AS number,
				COALESCE(issues.status, projects.status) AS status,
				COALESCE(issues.archived, projects.archived) AS otherArchived
			FROM ends
			LEFT JOIN issues ON ends.otherType = 'issue' AND issues.id = ends.otherId
			LEFT JOIN projects ON ends.otherType = 'project' AND projects.id = ends.otherId
			-- a link whose other end isn't there (a restored backup can carry one) is left out
			WHERE COALESCE(issues.id, projects.id) IS NOT NULL
			ORDER BY ends.made`,
			type,
			id,
			type,
			id,
		).map((row) => ({
			id: row.id,
			kind: row.kind,
			direction: row.direction,
			on: row.archived === 0,
			other: {
				type: row.otherType,
				id: row.otherId,
				title: row.title,
				number: row.number,
				status: row.status,
				archived: row.otherArchived === 1,
			},
		}))
	return {
		/**
		 * Joins two records. Linking them the same way again turns the one link
		 * back on; already on, it changes nothing. Neither end changes.
		 */
		link: (given: NewLink, actor: Actor, key: string): string =>
			records.once(key, () => {
				const link = normal(given)
				const id = linkId(link)
				const found = read(id)
				if (found === undefined) {
					checkOn(sql, link)
					sql.run(
						`INSERT INTO links (id, source_type, source, kind, target_type, target, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
						id,
						link.sourceType,
						link.source,
						link.kind,
						link.targetType,
						link.target,
						actor.at,
						actor.at,
					)
					records.created("link", id, { ...link }, actor, key)
				} else if (found.archived === 1) {
					records.edit("link", id, "archived", true, false, actor, key)
				}
				return id
			}),

		/** Turns a link off. Anyone who may change either end may. */
		unlink: (given: NewLink, actor: Actor, key: string): string =>
			records.once(key, () => {
				const id = linkId(given)
				if (read(id)?.archived !== 0) {
					throw refusal("NotFound", "Those two aren't linked that way.")
				}
				records.edit("link", id, "archived", false, true, actor, key)
				return id
			}),

		of,
		/** A link by its id, as it's kept (source to target), whether on or off; undefined once purged with an end. */
		get: (id: string): NewLink | undefined => {
			const row = read(id)
			return row === undefined ? undefined : linkOfRow(row)
		},
		/** The history lines of every link a record is an end of. */
		historyOf: (type: LinkEndType, id: string): ReadonlyArray<Change> =>
			of(type, id).flatMap((link) => records.history("link", link.id)),
	}
}
export type Links = ReturnType<typeof makeLinks>
