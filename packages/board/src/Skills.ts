import { Effect, Schema } from "effect"
import { personOnly } from "./People.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Id, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Skills: how a job is done, written once and given to any bot that lives in kira. They are the
// workspace's: any member writes, changes and puts away one, and each change is a line of history
// that can be undone. What a bot writes, or what came from a page, is a draft: no bot is given it
// until a person saved it.

/** SKILLS_MOST: the most skills a workspace keeps, drafts among them. */
const SKILLS_MOST = 500
/** DRAFTS_MOST: the most drafts that wait for a person. */
const DRAFTS_MOST = 50
/** A_BOT_MOST: the most skills one bot has: the agent service takes no more. */
export const A_BOT_MOST = 16
/** SKILL_TEXT_MOST: the longest a skill's instructions are, in characters. */
export const SKILL_TEXT_MOST = 50_000

/** SKILL_FILES_MOST: the most files a skill has beside its instructions, and the most they weigh together. */
export const SKILL_FILES_MOST = 50
export const SKILL_FILES_BYTES = 1024 * 1024
/** ALL_FILES_BYTES: the most the files of every skill here weigh: a backup holds them. */
const ALL_FILES_BYTES = 20 * 1024 * 1024
/** SKILL_WHEN_MOST: the longest a skill says when to use it: what the agent service takes. */
export const SKILL_WHEN_MOST = 1024

/** A skill's name, as the agent service takes one: it names the folder a bot reads it from. */
const nameWrong = (name: string) =>
	name.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name)
		? undefined
		: "A skill's name is at most 64 small letters, digits and single hyphens, such as weekly-report"
const SkillName = Schema.String.check(Schema.makeFilter(nameWrong))
/** When to use it, in one line: all a bot sees of a skill until it reads it. */
const whenWrong = (when: string) =>
	when.trim() !== "" && when.length <= SKILL_WHEN_MOST && !/[\r\n]/u.test(when)
		? undefined
		: `When to use a skill is one line of at most ${SKILL_WHEN_MOST.toLocaleString("en")} characters`
const SkillWhen = Schema.String.check(Schema.makeFilter(whenWrong))
const textWrong = (text: string) =>
	text.trim() !== "" && text.length <= SKILL_TEXT_MOST
		? undefined
		: `A skill's instructions are one to ${SKILL_TEXT_MOST.toLocaleString("en")} characters`
const SkillText = Schema.String.check(Schema.makeFilter(textWrong))
/** What a draft says of its source when its writer had read outside words and named no place. */
export const FROM_OUTSIDE = "words from outside the team"

const Words = { name: SkillName, when: SkillWhen, text: SkillText }
/** What a person writes of a skill. */
export const SkillWords = Schema.Struct(Words)
export type SkillWords = typeof SkillWords.Type
/** The first thing wrong with what a person wrote, in words for its form; undefined when it can be saved. */
export const skillWrong = ({ name, when, text }: SkillWords): string | undefined =>
	nameWrong(name) ?? whenWrong(when) ?? textWrong(text)

/** A file of a skill, beside its instructions: its path in the skill's folder, and a SHA-256 of what it holds. */
const SkillFile = Schema.Struct({
	path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
	size: Schema.Int,
	digest: Schema.String,
})
export type SkillFile = typeof SkillFile.Type
/** What a file holds, as it is kept and sent: its text, or its bytes in base64. */
export interface SkillFileHeld {
	readonly digest: string
	readonly size: number
	readonly encoding: "utf8" | "base64"
	readonly content: string
}
const SkillFilesText = Schema.fromJsonString(Schema.Array(SkillFile))
/** Where an imported skill came from: the address asked for, the commit it was at, and its folder there. */
const SkillOrigin = Schema.Struct({
	address: Schema.String,
	commit: Schema.NullOr(Schema.String),
	folder: Schema.String,
})
export type SkillOrigin = typeof SkillOrigin.Type
const SkillOriginText = Schema.fromJsonString(SkillOrigin)

/** A skill as a list shows it. */
export const SkillLine = Schema.Struct({
	id: Id,
	name: Schema.String,
	when: Schema.String,
	/** who saved it; null for a draft, which no bot is given */
	saved: Schema.NullOr(Schema.String),
	source: Schema.NullOr(Schema.String),
	/** who wrote it first: a person's address, or a bot's id */
	by: Schema.String,
	archived: Schema.Boolean,
	updatedAt: Schema.Int,
})
export type SkillLine = typeof SkillLine.Type
export const Skill = Schema.Struct({
	...SkillLine.fields,
	text: Schema.String,
	files: Schema.Array(SkillFile).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** Both ZIP and repository imports own their files. A bot proposal only replaces words. */
	imported: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** Only repositories have an address to check for updates. */
	origin: Schema.NullOr(SkillOrigin).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type Skill = typeof Skill.Type

export const NewSkill = Schema.Struct({ id: Id, ...Words })
export type NewSkill = typeof NewSkill.Type
export const SkillChange = Schema.Struct({
	id: Id,
	/** what its writer read, and what they made of it: refused if it changed in between */
	was: SkillWords,
	to: SkillWords,
	/** a draft of a change to a saved skill of its name: that skill as its reader read it, which the draft's words go over */
	over: Schema.optional(Skill),
})
export type SkillChange = typeof SkillChange.Type

/** The skills a bot has, by id. */
export const SkillIds = Schema.Array(Id).check(
	Schema.isMaxLength(A_BOT_MOST),
	Schema.makeFilter((ids) => new Set(ids).size === ids.length || "Each skill is listed once"),
)
export type SkillIds = typeof SkillIds.Type
const SkillIdsJson = Schema.fromJsonString(SkillIds)
/** A bot's skills as its row keeps them, in one spelling, and read back: none for a row it can't read. */
const skillIdsText = (ids: SkillIds): string => JSON.stringify([...ids].sort())
export const skillIdsOf = (text: string): SkillIds => {
	const read = Schema.decodeOption(SkillIdsJson)(text)
	return read._tag === "Some" ? read.value : []
}
/** The field of a bot's record that holds them. */
export const SkillIdsText = Schema.String.check(
	Schema.makeFilter((text: string) => Schema.decodeOption(SkillIdsJson)(text)._tag === "Some"),
)

/** A skill as the server gives it to the agent service, and what that holds of it already. */
export interface SkillOnHost extends SkillWords {
	readonly id: string
	readonly files: ReadonlyArray<SkillFile>
	readonly kept: {
		readonly artifact: string
		readonly version: number
		readonly held: string
	} | null
}

const taken = (sql: Sql, name: string, but: string) =>
	any(
		sql,
		"SELECT 1 FROM skills WHERE name = ? AND archived = 0 AND saved IS NOT NULL AND id <> ?",
		name,
		but,
	)
const nameTaken = (name: string) =>
	refusal(
		"BadInput",
		`There is a skill named ${name} already. Change that one, or pick another name.`,
	)

const Count = Schema.Struct({ n: Schema.Int })
const ActiveSkills = Schema.Struct({ total: Schema.Int, drafts: Schema.Int })

export const skillType = (sql: Sql): RecordType => ({
	name: "skill",
	table: "skills",
	fields: {
		name: SkillName,
		use_when: SkillWhen,
		text: SkillText,
		saved: Schema.NullOr(Schema.String),
		files: Schema.String.check(
			Schema.makeFilter(
				(text: string) => Schema.decodeOption(SkillFilesText)(text)._tag === "Some",
			),
		),
		origin: Schema.NullOr(Schema.String),
	},
	// a bot neither saves a skill nor changes one: what it writes is a draft of its own, and a draft is
	// its person's alone to change, by its id, by saving it, or by undoing a line of it
	mayChange: (record, actor) => {
		personOnly("Skill", actor)
		const unseen = rows(
			sql,
			Count,
			`SELECT COUNT(*) AS n FROM skills WHERE id = ?1 AND saved IS NULL AND NOT ${SKILL_SEEN_BY("?2")}`,
			String(record["id"]),
			personFor(actor),
		)[0]
		if (unseen !== undefined && unseen.n > 0) {
			throw refusal("NotFound")
		}
	},
	// a bot is given its skills by name, so no two saved and in use share one, whatever an undo puts
	// back. A draft may have a saved one's name: it proposes a change to it
	checkChange: (record, field, to) => {
		const now = { ...record, [field]: to }
		const name = now["name"]
		if (
			(field === "name" ||
				(field === "archived" && to === false) ||
				(field === "saved" && to !== null)) &&
			now["saved"] !== null &&
			typeof name === "string"
		) {
			if (taken(sql, name, String(record["id"]))) {
				throw nameTaken(name)
			}
		}
	},
	// every bot that has it is told again before its next chat. One later than its row was, so a
	// telling that began before this change is not taken for one that held it
	follow: (record) => {
		sql.run(
			`UPDATE hosted_bots SET behind = 1, updated_at = updated_at + 1
			WHERE EXISTS (SELECT 1 FROM json_each(hosted_bots.skills) WHERE value = ?)`,
			String(record["id"]),
		)
	},
})

/**
 * Whom a draft is for: the person who brought it in, or whose bot wrote it, whose private notes and conversations it may have come
 * from. Until that person saves it, nobody else reads it: not in a list, not by its id, not in a backup.
 */
const DRAFT_FOR = `(SELECT COALESCE(on_behalf, by) FROM changes WHERE type = 'skill' AND record = skills.id AND field = 'created')`
/** The rule, for SQL over `skills`: a saved skill is the workspace's, a draft its person's alone. */
export const SKILL_SEEN_BY = (reader: string): string =>
	`(skills.saved IS NOT NULL OR lower(COALESCE(${DRAFT_FOR}, '')) = lower(${reader}))`

const LineRow = Schema.Struct({ ...SkillLine.fields, archived: Flag })
const Row = Schema.Struct({
	...LineRow.fields,
	text: Schema.String,
	files: SkillFilesText,
	origin: Schema.NullOr(SkillOriginText),
	imported: Schema.BooleanFromBit,
})
/** A skill whole, beyond what a list shows of it. */
const WHOLE = `text, files, origin, source IS NOT NULL AND EXISTS (
	SELECT 1 FROM changes WHERE type = 'skill' AND record = skills.id AND field = 'created' AND kind = 'person'
) AS imported`
const LINE = `id, name, use_when AS "when", saved, source, archived, updated_at AS updatedAt,
	COALESCE((SELECT by FROM changes WHERE type = 'skill' AND record = skills.id AND field = 'created'), '') AS by`
const shown = <A extends { readonly archived: number }>(row: A) => ({
	...row,
	archived: row.archived === 1,
})

const HostRow = Schema.Struct({
	id: Id,
	...SkillWords.fields,
	files: SkillFilesText,
	artifact: Schema.NullOr(Schema.String),
	version: Schema.NullOr(Schema.Int),
	held: Schema.NullOr(Schema.String),
})

const HeldRow = Schema.Struct({
	digest: Schema.String,
	size: Schema.Int,
	encoding: Schema.Literals(["utf8", "base64"]),
	content: Schema.String,
})
/**
 * Files only drafts that were thrown away name: they go when room is needed. One a skill had once
 * stays, since a line of its history puts it back; so do those being brought in (?1).
 */
const LET_GO_OF_THROWN_AWAY = `DELETE FROM skill_files WHERE digest NOT IN (SELECT value FROM json_each(?1))
	AND NOT EXISTS (SELECT 1 FROM skills WHERE (saved IS NOT NULL OR archived = 0)
		AND instr(skills.files, skill_files.digest) > 0)
	AND NOT EXISTS (SELECT 1 FROM changes WHERE type = 'skill' AND field = 'files'
		AND (instr(was, skill_files.digest) > 0 OR instr(now, skill_files.digest) > 0))`

const filesText = (files: ReadonlyArray<SkillFile>): string =>
	JSON.stringify(files.map(({ path, size, digest }) => ({ path, size, digest })))
const originText = (origin: SkillOrigin | null): string | null =>
	origin === null
		? null
		: JSON.stringify({ address: origin.address, commit: origin.commit, folder: origin.folder })

export const makeSkills = (sql: Sql, records: Records, groupDraftsMost: number) => {
	const get = (id: string): Skill | undefined =>
		rows(sql, Row, `SELECT ${LINE}, ${WHOLE} FROM skills WHERE id = ?`, id).map(shown)[0]
	const existing = (id: string): Skill => {
		const found = get(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		return found
	}
	/** One skill, as its reader may see it: a draft of someone else's is none. */
	const seen = (id: string, reader: string): Skill | undefined =>
		rows(
			sql,
			Row,
			`SELECT ${LINE}, ${WHOLE} FROM skills WHERE id = ?1 AND ${SKILL_SEEN_BY("?2")}`,
			id,
			reader,
		).map(shown)[0]
	/** Whether the skills here keep more files than they may. */
	const filesFull = () =>
		(rows(sql, Count, "SELECT COALESCE(SUM(size), 0) AS n FROM skill_files")[0]?.n ?? 0) >
		ALL_FILES_BYTES
	const filesHeld = (digests: ReadonlyArray<string>): ReadonlyArray<SkillFileHeld> =>
		rows(
			sql,
			HeldRow,
			"SELECT digest, size, encoding, content FROM skill_files WHERE digest IN (SELECT value FROM json_each(?))",
			JSON.stringify(digests),
		)
	/** A skill's files with what each holds, but for those let go. */
	const held = (files: ReadonlyArray<SkillFile>) => {
		const contents = new Map(
			filesHeld(files.map(({ digest }) => digest)).map((file) => [file.digest, file]),
		)
		return files.flatMap(({ path, digest }) => {
			const file = contents.get(digest)
			return file === undefined ? [] : [{ ...file, path }]
		})
	}
	/** The saved skill a draft proposes a change to: the one in use of its name; undefined for a new one. */
	const over = (skill: Skill): Skill | undefined =>
		skill.saved !== null || skill.archived
			? undefined
			: rows(
					sql,
					Row,
					`SELECT ${LINE}, ${WHOLE} FROM skills WHERE name = ? AND archived = 0 AND saved IS NOT NULL`,
					skill.name,
				).map(shown)[0]
	const checkRoom = (needed: number, kind: "saved" | "draft" | "group") => {
		if (needed === 0) {
			return
		}
		const [active] = rows(
			sql,
			ActiveSkills,
			"SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE saved IS NULL) AS drafts FROM skills WHERE archived = 0",
		)
		const over = (active?.total ?? 0) + needed - SKILLS_MOST
		if (over > 0) {
			throw refusal(
				"TooMany",
				`A workspace keeps ${SKILLS_MOST} skills. Put away ${over} skill${over === 1 ? "" : "s"} first.`,
			)
		}
		const limit = kind === "group" ? groupDraftsMost : DRAFTS_MOST
		const excess = (active?.drafts ?? 0) + needed - limit
		if (kind !== "saved" && excess > 0) {
			throw refusal(
				"TooMany",
				`Save or put away ${excess} skill draft${excess === 1 ? "" : "s"} first. The limit for ${kind === "group" ? "a group import" : "individual drafts"} is ${limit} waiting drafts.`,
			)
		}
	}
	const add = (
		given: NewSkill,
		standing: {
			readonly saved: string | null
			readonly source: string | null
			readonly files?: string
			readonly origin?: string
			readonly botGroup?: boolean
		},
		actor: Actor,
		key: string,
	): Skill =>
		existing(
			records.once(key, () => {
				if (!Schema.is(NewSkill)(given)) {
					throw refusal("BadInput")
				}
				if (any(sql, "SELECT 1 FROM skills WHERE id = ?", given.id)) {
					throw refusal("IdTaken")
				}
				if (
					standing.saved === null
						? any(
								sql,
								`SELECT 1 FROM skills WHERE name = ?1 AND archived = 0 AND saved IS NULL AND ${SKILL_SEEN_BY("?2")}`,
								given.name,
								personFor(actor),
							)
						: taken(sql, given.name, given.id)
				) {
					throw nameTaken(given.name)
				}
				checkRoom(
					1,
					standing.saved !== null ? "saved" : standing.botGroup === true ? "group" : "draft",
				)
				sql.run(
					`INSERT INTO skills (id, name, use_when, text, saved, source, files, origin, created_at, updated_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					given.id,
					given.name,
					given.when,
					given.text,
					standing.saved,
					standing.source,
					standing.files ?? "[]",
					standing.origin ?? null,
					actor.at,
					actor.at,
				)
				records.created(
					"skill",
					given.id,
					// a draft's words are its person's alone: its first line says no more than what it is for
					standing.saved === null
						? { title: given.name, when: given.when, source: standing.source }
						: { title: given.name, when: given.when, text: given.text, source: standing.source },
					actor,
					key,
				)
				return given.id
			}),
		)

	return {
		get,

		/**
		 * The skills by name, drafts first; those put away only when asked for. A draft is listed to the
		 * person it was written for alone.
		 */
		list: (archived: boolean, reader: string): ReadonlyArray<SkillLine> =>
			rows(
				sql,
				LineRow,
				`SELECT ${LINE} FROM skills WHERE archived = ?1 AND ${SKILL_SEEN_BY("?2")} ORDER BY saved IS NOT NULL, name LIMIT ${SKILLS_MOST}`,
				archived ? 1 : 0,
				reader,
			).map(shown),

		/** One skill, as its reader may see it: a draft of someone else's is none. */
		seenBy: seen,
		over,

		checkDrafts: (needed: number, botGroup: boolean) =>
			checkRoom(needed, botGroup ? "group" : "draft"),

		/** A person writes a skill: saved as it is made. */
		make: (given: NewSkill, actor: Actor, key: string): Skill => {
			personOnly("Skill", actor)
			return add(given, { saved: actor.by, source: null }, actor, key)
		},

		/** A bot writes one: a draft, which says where its words came from. */
		propose: (given: NewSkill, source: string | undefined, actor: Actor, key: string): Skill =>
			add(
				given,
				{
					saved: null,
					// what a bot that read outside words says of its source is no more than its word
					source:
						actor.outside !== true
							? (source ?? null)
							: source === undefined
								? FROM_OUTSIDE
								: `${FROM_OUTSIDE}: ${source}`,
				},
				actor,
				key,
			),

		/**
		 * Brings in a skill from outside, as a draft of the person who asked for it, with the files beside
		 * it. One that says what the saved skill of its name says already is refused: nothing is new.
		 */
		bring: (
			given: NewSkill,
			from: {
				readonly source: string
				readonly botGroup?: boolean
				readonly origin: SkillOrigin | null
				readonly files: ReadonlyArray<SkillFileHeld & { readonly path: string }>
			},
			actor: Actor,
			key: string,
		): Skill => {
			personOnly("Skill", actor)
			const files = from.files
				.map(({ path, size, digest }) => ({ path, size, digest }))
				.toSorted((a, b) => (a.path < b.path ? -1 : 1))
			const now = rows(
				sql,
				Row,
				`SELECT ${LINE}, ${WHOLE} FROM skills WHERE name = ? AND archived = 0 AND saved IS NOT NULL`,
				given.name,
			)[0]
			if (
				now !== undefined &&
				now.when === given.when &&
				now.text === given.text &&
				filesText(now.files) === filesText(files)
			) {
				throw refusal("BadInput", `Nothing is new: ${given.name} says the same here already.`)
			}
			return sql.atomically(() => {
				for (const { digest, size, encoding, content } of from.files) {
					sql.run(
						"INSERT OR IGNORE INTO skill_files (digest, size, encoding, content) VALUES (?, ?, ?, ?)",
						digest,
						size,
						encoding,
						content,
					)
				}
				if (filesFull()) {
					sql.run(LET_GO_OF_THROWN_AWAY, JSON.stringify(files.map(({ digest }) => digest)))
				}
				if (filesFull()) {
					throw refusal("TooMany", "The skills here would keep more than 20 MB of files.")
				}
				return add(
					given,
					{
						saved: null,
						source: from.source,
						botGroup: from.botGroup === true,
						files: filesText(files),
						...(from.origin === null ? {} : { origin: originText(from.origin) ?? "" }),
					},
					actor,
					key,
				)
			})
		},

		/** A skill's files with what each holds, for the agent service. */
		filesOf: (files: ReadonlyArray<SkillFile>) =>
			held(files).map(({ path, encoding, content }) => ({ path, encoding, content })),

		/** What files of skills hold, by their digests. */
		filesHeld,

		/** A person saves what they made of a skill, every part of it or none. Saving a draft makes it one. */
		save: ({ id, was, to, over: read }: SkillChange, actor: Actor, key: string): Skill =>
			existing(
				records.once(key, () => {
					personOnly("Skill", actor)
					const before = existing(id)
					// a draft is its person's: another member has none to save
					if (before.saved === null && seen(id, personFor(actor)) === undefined) {
						throw refusal("NotFound")
					}
					const changes: ReadonlyArray<readonly [string, Value, Value]> = [
						["name", was.name, to.name],
						["use_when", was.when, to.when],
						["text", was.text, to.text],
					]
					// a draft is saved as it was read: one that changed meanwhile is read again first
					if (before.name !== was.name || before.when !== was.when || before.text !== was.text) {
						throw refusal("Changed")
					}
					if (before.saved === null && held(before.files).length < before.files.length) {
						throw refusal(
							"BadInput",
							"Its files were let go to make room while it was put away: bring it in again.",
						)
					}
					// a change to a saved skill goes over it, as its reader read it, and the draft is put away
					const saved = over(before)
					if (read !== undefined && read.id !== saved?.id) {
						throw refusal("Changed")
					}
					if (saved !== undefined && to.name === saved.name) {
						if (
							read === undefined ||
							read.name !== saved.name ||
							read.when !== saved.when ||
							read.text !== saved.text ||
							filesText(read.files) !== filesText(saved.files) ||
							originText(read.origin) !== originText(saved.origin)
						) {
							throw refusal("Changed")
						}
						const lines: ReadonlyArray<readonly [string, Value, Value]> = [
							["use_when", saved.when, to.when],
							["text", saved.text, to.text],
							// what was brought in has files of its own; a bot's words leave the skill's as they are
							...(!before.imported
								? []
								: ([
										["files", filesText(saved.files), filesText(before.files)],
										["origin", originText(saved.origin), originText(before.origin)],
									] as const)),
						]
						const moved = lines.filter(([, from, now]) => from !== now)
						moved.forEach(([field, from, now], index) =>
							records.edit(
								"skill",
								saved.id,
								field,
								from,
								now,
								actor,
								index === 0 ? key : `${key}:${field}`,
							),
						)
						records.edit(
							"skill",
							id,
							"archived",
							false,
							true,
							actor,
							moved.length === 0 ? key : `${key}:draft`,
						)
						return saved.id
					}
					const all = [
						...changes.filter(([, from, now]) => from !== now),
						...(before.saved === null ? [["saved", null, actor.by] as const] : []),
					]
					// the first line has the command's own key, so the command sent again answers with it
					all.forEach(([field, from, now], index) =>
						records.edit(
							"skill",
							id,
							field,
							from,
							now,
							actor,
							index === 0 ? key : `${key}:${field}`,
						),
					)
					return id
				}),
			),

		/** Puts a skill away, or back: no bot is given one that is away. */
		archive: (id: string, archived: boolean, actor: Actor, key: string): Skill =>
			existing(
				records.once(key, () => {
					personOnly("Skill", actor)
					records.edit("skill", id, "archived", !archived, archived, actor, key)
					return id
				}),
			),

		/**
		 * Sets which skills a bot has: its person's to do, as everything the bot is. A skill it did
		 * not have is one a person saved, and not put away. The bot hears of it before its next chat.
		 */
		give: (bot: string, was: SkillIds, to: SkillIds, actor: Actor, key: string): void => {
			records.once(key, () => {
				personOnly("ChangeBot", actor)
				for (const id of to) {
					const skill = was.includes(id) ? undefined : existing(id)
					if (skill?.saved === null || skill?.archived === true) {
						throw refusal(
							"BadInput",
							`${skill.name} can't be given to a bot: save it, or bring it back.`,
						)
					}
				}
				records.edit("hosted_bot", bot, "skills", skillIdsText(was), skillIdsText(to), actor, key)
				return bot
			})
		},

		/** What a bot is given: of the skills it has, those saved and not away. */
		given: (ids: SkillIds): ReadonlyArray<SkillOnHost> =>
			rows(
				sql,
				HostRow,
				`SELECT id, name, use_when AS "when", text, files, artifact, version, held FROM skills
				WHERE saved IS NOT NULL AND archived = 0 AND id IN (SELECT value FROM json_each(?)) ORDER BY name`,
				skillIdsText(ids),
			).map(({ artifact, version, held, ...skill }) => ({
				...skill,
				kept:
					artifact === null || version === null || held === null
						? null
						: { artifact, version, held },
			})),

		/** The agent service no longer has it: kept there again the next time a bot is given it. */
		forgotten: (id: string): void => {
			sql.run("UPDATE skills SET artifact = NULL, version = NULL, held = NULL WHERE id = ?", id)
		},

		/** The agent service holds it: where, at which version, and a digest of what that version is. */
		held: (id: string, kept: NonNullable<SkillOnHost["kept"]>): void => {
			sql.run(
				"UPDATE skills SET artifact = ?, version = ?, held = ? WHERE id = ?",
				kept.artifact,
				kept.version,
				kept.held,
				id,
			)
		},
	}
}
export type Skills = ReturnType<typeof makeSkills>
