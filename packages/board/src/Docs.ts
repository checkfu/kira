import { Schema } from "effect"
import { personOnly } from "./People.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Bind, Sql, Value } from "./Sql.ts"
import { containing } from "./Tasks.ts"
import { Id, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"

/**
 * Docs: pages of text. A doc sits at the top (where it may name a project),
 * under a task, or under another doc, five levels at most.
 *
 * Its body is saved whole. The record's `body` field holds a digest of the
 * text, so a line of history carries two short digests and never two copies
 * of a page; the text of each version is in `doc_versions`, and the current
 * one also in the row's `text`, where search reads it. Undo puts a digest
 * back like any field, and the text follows it.
 */

/** The most a body holds, in bytes. */
export const BODY_LIMIT = 512 * 1024
/** How deep docs nest: a doc at the top is level 1. */
export const DEPTH = 5
/** Saves by one person this close together are one sitting: one line of history, one version. */
const SITTING = 10 * 60_000

/** Where a doc sits when not at the top: "task:<id>" or "doc:<id>". */
export const DocHome = Schema.String.check(
	Schema.isPattern(/^(?:task|doc):.+$/u),
	Schema.isMaxLength(210),
)
/** A body's digest: what a save names as the text it changes. */
export const BodyDigest = Schema.String.check(Schema.isPattern(/^[0-9a-f]{16}-\d+$/u))

const DocFields = {
	title: Title,
	body: BodyDigest,
	home: Schema.NullOr(DocHome),
	project: Schema.NullOr(Id),
}

export const DocField = Schema.Literals(["title", "home", "project", "archived"])

export const Doc = Schema.Struct({
	id: Id,
	title: Title,
	/** The digest of `text`: a save sends it back as what it saw. */
	body: BodyDigest,
	text: Schema.String,
	home: Schema.NullOr(DocHome),
	/** Its own project at the top; under a doc, its top's. Null under a task. */
	project: Schema.NullOr(Id),
	createdBy: Schema.String,
	archived: Schema.Boolean,
	/** A doc above it is archived: it is put away with it, and comes back with it. */
	hidden: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Doc = typeof Doc.Type

/** A doc as a list shows it: no text. */
export const DocListed = Schema.Struct(
	Doc.mapFields(({ text: _, body: __, hidden: ___, ...fields }) => fields).fields,
)
export type DocListed = typeof DocListed.Type

export const DocFilter = Schema.Struct({
	/** Archived docs too, and those put away with a doc above them. */
	archived: Schema.optional(Schema.Boolean),
	/** Docs of this project: those at the top that name it, and the docs under them. */
	project: Schema.optional(Id),
	/** Docs on this task, and the docs under them. */
	task: Schema.optional(Id),
	/** Words of the title or the text. */
	text: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
})
export type DocFilter = typeof DocFilter.Type

export const NewDoc = Schema.Struct({
	id: Id,
	title: Title,
	text: Schema.optional(Schema.String),
	home: Schema.optional(Schema.NullOr(DocHome)),
	/** Only for a doc at the top. */
	project: Schema.optional(Schema.NullOr(Id)),
})
export type NewDoc = typeof NewDoc.Type

/** A version of a doc's text, as its history names it. */
export const DocVersion = Schema.Struct({
	digest: BodyDigest,
	by: Schema.String,
	at: Schema.Int,
})

const hex = (part: number) => (part >>> 0).toString(16).padStart(8, "0")

/**
 * A digest of a text: 64 bits of it and its length. It tells one version from
 * another; it guards nothing, so it needn't be a cryptographic one, and the
 * board stays plain synchronous code.
 */
export const digestOf = (text: string): string => {
	let high = 3_735_928_559 ^ text.length
	let low = 1_103_547_991 ^ text.length
	for (let index = 0; index < text.length; index += 1) {
		const code = text.charCodeAt(index)
		high = Math.imul(high ^ code, 2_654_435_761)
		low = Math.imul(low ^ code, 1_597_334_677)
	}
	high =
		Math.imul(high ^ (high >>> 16), 2_246_822_507) ^ Math.imul(low ^ (low >>> 13), 3_266_489_909)
	low =
		Math.imul(low ^ (low >>> 16), 2_246_822_507) ^ Math.imul(high ^ (high >>> 13), 3_266_489_909)
	return `${hex(high)}${hex(low)}-${text.length}`
}

const under = (id: string) => `doc:${id}`
const parentOf = (home: string | null): string | null =>
	home !== null && home.startsWith("doc:") ? home.slice(4) : null

const Home = Schema.Struct({ home: Schema.NullOr(Schema.String) })
const Count = Schema.Struct({ count: Schema.Int })

/** How many levels down a doc sits: 1 at the top or on a task. Stops at a loop. */
const levelOf = (sql: Sql, home: string | null): number => {
	let level = 1
	let above = parentOf(home)
	while (above !== null && level <= DEPTH + 1) {
		level += 1
		above = parentOf(rows(sql, Home, "SELECT home FROM docs WHERE id = ?", above)[0]?.home ?? null)
	}
	return level
}

/** A doc and every doc under it, as a recursive read names them. */
const WITHIN = `WITH RECURSIVE within(id, level) AS (
	SELECT id, 1 FROM docs WHERE id = ?
	UNION ALL SELECT d.id, within.level + 1 FROM docs AS d JOIN within ON d.home = 'doc:' || within.id
	WHERE within.level <= ${DEPTH}
)`

export const docType = (sql: Sql): RecordType => ({
	name: "doc",
	table: "docs",
	fields: DocFields,
	check: (field, value) => {
		if (
			field === "project" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", value)
		) {
			throw refusal("NotFound", "There's no such project.")
		}
	},
	checkChange: (record, field, to) => {
		const id = String(record["id"])
		if (
			field === "body" &&
			!any(sql, "SELECT 1 FROM doc_versions WHERE doc = ? AND digest = ?", id, String(to))
		) {
			throw refusal("CannotUndo", "That version of the doc is no longer kept.")
		}
		if (field === "project" && to !== null && record["home"] !== null) {
			throw refusal("BadInput", "Only a doc at the top names a project.")
		}
		if (field === "home" && typeof to === "string") {
			if (record["project"] !== null) {
				throw refusal("BadInput", "A doc under something names no project of its own.")
			}
			const [kind, ...rest] = to.split(":")
			const target = rest.join(":")
			if (kind === "task") {
				if (!any(sql, "SELECT 1 FROM tasks WHERE id = ? AND archived = 0", target)) {
					throw refusal("NotFound", "There's no such task.")
				}
				return
			}
			if (!any(sql, "SELECT 1 FROM docs WHERE id = ? AND archived = 0", target)) {
				throw refusal("NotFound", "There's no such doc.")
			}
			if (any(sql, `${WITHIN} SELECT 1 FROM within WHERE id = ?`, id, target)) {
				throw refusal("BadInput", "A doc can't go under itself.")
			}
			const height =
				rows(sql, Count, `${WITHIN} SELECT MAX(level) AS count FROM within`, id)[0]?.count ?? 1
			if (levelOf(sql, to) + height - 1 > DEPTH) {
				throw refusal("BadInput", `Docs nest ${DEPTH} levels at most.`)
			}
		}
	},
	// an agent its person doesn't trust changes only the docs it made: a body is saved whole,
	// so one such save would turn a person's whole doc into outside words
	mayChange: (record, actor) => {
		if (actor.untrusted !== true) {
			return
		}
		const [made] = rows(
			sql,
			Schema.Struct({ by: Schema.String }),
			"SELECT by FROM changes WHERE type = 'doc' AND record = ? AND field = 'created' LIMIT 1",
			String(record["id"]),
		)
		if (made?.by !== actor.by) {
			throw refusal(
				"NotYours",
				"An agent its person doesn't trust changes only the docs it made. Its person can trust it in Agents, Connected, or make this change themselves.",
			)
		}
	},
	// the text follows the digest: a save, and the undo of one
	follow: (record, field, to) => {
		if (field === "body") {
			sql.run(
				"UPDATE docs SET text = (SELECT body FROM doc_versions WHERE doc = ?1 AND digest = ?2) WHERE id = ?1",
				String(record["id"]),
				String(to),
			)
		}
	},
	// a task's docs, and the docs under them, go when the task is erased
	belongingTo: (typeName, id) =>
		typeName === "task"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					`WITH RECURSIVE within(id) AS (
						SELECT id FROM docs WHERE home = ?
						UNION SELECT d.id FROM docs AS d JOIN within ON d.home = 'doc:' || within.id
					) SELECT id FROM within`,
					`task:${id}`,
				).map((row) => row.id)
			: [],
	hasChildren: (id) => any(sql, "SELECT 1 FROM docs WHERE home = ? LIMIT 1", under(id)),
})

const ListedRow = Schema.Struct({ ...DocListed.fields, archived: Flag })
const DocRow = Schema.Struct({
	...Doc.mapFields(({ hidden: _, ...fields }) => fields).fields,
	archived: Flag,
})
const LastSave = Schema.Struct({
	seq: Schema.Int,
	key: Schema.String,
	was: Schema.NullOr(Schema.String),
	by: Schema.String,
	for: Schema.NullOr(Schema.String),
	door: Schema.String,
	at: Schema.Int,
	undoes: Schema.NullOr(Schema.Int),
	outside: Schema.Int,
})

/** Each doc with the doc at the top of its tree, and the docs put away by an archive above them. */
const TREE = `WITH RECURSIVE
	up(id, top) AS (
		SELECT id, id FROM docs WHERE home IS NULL OR home NOT LIKE 'doc:%'
		UNION ALL SELECT d.id, up.top FROM docs AS d JOIN up ON d.home = 'doc:' || up.id
	),
	gone(id) AS (
		SELECT id FROM docs WHERE archived = 1
		UNION SELECT d.id FROM docs AS d JOIN gone ON d.home = 'doc:' || gone.id
	)`

export const makeDocs = (sql: Sql, records: Records) => {
	const read = (id: string): Doc | undefined => {
		const [row] = rows(
			sql,
			DocRow,
			`${TREE} SELECT docs.id, docs.title, docs.body, docs.text, docs.home, top.project,
				docs.created_by AS createdBy, docs.archived, docs.created_at AS createdAt, docs.updated_at AS updatedAt
			FROM docs JOIN up ON up.id = docs.id JOIN docs AS top ON top.id = up.top WHERE docs.id = ?`,
			id,
		)
		if (row === undefined) {
			return undefined
		}
		const above = parentOf(row.home)
		return {
			...row,
			archived: row.archived === 1,
			hidden: above !== null && any(sql, `${TREE} SELECT 1 FROM gone WHERE id = ?`, above),
		}
	}
	const existing = (id: string): Doc => {
		const doc = read(id)
		if (doc === undefined) {
			throw refusal("NotFound")
		}
		return doc
	}
	const keep = (doc: string, text: string, actor: Actor): string => {
		if (new TextEncoder().encode(text).length > BODY_LIMIT) {
			throw refusal("BadInput", "A doc holds 512 KB of text at most.")
		}
		const digest = digestOf(text)
		sql.run(
			"INSERT OR IGNORE INTO doc_versions (doc, digest, body, by, at) VALUES (?, ?, ?, ?, ?)",
			doc,
			digest,
			text,
			actor.for ?? actor.by,
			actor.at,
		)
		return digest
	}
	/** Whether any line of the doc's history still names this version. */
	const named = (doc: string, digest: string) => {
		const quoted = JSON.stringify(digest)
		return any(
			sql,
			`SELECT 1 FROM changes WHERE type = 'doc' AND record = ?1
				AND (was = ?2 OR now = ?2 OR (field = 'created' AND instr(now, ?2) > 0))`,
			doc,
			quoted,
		)
	}

	return {
		create: (doc: NewDoc, actor: Actor, key: string): Doc =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewDoc)(doc)) {
						throw refusal("BadInput")
					}
					if (any(sql, "SELECT 1 FROM docs WHERE id = ?", doc.id)) {
						throw refusal("IdTaken")
					}
					const type = docType(sql)
					const home = doc.home ?? null
					const project = doc.project ?? null
					const body = digestOf(doc.text ?? "")
					const fields = { title: doc.title, body, home, project }
					type.check?.("project", project)
					sql.run(
						`INSERT INTO docs (id, title, body, text, home, project, created_by, created_at, updated_at)
						VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?)`,
						doc.id,
						doc.title,
						body,
						doc.text ?? "",
						actor.for ?? actor.by,
						actor.at,
						actor.at,
					)
					keep(doc.id, doc.text ?? "", actor)
					// placed by the same checks a move and a project change pass, before its first line is written
					const placed = { id: doc.id, home: null, project: null }
					if (home !== null) {
						type.checkChange?.(placed, "home", home)
					}
					if (project !== null) {
						type.checkChange?.({ ...placed, home }, "project", project)
					}
					sql.run("UPDATE docs SET home = ?, project = ? WHERE id = ?", home, project, doc.id)
					records.created("doc", doc.id, fields, actor, key)
					return doc.id
				}),
			),

		/** Changes the title, the project, or puts it away or back; see `Records.edit`. */
		edit: (
			id: string,
			field: typeof DocField.Type,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Doc =>
			existing(
				records.once(key, () => {
					// moving under something: it takes its top's project, so its own is cleared first
					const own = rows(
						sql,
						Schema.Struct({ project: Schema.NullOr(Schema.String) }),
						"SELECT project FROM docs WHERE id = ?",
						id,
					)[0]?.project
					if (field === "home" && to !== null && typeof own === "string") {
						records.edit("doc", id, "project", own, null, actor, `${key}:project`)
					}
					records.edit("doc", id, field, was, to, actor, key)
					return id
				}),
			),

		/**
		 * Saves the body whole. `was` is the digest of the text the writer
		 * loaded: if someone else saved since, it is refused as Changed and
		 * nothing is overwritten. A person's saves within ten minutes of
		 * their last are one sitting: one line of history from the text
		 * before the sitting to the text now, so undo puts back the sitting.
		 */
		save: (id: string, was: string, text: string, actor: Actor, key: string): Doc =>
			existing(
				records.once(key, () => {
					// an earlier save of a sitting, sent again: its line was rewritten, and it still answers
					if (any(sql, "SELECT 1 FROM doc_saves WHERE key = ? AND doc = ?", key, id)) {
						return id
					}
					const doc = existing(id)
					if (doc.archived) {
						throw refusal("Archived")
					}
					if (doc.body !== was) {
						throw refusal("Changed")
					}
					const digest = keep(id, text, actor)
					if (digest === doc.body) {
						return id
					}
					const [last] = rows(
						sql,
						LastSave,
						`SELECT seq, key, was, by, on_behalf AS "for", door, at, undoes, outside FROM changes
						WHERE type = 'doc' AND record = ? AND field = 'body' ORDER BY seq DESC LIMIT 1`,
						id,
					)
					const before =
						last?.was === null || last === undefined
							? undefined
							: Schema.decodeOption(Schema.fromJsonString(BodyDigest))(last.was)
					const sitting =
						last !== undefined &&
						before !== undefined &&
						before._tag === "Some" &&
						last.undoes === null &&
						last.by === actor.by &&
						last.for === actor.for &&
						last.door === actor.door &&
						last.outside === (actor.outside === true ? 1 : 0) &&
						actor.at >= last.at &&
						actor.at - last.at <= SITTING
					if (!sitting || before === undefined || before._tag !== "Some") {
						sql.run("DELETE FROM doc_saves WHERE doc = ?", id)
						records.edit("doc", id, "body", doc.body, digest, actor, key)
						return id
					}
					sql.run("INSERT OR IGNORE INTO doc_saves (key, doc) VALUES (?, ?)", last.key, id)
					// the same sitting: its line is written again, from the text before it to the text now
					sql.run("DELETE FROM changes WHERE seq = ?", last.seq)
					sql.run("UPDATE docs SET body = ? WHERE id = ?", before.value, id)
					if (before.value === digest) {
						// back to where the sitting began: nothing changed after all
						sql.run(
							"UPDATE docs SET text = (SELECT body FROM doc_versions WHERE doc = ?1 AND digest = ?2), updated_at = ?3 WHERE id = ?1",
							id,
							digest,
							actor.at,
						)
						sql.run("INSERT OR IGNORE INTO doc_saves (key, doc) VALUES (?, ?)", key, id)
					} else {
						records.edit("doc", id, "body", before.value, digest, actor, key)
					}
					if (doc.body !== digest && !named(id, doc.body)) {
						sql.run("DELETE FROM doc_versions WHERE doc = ? AND digest = ?", id, doc.body)
					}
					return id
				}),
			),

		/** Erases an archived doc with nothing under it: its text, its versions, its words in history. Only a person may. */
		purge: (id: string, actor: Actor, key: string): void => {
			personOnly("PurgeDoc", actor)
			records.once(key, () => {
				records.purge("doc", id, actor, key)
				return id
			})
		},

		get: (id: string) => read(id),

		/** The versions of a doc's text that are kept, newest first. */
		versions: (id: string) =>
			rows(
				sql,
				DocVersion,
				"SELECT digest, by, at FROM doc_versions WHERE doc = ? ORDER BY at DESC, digest",
				id,
			),

		/** One kept version's text, with who saved it and when. */
		version: (id: string, digest: string) =>
			rows(
				sql,
				Schema.Struct({ text: Schema.String, by: Schema.String, at: Schema.Int }),
				"SELECT body AS text, by, at FROM doc_versions WHERE doc = ? AND digest = ?",
				id,
				digest,
			)[0],

		/** Docs, oldest first, a thousand at most: a workspace's tree is read whole. */
		list: (filter: DocFilter): ReadonlyArray<DocListed> => {
			const where: Array<string> = []
			const binds: Array<Bind> = []
			if (filter.archived !== true) {
				where.push("docs.id NOT IN (SELECT id FROM gone)")
			}
			if (filter.project !== undefined) {
				where.push("top.project = ?")
				binds.push(filter.project)
			}
			if (filter.task !== undefined) {
				where.push("top.home = ?")
				binds.push(`task:${filter.task}`)
			}
			const found = containing(filter.text ?? "", "doc_words", "docs.title", "docs.rowid")
			where.push(...found.where)
			binds.push(...found.binds)
			return rows(
				sql,
				ListedRow,
				`${TREE} SELECT docs.id, docs.title, docs.home, top.project, docs.created_by AS createdBy,
					docs.archived, docs.created_at AS createdAt, docs.updated_at AS updatedAt
				FROM docs JOIN up ON up.id = docs.id JOIN docs AS top ON top.id = up.top
				${where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`}
				ORDER BY docs.created_at, docs.id LIMIT 1000`,
				...binds,
			).map((row) => ({ ...row, archived: row.archived === 1 }))
		},
	}
}
export type Docs = ReturnType<typeof makeDocs>
