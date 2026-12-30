import { Schema } from "effect"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id, ownWork } from "./Values.ts"
import { readable, readerOf } from "./Channels.ts"
import type { Actor } from "./Values.ts"
import type { HomeType } from "./Messages.ts"

const MB = 1024 * 1024
/** How long uploaded bytes wait to be attached before they are deleted. */
export const UPLOAD_LASTS = 3_600_000
/** How many files one message, issue or project may carry. */
/** The most files each carries. */
export const FILES_A_HOME = { message: 10, issue: 100, project: 100, doc: 200 } as const

/** What a file may be attached to. */
export const FileHome = Schema.Literals(["issue", "project", "message", "doc"])
export type FileHome = typeof FileHome.Type

/**
 * The pictures a page may show in itself: kinds that cannot run script. The server serves only
 * these to be shown (anything else downloads), and a thread draws only these as thumbnails: one
 * list, so the two cannot disagree about a kind.
 */
export const SHOWN_PICTURES: ReadonlySet<string> = new Set([
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/gif",
	"image/avif",
])
/** The one document a page may show in itself, at an address of its own that serves nothing else. */
export const PDF = "application/pdf"
export const pdfViewOf = (id: string): string => `/api/files/${id}/pdf`
/** Whether bytes begin as a PDF does, at the very first: what a file is called proves nothing. */
export const beginsAsPdf = (bytes: Uint8Array): boolean =>
	Array.from("%PDF-").every((letter, at) => bytes[at] === letter.charCodeAt(0))

/** Every image, for its size limit: the shown ones, and a drawing that may hold script. */
const IMAGES = new Set([...SHOWN_PICTURES, "image/svg+xml"])
export const FONTS: ReadonlySet<string> = new Set([
	"font/woff",
	"font/woff2",
	"font/ttf",
	"font/otf",
])
/** The most bytes a file of this kind may have: images 20 MB, fonts 10 MB, anything else 100 MB. */
export const limitOf = (kind: string): number =>
	IMAGES.has(kind) ? 20 * MB : FONTS.has(kind) ? 10 * MB : 100 * MB

/** A file's kind as browsers name it: "image/png". */
const Kind = Schema.String.check(Schema.isPattern(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/u))
/** SHA-256 of the bytes, in hex. */
const Digest = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u))
const FileName = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(255))

const Ending = Schema.Struct({ ending: Schema.String })

/** What a caller says about bytes it is about to upload. */
export const NewFile = Schema.Struct({
	id: Id,
	name: FileName,
	kind: Kind,
	size: Schema.Int.check(Schema.isGreaterThan(0)),
	digest: Digest,
})
export type NewFile = typeof NewFile.Type

/**
 * A file: a record with bytes behind it in the blob store, under a key
 * nobody can guess. It is uploaded first, then attached to an issue, a
 * project or a message by whoever uploaded it; until then it has no home.
 */
export const File = Schema.Struct({
	id: Id,
	name: FileName,
	kind: Kind,
	size: Schema.Int,
	digest: Digest,
	/** Who uploaded it: a person, or the bot acting for them. */
	uploader: Schema.String,
	uploadedAt: Schema.Int,
	homeType: Schema.NullOr(FileHome),
	home: Schema.NullOr(Id),
	archived: Schema.Boolean,
})
export type File = typeof File.Type

const FileRow = Schema.Struct({
	...File.fields,
	archived: Flag,
	blob: Schema.String,
	/** The person a bot uploaded it for: theirs to attach while it is unattached, no one else's. */
	uploadedFor: Schema.NullOr(Schema.String),
})
const COLUMNS =
	"id, name, kind, size, digest, uploader, uploaded_for AS uploadedFor, uploaded_at AS uploadedAt, home_type AS homeType, home, archived, blob"
// a doc is a page or a design file: both carry files, a page its pictures and a design its images
const HOME_TABLE = {
	issue: "issues",
	project: "projects",
	message: "messages",
	doc: "docs",
} as const
const Blob = Schema.Struct({ blob: Schema.String })

/**
 * What may show a file whatever it is on, each asked for one that shows ?1: a text by its address, a
 * cover, what is drawn on a design or a whiteboard, a version that can be brought back, and the copy
 * a public link shows. A copy of an issue, a doc or a whiteboard names the first one's files.
 */
const SHOWING: ReadonlyArray<readonly [FileHome, string]> = [
	["issue", "SELECT id FROM issues WHERE instr(description, '/api/files/' || ?1) > 0"],
	["project", "SELECT id FROM projects WHERE instr(description, '/api/files/' || ?1) > 0"],
	["doc", "SELECT id FROM docs WHERE cover = ?1 OR instr(text, '/api/files/' || ?1) > 0"],
	["doc", "SELECT doc AS id FROM whiteboard_shapes WHERE instr(shape, '/api/files/' || ?1) > 0"],
	[
		"doc",
		`SELECT file AS id FROM design_layers WHERE instr(content, '/api/files/' || ?1) > 0
			OR instr(styles, '/api/files/' || ?1) > 0`,
	],
	["doc", "SELECT file AS id FROM design_fonts WHERE instr(address, '/api/files/' || ?1) > 0"],
	["message", "SELECT id FROM messages WHERE instr(body, '/api/files/' || ?1) > 0"],
	[
		"doc",
		`SELECT docs.id FROM public_links AS link JOIN docs ON docs.id = link.item
			WHERE link.revoked_at IS NULL AND instr(link.kept, '"' || ?1 || '"') > 0`,
	],
	["doc", "SELECT doc AS id FROM doc_versions WHERE instr(body, '/api/files/' || ?1) > 0"],
	["doc", "SELECT file AS id FROM design_versions WHERE instr(canvas, '/api/files/' || ?1) > 0"],
]
const Showing = Schema.Struct({ id: Schema.String })

export const fileType = (sql: Sql): RecordType => ({
	name: "file",
	table: "files",
	// a file never changes: only whether it is archived
	fields: {},
	// what it is on goes: so does the file. An issue's or project's messages carry files too.
	belongingTo: (typeName, id) =>
		typeName === "issue" ||
		typeName === "project" ||
		typeName === "channel" ||
		typeName === "doc" ||
		typeName === "message"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					`SELECT id FROM files WHERE (home_type = ? AND home = ?)
						OR (home_type = 'message' AND home IN (SELECT id FROM messages WHERE home_type = ? AND home = ?))`,
					typeName,
					id,
					typeName,
					id,
				).map((row) => row.id)
			: [],
	// a picture that a copy of what was purged shows is the copy's from then on. One put away is shown by
	// nothing, and one of a message goes with it: whoever wrote its address elsewhere may not have read it
	keptByAnother: (id) => {
		if (
			!any(sql, "SELECT 1 FROM files WHERE id = ? AND archived = 0 AND home_type <> 'message'", id)
		) {
			return false
		}
		for (const [homeType, asked] of SHOWING) {
			const [home] = rows(sql, Showing, `${asked} LIMIT 1`, id)
			if (home !== undefined) {
				sql.run("UPDATE files SET home_type = ?, home = ? WHERE id = ?", homeType, home.id, id)
				return true
			}
		}
		return false
	},
})

/** Every stored file a text names by its address. */
const NAMED = /\/api\/files\/([\w-]{1,80})/gu

/** What a copy shows in place of the first's files: its own, with the same bytes. */
export interface Carried {
	/** the copy's own file for one of the first's; the first's where the copy has none */
	readonly of: (id: string) => string
	/** whether the copy has a file of its own for each that a text names */
	readonly has: (text: string) => boolean
	/** a text with the copy's own addresses in it */
	readonly renamed: (text: string) => string
}
export type Carry = (text: string, homeType: "issue" | "doc", home: string, actor: Actor) => Carried

const shown = (row: typeof FileRow.Type): File => {
	const { blob: _blob, uploadedFor: _for, ...file } = row
	return { ...file, archived: row.archived === 1 }
}

/** Whether a file is attached to a record and not put away: what a design may show. */
export const attachedTo = (sql: Sql, homeType: FileHome, home: string, id: string): boolean =>
	any(
		sql,
		"SELECT 1 FROM files WHERE id = ? AND home_type = ? AND home = ? AND archived = 0",
		id,
		homeType,
		home,
	)

/** How many keys one sweep hands over: the most a bucket deletes in one call. */
const SWEEP_MOST = 1000

export const makeFiles = (sql: Sql, records: Records) => {
	const read = (id: string) =>
		rows(sql, FileRow, `SELECT ${COLUMNS} FROM files WHERE id = ?`, id)[0]
	const existing = (id: string) => {
		const row = read(id)
		if (row === undefined) {
			throw refusal("NotFound")
		}
		return row
	}

	return {
		/** Which of these endings a file's id here has: an import gives a file one that says what it was. */
		endingsOf: (endings: ReadonlyArray<string>): ReadonlySet<string> =>
			new Set(
				rows(
					sql,
					Ending,
					"SELECT DISTINCT substr(id, -16) AS ending FROM files WHERE substr(id, -16) IN (SELECT value FROM json_each(?))",
					JSON.stringify(endings),
				).map(({ ending }) => ending),
			),

		get: (id: string): File | undefined => {
			const row = read(id)
			return row === undefined ? undefined : shown(row)
		},

		/**
		 * Makes room for bytes about to be uploaded: checks their kind and
		 * size, and answers the key to store them under. The key is random and
		 * belongs to this one file and its copies (`carry`). `blob` comes from the server, never a caller.
		 */
		begin: (file: NewFile, blob: string, actor: Actor): string => {
			if (!Schema.is(NewFile)(file)) {
				throw refusal("BadInput", "A file needs a name, a kind, a size and its SHA-256.")
			}
			if (file.size > limitOf(file.kind)) {
				throw refusal(
					"BadInput",
					`That is too big: ${file.kind} files can be up to ${limitOf(file.kind) / MB} MB.`,
				)
			}
			if (read(file.id) !== undefined) {
				throw refusal("IdTaken")
			}
			sql.run(
				`INSERT INTO files (id, blob, name, kind, size, digest, uploader, uploaded_for, uploaded_at, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				file.id,
				blob,
				file.name,
				file.kind,
				file.size,
				file.digest,
				actor.by,
				actor.kind === "person" ? null : actor.for,
				actor.at,
				actor.at,
				actor.at,
			)
			return blob
		},

		/** Forgets an upload whose bytes never arrived or didn't match. */
		abandon: (id: string): void => {
			sql.run("DELETE FROM files WHERE id = ? AND home IS NULL", id)
		},

		/**
		 * Attaches uploaded bytes to an issue, a project or a message: only by
		 * whoever uploaded them, within the hour, and to something that is
		 * there and not archived. From then on the file is a record with history.
		 */
		attach: (id: string, homeType: FileHome, home: string, actor: Actor, key: string): File =>
			shown(
				existing(
					records.once(key, () => {
						const file = existing(id)
						if (file.home !== null) {
							throw refusal("IdTaken", "That file is already attached.")
						}
						if (!ownWork({ by: file.uploader, for: file.uploadedFor }, actor)) {
							throw refusal("NotYours", "Only whoever uploaded a file can attach it.")
						}
						if (actor.at - file.uploadedAt > UPLOAD_LASTS) {
							throw refusal("NotFound", "That upload is more than an hour old. Upload it again.")
						}
						if (
							!Schema.is(FileHome)(homeType) ||
							!any(sql, `SELECT 1 FROM ${HOME_TABLE[homeType]} WHERE id = ? AND archived = 0`, home)
						) {
							throw refusal("NotFound", `There is no ${homeType} like that to attach it to.`)
						}
						const count =
							rows(
								sql,
								Schema.Struct({ count: Schema.Int }),
								"SELECT COUNT(*) AS count FROM files WHERE home_type = ? AND home = ? AND archived = 0",
								homeType,
								home,
							)[0]?.count ?? 0
						if (count >= FILES_A_HOME[homeType]) {
							throw refusal(
								"BadInput",
								`A ${homeType} carries at most ${FILES_A_HOME[homeType]} files.`,
							)
						}
						sql.run(
							"UPDATE files SET home_type = ?, home = ?, updated_at = ? WHERE id = ?",
							homeType,
							home,
							actor.at,
							id,
						)
						records.created(
							"file",
							id,
							{ name: file.name, kind: file.kind, size: file.size, homeType, home },
							actor,
							key,
						)
						return id
					}),
				),
			),

		/**
		 * Gives a copy, `home`, files of its own for those its text names: the same bytes, so that what is
		 * done to the first's leaves the copy's. One put away stays the first's, and so does one of a
		 * message, which not everyone may read. The making of the copy is their line in the history.
		 */
		carry: (text: string, homeType: "issue" | "doc", home: string, actor: Actor): Carried => {
			const carried = new Map<string, string>()
			let number = 1
			for (const id of new Set([...text.matchAll(NAMED)].map(([, named = ""]) => named))) {
				// a design's cover is carried as the design is made, and what is drawn on it after
				while (read(`${home}-file-${number}`) !== undefined) {
					number += 1
				}
				const own = `${home}-file-${number}`
				sql.run(
					`INSERT INTO files (id, blob, name, kind, size, digest, uploader, uploaded_for, uploaded_at, home_type, home, created_at, updated_at)
					SELECT ?1, blob, name, kind, size, digest, ?2, ?3, ?4, ?5, ?6, ?4, ?4 FROM files
						WHERE id = ?7 AND archived = 0 AND home IS NOT NULL AND home_type <> 'message'`,
					own,
					actor.by,
					actor.kind === "person" ? null : actor.for,
					actor.at,
					homeType,
					home,
					id,
				)
				if (read(own) !== undefined) {
					carried.set(id, own)
				}
			}
			const of = (id: string) => carried.get(id) ?? id
			return {
				of,
				has: (named) => [...named.matchAll(NAMED)].every(([, id = ""]) => carried.has(id)),
				renamed: (named) => named.replaceAll(NAMED, (_, id: string) => `/api/files/${of(id)}`),
			}
		},

		/** Archives or restores a file: undo of attaching it archives it. */
		edit: (id: string, was: boolean, to: boolean, actor: Actor, key: string): File =>
			shown(
				existing(
					records.once(key, () => {
						records.edit("file", id, "archived", was, to, actor, key)
						return id
					}),
				),
			),

		/** The files on an issue, a project or a message, oldest first; archived ones left out. */
		/** Whether a file is attached to this home and not archived: what may be drawn or linked there. */
		attachedTo: (homeType: FileHome, home: string, id: string): boolean =>
			attachedTo(sql, homeType, home, id),

		of: (homeType: FileHome, home: string): ReadonlyArray<File> =>
			rows(
				sql,
				FileRow,
				`SELECT ${COLUMNS} FROM files WHERE home_type = ? AND home = ? AND archived = 0 ORDER BY uploaded_at, id`,
				homeType,
				home,
			).map(shown),

		/** The files on these messages, oldest first, in one read; archived ones left out. */
		onMessages: (messages: ReadonlyArray<string>): ReadonlyArray<File> =>
			rows(
				sql,
				FileRow,
				`SELECT ${COLUMNS} FROM files WHERE home_type = 'message' AND archived = 0
					AND home IN (SELECT value FROM json_each(?))
					ORDER BY uploaded_at, id`,
				JSON.stringify(messages),
			).map(shown),

		/** The files on the messages of an issue's or project's thread, in one read; archived ones left out. */
		inThread: (homeType: HomeType, home: string): ReadonlyArray<File> =>
			rows(
				sql,
				FileRow,
				`SELECT ${COLUMNS} FROM files WHERE home_type = 'message' AND archived = 0
					AND home IN (SELECT id FROM messages WHERE home_type = ? AND home = ?)
					ORDER BY uploaded_at, id`,
				homeType,
				home,
			).map(shown),

		/**
		 * Where a file's bytes are, for the server to send them: attached and
		 * not archived, or still its uploader's own upload.
		 */
		bytesOf: (id: string, actor: Actor) => {
			const row = read(id)
			if (
				row === undefined ||
				row.archived === 1 ||
				(row.home === null && !ownWork({ by: row.uploader, for: row.uploadedFor }, actor)) ||
				// a file said in a direct conversation is its members' alone
				(row.homeType === "message" &&
					row.home !== null &&
					!any(
						sql,
						`SELECT 1 FROM messages WHERE id = ? AND ${readable.message()}`,
						row.home,
						readerOf(sql, actor),
					))
			) {
				throw refusal("NotFound")
			}
			return { file: shown(row), blob: row.blob }
		},

		/**
		 * The keys of bytes nothing points at any more, for the server to
		 * delete: uploads nobody attached within the hour, and the bytes of
		 * files that were purged. A key is answered again until the server says
		 * its bytes are deleted (see `swept`): a delete that failed is then tried
		 * the next time, where forgetting the key first left its bytes for good.
		 * At most `SWEEP_MOST` a time, the most a bucket deletes in one call.
		 */
		sweep: (at: number): ReadonlyArray<string> => {
			// an upload an open import still reads stays until the import ends
			sql.run(
				`DELETE FROM files WHERE home IS NULL AND uploaded_at <= ? AND id NOT IN
				(SELECT file FROM imports WHERE file IS NOT NULL AND state IN ('uploaded', 'running'))`,
				at - UPLOAD_LASTS,
			)
			return rows(
				sql,
				Blob,
				`SELECT blob FROM blobs_gone WHERE blob NOT IN (SELECT blob FROM backup_files_waiting)
				ORDER BY blob LIMIT ?`,
				SWEEP_MOST,
			).map((row) => row.blob)
		},

		/** The server deleted these bytes: their keys are forgotten. Said again it changes nothing. */
		swept: (keys: ReadonlyArray<string>): void => {
			for (const key of keys) {
				sql.run("DELETE FROM blobs_gone WHERE blob = ?", key)
			}
		},
	}
}
export type Files = ReturnType<typeof makeFiles>
