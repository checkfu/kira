import { Effect, Equal, Schema } from "effect"
import { UPLOAD_LASTS } from "./Files.ts"
import { personOnly } from "./People.ts"
import { openProject } from "./ProjectOpen.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// An import from another tool: a small part with its own states. It is started and its
// people confirmed by a person on kira's own screens; the job behind it reports progress
// and finishes it. What it writes goes through the import door, each change keyed
// `import:<id>:...`, so one group undo takes the whole import back. The key that lets the
// job read the source is never kept here, nor anywhere History or a backup can see it.

/** Where an import comes from: lower-case letters, digits and dashes. */
const ImportSource = Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,40}$/u))

/** Rows for one of the workspace's tables, from the person's own upload. */
export const TABLE_ROWS = "table-rows"

/** Issues from GitHub, which may go into a project picked at the start. */
export const GITHUB_ISSUES = "github"

export const IMPORT_KEY_GONE = "kira no longer holds this import's key. Start it again."

export const ImportState = Schema.Literals(["uploaded", "running", "done", "failed", "stopped"])
export type ImportState = typeof ImportState.Type

/** Someone the source names, for the person importing to match to a member or keep as a contact. */
const OfferedPerson = Schema.Struct({
	id: Id,
	name: Schema.String,
	/** Their address there, which a screen matches to a member's by default. */
	email: Schema.NullOr(Schema.String),
})

/** A part that was private where it came from: imported only if ticked in. */
const OfferedPrivate = Schema.Struct({
	id: Id,
	name: Schema.String,
	/** Who could see it there, when the source says. */
	seenBy: Schema.NullOr(Schema.Array(Schema.String)),
})

export const Offered = Schema.Struct({
	people: Schema.Array(OfferedPerson),
	private: Schema.Array(OfferedPrivate),
})
export type Offered = typeof Offered.Type

/** How many of each kind of record an import brought in. */
const ImportCounts = Schema.Record(Schema.String, Schema.Int)

/** The most things an import names among those it left behind; past them it only counts. */
export const LEFT_NAMED = 200

/** Something an import left behind, and why. */
export const LeftBehind = Schema.Struct({ what: Schema.String, why: Schema.String })
export type LeftBehind = typeof LeftBehind.Type

/** Each outside person's member address, or null to keep them a contact. */
export const PeopleMatches = Schema.Record(Schema.String, Schema.NullOr(Schema.String))

export const Import = Schema.Struct({
	id: Id,
	source: ImportSource,
	/** The person who started it. */
	by: Schema.String,
	state: ImportState,
	done: Schema.Int,
	total: Schema.Int,
	offered: Offered,
	people: PeopleMatches,
	ticked: Schema.Array(Schema.String),
	counts: ImportCounts,
	/**
	 * One column with two meanings, by `state`: while the import is on its way, why it is waiting
	 * (its source is not answering); once it has failed, why. Read it with `waitingOn` and
	 * `failedWhy`, never bare.
	 */
	why: Schema.NullOr(Schema.String),
	/**
	 * What it brings things into: a table, for rows; the project picked for GitHub's issues, if one
	 * was; null for any other.
	 */
	target: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	startedAt: Schema.Int,
	endedAt: Schema.NullOr(Schema.Int),
	/** What it left behind, the first so many, and how many in all. */
	left: Schema.Array(LeftBehind).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	leftInAll: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
})
export type Import = typeof Import.Type

/** Why an import on its way is waiting, as its job last said; null when it is not, or has ended. */
export const waitingOn = (each: Pick<Import, "state" | "why">): string | null =>
	each.state === "uploaded" || each.state === "running" ? each.why : null

/** Why an import failed, where it said; null for one that did not fail, or gave no reason. */
export const failedWhy = (each: Pick<Import, "state" | "why">): string | null =>
	each.state === "failed" ? each.why : null

const Row = Schema.Struct({
	...Import.fields,
	offered: Schema.fromJsonString(Offered),
	people: Schema.fromJsonString(PeopleMatches),
	ticked: Schema.fromJsonString(Schema.Array(Schema.String)),
	counts: Schema.fromJsonString(ImportCounts),
	left: Schema.fromJsonString(Schema.Array(LeftBehind)),
	leftInAll: Schema.Int,
})
const COLUMNS =
	"id, source, by, state, done, total, counts, why, target, started_at AS startedAt, ended_at AS endedAt, left_behind AS left, left_in_all AS leftInAll"
const REVIEW = "offered, people, ticked"
const OPEN = "state IN ('uploaded', 'running')"
const LIST_REVIEW = `
 CASE WHEN ${OPEN} THEN offered ELSE '{"people":[],"private":[]}' END AS offered,
 CASE WHEN ${OPEN} THEN people ELSE '{}' END AS people,
 CASE WHEN ${OPEN} THEN ticked ELSE '[]' END AS ticked`

/** The first and the first-after keys of an import's changes: a range the unique key index reads. */
export const importKeys = (id: string) => [`import:${id}:`, `import:${id};`] as const

/** The same for one batch of an import's rows: the group that undoes that batch alone. */
export const batchKeys = (id: string, batch: number) =>
	[`import:${id}:batch:${batch}:`, `import:${id}:batch:${batch};`] as const

/** The import a line's key says it came in with, when it is a batch's (`batchKeys`). */
export const importOfKey = (key: string): string | undefined =>
	/^import:(.+):batch:\d+:\d+$/u.exec(key)?.[1]

/** Which states each state may move to. */
const NEXT: ReadonlyMap<ImportState, ReadonlyArray<ImportState>> = new Map([
	["uploaded", ["running", "failed", "stopped"]],
	["running", ["done", "failed", "stopped"]],
])

export const makeImports = (sql: Sql) => {
	const get = (id: string): Import | undefined =>
		rows(sql, Row, `SELECT ${COLUMNS}, ${REVIEW} FROM imports WHERE id = ?`, id)[0]
	const existing = (id: string): Import => {
		const found = get(id)
		if (found === undefined) {
			throw refusal("NotFound", "There is no such import.")
		}
		return found
	}
	/** Moves an import on, if its states allow; refused otherwise. */
	const move = (
		id: string,
		to: ImportState,
		at: number,
		set = "",
		...binds: ReadonlyArray<string | number | null>
	) => {
		const now = existing(id)
		if (!(NEXT.get(now.state) ?? []).includes(to)) {
			throw refusal(
				"NotAllowedHere",
				NEXT.has(now.state) ? "This import has started already." : "This import has ended already.",
			)
		}
		const ends = to === "done" || to === "failed" || to === "stopped"
		sql.run(
			`UPDATE imports SET state = ?, ended_at = ?${set} WHERE id = ?`,
			to,
			ends ? at : null,
			...binds,
			id,
		)
	}
	return {
		get,
		existing,
		/** The source read may have outlived Stop or another delivery of this step. */
		commit: <A>(expected: Import, write: () => A) =>
			sql.atomically(() => {
				const now = get(expected.id)
				if (now === undefined || (now.state !== "uploaded" && now.state !== "running")) {
					return { _tag: "Terminal" } as const
				}
				if (
					now.state !== expected.state ||
					now.target !== expected.target ||
					now.done !== expected.done ||
					!Equal.equals(now.counts, expected.counts)
				) {
					return { _tag: "Superseded" } as const
				}
				return { _tag: "Applied", value: write() } as const
			}),
		/** Who started the open import that reads this upload. */
		holderOf: (file: string): string | undefined =>
			rows(
				sql,
				Schema.Struct({ by: Schema.String }),
				"SELECT by FROM imports WHERE file = ? AND state IN ('uploaded', 'running')",
				file,
			)[0]?.by,
		/** Where the bytes of an upload an open import holds are kept; none once it ends. */
		// The import job's alone: the key never leaves the server.
		heldBlob: (file: string): string | undefined =>
			rows(
				sql,
				Schema.Struct({ blob: Schema.String }),
				`SELECT files.blob FROM files JOIN imports ON imports.file = files.id
				WHERE files.id = ? AND files.home IS NULL AND imports.state IN ('uploaded', 'running')`,
				file,
			)[0]?.blob,
		/** Polls include review data only for open jobs. Per-ID reads keep the full history. */
		list: (): ReadonlyArray<Import> =>
			rows(sql, Row, `SELECT ${COLUMNS}, ${LIST_REVIEW} FROM imports ORDER BY started_at DESC, id`),

		/**
		 * A person starts an import. Starting the same one again changes nothing. One read from a
		 * file names the person's own upload, not yet attached, from the last hour: the import holds
		 * it while it runs.
		 */
		start: (id: string, source: string, actor: Actor, file?: string, target?: string): Import => {
			personOnly("Import", actor)
			if (!Schema.is(Id)(id) || !Schema.is(ImportSource)(source)) {
				throw refusal("BadInput")
			}
			const before = get(id)
			if (before !== undefined) {
				if (before.by !== actor.by || before.source !== source) {
					throw refusal("IdTaken")
				}
				return before
			}
			// rows go into a table, named at the start, and GitHub's issues may go into a project
			if (source === GITHUB_ISSUES) {
				if (target !== undefined) {
					openProject(sql, target, "That project is gone.")
				}
			} else if ((source === TABLE_ROWS) !== (target !== undefined)) {
				throw refusal("BadInput", "Rows go into a table, and only rows do.")
			} else if (
				target !== undefined &&
				!any(sql, "SELECT 1 FROM data_tables WHERE id = ? AND archived = 0", target)
			) {
				throw refusal("NotFound", "There's no such table.")
			}
			if (
				file !== undefined &&
				!any(
					sql,
					"SELECT 1 FROM files WHERE id = ? AND uploader = ? AND home IS NULL AND uploaded_at > ?",
					file,
					actor.by,
					actor.at - UPLOAD_LASTS,
				)
			) {
				throw refusal("NotFound", "That upload is gone, or not yours. Upload it again.")
			}
			sql.run(
				"INSERT INTO imports (id, source, by, state, started_at, file, target) VALUES (?, ?, ?, 'uploaded', ?, ?, ?)",
				id,
				source,
				actor.by,
				actor.at,
				file ?? null,
				target ?? null,
			)
			return existing(id)
		},

		/** The job says who and what in the source needs a person's say, before anything runs. */
		// The import job's alone: no RPC or door command may ever reach this, so it takes no actor.
		offer: (id: string, offered: Offered): void => {
			if (existing(id).state !== "uploaded") {
				throw refusal("NotAllowedHere", "The import has already started.")
			}
			sql.run(
				"UPDATE imports SET offered = ? WHERE id = ?",
				JSON.stringify(Schema.decodeSync(Offered)(offered)),
				id,
			)
		},

		/**
		 * The importing person matches the source's people to members (or keeps
		 * them as contacts) and ticks in private parts; then the import runs.
		 * Each match must be someone in the workspace now.
		 */
		confirm: (
			id: string,
			people: typeof PeopleMatches.Type,
			ticked: ReadonlyArray<string>,
			actor: Actor,
		): Import => {
			personOnly("Import", actor)
			const now = existing(id)
			const offeredPrivate = new Set(now.offered.private.map((part) => part.id))
			if (ticked.some((part) => !offeredPrivate.has(part))) {
				throw refusal("BadInput", "Only a private part the import offered can be ticked in.")
			}
			for (const member of Object.values(people)) {
				if (
					member !== null &&
					rows(
						sql,
						Schema.Struct({ email: Schema.String }),
						"SELECT email FROM people WHERE email = ? AND state = 'active'",
						member,
					).length === 0
				) {
					throw refusal("BadInput", `${member} isn't a member here.`)
				}
			}
			move(
				id,
				"running",
				actor.at,
				", people = ?, ticked = ?",
				JSON.stringify(people),
				JSON.stringify(ticked),
			)
			return existing(id)
		},

		/** What the job left behind on its way, each once: a step cut off and run again names it again. */
		// The import job's alone: no RPC or door command may ever reach this, so it takes no actor.
		leave: (id: string, left: ReadonlyArray<LeftBehind>): void => {
			const now = existing(id)
			const lineOf = ({ what, why }: LeftBehind) => JSON.stringify([what, why])
			const named = new Set(now.left.map(lineOf))
			const fresh = Array.from(new Map(left.map((each) => [lineOf(each), each]))).flatMap(
				([line, each]) => (named.has(line) ? [] : [each]),
			)
			if (fresh.length > 0) {
				sql.run(
					"UPDATE imports SET left_behind = ?, left_in_all = left_in_all + ? WHERE id = ?",
					JSON.stringify([...now.left, ...fresh].slice(0, LEFT_NAMED)),
					fresh.length,
					id,
				)
			}
		},

		/** The job's progress: it only grows. */
		// The import job's alone: no RPC or door command may ever reach this, so it takes no actor.
		progress: (id: string, done: number, total: number, counts?: Import["counts"]): void => {
			const now = existing(id)
			if (now.state !== "running") {
				throw refusal("NotAllowedHere", `The import is ${now.state}.`)
			}
			sql.run(
				"UPDATE imports SET done = MAX(done, ?), total = MAX(total, ?), counts = ? WHERE id = ?",
				done,
				total,
				JSON.stringify(counts ?? now.counts),
				id,
			)
		},

		/**
		 * The source is not answering and the job waits to try again: `why` says so while it
		 * waits, and null takes it back once the source answers. It never moves the import's
		 * state, and says nothing of one that has ended.
		 */
		// The import job's alone: no RPC or door command may ever reach this, so it takes no actor.
		waiting: (id: string, why: string | null): void => {
			sql.run(
				"UPDATE imports SET why = ? WHERE id = ? AND state IN ('uploaded', 'running')",
				why,
				id,
			)
		},

		/**
		 * The job is done, or gave up. A finished import moves every member's
		 * read mark on each thread it brought messages to up to its newest one,
		 * so a year of history doesn't arrive as unread.
		 */
		// The import job's alone: no RPC or door command may ever reach this, so it takes no actor.
		finish: (
			id: string,
			outcome: { readonly counts: typeof ImportCounts.Type } | { readonly why: string },
			at: number,
		): void =>
			sql.atomically(() => {
				if ("why" in outcome) {
					move(id, "failed", at, ", why = ?", outcome.why)
					return
				}
				// (a wait it said on the way is over)
				move(id, "done", at, ", why = NULL, counts = ?", JSON.stringify(outcome.counts))
				const [from, until] = importKeys(id)
				sql.run(
					`INSERT INTO read_marks (person, subject_type, subject, at)
					SELECT p.email, m.home_type, m.home, MAX(m.created_at) FROM people AS p, messages AS m
					WHERE p.state = 'active' AND m.id IN (
						SELECT record FROM changes WHERE type = 'message' AND key >= ? AND key < ?)
					GROUP BY p.email, m.home_type, m.home
					ON CONFLICT DO UPDATE SET at = MAX(at, excluded.at)`,
					from,
					until,
				)
			}),

		/** A person stops it. What it brought in stays; undoing that is its own step. */
		stop: (id: string, actor: Actor): Import => {
			personOnly("Import", actor)
			move(id, "stopped", actor.at)
			return existing(id)
		},
	}
}
export type Imports = ReturnType<typeof makeImports>
