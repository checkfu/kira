import { STEP_HELD } from "./Approvals.ts"
import { BackupsText, backupsOf } from "./BotBackups.ts"
import { EngineText, engineOf } from "./BotEngine.ts"
import { reachedBy, USED_BY_OTHERS } from "./BotReach.ts"
import { BotId, ClientName, MAY_ACT_NOW, trustOf } from "./Bots.ts"
import { SitesText, sitesOf } from "./BotSites.ts"
import { ToolsOffText, toolsOffOf } from "./BotTools.ts"
import type { HostedBot, HostedState } from "./HostedBotTypes.ts"
import {
	BotChat,
	BotStay,
	ChatStanding,
	Instructions,
	Mark,
	Model,
	changedSince,
} from "./HostedBotTypes.ts"
import { letsMore, MachineFoldersText, machineFoldersOf } from "./MachineFolders.ts"
import { emailOf, personOnly } from "./People.ts"
import type { RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { SkillIdsText, skillIdsOf } from "./Skills.ts"
import { CodeEffort, SpendLimit } from "./SpendLimits.ts"
import { Flag, any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Email, person } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { BotMode } from "./Outward.ts"
import { Schema } from "effect"

export const BotRow = Schema.Struct({
	id: BotId,
	name: ClientName,
	emoji: Mark,
	instructions: Instructions,
	model: Schema.NullOr(Model),
	owner: Email,
	agent: Schema.NullOr(Schema.String),
	vault: Schema.NullOr(Schema.String),
	door: Schema.NullOr(Schema.String),
	failure: Schema.NullOr(Schema.String),
	behind: Flag,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
	mayWrite: Flag,
	offered: Flag,
	paused: Flag,
	shared: Flag,
	purpose: Schema.String,
	draft: Schema.NullOr(Schema.String),
	limit: Schema.NullOr(Schema.Int),
	effort: Schema.NullOr(CodeEffort),
	mode: BotMode,
	toolsOff: Schema.String,
	sites: Schema.String,
	pictures: Flag,
	remadeAt: Schema.NullOr(Schema.Int),
	stay: BotStay,
	endedAt: Schema.NullOr(Schema.Int),
	skills: Schema.String,
	backups: Schema.String,
	engine: Schema.NullOr(Schema.String),
	machineFolders: Schema.String,
	secrets: Flag,
	mayManage: Flag,
})

/**
 * A bot's stay in kira, as the one word the rest of this file and its queries ask for: it is read
 * off its columns here and nowhere else. `hosted_bots` is `h` and `bots` is `b`.
 */
export const STAY = `CASE WHEN b.connected = 1 THEN 'live' WHEN h.retired_at IS NOT NULL THEN 'retired' ELSE 'gone' END`

/** Only a live group's member row owns a chat. Putting the group away returns the chat to its bot. */
export const LIVE_LANES = `SELECT m.chat, m.grp FROM bot_group_members m JOIN bot_groups g ON g.id = m.grp
	WHERE m.chat IS NOT NULL AND g.archived = 0`

export const BOT_SELECT = `SELECT h.bot AS id, h.name, h.emoji, h.instructions, h.model, b.owner, h.agent, h.vault,
	h.door, h.failure, h.behind, h.created_at AS createdAt, h.updated_at AS updatedAt, b.may_write AS mayWrite, b.paused, h.offered, ${USED_BY_OTHERS} AS shared,
	h.purpose, h.draft, h.spend_limit AS "limit", h.effort, h.mode, h.tools_off AS toolsOff, h.sites, h.pictures, h.remade_at AS remadeAt, ${STAY} AS stay, b.disconnected_at AS endedAt, h.skills, h.backups, h.secrets, h.may_manage AS mayManage, h.engine, h.machine_folders AS machineFolders
	FROM hosted_bots h JOIN bots b ON b.id = h.bot`

/**
 * Where a bot that lives here is, each state its own variant, read off its columns here and
 * nowhere else.
 *
 * - Making: the host has yet to make it.
 * - Failed, and why: the host refused it or could not be reached. `made` says whether the host
 *   had made it before (a change it could not hear) or never has. Its person can try again.
 * - Ready: made, and nothing wrong. Then one of: Paused by its person; Updating, while the host
 *   has yet to hear what changed (its next chat waits for that); or Live, when a chat may start.
 *
 * That a change is yet to be heard (`behind`) can also sit on a bot that failed or is not made:
 * it matters only once the bot is Ready, so it is not a state of its own there.
 */
type HostedLife =
	| ({ readonly _tag: "Making" } & MadeAgain)
	| ({ readonly _tag: "Failed"; readonly why: string; readonly made: boolean } & MadeAgain)
	| ({ readonly _tag: "Ready"; readonly now: "Paused" | "Updating" | "Live" } & MadeAgain)

/**
 * In every state: when its host last forgot it and it was let go of to be made there again, or
 * null if it never was. Part of its life, not a mark beside it: being made, it is being made
 * again; ready, it was; failed, it was once, and a host that forgets it again soon is why.
 */
interface MadeAgain {
	readonly again: number | null
}

const hostedLifeOf = (bot: {
	readonly agent: string | null
	readonly failure: string | null
	readonly behind: boolean
	readonly paused: boolean
	readonly remadeAt: number | null
}): HostedLife => {
	const again = bot.remadeAt
	if (bot.failure !== null) {
		return { _tag: "Failed", why: bot.failure, made: bot.agent !== null, again }
	}
	if (bot.agent === null) {
		return { _tag: "Making", again }
	}
	if (bot.paused) {
		return { _tag: "Ready", now: "Paused", again }
	}
	return { _tag: "Ready", now: bot.behind ? "Updating" : "Live", again }
}

/**
 * Ready and Live, as a condition in a query that joins `hosted_bots` as `h` and `bots` as `b`:
 * a chat of such a bot may start. The one place it is written out for a query. (Its vault is
 * set with its agent, and asked for too, since a chat needs it.)
 */
export const LIVE = `h.failure IS NULL AND h.agent IS NOT NULL AND h.vault IS NOT NULL AND h.behind = 0 AND ${MAY_ACT_NOW("b")}`

/** A bot's life from the day it is made: on the host while it is live, then retired, then gone. */
export type BotLife = HostedLife | { readonly _tag: "Retired" } | { readonly _tag: "Gone" }

export const lifeOfRow = (row: typeof BotRow.Type): HostedLife =>
	hostedLifeOf({
		agent: row.agent,
		failure: row.failure,
		behind: row.behind === 1,
		paused: row.paused === 1,
		remadeAt: row.remadeAt,
	})

/** A life as the answer's one word for it. */
const STATE_OF = { Making: "making", Failed: "failed", Ready: "ready" } as const satisfies {
	readonly [Tag in HostedLife["_tag"]]: HostedState
}

/** A shared draft stays on the row while the bot is private, until its person shares it again. */
export const draftOfRow = (row: typeof BotRow.Type): string | null =>
	row.shared === 1 ? row.draft : null

export const shownBot = (row: typeof BotRow.Type): HostedBot => ({
	id: row.id,
	name: row.name,
	emoji: row.emoji,
	instructions: row.instructions,
	model: row.model,
	owner: row.owner,
	state: STATE_OF[lifeOfRow(row)._tag],
	failure: row.failure,
	behind: row.behind === 1,
	createdAt: row.createdAt,
	mayWrite: row.mayWrite === 1,
	paused: row.paused === 1,
	offered: row.offered === 1,
	shared: row.shared === 1,
	// whom its person chose is theirs to read: `of` and `edit` say it to them
	people: [],
	purpose: row.purpose,
	draft: draftOfRow(row),
	remadeAt: lifeOfRow(row).again,
	effort: row.effort,
	mode: row.mode,
	toolsOff: toolsOffOf(row.toolsOff),
	sites: sitesOf(row.sites),
	pictures: row.pictures === 1,
	mayManage: row.mayManage === 1,
	backups: backupsOf(row.backups),
	engine: engineOf(row.engine),
	machineFolders: machineFoldersOf(row.machineFolders),
	skills: skillIdsOf(row.skills),
})

export const ChatRow = Schema.Struct({
	...BotChat.fields,
	machine: Schema.NullOr(Schema.String),
	tool: Schema.NullOr(Schema.String),
	over: Schema.Int,
	standing: Schema.NullOr(Schema.String),
	archived: Schema.Int,
	main: Schema.NullOr(Schema.Int),
	madeWith: Schema.NullOr(Schema.String),
	applied: Schema.NullOr(Schema.String),
})

/**
 * Whether an open row of `table` waits in this chat for its person: in the one its bot was at work
 * in, or, with none kept or that one put away, in their conversation with the bot, or else the
 * latest. One chat for each, as its card is one thing to answer.
 */
const waitsHere = (
	table: "secret_asks" | "connection_offers" | "approvals",
	person: string,
	open: string,
) => `EXISTS (SELECT 1 FROM ${table} w WHERE w.bot = code_sessions.bot AND w.${person} = code_sessions.owner AND ${open}
		AND code_sessions.id = (SELECT s.id FROM code_sessions s
			WHERE s.bot = w.bot AND s.owner = w.${person} AND s.checkfu IS NOT NULL AND s.failure IS NULL
			AND s.archived = 0 AND s.aside_of IS NULL
			ORDER BY (s.id IS w.chat) DESC, s.main DESC, s.updated_at DESC, s.id LIMIT 1))`

/** What a chat needs of its person (`ChatNeeds`): of a bot that is live, for one that is gone hears no answer. */
export const NEEDS = `CASE
	WHEN NOT EXISTS (SELECT 1 FROM bots b WHERE b.id = code_sessions.bot AND b.connected = 1) THEN NULL
	WHEN standing = 'waiting' OR ${waitsHere("secret_asks", "person", "w.ended_at IS NULL")}
		OR ${waitsHere("connection_offers", "person", "w.ended IS NULL")} THEN 'answer'
	WHEN ${waitsHere("approvals", '"for"', `w.state = 'asked' AND w.command <> '${STEP_HELD}'`)} THEN 'yes'
	END`

// a chat is a session with a bot: its person is the session's owner, its run the host's
export const CHAT_SELECT = `SELECT id, bot, owner AS person, title, checkfu AS run, failure, standing, ${NEEDS} AS needs, tokens, archived, main,
	aside_of AS asideOf, (SELECT b.client FROM bot_asks a JOIN bots b ON b.id = a.app WHERE a.id = code_sessions.id) AS askedBy,
	-- the app that started it reads its answers: it is unread only once its person has opened it
	CASE WHEN answered_at > COALESCE(read_at, 0)
		AND (read_at IS NOT NULL OR NOT EXISTS (SELECT 1 FROM bot_asks a WHERE a.id = code_sessions.id))
		THEN answered_at END AS unreadAt,
	CASE WHEN machine IS NOT NULL THEN COALESCE((SELECT m.name FROM machines m WHERE m.id = code_sessions.machine), 'your machine') END AS machine,
	agent_name AS tool, (state IS 'ended' AND checkfu IS NOT NULL) AS over, made_with AS madeWith, (SELECT applied FROM hosted_bots WHERE bot = code_sessions.bot) AS applied,
	CASE WHEN checkfu IS NULL AND json_extract(sent_with, '$.kira') IS NULL THEN prompt END AS first,
	created_at AS createdAt, updated_at AS updatedAt FROM code_sessions`

export const shownChat = ({
	madeWith,
	applied,
	machine,
	tool,
	over,
	...row
}: typeof ChatRow.Type): BotChat => ({
	...row,
	place: machine === null ? null : { machine, tool: tool ?? "a coding tool", over: over === 1 },
	standing: Schema.is(ChatStanding)(row.standing) ? row.standing : null,
	archived: row.archived === 1,
	main: row.main === 1,
	changed: changedSince(madeWith, applied),
})

/** How long after a bot is made again that its host forgetting it again is a failure, not a host replaced. */
export const REMADE_AGAIN_AFTER = 60 * 60 * 1000

/** What a bot says when its host forgot it again, soon after it was made there again. */
export const HOST_FORGOT_AGAIN =
	"The agent service doesn't know it, though kira made it there again within the hour. Try again, or ask whoever runs this workspace whether the agent service is changing."

/** Said of a change to a bot its person retired. */
export const RETIRED_FIRST = "It is retired: restore it first."

/** Whether a person who is a member acts on a bot they may use. */
const memberReaches = (sql: Sql, bot: string, actor: Actor): boolean =>
	actor.kind === "person" &&
	any(
		sql,
		`SELECT 1 FROM hosted_bots h JOIN bots b ON b.id = h.bot JOIN people p ON p.email = ?2
		WHERE h.bot = ?1 AND ${reachedBy("p.email")} AND p.state = 'active'`,
		bot,
		emailOf(actor.by),
	)

/** Whether a bot acts for its person on another of theirs, and they let it set those up. */
const setsUp = (sql: Sql, bot: string, actor: Actor): boolean =>
	actor.kind === "agent" &&
	actor.for !== null &&
	actor.by !== bot &&
	any(
		sql,
		`SELECT 1 FROM hosted_bots h JOIN bots b ON b.id = h.bot
		WHERE h.bot = ? AND h.may_manage = 1 AND b.connected = 1 AND b.owner = ?`,
		actor.by,
		emailOf(actor.for),
	)

/** What any member may change of a bot that is shared. */
const MEMBERS_FIELDS: ReadonlySet<string> = new Set(["name", "emoji", "model", "instructions"])

/**
 * What a bot is and is told, as a record with history: every change of it (its person's on its page, its
 * own at the door) is a line, and can be put back. Its person, or the bot acting for them, may change
 * or put it back, and any member may change the instructions of a bot that is shared; the host hears of the change before the bot's next chat (`behind`).
 */
export const hostedBotType = (
	sql: Sql,
	/** What ending a bot's access does, and giving it back: the board's, as it reaches other records. */
	access: {
		readonly end: (bot: string, actor: Actor) => void
		readonly giveBack: (bot: string, actor: Actor) => void
		/** It was moved to a machine of its person's, or off one: refused where it may not run. */
		readonly moved: (bot: string, to: string | null) => void
	},
): RecordType => ({
	name: "hosted_bot",
	table: "hosted_bots",
	key: "bot",
	fields: {
		name: ClientName,
		emoji: Mark,
		model: Schema.NullOr(Model),
		instructions: Instructions,
		skills: SkillIdsText,
		// when its person retired it: setting it retires the bot, clearing it brings the bot back
		retired_at: Schema.NullOr(Schema.Int),
		spend_limit: Schema.NullOr(SpendLimit),
		effort: Schema.NullOr(CodeEffort),
		mode: BotMode,
		tools_off: ToolsOffText,
		sites: SitesText,
		pictures: Flag,
		may_manage: Flag,
		backups: BackupsText,
		engine: Schema.NullOr(EngineText),
		machine_folders: MachineFoldersText,
	},
	notes: ["deleted"],
	// it is retired, a field of its own that clears again
	neverPutAway: true,
	mayChange: (record, actor, field, undoing) => {
		const [owned] = rows(
			sql,
			Schema.Struct({ owner: Email, stay: BotStay }),
			`SELECT b.owner, ${STAY} AS stay FROM hosted_bots h JOIN bots b ON b.id = h.bot WHERE h.bot = ?`,
			String(record["bot"]),
		)
		const owner = owned?.owner
		const own =
			owner !== undefined &&
			(actor.kind === "person" ? emailOf(actor.by) === owner : actor.for === owner)
		// what a shared bot is and is told is any member's to change, as everything in kira is
		if (!own && !(MEMBERS_FIELDS.has(field) && memberReaches(sql, String(record["bot"]), actor))) {
			throw refusal("NotYours")
		}
		if (owned?.stay === "gone") {
			throw refusal("NotFound", "The bot was deleted for good")
		}
		// an undo asks nobody, and what is asked of its person before a bot changes another is not undone
		// or done again without them
		if (undoing === true && actor.by !== String(record["bot"])) {
			personOnly("ChangeBot", actor)
		}
		// what it may spend, what it asks before, what it goes without, what it may read, whether it sets up
		// others and where on their machines it may work are not for the bot itself to change
		if (
			field === "spend_limit" ||
			field === "mode" ||
			field === "tools_off" ||
			field === "sites" ||
			field === "pictures" ||
			field === "may_manage" ||
			field === "engine" ||
			field === "machine_folders"
		) {
			personOnly("ChangeBot", actor)
		}
		if (field === "retired_at") {
			// one its person lets set up their others retires one, on their yes; only they bring it back
			if (record["retired_at"] !== null || !setsUp(sql, String(record["bot"]), actor)) {
				personOnly("DisconnectBot", actor)
			}
		} else if (owned?.stay === "retired") {
			throw refusal("NotFound", RETIRED_FIRST)
		}
	},
	notByUndo: (field, from, to) => {
		// it is put on a machine only where its person reads what it is told first: an undo shows none of it
		if (field === "engine" && from === null) {
			return "Pick the machine under Runs on, on its page: it shows what the bot is told before it goes there."
		}
		// others may have changed what it is told since that line: writing unasked is given on its page alone
		return field === "machine_folders" &&
			letsMore(machineFoldersOf(String(from)), machineFoldersOf(String(to)))
			? "An undo can't let it change files without asking. Set that on its page, under Folders on your computer."
			: undefined
	},
	follow: (record, field, to, actor) => {
		const bot = String(record["bot"])
		if (field === "retired_at") {
			if (to === null) {
				access.giveBack(bot, actor)
			} else {
				// its access is its person's to end: a bot that retires it does so on their yes
				access.end(
					bot,
					actor.kind === "agent" && actor.for !== null ? person(actor.for, actor.at) : actor,
				)
			}
			return
		}
		if (field === "engine") {
			access.moved(bot, to === null ? null : String(to))
			return
		}
		if (field === "name") {
			sql.run("UPDATE bots SET client = ? WHERE id = ?", String(to), bot)
		}
		if (field === "mode") {
			sql.run("UPDATE bots SET trusted = ? WHERE id = ?", trustOf(to === "free"), bot)
		}
		// the agent itself is told all it is and does but its look; its limit is its budget's to hold
		// (BotBudgets.ts), and its backup models are kira's to go over to (BotBackups.ts)
		if (field !== "emoji" && field !== "spend_limit" && field !== "backups") {
			// with its time, so a telling that began before this change is not taken for one that held it
			sql.run(
				"UPDATE hosted_bots SET behind = 1, updated_at = MAX(updated_at, ?) WHERE bot = ?",
				actor.at,
				bot,
			)
		}
	},
})

/** Writes one change of what a bot is told, or may spend, as a line of history, which changes it. */
export type HostedBotChanged = (
	id: string,
	field:
		| "name"
		| "emoji"
		| "model"
		| "instructions"
		| "spend_limit"
		| "effort"
		| "mode"
		| "tools_off"
		| "sites"
		| "pictures"
		| "may_manage"
		| "backups"
		| "engine"
		| "machine_folders",
	was: string | number | null,
	to: string | number | null,
	actor: Actor,
	key: string,
) => void

/** The bot, if its person is who acts: anyone else's is refused. */
export const ownedBy = <A extends { readonly owner: string }>(found: A, actor: Actor): A => {
	if (found.owner !== emailOf(actor.by)) {
		throw refusal("NotYours")
	}
	return found
}
