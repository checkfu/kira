import { Schema } from "effect"
import type { Bots } from "./Bots.ts"
import { FolderAct, runsLater } from "./FolderWords.ts"
import type { FolderActAsked, FolderActTold } from "./FolderWords.ts"
import { LIVE_LANES } from "./HostedBotRows.ts"
import type { HostedBots } from "./HostedBots.ts"
import { botCalled } from "./HostedBotTypes.ts"
import { isFolder } from "./MachineFolders.ts"
import type { MachineFolder } from "./MachineFolders.ts"
import { DOES_WORK, emailOf, personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { digestOf } from "./TextDigest.ts"
import type { Actor } from "./Values.ts"
import { Email } from "./Values.ts"

// What a bot does in the folders its person gave it on their own computer (MachineFolders.ts). It
// reads, writes and runs there through kira's door, and each act is a row here. The server asks the
// computer for each once (MachineActing.ts). Where its answer is lost nobody asks again: a command may
// have run.
//
// A bot acts there only for its own person, while they are in a conversation with it, and not on a day
// it read words from outside. While it is shared it never does.

/** How long kira may take to hear that a bot is at work on what its person said. */
const JUST_SPOKE = 2 * 60_000
/** How long an act waits to be sent. Past that it is dropped, as nobody expects it any more. */
const SENT_WITHIN = 2 * 60_000
/** How long before a computer's answer is taken as lost: longer than the server waits for one. */
const LOST_AFTER = 5 * 60_000
/** How long what a computer answered is kept, for the bot to read. */
const SAID_KEPT = 24 * 60 * 60_000
/** How long an act is kept at all. */
const ACT_KEPT = 90 * 24 * 60 * 60_000

export const ActKind = Schema.Literals(["read", "write", "run", "put_back"])
type ActKind = typeof ActKind.Type
/** `unsure`: the computer was asked, and nobody knows what came of it. */
export const ActState = Schema.Literals(["asked", "sent", "done", "refused", "unsure"])
type ActState = typeof ActState.Type

const Row = Schema.Struct({
	id: Schema.String,
	bot: Schema.String,
	person: Email,
	machine: Schema.String,
	project: Schema.String,
	folder: Schema.String,
	kind: ActKind,
	/** the path, or the command */
	what: Schema.String,
	/** what the computer is asked, whole: let go of once that is over */
	act: Schema.NullOr(Schema.fromJsonString(FolderAct)),
	/** the write that this puts back */
	undoes: Schema.NullOr(Schema.String),
	state: ActState,
	/** what the computer answered; or why it was not done */
	said: Schema.NullOr(Schema.String),
	at: Schema.Int,
})
type Row = typeof Row.Type
const COLUMNS =
	"id, bot, person, machine, project, folder, kind, what, act, undoes, state, said, at"
const actText = Schema.encodeSync(Schema.fromJsonString(FolderAct))

/** What a bot asks for, and where: a folder by its name, and its machine's where two are called the same. */
export interface MachineAsk {
	readonly folder: string
	readonly machine?: string | undefined
	readonly act: Exclude<FolderAct, { readonly _tag: "PutBack" }>
}

const KIND = {
	Read: "read",
	Write: "write",
	Run: "run",
} as const satisfies Record<MachineAsk["act"]["_tag"], ActKind>
const whatOf = (act: MachineAsk["act"]): string => (act._tag === "Run" ? act.command : act.path)
const same = (one: string, other: string) => one.trim().toLowerCase() === other.trim().toLowerCase()

/** An act's id: the machine takes letters and digits alone, and keeps what a write replaced under it. */
const named = (words: string): string =>
	`machineact_${digestOf(words).slice(0, 16)}${digestOf(`act:${words}`).slice(0, 16)}`
/** The same key again for the same thing is the same act. */
const idOf = (key: string, { act }: MachineAsk): string => named(`${key}\n${actText(act)}`)

export const makeMachineActs = (
	sql: Sql,
	hosted: Pick<HostedBots, "get">,
	bots: Pick<Bots, "heardOutside">,
	beat: () => void,
) => {
	const get = (id: string): Row | undefined =>
		rows(sql, Row, `SELECT ${COLUMNS} FROM bot_machine_acts WHERE id = ?`, id)[0]
	const machineName = (id: string): string =>
		rows(
			sql,
			Schema.Struct({ name: Schema.String }),
			"SELECT name FROM machines WHERE id = ?",
			id,
		)[0]?.name ?? "their computer"
	/** Whether a machine is still this person's, and they are a member who does work here. */
	const isTheirs = (machine: string, person: string): boolean =>
		any(
			sql,
			`SELECT 1 FROM machines m WHERE m.id = ? AND m.owner = ? AND m.revoked_at IS NULL AND ${DOES_WORK("m.owner")}`,
			machine,
			person,
		)
	/** The folders a bot may work in now for a person: none for anyone but its own. */
	const foldersNow = (id: string, person: string): ReadonlyArray<MachineFolder> => {
		const bot = hosted.get(id)
		return bot === undefined || bot.owner !== person || bot.shared || bot.paused
			? []
			: bot.machineFolders.filter(({ machine }) => isTheirs(machine, person))
	}

	/**
	 * Whether its person is there: they spoke last in a conversation of theirs with the bot that is at
	 * work. The bot's key does not say which conversation a call came from, so while anything else of it
	 * is at work too (a task, a watch, a group, an automation) nobody is taken to be. One of those that
	 * waits for its person's answer does not count: one unanswered question would shut the bot out for
	 * days, and a bot that read words from outside gets into no folder that day whoever is there.
	 */
	const isAttended = (bot: string, person: string, at: number): boolean =>
		any(
			sql,
			`SELECT 1 FROM code_sessions WHERE bot = ? AND owner = ? AND person_spoke_at IS NOT NULL
				AND id NOT IN (SELECT chat FROM (${LIVE_LANES}))
				AND (standing IN ('working', 'waiting') OR person_spoke_at >= ?)`,
			bot,
			person,
			at - JUST_SPOKE,
		) &&
		!any(
			sql,
			`SELECT 1 FROM code_sessions WHERE bot = ?
				AND (person_spoke_at IS NULL OR id IN (SELECT chat FROM (${LIVE_LANES})))
				AND (standing = 'working' OR (woken_at IS NOT NULL AND failure IS NULL))`,
			bot,
		) &&
		!any(
			sql,
			`SELECT 1 FROM automation_runs r JOIN automation_versions v ON v.automation = r.automation AND v.number = r.version
			WHERE r.state = 'running' AND instr(v.definition, ?) > 0`,
			bot,
		)

	/** The folder a bot means, where it may do this kind of thing; refused in words where it may not. */
	const allowed = ({ folder: asked, machine, act }: MachineAsk, actor: Actor) => {
		const person = actor.for === null ? "" : emailOf(actor.for)
		const folders = actor.bare === true ? [] : foldersNow(actor.by, person)
		const name = botCalled(hosted, actor.by)
		if (folders.length === 0) {
			throw refusal(
				"NotAllowedHere",
				`${name} has no folder to use on a computer here. Its person gives it one on ${name}'s page, and a bot shared with teammates uses none.`,
			)
		}
		const [folder, ...more] = folders.filter(
			(each) =>
				(same(each.name, asked) || each.project === asked) &&
				(machine === undefined ||
					each.machine === machine ||
					same(machineName(each.machine), machine)),
		)
		if (folder === undefined) {
			throw refusal(
				"NotFound",
				`${name} has no such folder there. It has: ${folders.map((each) => `${each.name} on ${machineName(each.machine)}`).join(", ")}.`,
			)
		}
		if (more.length > 0) {
			throw refusal(
				"BadInput",
				`More than one of ${name}'s folders is called that. Its machine says which, or the project's id as folder: whoami lists both.`,
			)
		}
		if (act._tag !== "Read" && folder.writes === "no") {
			throw refusal(
				"NotAllowedHere",
				`${name} may only read in ${folder.name}. Its person can change that on ${name}'s page.`,
			)
		}
		return { folder, person }
	}

	/** The folder a bot means, as its person's card names it, and by the ids that are held. */
	const where = (ask: MachineAsk, actor: Actor) => {
		const { folder } = allowed(ask, actor)
		return {
			folder: folder.name,
			project: folder.project,
			machine: machineName(folder.machine),
			machineId: folder.machine,
			writes: folder.writes,
		}
	}

	const insert = (
		row: Pick<
			Row,
			"id" | "bot" | "person" | "machine" | "project" | "folder" | "kind" | "what" | "undoes"
		>,
		act: FolderAct,
		at: number,
	): void => {
		sql.run(
			`INSERT INTO bot_machine_acts (id, bot, person, machine, project, folder, kind, what, act, undoes, state, at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'asked', ?)`,
			row.id,
			row.bot,
			row.person,
			row.machine,
			row.project,
			row.folder,
			row.kind,
			row.what,
			actText(act),
			row.undoes,
			at,
		)
		beat()
	}

	/** Whether its person may have a file it wrote put back: not asked for already, or asked in vain. */
	const isUndoable = (row: Pick<Row, "id" | "kind" | "state" | "machine" | "person">): boolean =>
		row.kind === "write" &&
		(row.state === "done" || row.state === "unsure") &&
		isTheirs(row.machine, row.person) &&
		!any(
			sql,
			"SELECT 1 FROM bot_machine_acts WHERE undoes = ? AND state IN ('asked', 'sent', 'done')",
			row.id,
		)

	return {
		/** The folders a bot is told it has, for the person it acts for. */
		folders: (bot: string, person: string) =>
			foldersNow(bot, emailOf(person)).map(({ name, project, machine, writes }) => ({
				folder: name,
				project,
				machine: machineName(machine),
				writes,
			})),

		/** Whether this was asked for already, under the same key. */
		has: (key: string, ask: MachineAsk): boolean => get(idOf(key, ask)) !== undefined,

		where,

		/**
		 * Whether the bot may ask for this now, before anybody is asked: where, and whether its person
		 * says yes first. Refused in words where they are not there, or it read words from outside today.
		 */
		plan: (ask: MachineAsk, actor: Actor) => {
			const at = where(ask, actor)
			const name = botCalled(hosted, actor.by)
			if (bots.heardOutside(actor.by, actor.at)) {
				throw refusal(
					"NotAllowedHere",
					`${name} read words from outside today, or has an app that brings them, so it can't use its person's computer. It can only say what it needs there.`,
				)
			}
			if (
				actor.run !== undefined ||
				!isAttended(actor.by, actor.for === null ? "" : emailOf(actor.for), actor.at)
			) {
				throw refusal(
					"NotAllowedHere",
					`${name} uses its person's computer only while they are in a conversation with it and nothing else of its own is at work. Until then it can only say what it needs there.`,
				)
			}
			return {
				...at,
				asks:
					ask.act._tag === "Run" ||
					hosted.get(actor.by)?.mode === "careful" ||
					(ask.act._tag === "Write" && (at.writes !== "always" || runsLater(ask.act.path))),
			}
		},

		/** An act that may go: its person said yes, or need not. The same key again is the same act. */
		ask: (key: string, ask: MachineAsk, actor: Actor): string =>
			sql.atomically(() => {
				const id = idOf(key, ask)
				if (get(id) !== undefined) {
					return id
				}
				// read again after a yes, which may come a day later
				const { folder, person } = allowed(ask, actor)
				insert(
					{
						id,
						bot: actor.by,
						person,
						machine: folder.machine,
						project: folder.project,
						folder: folder.name,
						kind: KIND[ask.act._tag],
						what: whatOf(ask.act),
						undoes: null,
					},
					ask.act,
					actor.at,
				)
				return id
			}),

		/** Its person has the file of a write put back as it was before. Pressed twice, it is asked for once. */
		putBack: (id: string, actor: Actor): void =>
			sql.atomically(() => {
				personOnly("ChangeBot", actor)
				const wrote = get(id)
				if (wrote === undefined || wrote.person !== emailOf(actor.by)) {
					throw refusal("NotFound")
				}
				if (!isUndoable(wrote)) {
					throw refusal("Changed", "This was put back already, or can't be any more.")
				}
				insert(
					{
						...wrote,
						id: named(`${id}:back:${actor.at}`),
						kind: "put_back",
						undoes: id,
					},
					{ _tag: "PutBack", of: id },
					actor.at,
				)
			}),

		/** Those a computer is yet to be asked for, the oldest first. */
		wanted: (): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM bot_machine_acts WHERE state = 'asked' ORDER BY at, id LIMIT 20",
			).map(({ id }) => id),

		/**
		 * Takes one to ask its computer for: whoever takes it is the only one who does. None where it is
		 * too late, or what allowed it was taken back since, which is then said on it.
		 */
		begin: (
			id: string,
			now: number,
		): { readonly machine: string; readonly asked: FolderActAsked } | undefined =>
			sql.atomically(() => {
				const wanted = get(id)
				if (wanted?.state !== "asked") {
					return undefined
				}
				const isLate = wanted.at + SENT_WITHIN < now
				const isAllowed =
					wanted.kind === "put_back"
						? isTheirs(wanted.machine, wanted.person)
						: foldersNow(wanted.bot, wanted.person)
								.filter(isFolder({ machine: wanted.machine, project: wanted.project }))
								.some(({ writes }) => wanted.kind === "read" || writes !== "no")
				if (isLate || !isAllowed || wanted.act === null) {
					sql.run(
						"UPDATE bot_machine_acts SET state = 'refused', act = NULL, said = ?, done_at = ? WHERE id = ?",
						isLate ? "kira could not ask for it in time." : "The folder was taken away.",
						now,
						id,
					)
					beat()
					return undefined
				}
				sql.run("UPDATE bot_machine_acts SET state = 'sent', begun_at = ? WHERE id = ?", now, id)
				return {
					machine: wanted.machine,
					asked: { id, project: wanted.project, act: wanted.act },
				}
			}),

		/** What came of it there; null where nobody can say. */
		settled: (id: string, told: FolderActTold | null, now: number): void => {
			sql.run(
				`UPDATE bot_machine_acts SET state = ?, act = NULL, said = ?, done_at = ?
				WHERE id = ? AND state IN ('sent', 'unsure')`,
				told === null ? "unsure" : told._tag === "Done" ? "done" : "refused",
				told === null ? null : told._tag === "Done" ? told.said : told.why,
				now,
				id,
			)
			beat()
		},

		/** When there is something to do: one to ask for, an answer that is lost, or what to let go of. */
		nextDue: (now: number): number | null => {
			const [due] = rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				`SELECT MIN(CASE WHEN state = 'asked' THEN ?1 WHEN state = 'sent' THEN begun_at + ?2
					WHEN state = 'done' AND said IS NOT NULL THEN done_at + ?3 ELSE at + ?4 END) AS at
				FROM bot_machine_acts`,
				now,
				LOST_AFTER,
				SAID_KEPT,
				ACT_KEPT,
			)
			return due?.at ?? null
		},

		/** Gives up on answers that are lost, and lets go of what a computer answered a day ago and of old acts. */
		tidy: (now: number): void => {
			sql.run(
				"UPDATE bot_machine_acts SET state = 'unsure', act = NULL, done_at = ?1 WHERE state = 'sent' AND begun_at + ?2 <= ?1",
				now,
				LOST_AFTER,
			)
			sql.run(
				"UPDATE bot_machine_acts SET said = NULL WHERE state = 'done' AND done_at + ? <= ?",
				SAID_KEPT,
				now,
			)
			sql.run(
				"DELETE FROM bot_machine_acts WHERE state NOT IN ('asked', 'sent') AND at + ? <= ?",
				ACT_KEPT,
				now,
			)
		},

		/** What a bot did there for its person in a span of time, the newest first, for its timeline. */
		did: (
			bot: string,
			person: string,
			{
				from,
				until,
				take,
			}: { readonly from: number; readonly until: number; readonly take: number },
		) =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS} FROM bot_machine_acts WHERE bot = ? AND person = ? AND at >= ? AND at < ?
				ORDER BY at DESC, id DESC LIMIT ?`,
				bot,
				person,
				from,
				until,
				take,
			).map((row) => ({
				id: row.id,
				at: row.at,
				kind: row.kind,
				what: row.what,
				folder: row.folder,
				machine: machineName(row.machine),
				state: row.state,
				why: row.state === "refused" ? row.said : null,
				undoable: isUndoable(row),
			})),

		isGoing: (id: string): boolean => {
			const state = get(id)?.state
			return state === "asked" || state === "sent"
		},

		/** What came of an act, in words for the bot that asked for it. */
		said: (id: string): string | undefined => {
			const asked = get(id)
			if (asked === undefined) {
				return undefined
			}
			const on = machineName(asked.machine)
			switch (asked.state) {
				case "asked":
				case "sent":
					return `${on} has not answered yet. ${botCalled(hosted, asked.bot)} hears what came of it by sending the same again, with the same key: it is not done twice.`
				case "refused":
					return `Not done. ${asked.said ?? ""}`.trim()
				case "unsure":
					return `${on} did not answer, so it may have been done. Look before you ask for it again.`
				case "done":
					return asked.kind === "write"
						? `Wrote ${asked.what} in ${asked.folder} on ${on}.`
						: (asked.said ?? "Done. What it answered is kept for a day, which is over.")
			}
		},
	}
}
export type MachineActs = ReturnType<typeof makeMachineActs>
