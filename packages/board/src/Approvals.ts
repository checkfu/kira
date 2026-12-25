import { Schema } from "effect"
import { refusal } from "./Refused.ts"
import { emailOf } from "./People.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { personFor } from "./Values.ts"
import { workingIn } from "./WorkingIn.ts"

/** How long a question waits for its answer. */
export const APPROVAL_LASTS = 86_400_000

/**
 * Where an approval is. Asked waits for a person. Used: a person said yes
 * and the command ran. Failed: they said yes and the board refused the
 * command (what it named had changed). The rest ran nothing.
 */
export const ApprovalState = Schema.Literals([
	"asked",
	"used",
	"failed",
	"denied",
	"expired",
	"withdrawn",
])
export type ApprovalState = typeof ApprovalState.Type

/**
 * A person's yes or no to one exact command a bot sent, which the board
 * held instead of running. The command waits here, word for word, and is
 * erased once the approval is settled.
 */
/**
 * Who asked a bot for something in a message: the words after "Asked
 * by" ("Bea in # general (since retracted)"), and the place's path in the app.
 */
export const Asked = Schema.Struct({ words: Schema.String, path: Schema.NullOr(Schema.String) })
export type Asked = typeof Asked.Type

export const Approval = Schema.Struct({
	id: Schema.String,
	bot: Schema.String,
	/** What the bot's app is called ("Claude"), whoever connected it. */
	client: Schema.NullOr(Schema.String),
	/** The person the bot acts for. */
	for: Schema.String,
	/** The bot's day (UTC) the command was sent in. */
	day: Schema.String,
	command: Schema.String,
	/** Why it was held, in a sentence. */
	why: Schema.String,
	/**
	 * The command as it will run, a line per field; characters that can't be
	 * seen are written out. Once settled, only the command's name is left.
	 */
	shown: Schema.String,
	/** The message that asked the bot for this, while the question is open and that message stands. */
	askedIn: Schema.NullOr(Schema.String),
	/**
	 * Who asked the bot for this and where, read from that message as the
	 * card is read (so it says if the message was since retracted), with the
	 * place's path in the app. The door's to fill (Door.ts `cards`).
	 */
	asked: Schema.optional(Asked),
	/** Whether the reader may answer it in a call with the bot, by voice. The door's to say (Door.ts `aloud`). */
	aloud: Schema.optional(Schema.Boolean),
	state: ApprovalState,
	askedAt: Schema.Int,
	answeredBy: Schema.NullOr(Schema.String),
	answeredAt: Schema.NullOr(Schema.Int),
	/** What became of it, once settled: what ran, or why the board refused it. */
	result: Schema.NullOr(Schema.String),
})
export type Approval = typeof Approval.Type

/**
 * Where an approval is at a moment, each state its own variant, read off its row here and
 * nowhere else.
 *
 * - Asked: it waits for a person, until `until`. It still holds its command.
 * - Settled, and how: used, failed, denied, expired or withdrawn; by whom and when, and what
 *   became of it. Its command is erased. A question past its time reads Settled as expired from
 *   that moment, whether or not the row has been swept yet (then nobody answered it: `by` is
 *   null and `at` is when its time ran out).
 */
export type ApprovalLife =
	| { readonly _tag: "Asked"; readonly until: number }
	| {
			readonly _tag: "Settled"
			readonly how: Exclude<ApprovalState, "asked">
			readonly by: string | null
			readonly at: number | null
			readonly result: string | null
	  }

export const approvalLifeOf = (
	approval: Pick<Approval, "state" | "askedAt" | "answeredBy" | "answeredAt" | "result">,
	at: number,
): ApprovalLife => {
	if (approval.state !== "asked") {
		return {
			_tag: "Settled",
			how: approval.state,
			by: approval.answeredBy,
			at: approval.answeredAt,
			result: approval.result,
		}
	}
	const until = approval.askedAt + APPROVAL_LASTS
	return until > at
		? { _tag: "Asked", until }
		: { _tag: "Settled", how: "expired", by: null, at: until, result: null }
}

/** The command a batch held as one question carries: every command in it waits together. */
export const MANY_HELD = "act_many"

/** The command an automation's step held for a yes carries. */
export const STEP_HELD = "automation_step"

/** How the id of every yes a run asks for begins: the run it is for, then which step and visit. */
export const stepAskPrefix = (run: string) => `approval_${run}_`

/**
 * Every command the board may hold for a person's yes: the door's makes and archives, a big
 * undo, a coding session's start and words, a batch, and an automation's step. A card names
 * each in plain words, and a test pins that it has words for every one.
 */
export const HOLDABLE = [
	"IssueFile",
	"IssueArchive",
	"ProjectCreate",
	"ProjectArchive",
	"UndoSession",
	"CodeStart",
	"CodeSay",
	"CodeRun",
	"Handoff",
	"HelpersStart",
	"Propose",
	"InstructionsSet",
	"SelfSet",
	"BotMake",
	"BotChange",
	"BotRetire",
	"TaskAdd",
	"TaskChange",
	"WatchAdd",
	"PictureMake",
	"MachineRead",
	"MachineWrite",
	"MachineRun",
	"DesignShare",
	"TableRemoveColumn",
	"TableChangeColumn",
	MANY_HELD,
	STEP_HELD,
] as const
export type Holdable = (typeof HOLDABLE)[number]

/** The held commands only the person they are for may answer: their inbox alone shows them. */
const PERSONS_OWN: ReadonlySet<string> = new Set([
	STEP_HELD,
	"CodeStart",
	"CodeSay",
	"CodeRun",
	"Handoff",
	"HelpersStart",
	"Propose",
	"InstructionsSet",
	"SelfSet",
	"BotMake",
	"BotChange",
	"BotRetire",
	"TaskAdd",
	"TaskChange",
	"WatchAdd",
	"PictureMake",
	"MachineRead",
	"MachineWrite",
	"MachineRun",
])

/**
 * The held commands a spoken yes may answer: each says all it would do in a few words, and what it
 * makes is seen in kira. Any other, and one added later, is answered on the screen.
 */
const SPOKEN: ReadonlySet<string> = new Set([
	"IssueFile",
	"IssueArchive",
	"ProjectCreate",
	"ProjectArchive",
	"UndoSession",
	"TableRemoveColumn",
	"TableChangeColumn",
])

export const mayBeSpoken = (approval: Pick<Approval, "command">): boolean =>
	SPOKEN.has(approval.command)

/** What a spoken answer is told where only the screen will do. */
export const ANSWER_ON_SCREEN = "This is answered on the screen, not by voice."

/**
 * The held commands that read, write or run something on a person's own computer, or tell a coding
 * session what to do there. A device may show only the first line of a notice, over its buttons, so
 * these are answered on their card alone.
 */
const ON_THEIR_COMPUTER: ReadonlySet<string> = new Set([
	"CodeStart",
	"CodeSay",
	"CodeRun",
	"MachineRead",
	"MachineWrite",
	"MachineRun",
])

export const isOnTheirComputer = (approval: Pick<Approval, "command">): boolean =>
	ON_THEIR_COMPUTER.has(approval.command)

/** Whether only the person an approval is for may answer it. */
export const isTheirsAlone = (approval: Pick<Approval, "command">): boolean =>
	PERSONS_OWN.has(approval.command)

/**
 * Whether a reader sees an approval, open or settled: one only its person can answer (a run's
 * step, a coding session's start or word) is theirs and an agent's acting for them, as what it
 * shows can be their input word for word; every other is every member's.
 */
export const personsOwn = (approval: Approval, actor: Pick<Actor, "by" | "for">): boolean =>
	!isTheirsAlone(approval) || emailOf(approval.for) === emailOf(personFor(actor))

/** A held command, as the door runs it after the yes. */
export interface Held {
	readonly command: string
	readonly input: string
	readonly key: string
}

/** An approval's columns, as `Approval` reads them. */
export const APPROVAL_COLUMNS = `id, bot, (SELECT client FROM bots WHERE bots.id = approvals.bot) AS client, "for", day, command, why, shown, asked_in AS askedIn, state, asked_at AS askedAt,
	answered_by AS answeredBy, answered_at AS answeredAt, result`

/** Characters a reader can't see: written out, so the card shows exactly what will run. */
const UNSEEN = /(?![\n\t])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu
const byCode = (found: string) =>
	`⟨U+${found.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}⟩`
export const unseenWritten = (text: string) => text.replaceAll(UNSEEN, byCode)

/** What draws as a space or as nothing, and is neither to what reads a command. */
const LOOKS_BLANK = /[^\S \n\t]|[\p{Default_Ignorable_Code_Point}\u2800]/gu

const EMPTY_LINES = /\n(?:(?:(?!\n)[\s\p{Default_Ignorable_Code_Point}\u2800])*\n){4,}/gu
const MANY_SPACES = /(?:(?!\n)[\s\p{Default_Ignorable_Code_Point}\u2800]){41,}/gu

/**
 * Words a card gives whole: a long stretch of nothing is said in words, so that it can't push what
 * follows out of sight. A space of another script stays as it is written.
 */
const wholeWritten = (text: string) =>
	unseenWritten(text)
		.replaceAll(EMPTY_LINES, (found) => `\n⟨${found.split("\n").length - 2} empty lines⟩\n`)
		.replaceAll(MANY_SPACES, (found) => `⟨${found.length} spaces⟩`)

/** Words that will run or be written: the same, and what only looks like a space is written out. */
export const runWritten = (text: string) =>
	wholeWritten(unseenWritten(text).replaceAll(LOOKS_BLANK, byCode))

/** A value on one line of a card: a title with a line break in it can't pass for another of its fields. */
const onOneLine = (text: string) => unseenWritten(text.replaceAll(/\s+/gu, " "))

/** What a card says: its fields, a line each, one with no value left out; then words given whole. */
export const cardOf = (
	fields: ReadonlyArray<readonly [label: string, value: string | null | undefined] | string>,
	said?: string,
): string =>
	[
		...fields.flatMap((field) => {
			if (typeof field === "string") {
				return [onOneLine(field)]
			}
			const [label, value] = field
			return value === undefined || value === null ? [] : [`${label}: ${onOneLine(value)}`]
		}),
		...(said === undefined ? [] : ["", wholeWritten(said)]),
	].join("\n")

/** A held command as a card shows it: its name, then a line per field. */
export const shownOf = (command: string, input: unknown): string => {
	const fields =
		typeof input === "object" && input !== null
			? Object.entries(input).map(
					([name, value]) =>
						`${unseenWritten(name)}: ${unseenWritten(typeof value === "string" ? value : JSON.stringify(value))}`,
				)
			: []
	return [command, ...fields].join("\n")
}

/**
 * `beat` moves the workspace's pulse: a held command is no record, so asking for one and settling
 * one say so to every screen that way.
 */
export const makeApprovals = (
	sql: Sql,
	beat: () => void = () => {},
	/**
	 * Tells automations that a bot asked, or that a person answered it. A step of an automation
	 * that waits for a yes is its own question, not a bot's, and is not told.
	 */
	happened: (
		approval: Approval,
		event: "asked_approval" | "approval_answered",
		at: number,
	) => void = () => {},
	/** Tells the inbox that a question was settled: that it waits is no longer so. */
	settled: (id: string) => void = () => {},
) => {
	/** Questions nobody answered in time are over, and their held commands erased. */
	const expire = (at: number) =>
		sql.run(
			`UPDATE approvals SET state = 'expired', input = NULL, shown = command, asked_in = NULL, answered_at = ?
			WHERE state = 'asked' AND asked_at <= ?`,
			at,
			at - APPROVAL_LASTS,
		)
	const read = (id: string): Approval | undefined =>
		rows(sql, Approval, `SELECT ${APPROVAL_COLUMNS} FROM approvals WHERE id = ?`, id)[0]

	return {
		get: read,

		/** Where an approval is at a moment: see `ApprovalLife`. */
		life: (id: string, at: number): ApprovalLife | undefined => {
			const found = read(id)
			return found === undefined ? undefined : approvalLifeOf(found, at)
		},

		/** Where an approval is at this moment: one nobody answered in time has expired. */
		stateAt: (id: string, at: number): ApprovalState | undefined => {
			const found = read(id)
			if (found === undefined) {
				return undefined
			}
			const life = approvalLifeOf(found, at)
			return life._tag === "Asked" ? "asked" : life.how
		},

		/**
		 * Asks for a yes to one held command. Asking again for the same
		 * command that day, or with its key on a later one, gives back the approval while it is open.
		 */
		ask: (
			asked: {
				readonly id: string
				readonly bot: string
				readonly for: string
				readonly day: string
				readonly why: string
				readonly held: Held
				readonly shown: string
				/** The message that asked the bot for it, if one did. */
				readonly askedIn?: string
				/** The coding session whose own key asked, if one did: the yes runs it as that one's. */
				readonly session?: string | undefined
			},
			at: number,
		): Approval => {
			expire(at)
			const [open] = rows(
				sql,
				Approval,
				`SELECT ${APPROVAL_COLUMNS} FROM approvals
				WHERE bot = ? AND (day = ? OR key = ?) AND command = ? AND input = ? AND session IS ? AND state = 'asked'`,
				asked.bot,
				asked.day,
				asked.held.key,
				asked.held.command,
				asked.held.input,
				asked.session ?? null,
			)
			if (open !== undefined) {
				return open
			}
			sql.run(
				`INSERT INTO approvals (id, bot, "for", day, command, input, key, why, shown, asked_in, session, chat, state, asked_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'asked', ?)`,
				asked.id,
				asked.bot,
				asked.for,
				asked.day,
				asked.held.command,
				asked.held.input,
				asked.held.key,
				unseenWritten(asked.why),
				// whoever asks: nothing on a card is there unseen
				unseenWritten(asked.shown),
				asked.askedIn ?? null,
				asked.session ?? null,
				workingIn(sql, asked.bot, asked.for) ?? null,
				at,
			)
			beat()
			const made = read(asked.id)
			if (made === undefined) {
				throw refusal("NotFound")
			}
			if (made.command !== STEP_HELD) {
				happened(made, "asked_approval", at)
			}
			return made
		},

		/** The questions waiting for an answer, oldest first. A reader's inbox is `Door.inbox`. */
		open: (at: number): ReadonlyArray<Approval> => {
			expire(at)
			return rows(
				sql,
				Approval,
				`SELECT ${APPROVAL_COLUMNS} FROM approvals WHERE state = 'asked' ORDER BY asked_at, id`,
			)
		},

		/** One bot's approvals in one day session, oldest first, whatever became of them. */
		ofSession: (bot: string, day: string, at: number): ReadonlyArray<Approval> => {
			expire(at)
			return rows(
				sql,
				Approval,
				`SELECT ${APPROVAL_COLUMNS} FROM approvals WHERE bot = ? AND day = ? ORDER BY asked_at, id`,
				bot,
				day,
			)
		},

		/** The latest approvals, whatever became of them. */
		list: (at: number, take: number): ReadonlyArray<Approval> => {
			expire(at)
			return rows(
				sql,
				Approval,
				`SELECT ${APPROVAL_COLUMNS} FROM approvals ORDER BY asked_at DESC, id LIMIT ?`,
				take,
			)
		},

		/** The command an open approval holds; refused once it is settled. */
		held: (id: string, at: number): Held & { readonly session?: string } => {
			expire(at)
			const [row] = rows(
				sql,
				Schema.Struct({
					command: Schema.String,
					input: Schema.NullOr(Schema.String),
					key: Schema.String,
					session: Schema.NullOr(Schema.String),
					state: ApprovalState,
				}),
				"SELECT command, input, key, session, state FROM approvals WHERE id = ?",
				id,
			)
			if (row === undefined) {
				throw refusal("NotFound")
			}
			if (row.state !== "asked" || row.input === null) {
				throw refusal(
					"Changed",
					`This was already ${row.state === "asked" ? "answered" : row.state}.`,
				)
			}
			return {
				command: row.command,
				input: row.input,
				key: row.key,
				...(row.session === null ? {} : { session: row.session }),
			}
		},

		/** Settles an open approval and erases the command it held. One already settled, or past its time, keeps what it is. */
		settle: (
			id: string,
			state: Exclude<ApprovalState, "asked">,
			by: string | null,
			at: number,
			result: string | null,
		): void => {
			// one past its time is over already: it expired, and nothing settles it otherwise
			expire(at)
			sql.run(
				`UPDATE approvals SET state = ?, input = NULL, shown = command, asked_in = NULL, answered_by = ?, answered_at = ?, result = ?
				WHERE id = ? AND state = 'asked'`,
				state,
				by,
				at,
				result,
				id,
			)
			const [changed] = rows(sql, Schema.Struct({ n: Schema.Int }), "SELECT changes() AS n")
			if ((changed?.n ?? 0) > 0) {
				settled(id)
				beat()
				const over = read(id)
				// taken back, or asked too long ago, nobody answered it
				if (over !== undefined && over.answeredBy !== null && over.command !== STEP_HELD) {
					happened(over, "approval_answered", at)
				}
			}
		},

		/** How many held commands of this bot's day a person approved and that ran. */
		used: (bot: string, day: string): number =>
			rows(
				sql,
				Schema.Struct({ used: Schema.Int }),
				"SELECT COUNT(*) AS used FROM approvals WHERE bot = ? AND day = ? AND state = 'used'",
				bot,
				day,
			)[0]?.used ?? 0,
	}
}
export type Approvals = ReturnType<typeof makeApprovals>
