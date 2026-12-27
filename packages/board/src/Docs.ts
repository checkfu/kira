import { Effect, Schema } from "effect"
import { wordsFromOutside } from "./CopiedWords.ts"
import { applyAll, editsToOps, revertOps, shown, toMarkdown } from "./Body.ts"
import type { AsRead, Body, Edit, Edits, Item, Op } from "./Body.ts"
import { canvasOf, hasVersion, keepVersion, opened, show, versionOf } from "./CanvasStore.ts"
import { undoneOver } from "./CanvasUndo.ts"
import { ROW_ARCHIVED } from "./DataTables.ts"
import { attachedTo, SHOWN_PICTURES } from "./Files.ts"
import type { Carry } from "./Files.ts"
import { makeDocBody, SITTING_OPS } from "./DocBody.ts"
import { digestOf } from "./TextDigest.ts"
import { docPath, namesPath } from "./DocLinks.ts"
import { personOnly } from "./People.ts"
import type { Notices } from "./Notices.ts"
import { ADDED_WITH } from "./Records.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { openProject } from "./ProjectOpen.ts"
import { any, Flag, rows, whereAll } from "./Sql.ts"
import type { Bind, Sql, Value } from "./Sql.ts"
import { containing, phraseOf } from "./Issues.ts"
import { prefixesHere } from "./Prefixes.ts"
import { Id, Kind, ownWork, Title, personFor } from "./Values.ts"
import { compared, countsOf } from "./VersionDiff.ts"
import type { Actor } from "./Values.ts"

/**
 * Docs: pages of text. A doc sits at the top (where it may name a project),
 * under an issue, or under another doc, five levels at most.
 *
 * Its body is saved whole. The record's `body` field holds a digest of the
 * text, so a line of history carries two short digests and never two copies
 * of a page; the text of each version is in `doc_versions`, and the current
 * one also in the row's `text`, where search reads it. Undo puts a digest
 * back like any field, and the text follows it.
 */

/** The most a body holds, in bytes. */
const BODY_LIMIT = 512 * 1024
/** The title a new doc is made with, before its person names it. */
export const UNTITLED = "Untitled"
/** How deep docs nest: a doc at the top is level 1. */
export const DEPTH = 5
/**
 * How long a sitting lasts from its first save: one person's saves in it are one line of history
 * and one version. Writing on past it begins another, so a revert never takes back more than this.
 */
export const SITTING = 10 * 60_000

/**
 * What a sitting's ten minutes count from. A person's sitting from its first save, so writing on
 * begins another line and a revert never takes back more. A bot's from its last save: its turns
 * already end its lines, and its day is read by the time of its latest change (Sessions), which a
 * line dated from its beginning would hide.
 */
const sittingFrom = (actor: Actor): "last" | "began" => (actor.kind === "agent" ? "last" : "began")

/** Where a doc sits when not at the top: "issue:<id>", "row:<id>" or "doc:<id>". */
const DocHome = Schema.String.check(
	Schema.isPattern(/^(?:issue|row|doc):.+$/u),
	Schema.isMaxLength(210),
)
/** A body's digest: what a save names as the text it changes. */
export const BodyDigest = Schema.String.check(Schema.isPattern(/^[0-9a-f]{16}-\d+$/u))

/** One emoji, whole: with its skin tone, a joined one (a family), a flag or a keycap. */
const PICTOGRAM = String.raw`\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:[\u{E0020}-\u{E007F}]+)?`
const ONE_EMOJI = new RegExp(
	String.raw`^(?:${PICTOGRAM}(?:\u200D${PICTOGRAM})*|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)$`,
	"u",
)
/** The picture beside a doc's name: one emoji. */
const DocIcon = Schema.String.check(Schema.isMaxLength(40), Schema.isPattern(ONE_EMOJI))

const DocFields = {
	title: Title,
	body: BodyDigest,
	home: Schema.NullOr(DocHome),
	project: Schema.NullOr(Id),
	icon: Schema.NullOr(DocIcon),
	/** the picture across the top of its page: the id of one stored with a doc's files */
	cover: Schema.NullOr(Id),
	/** a design file's: the mark of the version of its canvas shown (CanvasStore.ts) */
	canvas: Schema.Int,
	/** the page's width and text size: `layoutText` */
	layout: Schema.NullOr(Schema.String),
}

/**
 * Where a doc is: under a doc or an issue, or at the top (`home` null), in a project or in none. One
 * under something is in its top's project and names none itself.
 */
export const DocPlace = Schema.Struct({ home: DocFields.home, project: DocFields.project })
type DocPlace = typeof DocPlace.Type

export const DocField = Schema.Literals([
	"title",
	"home",
	"project",
	"archived",
	"icon",
	"cover",
	"layout",
])

/** How a doc's page is laid out: across the whole width, and in small text. Both off by default. */
export const DocLayout = Schema.Struct({ wide: Schema.Boolean, small: Schema.Boolean })
export type DocLayout = typeof DocLayout.Type
const NO_LAYOUT: DocLayout = { wide: false, small: false }
const LayoutJson = Schema.fromJsonString(
	Schema.Struct({ wide: Schema.optional(Schema.Boolean), small: Schema.optional(Schema.Boolean) }),
)
/** A layout as the column keeps it: none when both are off, else one fixed text, so a change names what it saw. */
export const layoutText = ({ wide, small }: DocLayout): string | null =>
	wide || small ? `{"wide":${wide},"small":${small}}` : null
/** What the column holds as a layout; words that are not one read as none. */
export const layoutOf = (text: string | null): DocLayout => {
	const decoded = text === null ? undefined : Schema.decodeOption(LayoutJson)(text)
	return decoded?._tag === "Some"
		? { wide: decoded.value.wide ?? false, small: decoded.value.small ?? false }
		: NO_LAYOUT
}

/**
 * What a row of docs is: a doc, whose body is text, or a design file, whose body is a canvas
 * (Canvas.ts). Set when it is made and never changed. A design file is placed, moved, put away
 * and found exactly as a doc is; it holds no text and nothing sits under it. A whiteboard is the
 * same, with shapes for a body (Whiteboards.ts).
 */
export const DocKind = Schema.Literals(["doc", "design", "whiteboard"])
export type DocKind = typeof DocKind.Type

/** Why a row that is not a doc of words takes none. */
const NO_TEXT = {
	design: "A design file holds no text.",
	whiteboard: "A whiteboard holds no text.",
} as const

export const Doc = Schema.Struct({
	id: Id,
	kind: DocKind,
	/** a design file's: which version of its canvas is shown; a doc's stays 0 */
	canvas: Schema.Int,
	title: Title,
	/** The digest of `text`: a save sends it back as what it saw. */
	body: BodyDigest,
	/**
	 * How many times its text has changed, counted by its body (DocBody's seq); 0 before it is
	 * first opened. It only goes up: a page holding fewer has not read the latest, even when the
	 * text is back to one it had (a revert). From before it was answered, 0.
	 */
	edits: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	text: Schema.String,
	home: Schema.NullOr(DocHome),
	/** Its own project at the top; under a doc, its top's. Null under an issue. */
	project: Schema.NullOr(Id),
	/** The emoji beside its name, and the picture across its top (a file's id). From before they were answered, none. */
	icon: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	cover: Schema.NullOr(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** From before it was answered, narrow and full-size. */
	layout: DocLayout.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NO_LAYOUT))),
	createdBy: Schema.String,
	archived: Schema.Boolean,
	/** A doc above it is archived: it is put away with it, and comes back with it. */
	hidden: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Doc = typeof Doc.Type

/** A doc as a list shows it: no text. */
export const DocListed = Schema.Struct({
	...Doc.mapFields(
		({ text: _, body: __, hidden: ___, canvas: ____, edits: _____, layout: ______, ...fields }) =>
			fields,
	).fields,
	/** a design's: the canvas its small picture is of (DesignThumbs.ts); null with none, left out before there were any */
	thumb: Schema.optionalKey(Schema.NullOr(Schema.Int)),
})
export type DocListed = typeof DocListed.Type

export const DocFilter = Schema.Struct({
	/** Archived docs too, and those put away with a doc above them. */
	archived: Schema.optional(Schema.Boolean),
	/** Docs of this project: those at the top that name it, and the docs under them. */
	project: Schema.optional(Id),
	/** Docs on this issue, and the docs under them. */
	issue: Schema.optional(Id),
	/** Docs on this row of a table, and the docs under them: only a search finds them without it. */
	row: Schema.optional(Id),
	/** Words of the title or the text. */
	text: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
	/** Docs unless it says design files: a list is of one kind. */
	kind: Schema.optional(DocKind),
	/**
	 * Docs whose text names the issue of this number by its key ("KIR-12"), with the prefix now or
	 * one the workspace had: in a card, a link or plain words. A longer number ("KIR-120") is
	 * another issue.
	 */
	mentions: Schema.optional(
		Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 999_999_999 })),
	),
})
export type DocFilter = typeof DocFilter.Type

export const NewDoc = Schema.Struct({
	id: Id,
	/** A doc unless it says a design file. */
	kind: Schema.optional(DocKind),
	title: Title,
	text: Schema.optional(Schema.String),
	home: Schema.optional(Schema.NullOr(DocHome)),
	/** Only for a doc at the top. */
	project: Schema.optional(Schema.NullOr(Id)),
	/** The doc its title and text are a copy of: what of them is from outside stays marked. */
	copyOf: Schema.optional(Id),
	/** With `copyOf`, the docs inside that one are copied too, inside this one. */
	inside: Schema.optional(Schema.Boolean),
})
export type NewDoc = typeof NewDoc.Type

/** One change to one part of one item of a doc's body; see Body.ts. */
export const BodyOp = Schema.Struct({
	id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
	item: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
	action: Schema.Literals(["add", "set"]),
	slot: Schema.Literals(["place", "content", "deleted", "gap"]),
	before: Schema.NullOr(Schema.String),
	after: Schema.String,
	kind: Schema.optional(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40))),
	strict: Schema.optional(Schema.Boolean),
	/** on a delete: the digest of the item's words as the writer saw them (see Body.ts) */
	seen: Schema.optional(Schema.String.check(Schema.isMaxLength(40))),
})

/** What an edit of the body answers: the doc, each op's outcome, and what the caller lacks. */
export const BodyEdited = Schema.Struct({
	doc: Doc,
	outcomes: Schema.Array(Schema.Literals(["applied", "nothing", "Changed", "Refused"])),
	/** the doc's edit count now: what the caller holds from here */
	seq: Schema.Int,
	/** the caller's sitting has ended: `items` is every item shown, not a difference */
	whole: Schema.Boolean,
	items: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			kind: Schema.String,
			place: Schema.String,
			content: Schema.String,
			deleted: Schema.String,
			gap: Schema.String,
			seq: Schema.Int,
		}),
	),
})
export type BodyEdited = typeof BodyEdited.Type

/** A version of a doc's text, as its history names it. */
export const DocVersion = Schema.Struct({
	digest: BodyDigest,
	by: Schema.String,
	at: Schema.Int,
})

/** A digest as a history line holds it, in JSON: null for none. */
const digestIn = (json: string | null): string | null => {
	const read =
		json === null ? null : Schema.decodeOption(Schema.fromJsonString(Schema.String))(json)
	return read === null || read._tag === "None" ? null : read.value
}

/** The edits shown with a doc: its latest lines of text history. */
const EDITS_SHOWN = 50

/**
 * One line of a doc's text history, as its versions list shows it: who, when, the versions before
 * and after (by digest; null where none is kept), how many blocks it added and removed, whether it
 * is an undo or has been undone, and, for a version brought back, when that version was first saved.
 */
export const TextEdit = Schema.Struct({
	seq: Schema.Int,
	by: Schema.String,
	kind: Kind,
	at: Schema.Int,
	was: Schema.NullOr(Schema.String),
	now: Schema.NullOr(Schema.String),
	/** blocks only the text after has, and only the text before had; null where a text isn't kept */
	added: Schema.NullOr(Schema.Int),
	removed: Schema.NullOr(Schema.Int),
	/** the line it undid, for an undo (a revert, or a redo of one) */
	undoes: Schema.NullOr(Schema.Int),
	/** whether a later line undid it, and nothing has put that back */
	undone: Schema.Boolean,
	/** a version brought back: when that version was first saved */
	restores: Schema.NullOr(Schema.Int),
})
export type TextEdit = typeof TextEdit.Type

export { digestOf }

const under = (id: string) => `doc:${id}`
const parentOf = (home: string | null): string | null =>
	home !== null && home.startsWith("doc:") ? home.slice(4) : null

const Home = Schema.Struct({ home: Schema.NullOr(Schema.String) })
const Project = Schema.Struct({ project: Schema.String })
const Count = Schema.Struct({ count: Schema.Int })
const KindRow = Schema.Struct({ kind: Schema.String })
const Look = Schema.Struct({
	icon: Schema.NullOr(Schema.String),
	cover: Schema.NullOr(Schema.String),
	layout: Schema.NullOr(Schema.String),
})

/** How many levels down a doc sits: 1 at the top or on an issue. Stops at a loop. */
const levelOf = (sql: Sql, home: string | null): number => {
	let level = 1
	let above = parentOf(home)
	while (above !== null && level <= DEPTH + 1) {
		level += 1
		above = parentOf(rows(sql, Home, "SELECT home FROM docs WHERE id = ?", above)[0]?.home ?? null)
	}
	return level
}

/** Who made a doc and when, as its first line says: a bot by its own id, not its person's. */
const madeOf = (sql: Sql, id: string) =>
	rows(
		sql,
		Schema.Struct({ by: Schema.String, for: Schema.NullOr(Schema.String), at: Schema.Int }),
		"SELECT by, on_behalf AS for, at FROM changes WHERE type = 'doc' AND record = ? AND field = 'created' ORDER BY seq LIMIT 1",
		id,
	)[0]

/** What an undo says when everything it would take back has been changed or built on since. */
export const ALL_BUILT_ON =
	"Nothing was taken back: everything this change made has been changed or built on since, so it all stays as it is."

const writesDirectly = (sql: Sql, id: string, actor: Actor): boolean =>
	actor.kind !== "agent" || memoryOf(sql, id) === null

/** The most a bot's memory holds, in characters: it is sent to the bot whole. */
const MEMORY_MOST = 12_000

/** The bot whose memory a doc is, or null for any other doc. */
const memoryOf = (sql: Sql, id: string): string | null =>
	rows(
		sql,
		Schema.Struct({ memory: Schema.NullOr(Schema.String) }),
		"SELECT memory_of AS memory FROM docs WHERE id = ?",
		id,
	)[0]?.memory ?? null

/** A bot's memory doc's id: from the bot's own, so it is made once. */
export const memoryId = (bot: string) => `memory_${bot.replace(/^agent_/u, "")}`

/** Who makes a bot's memory doc: the board, as the bot connects. */
const memoryActor = (at: number): Actor => ({
	by: "memory",
	kind: "system",
	for: null,
	door: "system",
	at,
})

/** A doc and every doc under it, as a recursive read names them. */
const WITHIN = `WITH RECURSIVE within(id, level) AS (
	SELECT id, 1 FROM docs WHERE id = ?
	UNION ALL SELECT d.id, within.level + 1 FROM docs AS d JOIN within ON d.home = 'doc:' || within.id
	WHERE within.level <= ${DEPTH}
)`

/** The most docs one copy makes: a tree past this is copied a part at a time. */
const COPIED_INSIDE = 200
/** A doc's address, as another doc's text links it. */
const DOC_LINK = /\/doc\/([\w-]+)/gu
/** A table's address, as a doc's text links it. */
const TABLE_LINK = /\/table\/([\w-]+)/gu

/** A stored file's address, as a design's image or font names it. */
const STORED_FILE = /^\/api\/files\/([\w-]{1,80})$/u

/** Whether a row of docs is a whiteboard: its number counts steps, and names no kept version. */
const isWhiteboard = (sql: Sql, id: string) =>
	any(sql, "SELECT 1 FROM docs WHERE id = ? AND kind = 'whiteboard'", id)

/** The title of the highest archived doc above this one, when one is: restoring it brings this back. */
const archivedAbove = (sql: Sql, id: string): string | undefined =>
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

export const docType = (sql: Sql): RecordType => ({
	name: "doc",
	table: "docs",
	fields: DocFields,
	// a text goes back block by block, a design edit by edit and a whiteboard shape by shape, whatever
	// has come since: a text or a design then needs what the line left as well as what was before it
	stillKept: (id, field, from, to, held) => {
		const hasText = (digest: Value) =>
			any(sql, "SELECT 1 FROM doc_versions WHERE doc = ? AND digest = ?", id, String(digest))
		if (field === "body") {
			return hasText(to) && (held === from || hasText(from))
		}
		if (field !== "canvas") {
			return undefined
		}
		return isWhiteboard(sql, id)
			? any(
					sql,
					"SELECT 1 FROM whiteboard_steps WHERE doc = ? AND mark = ? AND was IS NOT NULL",
					id,
					Number(from),
				)
			: hasVersion(sql, id, Number(to)) && (held === from || hasVersion(sql, id, Number(from)))
	},
	check: (field, value, back = false) => {
		if (field === "project" && typeof value === "string") {
			openProject(sql, value, "There's no such project.", back)
		}
		if (
			field === "layout" &&
			typeof value === "string" &&
			Schema.decodeOption(LayoutJson)(value)._tag === "None"
		) {
			throw refusal("BadInput", "That isn't a page layout.")
		}
		// a copy of a doc keeps its cover, so the picture may be another doc's
		if (
			field === "cover" &&
			typeof value === "string" &&
			!rows(
				sql,
				Schema.Struct({ kind: Schema.String }),
				"SELECT kind FROM files WHERE id = ? AND home_type = 'doc' AND home IS NOT NULL AND archived = 0",
				value,
			).some((file) => SHOWN_PICTURES.has(file.kind))
		) {
			throw refusal("NotFound", "There's no such picture stored with a doc.")
		}
	},
	checkChange: (record, field, to) => {
		const id = String(record["id"])
		// a whiteboard's number counts its steps, and only goes up: a step is undone on its screen
		if (field === "canvas" && isWhiteboard(sql, id)) {
			if (!(typeof to === "number" && to > Number(record["canvas"] ?? 0))) {
				throw refusal("CannotUndo", "A whiteboard's steps are undone on the whiteboard itself.")
			}
			return
		}
		if (field === "canvas" && !(typeof to === "number" && hasVersion(sql, id, to))) {
			throw refusal("CannotUndo", "That version of the design is no longer kept.")
		}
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
			if (kind === "issue") {
				if (!any(sql, "SELECT 1 FROM issues WHERE id = ? AND archived = 0", target)) {
					throw refusal("NotFound", "There's no such issue.")
				}
				return
			}
			if (kind === "row") {
				if (
					!any(
						sql,
						`SELECT 1 FROM data_rows AS r JOIN data_tables AS t ON t.id = r.table_id
						WHERE r.id = ? AND NOT ${ROW_ARCHIVED}`,
						target,
					)
				) {
					throw refusal("NotFound", "There's no such row.")
				}
				return
			}
			if (!any(sql, "SELECT 1 FROM docs WHERE id = ? AND archived = 0", target)) {
				throw refusal("NotFound", "There's no such doc.")
			}
			// only a doc holds docs: under a design or a whiteboard no page shows them (KIR-1342)
			const [holder] = rows(sql, KindRow, "SELECT kind FROM docs WHERE id = ?", target)
			if (holder !== undefined && holder.kind !== "doc") {
				throw refusal(
					"NotAllowedHere",
					`Nothing goes under a ${holder.kind === "design" ? "design file" : holder.kind}.`,
				)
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
	mayChange: (record, actor, field) => {
		const id = String(record["id"])
		// put away with a doc above it, it is as archived as that one, and comes back with it alone;
		// moved out from under it, it is kept
		const above = field === "home" ? undefined : archivedAbove(sql, id)
		if (above !== undefined) {
			throw refusal(
				"Archived",
				`${String(record["title"])} came with the archived doc ${above} above it: restore that one to bring it back.`,
			)
		}
		// a bot's memory is notes now: the doc it was keeps what it held, and nobody changes it
		if (memoryOf(sql, id) !== null) {
			throw refusal(
				"NotAllowedHere",
				"A bot's memory is kept as notes now: a bot saves one with Remember, and its person edits them on its Memory tab.",
			)
		}
		const made = madeOf(sql, id)
		if (actor.untrusted === true && (made === undefined || !ownWork(made, actor))) {
			throw refusal(
				"NotYours",
				"A bot its person doesn't trust changes only the docs it made. Its person can trust it in Bots, Connected, or make this change themselves.",
			)
		}
	},
	// an edit of a canvas undone after others' edits: its parts put back that nobody has changed
	// since, as a new version, the rest left as they are
	undoOver: {
		field: "canvas",
		over: (record, was, now, key) => {
			const id = String(record["id"])
			const before = typeof was === "number" ? versionOf(sql, id, was) : undefined
			const after = typeof now === "number" ? versionOf(sql, id, now) : undefined
			if (before === undefined || after === undefined) {
				return undefined
			}
			const done = undoneOver(before, after, canvasOf(sql, id), `undo:${key}:`, (address) => {
				const file = STORED_FILE.exec(address)?.[1]
				return file !== undefined && attachedTo(sql, "doc", id, file)
			})
			if (done.putBack === 0) {
				if (done.leftAlone > 0) {
					// not a stale page: trying again finds the same, so say what stands and why
					throw refusal("Changed", ALL_BUILT_ON)
				}
				return undefined
			}
			// a mark is never used twice: above every edit count and every mark so far
			const mark = Math.max(opened(sql, id).seq, Number(record["canvas"] ?? 0)) + 1
			keepVersion(sql, id, mark, done.canvas)
			return { to: mark, left: done.leftAlone }
		},
	},
	// the text follows the digest: a save, and the undo of one. Its items follow the text when
	// it was set whole, and putting a doc away or bringing it back ends its sitting.
	follow: (record, field, to) => {
		const id = String(record["id"])
		if (field === "canvas" && typeof to === "number" && !isWhiteboard(sql, id)) {
			// the rows become the version named: an edit's new one, or an older one put back
			show(sql, id, to)
		}
		if (field === "body") {
			sql.run(
				"UPDATE docs SET text = (SELECT body FROM doc_versions WHERE doc = ?1 AND digest = ?2) WHERE id = ?1",
				id,
				String(to),
			)
			const [now] = rows(
				sql,
				Schema.Struct({ text: Schema.String }),
				"SELECT text FROM docs WHERE id = ?",
				id,
			)
			if (now !== undefined) {
				makeDocBody(sql).retext(id, now.text)
			}
		}
		if (field === "archived") {
			makeDocBody(sql).close(id)
		}
	},
	// an issue's docs, a row's and those of a table's rows, and the docs under them, go with it
	belongingTo: (typeName, id) =>
		typeName === "issue" || typeName === "row" || typeName === "table"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					`WITH RECURSIVE within(id) AS (
						SELECT id FROM docs WHERE ${
							typeName === "table"
								? "home IN (SELECT 'row:' || id FROM data_rows WHERE table_id = ?)"
								: "home = ?"
						}
						UNION SELECT d.id FROM docs AS d JOIN within ON d.home = 'doc:' || within.id
					) SELECT id FROM within`,
					typeName === "table" ? id : `${typeName}:${id}`,
				).map((row) => row.id)
			: [],
	heldBy: (id) =>
		any(sql, "SELECT 1 FROM docs WHERE home = ? LIMIT 1", under(id))
			? "Docs are still nested under it. Move them out first."
			: undefined,
})

const ArchivedRow = Schema.Struct({ archived: Flag })
const ListedRow = Schema.Struct({ ...DocListed.fields, archived: Flag })
/** A listed doc, with whether it or a doc above it is archived. */
const AwayRow = Schema.Struct({ ...ListedRow.fields, away: Schema.Int })
const DocRow = Schema.Struct({
	...Doc.mapFields(({ hidden: _, ...fields }) => fields).fields,
	layout: Schema.NullOr(Schema.String),
	archived: Flag,
})
/** A listed doc's columns, over `docs` and the doc at the top of its tree as `top`. */
const LISTED_COLUMNS = `docs.id, docs.kind, docs.title, docs.home, top.project, docs.icon, docs.cover, docs.created_by AS createdBy,
	docs.archived, docs.created_at AS createdAt, docs.updated_at AS updatedAt,
	(SELECT mark FROM design_thumbs WHERE design = docs.id AND picture <> '') AS thumb`
/**
 * The docs under some tops, SQL over `top`, each with its top and whether it is put away: it or a
 * doc above it is archived. What starts from a few docs goes up from each (`topOf`, `putAway`).
 */
const treeUnder = (tops: ReadonlyArray<string>) => `WITH RECURSIVE up(id, top, away) AS (
		SELECT top.id, top.id, top.archived FROM docs AS top
			${whereAll(["top.home IS NULL OR top.home NOT LIKE 'doc:%'", ...tops])}
		UNION ALL SELECT d.id, up.top, up.away OR d.archived FROM up CROSS JOIN docs AS d ON d.home = 'doc:' || up.id
	)`

/** A doc and each doc above it, as SQL over the doc's table alias. */
const upFrom = (doc: string): string =>
	`WITH RECURSIVE above(id, home, archived) AS (
		SELECT ${doc}.id, ${doc}.home, ${doc}.archived
		UNION SELECT d.id, d.home, d.archived FROM above CROSS JOIN docs AS d ON d.id = substr(above.home, 5)
			WHERE above.home LIKE 'doc:%'
	)`
/** The doc at the top of a doc's tree: itself, when it is in no other. */
const topOf = (doc: string): string =>
	`(${upFrom(doc)} SELECT id FROM above WHERE home IS NULL OR home NOT LIKE 'doc:%')`
/** Whether a doc is put away: it or a doc above it is archived. */
export const putAway = (doc: string): string => `(${upFrom(doc)} SELECT MAX(archived) FROM above)`

/** Copies a table into a doc, as `to`, with its columns, views and rows (`DataTables.copy`). */
type CopyTable = (from: string, to: string, doc: string, actor: Actor, key: string) => void

export const makeDocs = (
	sql: Sql,
	records: Records,
	notices: Notices,
	copyTable: CopyTable,
	carry: Carry,
) => {
	/**
	 * Whether a doc's text reads to this reader as a bot's own words, from outside: a bot's
	 * memory whose text its bot wrote last, read by anyone but that bot.
	 */
	const bornOutside = (id: string, reader: string): boolean => {
		const bot = memoryOf(sql, id)
		return (
			bot !== null &&
			bot !== reader &&
			any(
				sql,
				`SELECT 1 FROM (SELECT kind FROM changes WHERE type = 'doc' AND record = ? AND field = 'body'
					ORDER BY seq DESC LIMIT 1) WHERE kind = 'agent'`,
				id,
			)
		)
	}
	/** Which of a doc's title and text are from outside, as a copy of it made by this writer is marked. */
	const copiedFrom = (id: string, by: string): ReadonlyArray<string> => {
		const words = wordsFromOutside(sql, "doc", id, ["title", "body"])
		const whole = words.some((field) => field === "created" || field === "body")
		return !whole && bornOutside(id, by) ? [...words, "body"] : words
	}
	const body = makeDocBody(sql)
	/** The people a doc's text names now and did not before hear of it, once its line is written. */
	const mentioned = (id: string, before: string, after: string, actor: Actor) => {
		const had = new Set(notices.named(before))
		notices.mentionedIn(
			"doc",
			id,
			notices.named(after).filter((person) => !had.has(person)),
			actor,
			after,
		)
	}
	const read = (id: string): Doc | undefined => {
		const [row] = rows(
			sql,
			DocRow,
			`SELECT docs.id, docs.kind, docs.canvas, docs.title, docs.body, docs.text, docs.home, top.project, docs.icon, docs.cover, docs.layout,
				COALESCE((SELECT seq FROM doc_heads WHERE doc_heads.doc = docs.id), 0) AS edits,
				docs.created_by AS createdBy, docs.archived, docs.created_at AS createdAt, docs.updated_at AS updatedAt
			FROM docs CROSS JOIN docs AS top ON top.id = ${topOf("docs")} WHERE docs.id = ?`,
			id,
		)
		if (row === undefined) {
			return undefined
		}
		return {
			...row,
			layout: layoutOf(row.layout),
			archived: row.archived === 1,
			hidden: archivedAbove(sql, id) !== undefined,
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
		if (text.length > MEMORY_MOST && memoryOf(sql, doc) !== null) {
			throw refusal(
				"BadInput",
				`A bot's memory holds ${MEMORY_MOST.toLocaleString("en")} characters at most: keep what matters.`,
			)
		}
		const digest = digestOf(text)
		sql.run(
			"INSERT OR IGNORE INTO doc_versions (doc, digest, body, by, at) VALUES (?, ?, ?, ?, ?)",
			doc,
			digest,
			text,
			personFor(actor),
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

	/**
	 * Changes the body by ops, from a caller that held it at `since`, and answers what that
	 * caller lacks. The text is rewritten with them, and a person's edits within a sitting are
	 * one line of history, as a save's are. Each op has its own outcome: one sent again does
	 * nothing, and one from a sitting that has ended is Changed, for the caller to read again.
	 * With no ops it only reads.
	 *
	 * `opened` is the edit count the caller's page first read the doc at: a sitting begun before
	 * it is an earlier page's, and this page's typing begins a line of its own, so the undo key
	 * takes back only what was typed here.
	 */
	const editBody = (
		id: string,
		since: number,
		ops: ReadonlyArray<Op>,
		actor: Actor,
		key: string,
		opened?: number,
	): BodyEdited =>
		sql.atomically(() => {
			const doc = existing(id)
			if (doc.kind !== "doc") {
				throw refusal("NotAllowedHere", NO_TEXT[doc.kind])
			}
			if (ops.length > 0) {
				if (doc.archived) {
					throw refusal("Archived")
				}
				docType(sql).mayChange?.({ id, title: doc.title }, actor, "body")
			}
			const edited = body.apply(id, doc.text, since, ops)
			const digest = edited.applied === 0 ? doc.body : keep(id, edited.text, actor)
			if (digest !== doc.body) {
				// a sitting that was ended, is full, or began before this page read the doc is not
				// folded into: this edit begins a line
				const fresh =
					edited.head.closed === 1 ||
					edited.head.ops > SITTING_OPS ||
					(opened !== undefined && edited.head.began < opened)
				const replaced = fresh
					? null
					: records.amend(
							"doc",
							id,
							"body",
							doc.body,
							digest,
							actor,
							key,
							SITTING,
							sittingFrom(actor),
						)
				if (fresh) {
					records.edit("doc", id, "body", doc.body, digest, actor, key)
				}
				if (replaced === null) {
					body.began(id, edited.head.seq)
				} else if (!named(id, doc.body)) {
					sql.run("DELETE FROM doc_versions WHERE doc = ? AND digest = ?", id, doc.body)
				}
			}
			const now = existing(id)
			if (digest !== doc.body) {
				mentioned(id, doc.text, now.text, actor)
			}
			return { doc: now, outcomes: edited.outcomes, ...body.since(id, now.text, since) }
		})

	/** The docs inside one, the nearest first, each with what it is in: archived ones and what is in them left out. */
	const docsInside = (id: string) =>
		rows(
			sql,
			Schema.Struct({
				id: Schema.String,
				title: Schema.String,
				text: Schema.String,
				home: Schema.String,
			}),
			`WITH RECURSIVE inside(id, level) AS (
				SELECT id, 1 FROM docs WHERE home = 'doc:' || ? AND kind = 'doc' AND archived = 0
				UNION ALL SELECT d.id, inside.level + 1 FROM docs AS d JOIN inside ON d.home = 'doc:' || inside.id
				WHERE d.kind = 'doc' AND d.archived = 0 AND inside.level <= ${DEPTH}
			)
			SELECT docs.id, docs.title, docs.text, docs.home FROM inside JOIN docs ON docs.id = inside.id
			ORDER BY inside.level, docs.created_at, docs.id LIMIT ${COPIED_INSIDE + 1}`,
			id,
		)

	/** Changes fields of a doc as one command, whose lines an undo takes back together. */
	const changed = (
		id: string,
		steps: ReadonlyArray<{ readonly field: string; readonly was: Value; readonly to: Value }>,
		actor: Actor,
		key: string,
	): string => {
		steps.forEach(({ field, was, to }, at) =>
			records.edit("doc", id, field, was, to, actor, at === 0 ? key : `${key}${ADDED_WITH}${at}`),
		)
		return id
	}

	/** A doc going under something takes its top's project, so its own is cleared first. */
	const withoutProject = (id: string) =>
		rows(sql, Project, "SELECT project FROM docs WHERE id = ? AND project IS NOT NULL", id).map(
			({ project }) => ({ field: "project", was: project, to: null }),
		)

	/** The live tables in these docs, each with the doc it is in. */
	const tablesIn = (docs: ReadonlyArray<string>) =>
		docs.flatMap((doc) =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM data_tables WHERE home = ? AND archived = 0 ORDER BY created_at, id",
				`doc:${doc}`,
			).map(({ id }) => ({ id, doc })),
		)

	/**
	 * The docs and tables inside `from` as they will be inside `to`, its copy. A link in any of
	 * them, or in `to`, to another that is copied goes to the copy (`relinked`), so the copy is
	 * whole of its own: a row typed in its table is not typed in the first's.
	 */
	const copiesInside = (from: string, to: string) => {
		const inside = docsInside(from)
		if (inside.length > COPIED_INSIDE) {
			throw refusal("BadInput", `At most ${COPIED_INSIDE} docs are copied at once.`)
		}
		const copies = new Map([
			[from, to],
			...inside.map((doc, at) => [doc.id, `${to}-${at + 1}`] as const),
		])
		const tables = tablesIn([from, ...inside.map((doc) => doc.id)]).map((table, at) => ({
			from: table.id,
			to: `${to}-table-${at + 1}`,
			doc: copies.get(table.doc) ?? to,
		}))
		const tableCopies = new Map(tables.map((table) => [table.from, table.to]))
		const relinked = (text: string) =>
			text
				.replaceAll(DOC_LINK, (_, id: string) => `/doc/${copies.get(id) ?? id}`)
				.replaceAll(TABLE_LINK, (_, id: string) => `/table/${tableCopies.get(id) ?? id}`)
		return {
			relinked,
			tables,
			docs: inside.map((doc): NewDoc => ({
				id: copies.get(doc.id) ?? doc.id,
				title: doc.title,
				text: relinked(doc.text),
				home: `doc:${copies.get(doc.home.slice("doc:".length)) ?? to}`,
				copyOf: doc.id,
			})),
		}
	}

	/** The docs a filter leaves, oldest first, each with whether it or a doc above it is archived. */
	const listed = (filter: DocFilter): ReadonlyArray<typeof AwayRow.Type> => {
		const tops: Array<string> = []
		const topBinds: Array<Bind> = []
		if (filter.project !== undefined) {
			tops.push("top.project = ?")
			topBinds.push(filter.project)
		}
		if (filter.issue !== undefined) {
			tops.push("top.home = ?")
			topBinds.push(`issue:${filter.issue}`)
		}
		if (filter.row !== undefined) {
			tops.push("top.home = ?")
			topBinds.push(`row:${filter.row}`)
		} else if (filter.text === undefined && filter.mentions === undefined) {
			// a row's docs are found by their words and read with their row, never listed: a table of
			// thousands of rows is not thousands of docs in the tree
			tops.push("(top.home IS NULL OR top.home NOT LIKE 'row:%')")
		}
		// a bot's old memory is no list's or search's: its words are notes, which only its person reads
		const where = ["docs.kind = ?", "docs.memory_of IS NULL"]
		const kind = filter.kind ?? "doc"
		const binds: Array<Bind> = [kind]
		const found = containing(
			filter.text ?? "",
			"doc_words",
			"docs.title || ' ' || docs.text || ' ' || docs.words",
			"docs.rowid",
		)
		// the index finds the key as a run of letters; whether it stands alone is read from the text.
		// a key written before a prefix rename names the issue still (KIR-1380)
		const keys =
			filter.mentions === undefined
				? []
				: prefixesHere(sql).map((prefix) => `${prefix}-${filter.mentions}`)
		if (keys.length > 0) {
			found.where.push("docs.rowid IN (SELECT rowid FROM doc_words WHERE doc_words MATCH ?)")
			found.binds.push(keys.map((key) => `"${key}"`).join(" OR "))
		}
		const alone =
			keys.length === 0
				? undefined
				: new RegExp(`(?<![A-Za-z0-9])(?:${keys.join("|")})(?![0-9])`, "u")
		const named = (id: string) =>
			alone === undefined ||
			alone.test(
				rows(
					sql,
					Schema.Struct({ text: Schema.String }),
					"SELECT text || ' ' || words AS text FROM docs WHERE id = ?",
					id,
				)[0]?.text ?? "",
			)
		// docs come down from their tops; those its words find, and the few of another kind, go up to them
		const under = filter.project ?? filter.issue ?? filter.row
		const down = found.where.length === 0 && (kind === "doc" || under !== undefined)
		const away = down ? "up.away" : putAway("docs")
		if (filter.archived !== true) {
			where.push(`${away} = 0`)
		}
		const columns = `${LISTED_COLUMNS}, ${filter.archived === true ? away : "0"} AS away`
		return rows(
			sql,
			AwayRow,
			down
				? `${treeUnder(tops)} SELECT ${columns}
				FROM up CROSS JOIN docs ON docs.id = up.id JOIN docs AS top ON top.id = up.top
				${whereAll(where)}
				ORDER BY docs.created_at, docs.id`
				: `SELECT ${columns}
				FROM docs CROSS JOIN docs AS top ON top.id = ${topOf("docs")}
				${whereAll([...tops, ...found.where, ...where])}
				ORDER BY docs.created_at, docs.id`,
			...topBinds,
			...found.binds,
			...binds,
		).filter((row) => named(row.id))
	}

	const docs = {
		create: (doc: NewDoc, actor: Actor, key: string): Doc =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewDoc)(doc)) {
						throw refusal("BadInput")
					}
					if (any(sql, "SELECT 1 FROM docs WHERE id = ?", doc.id)) {
						throw refusal("IdTaken")
					}
					const kind = doc.kind ?? "doc"
					if (kind !== "doc" && (doc.text ?? "") !== "") {
						throw refusal("BadInput", NO_TEXT[kind])
					}
					const type = docType(sql)
					const home = doc.home ?? null
					const project = doc.project ?? null
					const copies =
						doc.inside === true && doc.copyOf !== undefined
							? copiesInside(doc.copyOf, doc.id)
							: { relinked: (text: string) => text, docs: [], tables: [] }
					// a copy looks like what it copies, with pictures of its own
					const [look] =
						doc.copyOf === undefined
							? []
							: rows(sql, Look, "SELECT icon, cover, layout FROM docs WHERE id = ?", doc.copyOf)
					const written = copies.relinked(doc.text ?? "")
					const pictures =
						doc.copyOf === undefined
							? undefined
							: carry(`${written} /api/files/${look?.cover ?? ""}`, "doc", doc.id, actor)
					const text = pictures?.renamed(written) ?? written
					const cover =
						typeof look?.cover === "string" ? (pictures?.of(look.cover) ?? look.cover) : null
					const body = digestOf(text)
					const fields = {
						title: doc.title,
						body,
						home,
						project,
						...(typeof look?.icon === "string" ? { icon: look.icon } : {}),
						...(cover === null ? {} : { cover }),
						...(typeof look?.layout === "string" ? { layout: look.layout } : {}),
					}
					type.check?.("project", project)
					sql.run(
						`INSERT INTO docs (id, kind, title, body, text, home, project, icon, cover, layout, created_by, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)`,
						doc.id,
						kind,
						doc.title,
						body,
						text,
						look?.icon ?? null,
						cover,
						look?.layout ?? null,
						personFor(actor),
						actor.at,
						actor.at,
					)
					keep(doc.id, text, actor)
					// placed by the same checks a move and a project change pass, before its first line is written
					const placed = { id: doc.id, home: null, project: null }
					if (home !== null) {
						type.checkChange?.(placed, "home", home)
					}
					if (project !== null) {
						type.checkChange?.({ ...placed, home }, "project", project)
					}
					sql.run("UPDATE docs SET home = ?, project = ? WHERE id = ?", home, project, doc.id)
					const copied = doc.copyOf === undefined ? [] : copiedFrom(doc.copyOf, actor.by)
					records.created("doc", doc.id, fields, actor, key, copied)
					// whoever the doc it copies names already heard of it there
					const said = doc.copyOf === undefined ? "" : (read(doc.copyOf)?.text ?? "")
					mentioned(doc.id, said, text, actor)
					for (const inside of copies.docs) {
						docs.create(inside, actor, `${key}:${inside.id}`)
					}
					for (const table of copies.tables) {
						copyTable(table.from, table.to, table.doc, actor, `${key}:${table.to}`)
					}
					return doc.id
				}),
			),

		/**
		 * Moves a doc from where the caller saw it to another place. Its lines are written together, so
		 * one Ctrl+Z puts it back where it was (`Board.undoLast`).
		 */
		move: (id: string, from: DocPlace, to: DocPlace, actor: Actor, key: string): Doc =>
			existing(
				records.once(key, () => {
					const doc = existing(id)
					// under something, the project a page saw is its top's
					if (doc.home !== from.home || (doc.home === null && doc.project !== from.project)) {
						throw refusal("Changed")
					}
					const home = { field: "home", was: from.home, to: to.home }
					const project = {
						field: "project",
						was: from.home === null ? from.project : null,
						to: to.home === null ? to.project : null,
					}
					// only a doc at the top may name a project: cleared before it goes under, set once it is up
					const steps = to.home === null ? [home, project] : [project, home]
					return changed(
						id,
						steps.filter(({ was, to: next }) => was !== next),
						actor,
						key,
					)
				}),
			),

		/** Changes the title, the project, the icon or the cover, or puts it away or back; see `Records.edit`. */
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
					const cleared = field === "home" && to !== null ? withoutProject(id) : []
					return changed(id, [...cleared, { field, was, to }], actor, key)
				}),
			),

		/**
		 * Saves the body whole. `was` is the digest of the text the writer
		 * loaded: if someone else saved since, it is refused as Changed and
		 * nothing is overwritten. A person's saves within ten minutes of
		 * the first are one sitting: one line of history from the text
		 * before the sitting to the text now, so undo puts back the sitting.
		 * A version brought back (`back`) is a line of its own, never folded:
		 * the text it replaced is kept and can be undone to.
		 */
		save: (
			id: string,
			was: string,
			text: string,
			actor: Actor,
			key: string,
			/** a version brought back, not more typing */
			back = false,
		): Doc =>
			existing(
				records.once(key, () => {
					const doc = existing(id)
					if (doc.kind !== "doc") {
						throw refusal("NotAllowedHere", NO_TEXT[doc.kind])
					}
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
					if (back) {
						// its own line, never folded into the sitting: folding a run that ends where it
						// began leaves no line, and the text just replaced would be gone with it
						records.bringBack("doc", id, "body", doc.body, digest, actor, key)
						mentioned(id, doc.text, text, actor)
						return id
					}
					// one sitting is one line: Records folds this save into the writer's own latest
					const replaced = records.amend(
						"doc",
						id,
						"body",
						doc.body,
						digest,
						actor,
						key,
						SITTING,
						sittingFrom(actor),
					)
					// the text between two saves of a sitting is kept only while a line still names it
					if (replaced !== null && !named(id, doc.body)) {
						sql.run("DELETE FROM doc_versions WHERE doc = ? AND digest = ?", id, doc.body)
					}
					mentioned(id, doc.text, text, actor)
					return id
				}),
			),

		editBody,

		/** What a caller that held the doc's body at `since` lacks (0: it holds nothing). */
		readBody: (id: string, since: number): BodyEdited =>
			sql.atomically(() => {
				const doc = existing(id)
				// its id follows from its bot's, which every member is told
				if (memoryOf(sql, id) !== null) {
					throw refusal("NotFound")
				}
				if (doc.kind !== "doc") {
					throw refusal("NotAllowedHere", NO_TEXT[doc.kind])
				}
				// a body read for the first time is made now, which its edit count tells
				const lacks = body.since(id, doc.text, since)
				return { doc: existing(id), outcomes: [], ...lacks }
			}),

		/** The doc's blocks in order, each by its id with the markdown it writes. */
		blocks: (id: string): ReadonlyArray<Item> => {
			const doc = existing(id)
			return doc.kind === "doc" ? shown(body.read(id, doc.text)) : []
		},

		/** What a batch of block edits would do to the doc as it is now, without doing it. */
		tryEdits: (id: string, edits: ReadonlyArray<Edit>, asRead?: AsRead): Edits => {
			const doc = existing(id)
			if (doc.kind !== "doc") {
				throw refusal("NotAllowedHere", NO_TEXT[doc.kind])
			}
			let count = 0
			return editsToOps(body.read(id, doc.text), edits, () => `try:${(count += 1)}`, asRead)
		},

		/**
		 * Changes the body one block at a time, for a writer that holds no screen: each edit
		 * names its block, and all of them apply or none does. Sent again with the same key
		 * it does nothing. Answers the items it made, in the order they were asked for.
		 */
		editBlocks: (
			id: string,
			edits: ReadonlyArray<Edit>,
			actor: Actor,
			key: string,
			asRead?: AsRead,
		) =>
			sql.atomically(() => {
				const doc = existing(id)
				if (doc.kind !== "doc") {
					throw refusal("NotAllowedHere", NO_TEXT[doc.kind])
				}
				const now = body.read(id, doc.text)
				const mine = (op: Op) => op.id.startsWith(`${key}:`)
				const before = now.log.filter(({ op }) => mine(op)).map(({ op }) => op)
				if (before.length > 0 || records.ran(key) !== undefined) {
					// a retry: what the first one made, if its sitting still holds it
					return {
						doc,
						made: before.filter((op) => op.action === "add").map((op) => op.item),
					}
				}
				let count = 0
				const made = editsToOps(now, edits, () => `${key}:${(count += 1)}`, asRead)
				if (made.refused !== undefined) {
					const { tag, edit, block } = made.refused
					const which = `Edit ${edit + 1} of ${edits.length}`
					throw tag === "NotFound"
						? refusal(
								"NotFound",
								`${which}: there is no block ${block ?? ""} in this doc. Nothing was changed: read the doc again for its blocks.`,
							)
						: tag === "Changed"
							? refusal(
									"Changed",
									`${which}: block ${block ?? ""} no longer reads as \`was\` says. Nothing was changed: read the doc again, then edit.`,
								)
							: refusal(
									"BadInput",
									`${which}: ${block === null ? "an insert" : `block ${block}`} needs words (to remove a block, delete it), and a block is not moved under itself. Nothing was changed.`,
								)
				}
				const edited = editBody(id, body.head(id)?.seq ?? 0, made.ops, actor, key)
				return { doc: edited.doc, made: made.made }
			}),

		/**
		 * Undoes one line of the body's history on a doc that has moved on since: each block the
		 * line changed is put back if it still says what the line left, and a block someone has
		 * changed since is left as it is. Answers how many were left. Refused as Changed when
		 * nothing the line did still stands, or a text it names is no longer kept.
		 */
		revert: (seq: number, actor: Actor, key: string): number =>
			sql.atomically(() => {
				const line = records.line(seq)
				if (line === undefined || line.type !== "doc" || line.field !== "body") {
					throw refusal("CannotUndo")
				}
				const doc = existing(line.record)
				const text = (digest: unknown) =>
					typeof digest === "string"
						? rows(
								sql,
								Schema.Struct({ text: Schema.String }),
								"SELECT body AS text FROM doc_versions WHERE doc = ? AND digest = ?",
								doc.id,
								digest,
							)[0]?.text
						: undefined
				const was = text(line.was)
				const now = text(line.now)
				if (was === undefined || now === undefined) {
					throw refusal("Changed")
				}
				const held = body.since(doc.id, doc.text, 0).items.filter((item) => item.deleted === "")
				const before: Body = { items: new Map(held.map((item) => [item.id, item])), log: [] }
				// worked out here and written as text: these ops' ids never leave this call
				let made = 0
				const undo = revertOps(before, was, now, () => `undo-${(made += 1)}`)
				const after = applyAll(before, undo.ops)
				const put = toMarkdown(after.body)
				if (undo.ops.length === 0 || put === doc.text) {
					throw refusal("Changed")
				}
				// the items follow the text, keeping every block that did not change
				records.undoneTo(seq, doc.body, keep(doc.id, put, actor), actor, key)
				return undo.left
			}),

		/**
		 * Removes a doc its maker opened and left untouched: still "Untitled", nothing in it, no other
		 * line of history, no comment, nothing under it, starred by nobody. Archived and erased as one,
		 * so a New doc pressed and left leaves nothing behind. Anything done in it keeps it: Changed.
		 */
		discard: (id: string, actor: Actor, key: string): void => {
			personOnly("DocDiscard", actor)
			records.once(key, () => {
				const doc = existing(id)
				const untouched =
					doc.kind === "doc" &&
					!doc.archived &&
					doc.createdBy === actor.by &&
					(doc.title.trim() === "" || doc.title === UNTITLED) &&
					doc.text.trim() === "" &&
					// made by its person themself: a bot's empty doc is one it is about to write in
					records
						.history("doc", id)
						.every((line) => line.field === "created" && line.kind === "person") &&
					!any(sql, "SELECT 1 FROM messages WHERE home_type = 'doc' AND home = ?", id) &&
					!any(sql, "SELECT 1 FROM docs WHERE home = ?", `doc:${id}`) &&
					!any(sql, "SELECT 1 FROM stars WHERE record_type = 'doc' AND record = ?", id)
				if (!untouched) {
					throw refusal("Changed", "Something was done in this doc, so it is kept.")
				}
				records.edit("doc", id, "archived", false, true, actor, `${key}:archived`)
				records.purge("doc", id, actor, key)
				return id
			})
		},

		/** Erases an archived doc with nothing under it: its text, its versions, its words in history. Only a person may. */
		purge: (id: string, actor: Actor, key: string): void => {
			personOnly("PurgeDoc", actor)
			records.once(key, () => {
				records.purge("doc", id, actor, key)
				return id
			})
		},

		// a bot's old memory doc is no one's to read: its words moved into notes, which only its person
		// reads (BotNotes.ts). It is kept, untouched, so nothing is lost
		get: (id: string) => (memoryOf(sql, id) === null ? read(id) : undefined),
		/** Whether a doc is there to be opened, and nothing of what is in it: `get` reads its whole body. */
		flags: (id: string): { readonly archived: boolean; readonly hidden: boolean } | undefined => {
			const [row] = rows(sql, ArchivedRow, "SELECT archived FROM docs WHERE id = ?", id)
			return row === undefined || memoryOf(sql, id) !== null
				? undefined
				: { archived: row.archived === 1, hidden: archivedAbove(sql, id) !== undefined }
		},
		/**
		 * A bot's memory doc, made the first time the bot asks for it (whoami): an empty doc of its
		 * own, under the bot. One that has it already is answered it as it is.
		 */
		remember: (bot: string, client: string, at: number): Doc => {
			const id = memoryId(bot)
			const had = read(id)
			if (had !== undefined) {
				return had
			}
			return sql.atomically(() => {
				docs.create(
					{ id, title: `${client} memory`.slice(0, 200) },
					memoryActor(at),
					`memory:${bot}`,
				)
				sql.run("UPDATE docs SET memory_of = ? WHERE id = ?", bot, id)
				return existing(id)
			})
		},
		/** A bot's memory doc, if it has one yet. */
		memory: (bot: string): Doc | undefined => read(memoryId(bot)),
		bornOutside,
		/** The bot whose old memory doc this is, or null for any other doc. */
		memoryBot: (id: string): string | null => memoryOf(sql, id),
		/** A bot's old memory doc's text, for what moves into its notes. */
		memoryText: (bot: string): string => read(memoryId(bot))?.text ?? "",

		writable: (id: string, actor: Actor): boolean => writesDirectly(sql, id, actor),

		/** The versions of a doc's text that are kept, newest first. */
		versions: (id: string, take = -1) =>
			rows(
				sql,
				DocVersion,
				"SELECT digest, by, at FROM doc_versions WHERE doc = ? ORDER BY at DESC, digest LIMIT ?",
				id,
				take,
			),

		/** The latest edits of a doc's text, newest first: what its versions list shows. */
		edits: (id: string): ReadonlyArray<TextEdit> => {
			const lines = rows(
				sql,
				Schema.Struct({
					seq: Schema.Int,
					by: Schema.String,
					kind: Kind,
					at: Schema.Int,
					was: Schema.NullOr(Schema.String),
					now: Schema.NullOr(Schema.String),
					undoes: Schema.NullOr(Schema.Int),
				}),
				`SELECT seq, by, kind, at, was, now, undoes FROM changes
				WHERE type = 'doc' AND record = ? AND field = 'body' ORDER BY seq DESC LIMIT ?`,
				id,
				EDITS_SHOWN * 2,
			).map((line) => ({ ...line, was: digestIn(line.was), now: digestIn(line.now) }))
			// undone: a line an undo names, where that undo has not been undone in its turn
			const undoneBy = new Map<number, number>()
			for (const line of lines.toReversed()) {
				if (line.undoes !== null) {
					undoneBy.set(line.undoes, line.seq)
				}
			}
			const undone = (seq: number): boolean => {
				const by = undoneBy.get(seq)
				return by !== undefined && !undone(by)
			}
			const shownLines = lines.slice(0, EDITS_SHOWN)
			const digests = [
				...new Set(
					shownLines.flatMap((line) => [line.was, line.now]).filter((each) => each !== null),
				),
			]
			const kept = new Map(
				digests.length === 0
					? []
					: rows(
							sql,
							Schema.Struct({ digest: Schema.String, body: Schema.String, at: Schema.Int }),
							// one bound value for them all: 50 lines name up to 100 texts, and a deployed
							// board binds at most 100 values in one statement
							"SELECT digest, body, at FROM doc_versions WHERE doc = ? AND digest IN (SELECT value FROM json_each(?))",
							id,
							JSON.stringify(digests),
						).map((version) => [version.digest, version]),
			)
			return shownLines.map((line) => {
				const before = line.was === null ? undefined : kept.get(line.was)
				const after = line.now === null ? undefined : kept.get(line.now)
				const counts =
					before === undefined || after === undefined
						? null
						: countsOf(compared(before.body, after.body))
				return {
					...line,
					added: counts?.now ?? null,
					removed: counts?.then ?? null,
					undone: undone(line.seq),
					// a text first saved before this line: brought back, not typed anew
					restores:
						line.undoes === null && after !== undefined && after.at < line.at ? after.at : null,
				}
			})
		},

		/** One kept version's text, with who saved it and when. */
		version: (id: string, digest: string) =>
			memoryOf(sql, id) !== null
				? undefined
				: rows(
						sql,
						Schema.Struct({ text: Schema.String, by: Schema.String, at: Schema.Int }),
						"SELECT body AS text, by, at FROM doc_versions WHERE doc = ? AND digest = ?",
						id,
						digest,
					)[0],

		/**
		 * Docs, design files and whiteboards whose words match, the newest first: what a search
		 * finds. A design or a whiteboard is found by its title, having no text.
		 */
		found: (text: string, archived = false): ReadonlyArray<DocListed> => {
			// one put away by an archive above it is found as archived too (KIR-1370)
			return DocKind.literals
				.flatMap((kind) => listed({ text, kind, ...(archived ? { archived } : {}) }))
				.map(({ away, ...doc }) => ({ ...doc, archived: away === 1 }))
				.toSorted((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
		},

		/** The row a doc is on, itself or with the docs above it; null for any other doc. */
		rowOver: (id: string): string | null => {
			const top = rows(
				sql,
				Home,
				`SELECT top.home FROM docs CROSS JOIN docs AS top ON top.id = ${topOf("docs")} WHERE docs.id = ?`,
				id,
			)[0]?.home
			return top?.startsWith("row:") === true ? top.slice("row:".length) : null
		},

		/**
		 * The docs on every table's rows and those under them, oldest first, with their table: what a
		 * list leaves out, for what must have every doc. None that is put away, or whose row is.
		 */
		onRows: () =>
			rows(
				sql,
				Schema.Struct({ ...ListedRow.fields, home: Schema.String, table: Schema.String }),
				`${treeUnder(["top.home LIKE 'row:%'"])} SELECT ${LISTED_COLUMNS}, r.table_id AS "table"
				FROM docs JOIN up ON up.id = docs.id JOIN docs AS top ON top.id = up.top
				JOIN data_rows AS r ON top.home = 'row:' || r.id
				JOIN data_tables AS t ON t.id = r.table_id
				WHERE NOT ${ROW_ARCHIVED} AND docs.kind = 'doc' AND docs.memory_of IS NULL
					AND up.away = 0
				ORDER BY docs.created_at, docs.id`,
			).map(({ table, ...doc }) => ({
				table,
				home: doc.home,
				doc: { ...doc, archived: doc.archived === 1 },
			})),

		/** Docs, oldest first: a workspace's tree is read whole. */
		list: (filter: DocFilter): ReadonlyArray<DocListed> =>
			listed(filter).map(({ away: _, ...doc }) => ({ ...doc, archived: doc.archived === 1 })),

		/**
		 * The docs whose text links to this doc, oldest first: those in the tree and not put away,
		 * never the doc itself.
		 */
		linkingTo: (id: string): ReadonlyArray<DocListed> => {
			const path = docPath(id)
			return rows(
				sql,
				Schema.Struct({ ...ListedRow.fields, text: Schema.String }),
				`SELECT ${LISTED_COLUMNS}, docs.text
				FROM docs CROSS JOIN docs AS top ON top.id = ${topOf("docs")}
				WHERE docs.rowid IN (SELECT rowid FROM doc_words WHERE doc_words MATCH ?)
					AND docs.id <> ? AND instr(docs.text, ?) > 0
					AND docs.kind = 'doc' AND docs.memory_of IS NULL AND ${putAway("docs")} = 0
				ORDER BY docs.created_at, docs.id LIMIT 200`,
				phraseOf(path),
				id,
				path,
			).flatMap(({ text, ...row }) =>
				namesPath(text, path) ? [{ ...row, archived: row.archived === 1 }] : [],
			)
		},
	}
	return docs
}
export type Docs = ReturnType<typeof makeDocs>
