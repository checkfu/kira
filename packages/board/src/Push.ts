import { Schema } from "effect"
import { isOnTheirComputer } from "./Approvals.ts"
import type { Approval } from "./Approvals.ts"
import { askedFor } from "./ApprovalWords.ts"
import { mayReadHome } from "./Channels.ts"
import { TOLD_WORDS } from "./CodeTold.ts"
import { inboxKeepsSql } from "./InboxRules.ts"
import { SubjectType } from "./Notices.ts"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"

/**
 * Notices on a person's devices while kira is closed. Nothing queues one: what a device should show is
 * read from what waits for its person, and compared with what it was last sent. So a push follows from
 * the write that made it due, one that failed is still due, and one no longer due is taken down.
 */

/** A device a person turned notices on for, as its browser's push service is reached. */
export interface PushDevice {
	readonly id: string
	readonly person: string
	readonly endpoint: string
	readonly p256dh: string
	readonly auth: string
	/** whether its notices say what was written; off, they say only that something waits */
	readonly details: boolean
}

/** A device as its person sees it in Settings: never the address or keys it is reached by. */
export const PushDeviceShown = Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	details: Schema.Boolean,
	madeAt: Schema.Int,
})
export type PushDeviceShown = typeof PushDeviceShown.Type

/** A notice for a device. */
export interface PushNotice {
	/** what it is about: a later one of the same takes its place, and it is taken down by it */
	readonly tag: string
	/** which happening of that it tells of: a higher one is news */
	readonly mark: number
	readonly title: string
	readonly body: string
	readonly path: string
	/** the held command it can be answered for from the notice itself: only where the notice says all of it */
	readonly answers: string | null
}

/** What one device is to be told now. */
export interface PushDue {
	readonly device: PushDevice
	readonly show: ReadonlyArray<PushNotice>
	/** seen already on a page in front: kept as told, and not sent */
	readonly seen: ReadonlyArray<PushNotice>
	/** tags it shows that no longer wait */
	readonly close: ReadonlyArray<string>
}

/** A page a person has in front of them: where it is, and the record it has open. */
export interface InFront {
	readonly path: string
	readonly here: string | null
}

/** One nobody was told of in a day is no news any more: a push service was out, or the device was. */
const NEWS_FOR = 86_400_000
const DEVICES_AT_MOST = 20
const ITEMS = 200
const QUOTE = 180
/** The lines a notice shows whole on the smallest of the systems. */
const LINES = 4
/** How long after a push failed the device is tried again: doubled each time, an hour at most. */
const RETRY_FIRST = 60_000
const RETRY_MOST = 3_600_000

/** The reasons worth a person's phone: what asks for them, was said to them, or came of their work. */
const PUSHED = [
	"mention",
	"direct",
	"session",
	"bot_said",
	"run_failed",
	"run_over_budget",
	"run_done",
	"automation_off",
	"automation_offered",
	"not_backed_up",
] as const

const DeviceRow = Schema.Struct({
	id: Schema.String,
	person: Schema.String,
	endpoint: Schema.String,
	p256dh: Schema.String,
	auth: Schema.String,
	label: Schema.String,
	details: Flag,
	madeAt: Schema.Int,
	retryAt: Schema.NullOr(Schema.Int),
})
type DeviceRow = typeof DeviceRow.Type
const DEVICE =
	"id, person, endpoint, p256dh, auth, label, details, made_at AS madeAt, retry_at AS retryAt"

const ToldRow = Schema.Struct({
	notice: Schema.Int,
	subjectType: SubjectType,
	subject: Schema.String,
	reason: Schema.Literals(PUSHED),
	mark: Schema.Int,
	at: Schema.Int,
	who: Schema.NullOr(Schema.String),
	named: Schema.NullOr(Schema.String),
	words: Schema.NullOr(Schema.String),
	message: Schema.NullOr(Schema.String),
	chat: Schema.NullOr(Schema.String),
})
type ToldRow = typeof ToldRow.Type

const ShownRow = Schema.Struct({ tag: Schema.String, mark: Schema.Int, showing: Flag })
const ArchivedRow = Schema.Struct({ archived: Schema.Int })
const RetryRow = Schema.Struct({ tries: Schema.Int })

/** Where each kind of subject is kept, to ask whether it was put away. */
const KEPT_IN: Partial<Record<SubjectType, string>> = {
	issue: "issues",
	project: "projects",
	channel: "channels",
	doc: "docs",
	row: "data_rows",
	automation: "automations",
	code_session: "code_sessions",
}

/** Something that waits for a person, before it is put in words for a device. */
interface Waits {
	readonly tag: string
	readonly mark: number
	readonly at: number
	readonly subject: string
	readonly path: string
	/** whether it waits for an answer, which looking at it does not give */
	readonly asks: boolean
	readonly words: (details: boolean) => Pick<PushNotice, "title" | "body" | "answers">
}

const cut = (text: string) => {
	const line = text.replaceAll(/\s+/gu, " ").trim()
	return line.length > QUOTE ? `${line.slice(0, QUOTE - 1).trimEnd()}…` : line
}

/** Whether a notice can hold every word of what is asked, so a yes there is to all of it. */
const saysAll = (approval: Approval) =>
	approval.shown.length <= QUOTE && approval.shown.split("\n").length <= LINES

const approvalWaits = (approval: Approval, nameOf: (bot: string) => string): Waits => ({
	tag: `approval:${approval.id}`,
	mark: 1,
	at: approval.askedAt,
	subject: approval.id,
	path: `/inbox/approval/${approval.id}`,
	asks: true,
	words: (details) => ({
		title: `${approval.client ?? nameOf(approval.bot)} needs your answer`,
		body: !details ? "" : saysAll(approval) ? approval.shown : cut(askedFor(approval)),
		answers: details && saysAll(approval) && !isOnTheirComputer(approval) ? approval.id : null,
	}),
})

/** What a notice says with details off: who and what kind, never a word anyone wrote. */
const plainWords = (told: ToldRow): string => {
	const who = told.who ?? "Someone"
	switch (told.reason) {
		case "mention":
			return `${who} mentioned you`
		case "direct":
			return `${who} wrote to you`
		case "session":
			return "A coding session has news for you"
		case "bot_said":
			return `${told.named ?? "A bot"} has something for you`
		case "run_failed":
			return "An automation's run failed"
		case "run_over_budget":
			return "An automation's run went over its budget"
		case "run_done":
			return "An automation's run is done"
		case "automation_off":
			return "An automation turned itself off"
		case "automation_offered":
			return "You are asked to take over an automation"
		case "not_backed_up":
			return "kira hasn't been backed up for a day"
	}
}

const noticePath = (told: ToldRow): string => {
	switch (told.subjectType) {
		case "channel":
			return `/chat/${told.subject}${told.message === null ? "" : `?thread=${told.message}`}`
		case "code_session":
			return `/code/${told.subject}`
		case "bot":
			return told.chat === null ? `/bots/yours/${told.subject}` : `/bots/chats/${told.chat}`
		case "automation":
			return `/automation/${told.subject}`
		case "workspace":
			return "/settings/backup"
		case "issue":
		case "project":
		case "doc":
		case "row":
		case "error":
			return `/inbox/notice/${told.notice}`
	}
}

/** How the tag of a notice on a device begins: its id follows. */
const NOTICE = "notice:"

const noticeWaits = (told: ToldRow): Waits => ({
	tag: `${NOTICE}${told.notice}`,
	mark: told.mark,
	at: told.at,
	subject: told.subject,
	path: noticePath(told),
	asks: false,
	words: (details) => {
		const plain = plainWords(told)
		if (told.reason === "session") {
			// how it stands is kira's own sentence; what can follow it is a tool's or a machine's words
			const words = told.words ?? ""
			const stands = Object.values(TOLD_WORDS).find((each) => words.startsWith(each)) ?? ""
			return {
				title: details && told.named !== null ? cut(told.named) : plain,
				body: details ? cut(words) : stands,
				answers: null,
			}
		}
		return { title: plain, body: details ? cut(told.words ?? "") : "", answers: null }
	},
})

const seenBy = (waits: Waits, front: ReadonlyArray<InFront>) =>
	front.some(
		({ path, here }) => here === waits.subject || path === (waits.path.split("?")[0] ?? ""),
	)

export const makePush = (
	sql: Sql,
	board: {
		readonly openApprovals: (at: number) => ReadonlyArray<Approval>
		readonly nameOf: (bot: string) => string
	},
) => {
	const devices = () => rows(sql, DeviceRow, `SELECT ${DEVICE} FROM push_devices ORDER BY id`)

	/**
	 * What stands unread for a person, for a reason worth their phone: the latest of each notice. What
	 * the inbox holds is unread by its notice. The rest wakes no notice there, so it is unread by its
	 * person's own mark on the session, the channel, or the thread it was said in. Looked for `among`
	 * these notices alone.
	 */
	const told = (person: string, among: ReadonlyArray<number>): ReadonlyArray<ToldRow> =>
		rows(
			sql,
			ToldRow,
			`SELECT n.id AS notice, n.subject_type AS subjectType, n.subject, c.reason, c.seq AS mark,
				COALESCE(c.at, changes.at) AS at,
				-- their own bot that needs them is said by its name, not as themselves
				COALESCE(CASE WHEN changes.on_behalf = n.person THEN (SELECT h.name FROM hosted_bots AS h WHERE h.bot = changes.by) END,
					people.name, changes.on_behalf, changes.by) AS who,
				COALESCE(sessions.title, hosted_bots.name, automations.title) AS named,
				COALESCE(messages.body, c.why) AS words,
				COALESCE(messages.parent, messages.id) AS message,
				CASE WHEN c.source_type = 'bot_chat' THEN c.source END AS chat
			FROM notices AS n
			JOIN notice_causes AS c ON c.notice = n.id AND c.seq = (
				SELECT MAX(seq) FROM notice_causes
				WHERE notice = n.id AND live = 1 AND reason IN (SELECT value FROM json_each(?1)))
			LEFT JOIN changes ON changes.seq = c.seq AND c.at IS NULL
			LEFT JOIN people ON people.email = COALESCE(changes.on_behalf, changes.by)
			LEFT JOIN messages ON c.source_type = 'message' AND messages.id = c.source
			LEFT JOIN code_sessions AS sessions ON n.subject_type = 'code_session' AND sessions.id = n.subject
			LEFT JOIN hosted_bots ON n.subject_type = 'bot' AND hosted_bots.bot = n.subject
			LEFT JOIN automations ON n.subject_type = 'automation' AND automations.id = n.subject
			WHERE n.id IN (SELECT value FROM json_each(?3)) AND +n.person = ?2 AND CASE WHEN ${inboxKeepsSql("n", "c")} THEN n.state = 'unread'
				ELSE COALESCE(c.at, changes.at) > COALESCE((SELECT mark.at FROM read_marks AS mark
					WHERE mark.person = n.person
						AND mark.subject_type = CASE WHEN messages.parent IS NULL THEN n.subject_type ELSE 'message' END
						AND mark.subject = COALESCE(messages.parent, n.subject)), -1) END
				AND COALESCE(c.at, changes.at) IS NOT NULL
			ORDER BY at DESC LIMIT ${ITEMS}`,
			JSON.stringify(PUSHED),
			person,
			JSON.stringify(among),
		).filter((row) => {
			const table = KEPT_IN[row.subjectType]
			const kept =
				table === undefined ||
				rows(sql, ArchivedRow, `SELECT archived FROM ${table} WHERE id = ?`, row.subject)[0]
					?.archived === 0
			return kept && mayReadHome(sql, row.subjectType, row.subject, person)
		})

	/**
	 * The notices something came to since a moment, by person. A cause carries the place in history
	 * it was told at, so those at or past the last line from before then are all that can be newer.
	 * (An import's lines are dated as they were written elsewhere, but are the cause of no notice.)
	 */
	const newsSince = (from: number): ReadonlyMap<string, ReadonlyArray<number>> => {
		const found = rows(
			sql,
			Schema.Struct({ person: Schema.String, id: Schema.Int }),
			`SELECT DISTINCT n.person, n.id FROM notice_causes AS c JOIN notices AS n ON n.id = c.notice
			WHERE c.seq >= COALESCE((
				SELECT past.seq FROM notice_causes AS past JOIN changes ON changes.seq = past.seq
				WHERE past.at IS NULL AND changes.at < ? ORDER BY past.seq DESC LIMIT 1), 0)`,
			from,
		)
		return new Map(
			[...Map.groupBy(found, ({ person }) => person)].map(([person, theirs]) => [
				person,
				theirs.map(({ id }) => id),
			]),
		)
	}

	const waiting = (
		person: string,
		approvals: ReadonlyArray<Approval>,
		among: ReadonlyArray<number>,
	) => [
		...approvals.flatMap((each) =>
			each.for === person ? [approvalWaits(each, board.nameOf)] : [],
		),
		...told(person, among).map(noticeWaits),
	]

	const forget = (id: string) => {
		sql.atomically(() => {
			sql.run("DELETE FROM push_shown WHERE device = ?", id)
			sql.run("DELETE FROM push_devices WHERE id = ?", id)
		})
	}

	return {
		/** Whether anybody has a device on: with none, nothing is read. */
		any: (): boolean => sql.all("SELECT 1 FROM push_devices LIMIT 1").length > 0,

		/** The devices a person turned notices on for, newest first. */
		mine: (actor: Actor): ReadonlyArray<PushDeviceShown> => {
			const person = personFor(actor)
			return devices()
				.flatMap(({ id, label, details, madeAt, person: whose }) =>
					whose === person ? [{ id, label, details: details === 1, madeAt }] : [],
				)
				.toSorted((one, other) => other.madeAt - one.madeAt)
		},

		/**
		 * Turns notices on for a device, or changes how. A browser has one address whoever is signed in
		 * to it: turned on by somebody else, it is theirs, and shows the first person nothing more.
		 */
		turnOn: (device: Omit<PushDevice, "person"> & { readonly label: string }, actor: Actor) => {
			personOnly("Notifications", actor)
			const person = personFor(actor)
			sql.atomically(() => {
				const was = devices().find((each) => each.id === device.id)
				if (was !== undefined && was.person !== person) {
					forget(device.id)
				}
				if (
					was?.person !== person &&
					devices().filter((each) => each.person === person).length >= DEVICES_AT_MOST
				) {
					throw refusal(
						"NotAllowedHere",
						`Notices are on for ${DEVICES_AT_MOST} of your devices already: turn one off first.`,
					)
				}
				sql.run(
					`INSERT INTO push_devices (id, person, endpoint, p256dh, auth, label, details, made_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?)
					ON CONFLICT (id) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
						label = excluded.label, details = excluded.details, tries = 0, retry_at = NULL`,
					device.id,
					person,
					device.endpoint,
					device.p256dh,
					device.auth,
					device.label,
					device.details ? 1 : 0,
					actor.at,
				)
			})
		},

		/** Turns them off for one of a person's own devices. */
		turnOff: (id: string, actor: Actor): void => {
			personOnly("Notifications", actor)
			if (!devices().some((each) => each.id === id && each.person === personFor(actor))) {
				throw refusal("NotFound")
			}
			forget(id)
		},

		/** The push service says the device is gone: it unsubscribed, or was wiped. */
		gone: forget,

		/** The key every device was subscribed under is lost, so none can be reached: each subscribes again. */
		keyLost: (): void => {
			sql.atomically(() => {
				sql.run("DELETE FROM push_shown")
				sql.run("DELETE FROM push_devices")
			})
		},

		/** What each device is to be told now, but for one whose last push failed and is not tried again yet. */
		due: (
			now: number,
			inFront: (person: string) => ReadonlyArray<InFront>,
		): ReadonlyArray<PushDue> => {
			// one removed from the workspace hears nothing more of it
			sql.run(
				`DELETE FROM push_shown WHERE device IN (SELECT id FROM push_devices
					WHERE person NOT IN (SELECT email FROM people WHERE state = 'active'))`,
			)
			sql.run(
				"DELETE FROM push_devices WHERE person NOT IN (SELECT email FROM people WHERE state = 'active')",
			)
			sql.run("UPDATE push_devices SET retry_at = NULL WHERE retry_at <= ?", now)
			const all = devices().filter(({ retryAt }) => retryAt === null)
			const approvals = all.length === 0 ? [] : board.openApprovals(now)
			const shownOn = new Map(
				all.map(({ id }) => [
					id,
					new Map(
						rows(
							sql,
							ShownRow,
							"SELECT tag, mark, showing FROM push_shown WHERE device = ?",
							id,
						).map((each) => [each.tag, each]),
					),
				]),
			)
			// only what is new enough to be told, or stands on one of their devices, is of use here
			const news = newsSince(now - NEWS_FOR)
			const byPerson = new Map(
				[...Map.groupBy(all, ({ person }) => person)].map(([person, theirs]) => [
					person,
					waiting(person, approvals, [
						...(news.get(person) ?? []),
						...theirs.flatMap(({ id }) =>
							[...(shownOn.get(id)?.values() ?? [])].flatMap(({ tag, showing }) =>
								showing === 1 && tag.startsWith(NOTICE) ? [Number(tag.slice(NOTICE.length))] : [],
							),
						),
					]),
				]),
			)
			return all.flatMap(({ label: _, retryAt: __, madeAt, ...row }) => {
				const device: PushDevice = { ...row, details: row.details === 1 }
				const items = byPerson.get(device.person) ?? []
				const shown = shownOn.get(device.id) ?? new Map<string, typeof ShownRow.Type>()
				const front = inFront(device.person)
				const fresh = items.filter(
					(each) =>
						each.at >= Math.max(madeAt, now - NEWS_FOR) &&
						each.mark > (shown.get(each.tag)?.mark ?? -1),
				)
				const say = (each: Waits): PushNotice => ({
					tag: each.tag,
					mark: each.mark,
					path: each.path,
					...each.words(device.details),
				})
				// a question stands until it is answered; anything else is over once its person has it in front
				const standing = new Set(
					items.flatMap((each) => (each.asks || !seenBy(each, front) ? [each.tag] : [])),
				)
				const show = fresh.flatMap((each) => (seenBy(each, front) ? [] : [say(each)]))
				const seen = fresh.flatMap((each) => (seenBy(each, front) ? [say(each)] : []))
				const close = [...shown.values()].flatMap(({ tag, showing }) =>
					showing === 1 && !standing.has(tag) ? [tag] : [],
				)
				return show.length + seen.length + close.length === 0 ? [] : [{ device, show, seen, close }]
			})
		},

		/**
		 * What a device was told: `shown` stands on it now, `quiet` it did not need to be sent, `closed` it
		 * shows no more. None of it is told again, though its person marks it unread.
		 */
		told: (
			id: string,
			what: {
				readonly shown: ReadonlyArray<Pick<PushNotice, "tag" | "mark">>
				readonly quiet: ReadonlyArray<Pick<PushNotice, "tag" | "mark">>
				readonly closed: ReadonlyArray<string>
			},
			now: number,
		): void => {
			const keep = (notices: ReadonlyArray<Pick<PushNotice, "tag" | "mark">>, showing: 0 | 1) => {
				for (const { tag, mark } of notices) {
					sql.run(
						`INSERT INTO push_shown (device, tag, mark, showing, at)
						SELECT id, ?, ?, ?, ? FROM push_devices WHERE id = ?
						ON CONFLICT DO UPDATE SET mark = excluded.mark, showing = MAX(showing, excluded.showing), at = excluded.at`,
						tag,
						mark,
						showing,
						now,
						id,
					)
				}
			}
			sql.atomically(() => {
				keep(what.shown, 1)
				keep(what.quiet, 0)
				sql.run(
					"UPDATE push_shown SET showing = 0, at = ? WHERE device = ? AND tag IN (SELECT value FROM json_each(?))",
					now,
					id,
					JSON.stringify(what.closed),
				)
				// what was told of it is no news by now, so nothing asks whether it was
				sql.run(
					"DELETE FROM push_shown WHERE device = ? AND showing = 0 AND at < ?",
					id,
					now - 2 * NEWS_FOR,
				)
			})
		},

		/** The device's push service took what was sent. */
		reached: (id: string): void => {
			sql.run("UPDATE push_devices SET tries = 0, retry_at = NULL WHERE id = ?", id)
		},

		/** A push that did not go: what it told is still due, and the device is tried again later. */
		failed: (id: string, now: number): void => {
			const [row] = rows(sql, RetryRow, "SELECT tries FROM push_devices WHERE id = ?", id)
			const tries = row?.tries ?? 0
			sql.run(
				"UPDATE push_devices SET tries = ?, retry_at = ? WHERE id = ?",
				tries + 1,
				now + Math.min(RETRY_FIRST * 2 ** Math.min(tries, 10), RETRY_MOST),
				id,
			)
		},

		/** When the next failed device is tried again. */
		nextRetry: (): number | null =>
			devices().reduce<number | null>(
				(soonest, { retryAt }) =>
					retryAt === null ? soonest : Math.min(soonest ?? retryAt, retryAt),
				null,
			),
	}
}
