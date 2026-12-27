import type { Opened } from "./Opened.ts"
import { Option, Schema } from "effect"
import { backupsText } from "./BotBackups.ts"
import { engineOf, engineText } from "./BotEngine.ts"
import type { Backups } from "./BotBackups.ts"
import { confirmAgain, hasUnconfirmed } from "./BotPrograms.ts"
import { isHalted, isOver, isPutAway, reachedBy, readBy } from "./BotReach.ts"
import { BotId, trustOf } from "./Bots.ts"
import { isZone } from "./Cron.ts"
import { HOST_AWAY_MOST, NEVER_BEGAN, WAITS_ON_HOST, WORDS_WAIT_MOST } from "./HostAway.ts"
import type { TaskHappened } from "./BotTasks.ts"
import type { Bot } from "./Bots.ts"
import { Sites, SITES_MOST, sitesAfter, sitesOf, sitesText } from "./BotSites.ts"
import { switched, toolsOffOf, toolsOffText } from "./BotTools.ts"
import { BotMode } from "./Outward.ts"
import {
	MACHINE_FOLDERS_MOST,
	askingEach,
	isFolder,
	machineFoldersOf,
	machineFoldersText,
} from "./MachineFolders.ts"
import type { MachineFolderChange, MachineFolders } from "./MachineFolders.ts"
import { emailOf, LEFT_RESTS, personOnly } from "./People.ts"
import type { People } from "./People.ts"
import { refusal } from "./Refused.ts"
import { keepWith, KeptWithColumn } from "./SentWith.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Bind, Sql } from "./Sql.ts"
import { Email, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"
import {
	ASIDE_KEPT_MS,
	BOT_INSTRUCTIONS_MOST,
	BotVoice,
	CHATS_LISTED,
	CHATS_OF_BOT_LISTED,
	HELD_FILES_MOST,
	HeldFileInput,
	HostedBotChanges,
	Instructions,
	KeptOnHost,
	KeyWanted,
	NewBotChat,
	NewHostedBot,
	RetiredBot,
	appliedOf,
	readApplied,
	startIn,
	startText,
	titleOf,
} from "./HostedBotTypes.ts"
import type {
	BotSelf,
	BotSiblingChange,
	ChatAtWork,
	ChatKey,
	ChatStart,
	HostedBotWork,
	UnstartedChat,
	BotChat,
	BotStay,
	BotTemplate,
	ChatStanding,
	HostedBot,
	Sharing,
} from "./HostedBotTypes.ts"
import {
	BOT_SELECT,
	BotRow,
	CHAT_SELECT,
	ChatRow,
	HOST_FORGOT_AGAIN,
	LIVE,
	NEEDS,
	REMADE_AGAIN_AFTER,
	RETIRED_FIRST,
	STAY,
	lifeOfRow,
	ownedBy,
	shownBot,
	shownChat,
} from "./HostedBotRows.ts"
import type { BotLife, HostedBotChanged } from "./HostedBotRows.ts"

export * from "./HostedBotTypes.ts"
export * from "./HostedBotRows.ts"

/**
 * That a chat is no lane of a live group: a group's own lanes are read in the group, and each is
 * one only while its group is live. A group put away gives its conversations back to the list.
 * The one place that says it is the member row's `chat` (BotGroups.ts).
 */
const notALane = (chat: string) =>
	`${chat} NOT IN (SELECT m.chat FROM bot_group_members m JOIN bot_groups g ON g.id = m.grp WHERE m.chat IS NOT NULL AND g.archived = 0)`

/** Whether the person of a row of what bots keep, or the bot's own, was removed by ?1. */
const leftBy = (table: "bot_folders" | "bot_kept_files") =>
	`EXISTS (SELECT 1 FROM people AS p WHERE p.state = 'removed' AND p.removed_at <= ?1
		AND p.email IN (${table}.person, (SELECT owner FROM bots WHERE id = ${table}.bot)))`

/** Whether the bot of a row of this table is still its person's here: what is retired waits for nothing. */
const HERE = (table: string) =>
	`EXISTS (SELECT 1 FROM bots AS b WHERE b.id = ${table}.bot AND b.connected = 1)`
/** A conversation that could not begin for the agent service's being away. */
const CHAT_WAITS_ON_HOST = `bot IS NOT NULL AND checkfu IS NULL AND machine IS NULL AND archived = 0
	AND ${WAITS_ON_HOST} AND ${HERE("code_sessions")}`

/** Backup models as the record holds them. */
const backupsKept = (backups: Backups | undefined) =>
	backups === undefined ? undefined : backupsText(backups)

/**
 * A bot as anyone else reads it. Why the host failed it is about its person's setup, theirs to read:
 * a teammate hears it failed. Which folders of its person's it works in is theirs alone.
 */
const toTeammate = (bot: HostedBot): HostedBot => ({ ...bot, failure: null, machineFolders: [] })

/**
 * Bots that live in kira. A member makes one with a name and instructions; its brain runs on the
 * agents' host, and it reaches the board through the door like any connected bot: as itself,
 * acting for the member who made it, with that member's choices about what it may do. Its row in
 * `bots` is its identity. Its row here is what it is, and what the host made for it.
 *
 * A chat is one conversation between the member and their bot: one session on the host.
 */
export const makeHostedBots = (
	sql: Sql,
	people: People,
	bots: { readonly get: (id: string) => Bot | undefined },
	/** Moves the pulse, so open pages read again what the host answered: no change of a person's. */
	beat: () => void = () => undefined,
	/** Tells automations that a time a task ran couldn't start. */
	happened: TaskHappened = () => undefined,
	/** Changes a bot's instructions or limit with a line of history; the board gives it the records. */
	changed: HostedBotChanged = () => undefined,
	/** Where the person last was: a chat they wrote in marks it (Opened.ts). */
	opened: Pick<Opened, "mark">,
) => {
	const row = (id: string) => rows(sql, BotRow, `${BOT_SELECT} WHERE h.bot = ?`, id)[0]
	const live = (id: string) => {
		const found = row(id)
		return found?.stay === "live" ? found : undefined
	}
	/** Whether a bot is a person's own, or one shared with them: see `reachedBy`. */
	const reaches = (id: string, person: string): boolean =>
		any(
			sql,
			`SELECT 1 FROM hosted_bots h JOIN bots b ON b.id = h.bot WHERE h.bot = ?1 AND ${reachedBy("?2")}`,
			id,
			person,
		)
	/** Whether a person may read their own chats with a bot, whatever became of it: see `readBy`. */
	const reads = (id: string, person: string): boolean =>
		any(
			sql,
			`SELECT 1 FROM hosted_bots h JOIN bots b ON b.id = h.bot WHERE h.bot = ?1 AND ${readBy("?2")}`,
			id,
			person,
		)
	/** Refuses a bot the person cannot reach: it is theirs, or one shared with them. */
	const reached = (id: string, person: string): void => {
		if (live(id) === undefined || !reaches(id, person)) {
			throw refusal("NotFound")
		}
	}
	/** The door address a request through the door last said, from the workspace's settings. */
	const doorSeen = (): string | null =>
		rows(
			sql,
			Schema.Struct({ value: Schema.String }),
			"SELECT value FROM settings WHERE name = 'door_url'",
		)[0]?.value ?? null
	/** What only a bot's person decides: whether it is shared or offered, what it may spend, how hard it thinks, what it asks before, what it goes without, which websites it may read, whether it sets up others, where it runs and which of their own folders it works in. */
	const PERSON_ONLY: ReadonlyArray<keyof HostedBotChanges> = [
		"sharing",
		"shared",
		"offered",
		"limit",
		"effort",
		"backups",
		"mode",
		"tools",
		"sites",
		"pictures",
		"mayManage",
		"engine",
		"machineFolder",
	]
	/** A bot as its own person reads it: with whom they chose to share it with. */
	const toItsPerson = (bot: HostedBot): HostedBot => ({
		...bot,
		people: rows(
			sql,
			Schema.Struct({ person: Email }),
			"SELECT person FROM hosted_bot_people WHERE bot = ? ORDER BY person",
			bot.id,
		).map((each) => each.person),
		...(hasUnconfirmed(sql, bot.id) ? { programsWait: true as const } : {}),
	})
	/**
	 * What a change of a bot's is called in its history, where who asked gave it no name: told apart
	 * from every other by its place there, as the same setting may be saved twice in one moment.
	 */
	const named = (what: string, id: string, actor: Actor): string => {
		const [last] = rows(
			sql,
			Schema.Struct({ seq: Schema.Int }),
			"SELECT COALESCE(MAX(seq), 0) AS seq FROM changes",
		)
		return `${actor.by}:bot-${what}:${actor.at}:${id}:${last?.seq ?? 0}`
	}
	/**
	 * Whoever may use a bot may change what it is told, so what its person let it do unasked on their
	 * own computer is asked again from now on: its folders' files, and the tools of its programs there.
	 * In the write that shares it, and never given back by one that stops (`checkChange`, for undo).
	 */
	const askAgain = (id: string, actor: Actor): void => {
		const was = row(id)?.machineFolders ?? machineFoldersText([])
		const to = machineFoldersText(askingEach(machineFoldersOf(was)))
		if (to !== was) {
			changed(id, "machine_folders", was, to, actor, named("asks", id, actor))
		}
		confirmAgain(sql, id)
	}
	/**
	 * Sets who may use a bot. Whoever may not any more loses their key in the same write (triggers),
	 * and their chats rest. The vault it was in stays: put back, they get a new key in it, and the
	 * chats that began with it go on. The writes are in the order that spares the keys of who may
	 * still: the list is written before `shared` is cleared, and cleared after `shared` is set.
	 */
	const share = (bot: { readonly id: string; readonly owner: string }, to: Sharing, at: number) => {
		const everyone = (shared: boolean) =>
			sql.run("UPDATE hosted_bots SET shared = ? WHERE bot = ?", shared ? 1 : 0, bot.id)
		const onlyThese = (chosen: ReadonlyArray<string>) =>
			sql.run(
				"DELETE FROM hosted_bot_people WHERE bot = ? AND person NOT IN (SELECT value FROM json_each(?))",
				bot.id,
				JSON.stringify(chosen),
			)
		switch (to._tag) {
			case "Everyone":
				everyone(true)
				onlyThese([])
				return
			case "Mine":
				onlyThese([])
				everyone(false)
				return
			case "People": {
				const chosen = to.people.map(emailOf)
				for (const person of chosen) {
					if (person === bot.owner) {
						throw refusal("BadInput", "It is yours already: choose other people.")
					}
					if (!people.has(person)) {
						throw refusal("BadInput", `${person} isn't a member of this workspace.`)
					}
				}
				onlyThese(chosen)
				for (const person of chosen) {
					sql.run(
						"INSERT OR IGNORE INTO hosted_bot_people (bot, person, added_at) VALUES (?, ?, ?)",
						bot.id,
						person,
						at,
					)
				}
				everyone(false)
			}
		}
	}
	const spoke = (chat: string, at: number): void => {
		sql.run(
			"UPDATE code_sessions SET person_spoke_at = ? WHERE id = ? AND bot IS NOT NULL",
			at,
			chat,
		)
	}
	/** A bot's folders with one given, changed or taken away: only on a machine its person has linked. */
	const withFolder = (
		folders: MachineFolders,
		{ machine, project, writes }: typeof MachineFolderChange.Type,
		owner: string,
	): MachineFolders => {
		const others = folders.filter((each) => !isFolder({ machine, project })(each))
		if (writes === null) {
			return others
		}
		if (
			!any(
				sql,
				"SELECT 1 FROM machines WHERE id = ? AND owner = ? AND revoked_at IS NULL",
				machine,
				owner,
			)
		) {
			throw refusal("NotFound", "That computer isn't linked to you any more.")
		}
		const kept = folders.find(isFolder({ machine, project }))
		if (kept !== undefined) {
			return folders.map((each) => (each === kept ? { ...each, writes } : each))
		}
		if (folders.length >= MACHINE_FOLDERS_MOST) {
			throw refusal(
				"TooMany",
				`A bot works in ${MACHINE_FOLDERS_MOST} folders at most. Take one away first.`,
			)
		}
		const [found] = rows(
			sql,
			Schema.Struct({ title: Schema.String }),
			"SELECT title FROM projects WHERE id = ?",
			project,
		)
		if (found === undefined) {
			throw refusal("NotFound", "There is no such project any more.")
		}
		return [...others, { machine, project, name: found.title, writes }]
	}
	/** The bot to change: its person's, or a shared one any member changes but for what is its person's. */
	const mayEdit = (id: string, actor: Actor, edit: HostedBotChanges) => {
		const found = row(id)
		if (
			found !== undefined &&
			found.stay === "live" &&
			found.owner !== emailOf(actor.by) &&
			reaches(id, emailOf(actor.by)) &&
			people.has(actor.by) &&
			PERSON_ONLY.every((field) => edit[field] === undefined)
		) {
			return found
		}
		return own(id, actor)
	}
	const get = (id: string): HostedBot | undefined => {
		const found = live(id)
		return found === undefined ? undefined : shownBot(found)
	}
	/** A bot only its person may change or talk to. */
	const own = (id: string, actor: Actor, stay: BotStay = "live") => {
		const found = row(id)
		if (found === undefined || found.stay === "gone") {
			throw refusal("NotFound")
		}
		ownedBy(found, actor)
		if (found.stay !== stay) {
			throw refusal(
				"NotFound",
				stay === "live" ? RETIRED_FIRST : "It isn't retired: retire it first.",
			)
		}
		return found
	}
	/**
	 * A bot a member may chat with: their own, or one its person shares, whose every teammate
	 * chats with it in chats of their own. Changing it stays its person's (`own`).
	 */
	const mayChat = (id: string, actor: Actor) => {
		const found = live(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		const person = emailOf(actor.by)
		if (found.owner !== person && !(people.has(actor.by) && reaches(id, person))) {
			throw refusal("NotYours")
		}
		return found
	}
	const chat = (id: string): BotChat | undefined => {
		const [found] = rows(sql, ChatRow, `${CHAT_SELECT} WHERE id = ? AND bot IS NOT NULL`, id)
		return found === undefined ? undefined : shownChat(found)
	}
	/** Chats, newest first: the newest `most`, and any older one that waits for its person. */
	const chatsListed = (
		where: string,
		most: number,
		...binds: ReadonlyArray<Bind>
	): ReadonlyArray<BotChat> => {
		const read = (narrowed: string) =>
			rows(
				sql,
				ChatRow,
				`${CHAT_SELECT} WHERE ${narrowed} ORDER BY updated_at DESC, id LIMIT ${most}`,
				...binds,
			)
		const newest = read(where)
		if (newest.length < most) {
			return newest.map(shownChat)
		}
		const listed = new Set(newest.map((each) => each.id))
		const waiting = read(`${where} AND ${NEEDS} IS NOT NULL`)
		return [...newest, ...waiting.filter((each) => !listed.has(each.id))].map(shownChat)
	}
	/**
	 * A chat's row, once whoever asks for it may have it. A teammate's waits for a door key of their
	 * own: asked for here, made by the server.
	 */
	const openChat = (made: {
		readonly id: string
		readonly bot: Pick<HostedBot, "id" | "owner">
		readonly person: string
		readonly title: string
		readonly prompt: string
		readonly at: number
		readonly main?: boolean | undefined
		readonly asideOf?: string | undefined
	}): void => {
		if (made.bot.owner !== made.person) {
			sql.run(
				"INSERT OR IGNORE INTO hosted_bot_keys (bot, person, created_at) VALUES (?, ?, ?)",
				made.bot.id,
				made.person,
				made.at,
			)
		}
		sql.run(
			// a side question has what the conversation it is asked beside has
			`INSERT INTO code_sessions (id, bot, owner, title, prompt, harness, created_at, updated_at, main, aside_of, personal)
			VALUES (?1, ?2, ?3, ?4, ?5, 'pi', ?6, ?6, ?7, ?8,
				COALESCE((SELECT p.personal FROM code_sessions p WHERE p.id = ?8), ?9))`,
			made.id,
			made.bot.id,
			made.person,
			made.title,
			made.prompt,
			made.at,
			made.main === true ? 1 : null,
			made.asideOf ?? null,
			made.bot.owner === made.person ? 1 : 0,
		)
	}
	/** What the host holds for a bot that is gone, queued for the server to clear there. */
	const goneOnHost = (held: { readonly agent: string | null; readonly vault: string | null }) => {
		if (held.agent !== null) {
			sql.run("INSERT OR IGNORE INTO hosted_agents_gone (agent) VALUES (?)", held.agent)
		}
		if (held.vault !== null) {
			sql.run("INSERT OR IGNORE INTO hosted_vaults_gone (vault) VALUES (?)", held.vault)
		}
	}
	const folderOf = (bot: string, person: string): string | null =>
		rows(
			sql,
			Schema.Struct({ store: Schema.String }),
			"SELECT store FROM bot_folders WHERE bot = ? AND person = ?",
			bot,
			emailOf(person),
		)[0]?.store ?? null
	/** A person's own chat, and the bot it is with, whatever became of the bot. */
	const readableChat = (id: string, actor: Actor) => {
		const found = chat(id)
		const bot = found === undefined ? undefined : row(found.bot)
		if (
			found === undefined ||
			bot === undefined ||
			found.person !== emailOf(actor.by) ||
			!reads(bot.id, found.person)
		) {
			return undefined
		}
		return { chat: found, bot }
	}
	const chatWith = (id: string, actor: Actor) => {
		const found = readableChat(id, actor)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		return found
	}

	/** What a conversation was made with or last told of its bot, beside the bot as it is; none where that is not known. */
	const toldOf = (chat: string) =>
		rows(
			sql,
			Schema.Struct({
				madeWith: Schema.NullOr(Schema.String),
				instructions: Schema.String,
				name: Schema.String,
			}),
			`SELECT c.made_with AS madeWith, h.instructions, h.name FROM code_sessions c
			JOIN hosted_bots h ON h.bot = c.bot WHERE c.id = ?`,
			chat,
		).flatMap(({ madeWith, ...now }) => {
			const made = madeWith === null ? undefined : readApplied(madeWith)
			return made?._tag === "Some" ? [{ ...now, made: made.value }] : []
		})
	/** A live bot, if it is the bot itself that acts, for its person. */
	const itself = (id: string, actor: Actor) => {
		const found = live(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		if (actor.kind !== "agent" || actor.by !== id || actor.for !== found.owner) {
			throw refusal(actor.kind === "agent" ? "NotYours" : "PeopleOnly")
		}
		return found
	}

	/**
	 * Makes a bot for a person. One another of their bots asked for (`by`) starts with the least: it
	 * changes nothing in kira, asks before each step, and its person doesn't trust it yet. What its
	 * person turned off for the one that asked, the websites they hold it to, and the most it may
	 * spend, hold for the new one too.
	 */
	const insertBot = (
		input: NewHostedBot,
		made: {
			readonly owner: string
			readonly by: string | null
			readonly door: string | null
			readonly at: number
		},
	): HostedBot =>
		sql.atomically(() => {
			if (!Schema.is(NewHostedBot)(input)) {
				throw refusal("BadInput")
			}
			const before = row(input.id)
			if (before !== undefined) {
				if (before.owner !== emailOf(made.owner)) {
					throw refusal("NotYours")
				}
				return shownBot(before)
			}
			if (bots.get(input.id) !== undefined) {
				throw refusal("IdTaken")
			}
			if (!people.has(made.owner)) {
				throw refusal("NotAMember")
			}
			const least = made.by !== null
			const by = made.by === null ? undefined : row(made.by)
			sql.run(
				"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES (?, ?, ?, 1, ?, ?, ?)",
				input.id,
				input.name,
				emailOf(made.owner),
				made.at,
				least || input.mayWrite === false ? 0 : 1,
				trustOf(!least),
			)
			sql.run(
				`INSERT INTO hosted_bots (bot, name, emoji, instructions, model, effort, door, mode, tools_off, sites, spend_limit, made_by, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				input.id,
				input.name,
				input.emoji,
				input.instructions,
				input.model ?? null,
				input.effort ?? null,
				made.door,
				least ? "careful" : "free",
				toolsOffText(by === undefined ? [] : toolsOffOf(by.toolsOff)),
				by?.sites ?? sitesText([]),
				by?.limit ?? null,
				made.by,
				made.at,
				made.at,
			)
			const bot = get(input.id)
			if (bot === undefined) {
				throw refusal("NotFound")
			}
			return bot
		})

	/** What a bot should do from now on. One that is shared takes it as a draft, which waits for Publish, so teammates never get half of one. */
	const tell = (before: typeof BotRow.Type, words: string, actor: Actor, key: string): void => {
		if (before.shared === 1) {
			sql.run(
				"UPDATE hosted_bots SET draft = ? WHERE bot = ?",
				words === before.instructions ? null : words,
				before.id,
			)
		} else if (words !== before.instructions) {
			changed(before.id, "instructions", before.instructions, words, actor, key)
		}
	}

	/**
	 * `away`: the agent service was not there to begin it, which is all that is wrong: it is tried
	 * again by itself (`tryWaiting`). Not an automation's, whose step has failed by then.
	 */
	const failChat = (id: string, why: string, at: number, away = false) => {
		const waits =
			away &&
			!any(sql, "SELECT 1 FROM bot_conversation_runs WHERE chat = ? AND source = 'automation'", id)
		// a task's that had not failed before: the host may refuse the same one again
		const [task] = rows(
			sql,
			Schema.Struct({ bot: Schema.String, person: Schema.String, task: Schema.String }),
			`SELECT bot, owner AS person, task FROM code_sessions
			WHERE id = ? AND bot IS NOT NULL AND checkfu IS NULL AND task IS NOT NULL AND (failure IS NULL OR away_at IS NOT NULL)`,
			id,
		)
		sql.run(
			// tried again by itself, it keeps its place in the list
			`UPDATE code_sessions SET failure = ?1, updated_at = CASE WHEN away_at IS NULL THEN ?2 ELSE updated_at END,
				away_at = ?3
			WHERE id = ?4 AND bot IS NOT NULL AND checkfu IS NULL`,
			(away && !waits ? NEVER_BEGAN : why).slice(0, 500),
			at,
			waits ? at : null,
			id,
		)
		if (task !== undefined && !waits) {
			happened({ ...task, chat: id }, "task_failed", at)
		}
		beat()
	}
	/** When what waits for the agent service to be back was last tried, the longest ago; null when nothing waits. */
	const waitsOnHost = (): number | null =>
		rows(
			sql,
			Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
			`SELECT MIN(at) AS at FROM (
				SELECT MIN(away_at) AS at FROM hosted_bots WHERE ${WAITS_ON_HOST} AND ${HERE("hosted_bots")}
				UNION ALL SELECT MIN(away_at) FROM hosted_bot_keys WHERE key_digest IS NULL AND ${WAITS_ON_HOST} AND ${HERE("hosted_bot_keys")}
				UNION ALL SELECT MIN(away_at) FROM code_sessions WHERE ${CHAT_WAITS_ON_HOST})`,
		)[0]?.at ?? null
	return {
		get,

		reaches,

		/** A bot's name, whatever became of it: what it did is told under it. */
		nameOf: (id: string): string | undefined => row(id)?.name,

		/**
		 * Makes a bot for the member who asks, on a screen. Made again with the same id it answers
		 * with the bot; someone else's id is refused. It may change things and is trusted, as a bot
		 * its person wrote the instructions for: its person can change either, like any bot's.
		 */
		make: (input: NewHostedBot, actor: Actor, door: string | null): HostedBot => {
			personOnly("MakeBot", actor)
			return insertBot(input, { owner: actor.by, by: null, door, at: actor.at })
		},

		/** Makes a bot another of its person's asked for, once they said yes to it (BotSiblings.ts). */
		makeFor: (input: NewHostedBot, by: Pick<HostedBot, "id" | "owner">, at: number): HostedBot =>
			insertBot(input, { owner: by.owner, by: by.id, door: row(by.id)?.door ?? null, at }),

		/**
		 * Changes a bot as another of its person's asked, once they said yes to it (BotSiblings.ts): each
		 * field a line of history of the bot that asked.
		 */
		editFor: (id: string, to: BotSiblingChange, actor: Actor, key: string): HostedBot =>
			sql.atomically(() => {
				const before = live(id)
				if (before === undefined) {
					throw refusal("NotFound")
				}
				for (const field of ["name", "emoji", "model"] as const) {
					const value = to[field]
					if (value !== undefined && value !== before[field]) {
						changed(id, field, before[field], value, actor, `${key}:${field}`)
					}
				}
				if (to.instructions !== undefined) {
					tell(before, to.instructions, actor, `${key}:instructions`)
				}
				return get(id) ?? shownBot(before)
			}),

		/**
		 * Changes what a bot is: its name, look, instructions or model. Its person, or any member where
		 * it is shared (not its sharing, its limit or its offer as a template). The host
		 * hears of it before the bot's next chat starts; chats already going keep what they had.
		 */
		edit: (id: string, edit: HostedBotChanges, actor: Actor): HostedBot =>
			sql.atomically(() => {
				personOnly("ChangeBot", actor)
				if (!Schema.is(HostedBotChanges)(edit)) {
					throw refusal("BadInput")
				}
				// its person changes all of it; any other member, what a shared bot is and is told
				const before = mayEdit(id, actor, edit)
				const reviewed = edit.publish ?? edit.discard
				if (reviewed !== undefined) {
					if (
						edit.instructions !== undefined ||
						(edit.publish !== undefined && edit.discard !== undefined)
					) {
						throw refusal("BadInput")
					}
					if (reviewed !== before.draft) {
						throw refusal("Changed", "This draft changed. Reload and review it again.")
					}
				}
				const set = (
					field: "name" | "emoji" | "model" | "effort" | "mode" | "backups" | "engine",
					was: string | null,
					to: string | null | undefined,
				) => {
					if (to !== undefined && to !== was) {
						changed(id, field, was, to, actor, named(field, id, actor))
					}
				}
				set("name", before.name, edit.name)
				set("emoji", before.emoji, edit.emoji)
				set("model", before.model, edit.model)
				set("effort", before.effort, edit.effort)
				set("mode", before.mode, edit.mode)
				if (edit.tools !== undefined) {
					const off = toolsOffText(switched(toolsOffOf(before.toolsOff), edit.tools))
					if (off !== before.toolsOff) {
						changed(id, "tools_off", before.toolsOff, off, actor, named("tools", id, actor))
					}
				}
				if (edit.pictures !== undefined && edit.pictures !== (before.pictures === 1)) {
					changed(
						id,
						"pictures",
						before.pictures,
						edit.pictures ? 1 : 0,
						actor,
						named("pictures", id, actor),
					)
				}
				if (edit.sites !== undefined) {
					const sites = sitesAfter(sitesOf(before.sites), edit.sites)
					if (!Schema.is(Sites)(sites)) {
						throw refusal("BadInput", `A bot's list holds ${SITES_MOST} websites at most.`)
					}
					const text = sitesText(sites)
					if (text !== before.sites) {
						changed(id, "sites", before.sites, text, actor, named("sites", id, actor))
					}
				}
				set("backups", before.backups, backupsKept(edit.backups))
				if (
					(edit.sharing === undefined ? edit.shared === true : edit.sharing._tag !== "Mine") &&
					(edit.engine === undefined ? engineOf(before.engine) : edit.engine) !== null
				) {
					throw refusal(
						"BadInput",
						"It runs on your own machine, where no teammate's words go. Run it on the agent service first, then share it.",
					)
				}
				if (edit.engine !== undefined) {
					set("engine", before.engine, edit.engine === null ? null : engineText(edit.engine))
				}
				if (edit.machineFolder !== undefined) {
					if (edit.machineFolder.writes === "always" && before.shared === 1) {
						throw refusal(
							"BadInput",
							"Others can change what it is told while it is shared, so it asks before each change. Stop sharing it first.",
						)
					}
					const to = machineFoldersText(
						withFolder(machineFoldersOf(before.machineFolders), edit.machineFolder, before.owner),
					)
					if (to !== before.machineFolders) {
						changed(
							id,
							"machine_folders",
							before.machineFolders,
							to,
							actor,
							named("folders", id, actor),
						)
					}
				}
				sql.run("UPDATE hosted_bots SET updated_at = ? WHERE bot = ?", actor.at, id)
				// who may use it, what it is for and its offer have no line of history to tell open pages
				beat()
				if (edit.mayManage !== undefined && edit.mayManage !== (before.mayManage === 1)) {
					changed(
						id,
						"may_manage",
						before.mayManage,
						edit.mayManage ? 1 : 0,
						actor,
						named("manages", id, actor),
					)
				}
				if (edit.instructions !== undefined) {
					tell(before, edit.instructions.trim(), actor, named("instructions", id, actor))
				}
				if (edit.publish !== undefined && edit.publish !== before.instructions) {
					changed(
						id,
						"instructions",
						before.instructions,
						edit.publish,
						actor,
						named("publish", id, actor),
					)
				}
				if (reviewed !== undefined) {
					sql.run("UPDATE hosted_bots SET draft = NULL WHERE bot = ?", id)
				}
				if (edit.limit !== undefined && edit.limit !== before.limit) {
					changed(id, "spend_limit", before.limit, edit.limit, actor, named("limit", id, actor))
				}
				if (edit.purpose !== undefined) {
					sql.run("UPDATE hosted_bots SET purpose = ? WHERE bot = ?", edit.purpose.trim(), id)
				}
				if (edit.offered !== undefined) {
					sql.run("UPDATE hosted_bots SET offered = ? WHERE bot = ?", edit.offered ? 1 : 0, id)
				}
				const sharing: Sharing | undefined =
					edit.sharing ??
					(edit.shared === undefined ? undefined : { _tag: edit.shared ? "Everyone" : "Mine" })
				if (sharing !== undefined) {
					share(before, sharing, actor.at)
					if (sharing._tag !== "Mine") {
						askAgain(id, actor)
					}
					// it works in its person's folders only while it is theirs alone: its agent is told again
					if (before.machineFolders !== machineFoldersText([])) {
						sql.run("UPDATE hosted_bots SET behind = 1 WHERE bot = ?", id)
					}
				}
				const now = get(id) ?? shownBot(before)
				return before.owner === emailOf(actor.by) ? toItsPerson(now) : toTeammate(now)
			}),

		/**
		 * A bot writes its own standing instructions, as its person told it to in a chat: only the bot
		 * itself, acting for its person. The host hears of them before its next chat, as when
		 * its person changes them. Answers with the bot as it is.
		 */
		setInstructions: (id: string, text: string, actor: Actor, key: string): HostedBot =>
			sql.atomically(() => {
				const found = itself(id, actor)
				const { length } = text
				if (!Schema.is(Instructions)(text)) {
					throw refusal(
						"BadInput",
						`Instructions are at most ${BOT_INSTRUCTIONS_MOST} characters: this has ${length}.`,
					)
				}
				if (text.trim() !== found.instructions) {
					changed(id, "instructions", found.instructions, text.trim(), actor, key)
				}
				return get(id) ?? shownBot(found)
			}),

		/**
		 * A bot changes its own name, look, model, effort or backup models, as its person told it to in a chat: each a
		 * line of history. Only the bot itself, acting for its person. Answers with the bot as it is.
		 */
		setSelf: (id: string, to: BotSelf, actor: Actor, key: string): HostedBot =>
			sql.atomically(() => {
				const found = itself(id, actor)
				for (const field of ["name", "emoji", "model", "effort", "backups"] as const) {
					const value = field === "backups" ? backupsKept(to.backups) : to[field]
					if (value !== undefined && value !== found[field]) {
						changed(id, field, found[field], value, actor, `${key}:${field}`)
					}
				}
				return get(id) ?? shownBot(found)
			}),

		/** The bot, for whoever may change what it is told: its person, or any member once it is shared. */
		mayTell: (id: string, actor: Actor) => mayEdit(id, actor, {}),

		/** Where a bot is: see `BotLife`. Undefined for a bot that does not live in kira. */
		life: (id: string): BotLife | undefined => {
			const found = row(id)
			switch (found?.stay) {
				case undefined:
					return undefined
				case "live":
					return lifeOfRow(found)
				case "retired":
					return { _tag: "Retired" }
				case "gone":
					return { _tag: "Gone" }
			}
		},

		/**
		 * The bots that are retired or gone whose conversations a person can still read, and those of
		 * their own they can bring back: the last to go first.
		 */
		retired: (person: string): ReadonlyArray<RetiredBot> =>
			rows(
				sql,
				RetiredBot,
				`SELECT h.bot AS id, h.name, h.emoji, b.owner, ${STAY} AS stay, b.disconnected_at AS endedAt,
					(SELECT COUNT(*) FROM code_sessions c
						WHERE c.bot = h.bot AND c.owner = ?1 AND c.archived = 0 AND ${notALane("c.id")}) AS chats
				FROM hosted_bots h JOIN bots b ON b.id = h.bot
				WHERE b.connected = 0 AND ((b.owner = ?1 AND h.retired_at IS NOT NULL)
					OR EXISTS (SELECT 1 FROM code_sessions c
						WHERE c.bot = h.bot AND c.owner = ?1 AND c.archived = 0 AND ${notALane("c.id")}) AND ${readBy("?1")})
				ORDER BY b.disconnected_at DESC, h.bot LIMIT 200`,
				emailOf(person),
			),

		/** Whether a conversation is on its person's machine, and not on the agent service. */
		onMachine: (id: string): boolean =>
			any(
				sql,
				"SELECT 1 FROM code_sessions WHERE id = ? AND bot IS NOT NULL AND machine IS NOT NULL",
				id,
			),

		/** The runs of a bot at work now, whoever's chat each is in: what retiring it stops. */
		atWorkNow: (id: string): ReadonlyArray<{ readonly chat: string; readonly run: string }> =>
			rows(
				sql,
				Schema.Struct({ chat: Schema.String, run: Schema.String }),
				`SELECT id AS chat, checkfu AS run FROM code_sessions
				WHERE bot = ? AND checkfu IS NOT NULL AND standing IN ('working', 'waiting') ORDER BY id`,
				id,
			),

		/**
		 * Deletes a retired bot for good: the host is to archive its agent and drop its vault, and
		 * kira forgets both. Its row stays, as its name is on what it did, and so do the chats. A bot
		 * let go before bots could be retired reads as gone and still holds its agent and vault: it is
		 * deleted the same way, and what it held is queued for the host then.
		 */
		letGo: (id: string, actor: Actor): void => {
			personOnly("DisconnectBot", actor)
			const before = row(id)
			const found =
				before?.stay === "gone" && (before.agent !== null || before.vault !== null)
					? ownedBy(before, actor)
					: own(id, actor, "retired")
			goneOnHost(found)
			sql.run(
				"INSERT OR IGNORE INTO host_folders_gone (store) SELECT store FROM bot_folders WHERE bot = ?",
				id,
			)
			sql.run("DELETE FROM bot_folders WHERE bot = ?", id)
			sql.run("DELETE FROM bot_kept_files WHERE bot = ?", id)
			sql.run("DELETE FROM hosted_bot_people WHERE bot = ?", id)
			sql.run(
				`UPDATE hosted_bots SET retired_at = NULL, agent = NULL, vault = NULL, key_digest = NULL, applied = NULL,
					failure = NULL, behind = 0, shared = 0, offered = 0, secrets = 0, updated_at = ? WHERE bot = ?`,
				actor.at,
				id,
			)
		},

		/**
		 * Lets go of what the host made for every bot of a person who left: the vaults hold all their
		 * bots could sign in to, so they go whole, and an agent is no use without its own. One of them
		 * retired, and brought back by a person who came back, is made again.
		 */
		signInsGone: (owner: string, at: number): void => {
			for (const held of rows(
				sql,
				Schema.Struct({ agent: Schema.NullOr(Schema.String), vault: Schema.NullOr(Schema.String) }),
				"SELECT agent, vault FROM hosted_bots WHERE vault IS NOT NULL AND bot IN (SELECT id FROM bots WHERE owner = ?)",
				emailOf(owner),
			)) {
				goneOnHost(held)
			}
			sql.run(
				`UPDATE hosted_bots SET agent = NULL, vault = NULL, key_digest = NULL, applied = NULL,
					behind = 0, secrets = 0, updated_at = ?
				WHERE vault IS NOT NULL AND bot IN (SELECT id FROM bots WHERE owner = ?)`,
				at,
				emailOf(owner),
			)
			beat()
		},

		/** Agents of bots deleted for good, for the server to archive on the host; `agentArchived` when done. */
		agentsGone: (take: number): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ agent: Schema.String }),
				"SELECT agent FROM hosted_agents_gone ORDER BY agent LIMIT ?",
				take,
			).map((each) => each.agent),

		agentArchived: (agent: string) => {
			sql.run("DELETE FROM hosted_agents_gone WHERE agent = ?", agent)
		},

		/** Refuses unless the bot is here and the caller's own: asked before it is removed. */
		own: (id: string, actor: Actor, stay: BotStay = "live"): void => {
			own(id, actor, stay)
		},

		/** When its person retired it, as its record holds it; null while it is not retired. */
		retiredAt: (id: string): number | null =>
			rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				"SELECT retired_at AS at FROM hosted_bots WHERE bot = ?",
				id,
			)[0]?.at ?? null,

		/** A person's own bots, newest first. */
		of: (person: string): ReadonlyArray<HostedBot> =>
			rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE b.owner = ? AND b.connected = 1 ORDER BY h.created_at DESC, h.bot`,
				emailOf(person),
			).map((each) => toItsPerson(shownBot(each))),

		/** The bots teammates share, to anyone but their own person: newest first. */
		sharedWith: (person: string): ReadonlyArray<HostedBot> =>
			rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE b.owner <> ?1 AND ${reachedBy("?1")} AND b.connected = 1 ORDER BY h.created_at DESC, h.bot`,
				emailOf(person),
			)
				.map(shownBot)
				.map(toTeammate),

		/**
		 * The bot of a person who ever had one: the newest that is still theirs. One who retired every
		 * bot they had is refused, so a first is never made for them again.
		 */
		firstOf: (person: string): HostedBot | undefined => {
			if (
				!any(
					sql,
					"SELECT 1 FROM hosted_bots AS h JOIN bots AS b ON b.id = h.bot WHERE b.owner = ?",
					emailOf(person),
				)
			) {
				return undefined
			}
			const [newest] = rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE b.owner = ? AND b.connected = 1 ORDER BY h.created_at DESC, h.bot LIMIT 1`,
				emailOf(person),
			).map(shownBot)
			if (newest === undefined) {
				throw refusal("NotFound", "You have retired your bots: make one when you want one again.")
			}
			return newest
		},

		/** The bots teammates offer as templates, to anyone but their own person: newest first. */
		templates: (person: string): ReadonlyArray<BotTemplate> =>
			rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE h.offered = 1 AND b.owner <> ? AND b.connected = 1 ORDER BY h.created_at DESC, h.bot`,
				emailOf(person),
			).map((row) => ({
				id: row.id,
				name: row.name,
				emoji: row.emoji,
				instructions: row.instructions,
				model: row.model,
				by: row.owner,
			})),

		/** Bots the host has yet to make, or to hear about since they changed: the server's work. */
		/**
		 * The bots that live on the host and may act, with where their agents are: what the server
		 * reads to keep an agent's connections as the board has them. Not those still being made, or
		 * failed.
		 */
		onTheHost: (take = 200): ReadonlyArray<HostedBotWork> =>
			rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE b.connected = 1 AND h.failure IS NULL AND h.agent IS NOT NULL AND h.vault IS NOT NULL
				ORDER BY h.created_at, h.bot LIMIT ?`,
				take,
			).map((found) => ({
				bot: shownBot(found),
				door: found.door,
				agent: found.agent,
				vault: found.vault,
				secrets: found.secrets === 1,
				asOf: found.updatedAt,
			})),

		/** Something outside the board moved what an agent should hold (a key set): looked at again. */
		nudge: (id: string, at: number): void => {
			sql.run("UPDATE hosted_bots SET updated_at = ? WHERE bot = ? AND updated_at < ?", at, id, at)
			beat()
		},

		/**
		 * Whether a bot's vault holds a secret of its own: no name of one, and nothing of its value. Said
		 * before the first is kept there, since what the bot asks before may follow from it: no conversation
		 * starts until the host was told (`behind`).
		 */
		holdsSecrets: (id: string, holds: boolean, at: number): void => {
			const to = holds ? 1 : 0
			// said again as it stands, no page is told of a change: a page that reads them says it each time
			if (!any(sql, "SELECT 1 FROM hosted_bots WHERE bot = ? AND secrets <> ?", id, to)) {
				return
			}
			sql.run(
				"UPDATE hosted_bots SET secrets = ?, behind = 1, updated_at = MAX(updated_at + 1, ?) WHERE bot = ?",
				to,
				at,
				id,
			)
			beat()
		},

		work: (): ReadonlyArray<HostedBotWork> =>
			rows(
				sql,
				BotRow,
				`${BOT_SELECT} WHERE b.connected = 1 AND h.failure IS NULL AND (h.agent IS NULL OR h.behind = 1)
				ORDER BY h.created_at, h.bot LIMIT 10`,
			).map((found) => ({
				bot: shownBot(found),
				door: found.door,
				agent: found.agent,
				vault: found.vault,
				secrets: found.secrets === 1,
				asOf: found.updatedAt,
			})),

		/**
		 * The host made the bot: its agent, the vault its door key is kept in, and the key's digest,
		 * which the door checks. Made once; a bot already made keeps what it has. A failure kept from
		 * before goes: what exists on the host outranks an older "couldn't", as with a chat's run.
		 */
		made: (id: string, host: { agent: string; vault: string; keyDigest: string }, at: number) => {
			// deleted for good while the host was making it: what was made is cleared there
			if (row(id)?.stay === "gone") {
				goneOnHost(host)
				return
			}
			sql.run(
				// its skills are told to it once it is made, before its first chat
				`UPDATE hosted_bots SET agent = ?, vault = ?, key_digest = ?, behind = skills <> '[]', failure = NULL, updated_at = ?
				WHERE bot = ? AND agent IS NULL`,
				host.agent,
				host.vault,
				host.keyDigest,
				at,
				id,
			)
			// made with no skills to tell it, it holds its model and nothing else; with some, it is told them first
			sql.run(
				"UPDATE hosted_bots SET applied = ? WHERE bot = ? AND applied IS NULL AND behind = 0",
				appliedOf(
					[],
					row(id)?.model ?? null,
					row(id)?.instructions ?? "",
					row(id)?.effort ?? null,
					row(id)?.name,
				),
				id,
			)
			beat()
		},
		/**
		 * The host heard what changed, as it stood when `asOf` began; `applied` is what it now holds
		 * that a conversation under way cannot be given (`appliedOf`).
		 */
		heard: (id: string, asOf: number, applied: string | null = null) => {
			if (applied !== null) {
				// the tools it holds are told apart from these (toolsHeld): what is kept of them stays
				sql.run(
					`UPDATE hosted_bots SET applied = CASE
						WHEN json_extract(applied, '$.tools') IS NULL THEN ?1
						ELSE json_set(?1, '$.tools', json_extract(applied, '$.tools')) END
					WHERE bot = ?2`,
					applied,
					id,
				)
			}
			sql.run("UPDATE hosted_bots SET behind = 0 WHERE bot = ? AND updated_at <= ?", id, asOf)
			beat()
		},
		/** The host refused the bot, or couldn't be reached to make it. Its person can try again. */
		failed: (id: string, why: string, at: number, away = false) => {
			sql.run(
				"UPDATE hosted_bots SET failure = ?, away_at = ?, updated_at = ? WHERE bot = ?",
				why.slice(0, 500),
				away ? at : null,
				at,
				id,
			)
			beat()
		},
		/**
		 * The host answered that it doesn't know this bot's agent, or its vault: a host replaced, or
		 * emptied. In one write the bot lets go of what it held there (its agent, its vault, its door
		 * key's digest, and every teammate's key), so it is made there again as if new, its teammates'
		 * keys after it. Only while it still holds the agent the host forgot: one made again since is
		 * kept. Made again within the hour and forgotten again, it fails too, saying so, rather than be
		 * made over and over: its person trying again makes it. Answers whether it is to be made again.
		 */
		hostLost: (id: string, agent: string, at: number): boolean =>
			sql.atomically(() => {
				const found = row(id)
				if (found === undefined || found.agent !== agent) {
					return false
				}
				const { again } = lifeOfRow(found)
				const tooSoon = again !== null && at - again < REMADE_AGAIN_AFTER
				sql.run(
					`UPDATE hosted_bots SET agent = NULL, vault = NULL, key_digest = NULL, applied = NULL, behind = 0, secrets = 0,
						failure = ?, away_at = NULL, remade_at = ?, updated_at = ? WHERE bot = ?`,
					tooSoon ? HOST_FORGOT_AGAIN : null,
					tooSoon ? again : at,
					at,
					id,
				)
				// teammates' keys were in vaults on that host too: each is made again, after the bot
				sql.run(
					"UPDATE hosted_bot_keys SET vault = NULL, key_digest = NULL, failure = NULL WHERE bot = ?",
					id,
				)
				beat()
				return !tooSoon
			}),

		/** Its person asks for it to be made again, after a failure. */
		retry: (id: string, actor: Actor, door: string | null = null) => {
			personOnly("ChangeBot", actor)
			own(id, actor)
			sql.run(
				"UPDATE hosted_bots SET failure = NULL, door = COALESCE(door, ?), updated_at = ? WHERE bot = ?",
				door,
				actor.at,
				id,
			)
		},

		/**
		 * The bot a door key belongs to, by the key's digest: a bot still connected, made on the
		 * host. The door's way in for a bot that lives here; its person is whoever made it. `bare`
		 * is the key of its chats that somebody else woke: for its person, without what is theirs alone.
		 */
		byKey: (
			keyDigest: string,
		): { readonly bot: string; readonly person: string; readonly bare?: true } | undefined => {
			const [found] = rows(
				sql,
				Schema.Struct({ bot: BotId, person: Email, bare: Flag }),
				`SELECT h.bot, b.owner AS person, 0 AS bare FROM hosted_bots h JOIN bots b ON b.id = h.bot
				WHERE h.key_digest = ?1 AND b.connected = 1
				UNION ALL
				-- a teammate's key acts for that teammate, only while the bot is shared and both are members
				SELECT k.bot, k.person, k.person = b.owner AS bare FROM hosted_bot_keys k
				JOIN hosted_bots h ON h.bot = k.bot JOIN bots b ON b.id = k.bot
				JOIN people p ON p.email = k.person JOIN people o ON o.email = b.owner
				WHERE k.key_digest = ?1 AND ${reachedBy("k.person")} AND b.connected = 1
					AND p.state = 'active' AND o.state = 'active'
				LIMIT 1`,
				keyDigest,
			)
			if (found === undefined) {
				return undefined
			}
			const { bot, person } = found
			return found.bare === 1 ? { bot, person, bare: true } : { bot, person }
		},

		/**
		 * Teammates' door keys still to make on the host, oldest first: a key each, in the vault of the
		 * one before it or in a new one, for a shared bot the host has made. The server's work, as
		 * `work` is for bots.
		 */
		keysWanted: (take: number): ReadonlyArray<KeyWanted> =>
			rows(
				sql,
				KeyWanted,
				`SELECT k.bot, k.person, 'key-' || k.rowid || '-' || k.created_at AS life, k.vault, h.name, h.door
				FROM hosted_bot_keys k JOIN hosted_bots h ON h.bot = k.bot
				JOIN bots b ON b.id = k.bot
				WHERE k.key_digest IS NULL AND k.failure IS NULL AND ${reachedBy("k.person")} AND b.connected = 1
					AND h.agent IS NOT NULL
				ORDER BY k.created_at, k.bot, k.person LIMIT ?`,
				take,
			),

		/**
		 * A teammate's key was made on the host: the vault holding it, and its digest. Once. Taken off
		 * while it was being made, they have the vault and no key.
		 */
		keyMade: (bot: string, person: string, made: { vault: string; keyDigest: string }) => {
			sql.run(
				`UPDATE hosted_bot_keys SET vault = ?, failure = NULL,
					key_digest = CASE WHEN EXISTS (SELECT 1 FROM hosted_bots h JOIN bots b ON b.id = h.bot
						WHERE h.bot = hosted_bot_keys.bot AND b.connected = 1 AND ${reachedBy("hosted_bot_keys.person")}) THEN ? END
				WHERE bot = ? AND person = ? AND key_digest IS NULL`,
				made.vault,
				made.keyDigest,
				bot,
				emailOf(person),
			)
			beat()
		},

		/**
		 * Asks for the key that a bot's chats somebody else woke start on, where it has none yet. One
		 * the host would not make is asked for again.
		 */
		wantBareKey: (bot: string, person: string, at: number): void => {
			sql.run(
				`INSERT INTO hosted_bot_keys (bot, person, created_at) VALUES (?, ?, ?)
				ON CONFLICT (bot, person) DO UPDATE SET failure = NULL WHERE key_digest IS NULL`,
				bot,
				emailOf(person),
				at,
			)
		},

		/**
		 * The host would not make a teammate's key: their waiting chats say why, and trying one
		 * again (`retryChat`) asks for the key again.
		 */
		keyFailed: (bot: string, person: string, why: string, at: number, away = false) => {
			sql.atomically(() => {
				sql.run(
					"UPDATE hosted_bot_keys SET failure = ?, away_at = ? WHERE bot = ? AND person = ? AND key_digest IS NULL",
					why.slice(0, 500),
					away ? at : null,
					bot,
					emailOf(person),
				)
				// only the chats that wait on this key: never its person's own
				sql.run(
					`UPDATE code_sessions SET failure = ?1,
						updated_at = CASE WHEN away_at IS NULL THEN ?2 ELSE updated_at END, away_at = ?5
					WHERE bot = ?3 AND owner = ?4 AND personal = 0 AND checkfu IS NULL AND failure IS NULL AND archived = 0
						AND EXISTS (SELECT 1 FROM hosted_bot_keys k
							WHERE k.bot = ?3 AND k.person = ?4 AND k.key_digest IS NULL)`,
					why.slice(0, 500),
					at,
					bot,
					emailOf(person),
					away ? at : null,
				)
			})
			beat()
		},

		/**
		 * Whether a chat that has begun can act for its person. A session keeps the vault it began
		 * with (`key_vault`), so one whose person has a key in another vault, or none asked for, has
		 * lost its own for good. Where the vault it began with is not known, it is taken to be theirs.
		 */
		chatKey: (id: string): ChatKey => {
			const [found] = rows(
				sql,
				Schema.Struct({ own: Flag, made: Flag, kept: Flag }),
				`SELECT c.personal AS own, k.key_digest IS NOT NULL AS made,
					(k.person IS NOT NULL AND (c.key_vault IS NULL OR c.key_vault IS k.vault)) AS kept
				FROM code_sessions c
				LEFT JOIN hosted_bot_keys k ON k.bot = c.bot AND k.person = c.owner
				WHERE c.id = ?`,
				id,
			)
			if (found?.own === 1) {
				return "Ready"
			}
			return found?.kept !== 1 ? "Gone" : found.made === 1 ? "Ready" : "Making"
		},

		/** Vaults of keys that went, for the server to drop on the host; `vaultDropped` when done. */
		vaultsGone: (take: number): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ vault: Schema.String }),
				"SELECT vault FROM hosted_vaults_gone ORDER BY vault LIMIT ?",
				take,
			).map((row) => row.vault),

		vaultDropped: (vault: string) => {
			sql.run("DELETE FROM hosted_vaults_gone WHERE vault = ?", vault)
		},

		/** Where the host keeps a bot's files for one person; none until a conversation of theirs began with it. */
		folderOf,

		/**
		 * The host made a folder for a bot and a person. Two conversations starting at once may each
		 * have had one made: the first said is kept, and the other goes. So does one made for a bot
		 * deleted meanwhile. Answers with the one kept.
		 */
		folderMade: (bot: string, person: string, store: string, at: number): string =>
			sql.atomically(() => {
				if (row(bot)?.stay !== "gone") {
					sql.run(
						"INSERT OR IGNORE INTO bot_folders (bot, person, store, made_at) VALUES (?, ?, ?, ?)",
						bot,
						emailOf(person),
						store,
						at,
					)
				}
				const kept = folderOf(bot, person)
				if (kept !== store) {
					sql.run("INSERT OR IGNORE INTO host_folders_gone (store) VALUES (?)", store)
				}
				return kept ?? store
			}),

		/** The host no longer knows a folder: the next conversation to start has one made. */
		folderLost: (store: string) => {
			sql.run("DELETE FROM bot_folders WHERE store = ?", store)
			beat()
		},

		/**
		 * The sessions of a person's last conversations with a bot, for what it saved in them to keep:
		 * none that somebody else woke.
		 */
		runsWith: (bot: string, person: string): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ run: Schema.String }),
				`SELECT checkfu AS run FROM code_sessions
				WHERE bot = ?1 AND owner = ?2 AND checkfu IS NOT NULL AND machine IS NULL AND aside_of IS NULL
					AND (personal = 1 OR owner <> (SELECT b.owner FROM bots b WHERE b.id = ?1))
				ORDER BY updated_at DESC, id LIMIT 10`,
				bot,
				emailOf(person),
			).map((each) => each.run),

		/** The files that are not text a bot keeps for a person, the newest first. */
		keptOf: (bot: string, person: string): ReadonlyArray<KeptOnHost> =>
			rows(
				sql,
				KeptOnHost,
				`SELECT path, file, size, at FROM bot_kept_files
				WHERE bot = ? AND person = ? AND file IS NOT NULL ORDER BY at DESC, path`,
				bot,
				emailOf(person),
			),

		/** What a bot saved to keep, as its host holds it: of each path the newest stays. */
		keptSeen: (bot: string, person: string, files: ReadonlyArray<KeptOnHost>) => {
			for (const { path, file, size, at } of files) {
				sql.run(
					`INSERT INTO bot_kept_files (bot, person, path, file, size, at) VALUES (?, ?, ?, ?, ?, ?)
					ON CONFLICT (bot, person, path) DO UPDATE SET file = excluded.file, size = excluded.size, at = excluded.at
					WHERE excluded.at > bot_kept_files.at`,
					bot,
					emailOf(person),
					path,
					file,
					size,
					at,
				)
			}
		},

		/** A kept file is no longer on the host: none of its path is kept until one is saved after `at`. */
		keptGone: (file: string, at: number) => {
			sql.run("UPDATE bot_kept_files SET file = NULL, at = max(at, ?) WHERE file = ?", at, file)
		},

		/**
		 * Lets go of what bots kept for people who are gone: a folder goes LEFT_RESTS after its person,
		 * or its bot's, was removed, as no conversation can begin with it again. One removed by mistake
		 * and asked back by then finds it. A bot no longer shared keeps a teammate's, as it does their
		 * conversations, which both come back when it is shared again.
		 */
		foldersLeft: (now: number) => {
			sql.atomically(() => {
				const before = now - LEFT_RESTS
				sql.run(
					`INSERT OR IGNORE INTO host_folders_gone (store) SELECT store FROM bot_folders WHERE ${leftBy("bot_folders")}`,
					before,
				)
				sql.run(`DELETE FROM bot_folders WHERE ${leftBy("bot_folders")}`, before)
				sql.run(`DELETE FROM bot_kept_files WHERE ${leftBy("bot_kept_files")}`, before)
			})
		},

		/** Folders let go, for the server to drop on the host; `folderDropped` when done. */
		foldersGone: (take: number): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ store: Schema.String }),
				"SELECT store FROM host_folders_gone ORDER BY store LIMIT ?",
				take,
			).map((each) => each.store),

		folderDropped: (store: string) => {
			sql.run("DELETE FROM host_folders_gone WHERE store = ?", store)
		},

		/** Whether a person chats with this bot as a teammate, not as its person. */
		teammate: (bot: string, person: string): boolean => {
			const found = row(bot)
			return found !== undefined && found.owner !== emailOf(person)
		},

		/**
		 * Whether a bot is at work without what is its person's alone: in a teammate's chat with it, or
		 * in one of its person's that somebody else woke.
		 */
		isBare: (actor: Actor): boolean => {
			const found = row(actor.by)
			return (
				found !== undefined && (actor.bare === true || found.owner !== emailOf(personFor(actor)))
			)
		},

		chat,

		/** Where a person's clock is, as their browser last said when they started a chat; null before. */
		zoneOf: (person: string): string | null =>
			rows(
				sql,
				Schema.Struct({ timezone: Schema.NullOr(Schema.String) }),
				"SELECT timezone FROM person_settings WHERE person = ?",
				person,
			)[0]?.timezone ?? null,

		/**
		 * Starts a chat with a bot, with its first message. Only the bot's person, on a screen.
		 * Started again with the same id it answers with the chat. The server then starts its run.
		 */
		/**
		 * Keeps a file for a chat that hasn't begun: its person sends their files first, then starts
		 * the chat, and its session starts with them in place. A chat that exists takes files itself.
		 */
		holdFile: (input: typeof HeldFileInput.Type, actor: Actor): void =>
			sql.atomically(() => {
				personOnly("ChatWithBot", actor)
				if (!Schema.is(HeldFileInput)(input)) {
					throw refusal("BadInput")
				}
				if (chat(input.chat) !== undefined) {
					throw refusal("BadInput", "That chat has begun: attach the file in it.")
				}
				const person = emailOf(actor.by)
				const [{ held = 0 } = {}] = rows(
					sql,
					Schema.Struct({ held: Schema.Int }),
					"SELECT count(*) AS held FROM bot_chat_files WHERE chat = ? AND person = ?",
					input.chat,
					person,
				)
				if (held >= HELD_FILES_MOST) {
					throw refusal("BadInput", `A chat starts with ${HELD_FILES_MOST} files at most.`)
				}
				sql.run(
					"INSERT OR IGNORE INTO bot_chat_files (chat, person, file, path, created_at) VALUES (?, ?, ?, ?, ?)",
					input.chat,
					person,
					input.file,
					input.path,
					actor.at,
				)
			}),

		openChat,

		/** The person has the chat open (Opened.ts): where they last were. Personal state: no history. */
		open: (id: string, actor: Actor): void => {
			personOnly("ChatWithBot", actor)
			chatWith(id, actor)
			opened.mark(actor.by, id, actor.at)
		},

		startChat: (input: NewBotChat, actor: Actor): BotChat =>
			sql.atomically(() => {
				personOnly("ChatWithBot", actor)
				if (!Schema.is(NewBotChat)(input)) {
					throw refusal("BadInput")
				}
				// written in: the person was in this conversation (Opened.ts)
				opened.mark(actor.by, input.id, actor.at)
				const before = chat(input.id)
				if (before !== undefined) {
					if (before.person !== emailOf(actor.by)) {
						throw refusal("NotYours")
					}
					return before
				}
				const bot = mayChat(input.bot, actor)
				// their one conversation with the bot: there is one at a time, made by their first message
				if (
					input.main === true &&
					any(
						sql,
						"SELECT 1 FROM code_sessions WHERE bot = ? AND owner = ? AND main = 1",
						input.bot,
						emailOf(actor.by),
					)
				) {
					throw refusal(
						"IdTaken",
						"You already have a conversation with this bot: send your message to it.",
					)
				}
				if (input.asideOf !== undefined) {
					const beside = chat(input.asideOf)
					if (
						input.main === true ||
						beside === undefined ||
						beside.person !== emailOf(actor.by) ||
						beside.bot !== input.bot ||
						beside.asideOf !== null
					) {
						throw refusal(
							"BadInput",
							"A side question is asked beside your own conversation with that bot.",
						)
					}
					if (beside.run === null) {
						throw refusal("Unavailable", "That conversation is still starting: ask in a moment.")
					}
				}
				// a zone the clock doesn't know is not kept; the chat starts all the same
				if (input.zone !== undefined && isZone(input.zone)) {
					sql.run(
						`INSERT INTO person_settings (person, timezone) VALUES (?, ?)
						ON CONFLICT DO UPDATE SET timezone = excluded.timezone`,
						emailOf(actor.by),
						input.zone,
					)
				}
				openChat({
					id: input.id,
					bot,
					person: emailOf(actor.by),
					title: titleOf(input.text),
					prompt: input.text,
					at: actor.at,
					main: input.main,
					asideOf: input.asideOf,
				})
				if (input.attached !== undefined && input.attached.length > 0) {
					keepWith(sql, input.id, { files: input.attached })
				}
				spoke(input.id, actor.at)
				const started = chat(input.id)
				if (started === undefined) {
					throw refusal("NotFound")
				}
				return started
			}),

		/**
		 * A person's one conversation with a bot: the chat marked main, if they have sent it a first
		 * message (or since Reset, a new one). Chats of before are not promoted into it.
		 */
		conversation: (bot: string, person: string): BotChat | undefined => {
			const [found] = rows(
				sql,
				ChatRow,
				`${CHAT_SELECT} WHERE bot = ? AND owner = ? AND main = 1`,
				bot,
				emailOf(person),
			)
			return found === undefined ? undefined : shownChat(found)
		},

		/** A person's chats with one of their bots, newest first: not those they put away. */
		chats: (bot: string, person: string): ReadonlyArray<BotChat> =>
			chatsListed(
				// a teammate's chats with a bot no longer shared are not listed, as `chatsOf` has it
				`bot = ?1 AND owner = ?2 AND archived = 0 AND ${notALane("id")}
				-- and with one that is retired or gone, they are still theirs to read if they had it then
				AND EXISTS (SELECT 1 FROM hosted_bots h JOIN bots b ON b.id = h.bot
					WHERE h.bot = ?1 AND ${readBy("?2")})`,
				CHATS_OF_BOT_LISTED,
				bot,
				emailOf(person),
			),

		/**
		 * All a person's chats, with every bot of theirs that is still here, newest first: what a
		 * list of their bots shows under each, but for those they put away and their side questions. The newest `CHATS_LISTED` in all, and any older one that waits for them.
		 */
		chatsOf: (person: string): ReadonlyArray<BotChat> =>
			chatsListed(
				`bot IN (SELECT h.bot FROM hosted_bots h JOIN bots b ON b.id = h.bot
					WHERE b.connected = 1 AND ${reachedBy("?1")})
				AND owner = ?1 AND archived = 0 AND aside_of IS NULL AND ${notALane("id")}`,
				CHATS_LISTED,
				emailOf(person),
			),

		/** A chat its person may talk in: theirs, with a bot that is live. */
		ownChat: (id: string, actor: Actor): BotChat => {
			const found = chatWith(id, actor)
			if (found.bot.stay !== "live") {
				throw refusal(
					"NotFound",
					`${found.bot.name} ${found.bot.stay === "retired" ? "is retired" : "was deleted"}, so this conversation can be read and not changed.`,
				)
			}
			return found.chat
		},

		/** A chat its person may read: theirs, whatever became of its bot. */
		readChat: (id: string, actor: Actor): BotChat => chatWith(id, actor).chat,

		replyPins: (actor: Actor) => {
			personOnly("ChatWithBot", actor)
			return rows(
				sql,
				Schema.Struct({ chat: Schema.String, turn: Schema.String }),
				"SELECT chat,turn FROM bot_reply_pins WHERE person = ? ORDER BY rowid DESC",
				emailOf(actor.by),
			).map((pin) => ({ ...pin, title: readableChat(pin.chat, actor)?.chat.title ?? null }))
		},

		pinReply: (id: string, turn: string, pinned: boolean, actor: Actor) => {
			personOnly("ChatWithBot", actor)
			if (pinned) {
				chatWith(id, actor)
				sql.run(
					"INSERT INTO bot_reply_pins (person,chat,turn) VALUES (?,?,?) ON CONFLICT DO NOTHING",
					emailOf(actor.by),
					id,
					turn,
				)
			} else {
				sql.run(
					"DELETE FROM bot_reply_pins WHERE person = ? AND chat = ? AND turn = ?",
					emailOf(actor.by),
					id,
					turn,
				)
			}
		},

		/** Chats whose run hasn't started, with a bot the host has made: the server starts them. */
		unstarted: (take: number): ReadonlyArray<UnstartedChat> =>
			rows(
				sql,
				Schema.Struct({
					starting: Schema.NullOr(Schema.String),
					...ChatRow.fields,
					first: Schema.String,
					sentWith: KeptWithColumn,
					agent: Schema.String,
					vault: Schema.String,
					model: Schema.NullOr(Schema.String),
					ownModel: Schema.NullOr(Schema.String),
					mode: BotMode,
					toolsOff: Schema.String,
					sites: Schema.String,
					teammate: Flag,
					bare: Flag,
					door: Schema.NullOr(Schema.String),
					from: Schema.NullOr(Schema.String),
				}),
				`SELECT c.id, c.bot, c.owner AS person, c.title, c.checkfu AS run, c.failure, c.standing, c.tokens, c.archived, c.main,
					NULL AS madeWith, NULL AS applied, NULL AS askedBy, NULL AS machine, NULL AS tool, 0 AS over, c.created_at AS createdAt,
					c.updated_at AS updatedAt, c.prompt AS first, c.sent_with AS sentWith, c.starting, h.agent,
					CASE WHEN c.personal = 1 THEN h.vault ELSE k.vault END AS vault, h.model, c.model AS ownModel, h.mode, h.tools_off AS toolsOff, h.sites,
					c.owner <> b.owner AS teammate, c.owner = b.owner AND c.personal = 0 AS bare, h.door AS door, c.aside_of AS asideOf,
					(SELECT p.checkfu FROM code_sessions p WHERE p.id = c.aside_of) AS "from"
				FROM code_sessions c JOIN hosted_bots h ON h.bot = c.bot JOIN bots b ON b.id = c.bot
				LEFT JOIN hosted_bot_keys k ON k.bot = c.bot AND k.person = c.owner
				WHERE c.bot IS NOT NULL AND c.checkfu IS NULL AND c.failure IS NULL AND c.machine IS NULL AND ${LIVE}
					-- a teammate's chat, and one somebody else woke, start on a key of their own, never the
					-- one its person's chats have: once it is made
					AND (c.personal = 1 OR (${reachedBy("c.owner")} AND k.key_digest IS NOT NULL AND k.vault IS NOT NULL))
				ORDER BY c.created_at, c.id LIMIT ?`,
				take,
			).map(
				({
					starting,
					first,
					sentWith,
					agent,
					vault,
					model,
					ownModel,
					mode,
					toolsOff,
					sites,
					teammate,
					bare,
					door,
					from,
					...found
				}) => ({
					starting: Option.getOrNull(startIn(starting)),
					from,
					teammate: teammate === 1,
					bare: bare === 1,
					door,
					chat: shownChat(found),
					files: rows(
						sql,
						Schema.Struct({ file: Schema.String, path: Schema.String }),
						"SELECT file, path FROM bot_chat_files WHERE chat = ? AND person = ? ORDER BY created_at, file",
						found.id,
						found.person,
					),
					first,
					sentWith,
					agent,
					vault,
					model,
					ownModel,
					mode,
					toolsOff: toolsOffOf(toolsOff),
					pagesHeld: sitesOf(sites).length > 0,
				}),
			),

		/** What a conversation is about to be asked for with, kept until its session is known. */
		starting: (id: string, start: ChatStart) => {
			sql.run(
				"UPDATE code_sessions SET starting = ? WHERE id = ? AND bot IS NOT NULL AND checkfu IS NULL",
				startText(start),
				id,
			)
		},
		/** The host refused what it was asked for with and made nothing: it is asked for anew. */
		startRefused: (id: string) => {
			sql.run("UPDATE code_sessions SET starting = NULL WHERE id = ?", id)
			beat()
		},
		/**
		 * Its run started on the host: one run, never another. A run outranks an older "wouldn't
		 * start", so the failure goes: no move leaves a chat with both. `after`: see `feedAfter`.
		 */
		attach: (id: string, run: string, at: number, after = 0) => {
			sql.run(
				`UPDATE code_sessions SET checkfu = ?, starting = NULL, feed_after = ?, failure = NULL, away_at = NULL, standing = 'working', updated_at = ?,
					made_with = (SELECT applied FROM hosted_bots WHERE bot = code_sessions.bot),
					key_vault = COALESCE(
						(SELECT p.key_vault FROM code_sessions p WHERE p.id = code_sessions.aside_of),
						(SELECT k.vault FROM hosted_bot_keys k WHERE k.bot = code_sessions.bot AND k.person = code_sessions.owner
							AND code_sessions.personal = 0))
				WHERE id = ? AND bot IS NOT NULL AND checkfu IS NULL`,
				run,
				after,
				at,
				id,
			)
			beat()
		},
		/** The last event of its run that is not its own: a side question's run begins with its conversation's. */
		feedAfter: (id: string): number =>
			rows(
				sql,
				Schema.Struct({ after: Schema.Int }),
				"SELECT feed_after AS after FROM code_sessions WHERE id = ?",
				id,
			)[0]?.after ?? 0,
		/**
		 * The instructions its bot has now, when its person changed them since this conversation began or
		 * last heard them: the conversation's agent keeps what it was made with, so it is told with its next
		 * message. None when they are as it has them, and for one whose instructions are not known.
		 */
		instructionsToTell: (chat: string): string | null => {
			const [found] = toldOf(chat)
			return found === undefined || found.made.instructions === undefined
				? null
				: found.made.instructions === found.instructions
					? null
					: found.instructions
		},
		/** Its bot's name, when it is not what this conversation began with or last heard. */
		nameToTell: (chat: string): string | null => {
			const [found] = toldOf(chat)
			return found?.made.name === undefined || found.made.name === found.name ? null : found.name
		},
		/** What its agent holds of its connected apps' tools now, by their full names: kept with what it holds of the rest. */
		toolsHeld: (bot: string, names: ReadonlyArray<string>): void => {
			sql.run(
				// a bot made with skills is told its apps before anything else is kept of it (`heard`); one
				// taken off the host while its agent was being told holds none, and is made anew
				"UPDATE hosted_bots SET applied = json_set(coalesce(applied, '{}'), '$.tools', ?) WHERE bot = ? AND agent IS NOT NULL",
				names.toSorted().join(","),
				bot,
			)
		},
		/** The names of the servers those tools are on. */
		appsHeld: (bot: string): ReadonlyArray<string> => {
			const [found] = rows(
				sql,
				Schema.Struct({ tools: Schema.NullOr(Schema.String) }),
				"SELECT json_extract(applied, '$.tools') AS tools FROM hosted_bots WHERE bot = ?",
				bot,
			)
			return [
				...new Set((found?.tools ?? "").split(",").flatMap((name) => name.split("__")[1] ?? [])),
			]
		},
		/**
		 * The tools of its bot's connected apps, when they are not those this conversation began with or
		 * last heard (a conversation that began with none has none): all of them as they stand, none when
		 * the apps are gone. Null when they are as it has them, and when they are not known.
		 */
		toolsToTell: (chat: string): ReadonlyArray<string> | null => {
			const [found] = rows(
				sql,
				Schema.Struct({
					madeWith: Schema.NullOr(Schema.String),
					applied: Schema.NullOr(Schema.String),
				}),
				// those are on the service: one on its person's machine never has them, nor has a teammate's
				// or one somebody else woke
				`SELECT c.made_with AS madeWith, h.applied FROM code_sessions c
				JOIN hosted_bots h ON h.bot = c.bot
				WHERE c.id = ? AND c.machine IS NULL AND c.personal = 1`,
				chat,
			)
			const made =
				found?.madeWith === undefined || found.madeWith === null
					? undefined
					: readApplied(found.madeWith)
			const now =
				found?.applied === undefined || found.applied === null
					? undefined
					: readApplied(found.applied)
			if (made === undefined || now === undefined || made._tag === "None" || now._tag === "None") {
				return null
			}
			const wanted = now.value.tools
			if (wanted === undefined || wanted === (made.value.tools ?? "")) {
				return null
			}
			return wanted === "" ? [] : wanted.split(",")
		},
		/** The conversation was told these tools: it holds them now. */
		toolsTold: (chat: string, names: ReadonlyArray<string>): void => {
			sql.run(
				"UPDATE code_sessions SET made_with = json_set(made_with, '$.tools', ?) WHERE id = ? AND made_with IS NOT NULL",
				names.toSorted().join(","),
				chat,
			)
		},
		/** The conversation was told its bot's new name. */
		nameTold: (chat: string, name: string): void => {
			sql.run(
				"UPDATE code_sessions SET made_with = json_set(made_with, '$.name', ?) WHERE id = ? AND made_with IS NOT NULL",
				name,
				chat,
			)
		},
		/** The conversation was told these instructions: it holds them now. */
		instructionsTold: (chat: string, instructions: string): void => {
			sql.run(
				"UPDATE code_sessions SET made_with = json_set(made_with, '$.instructions', ?) WHERE id = ? AND made_with IS NOT NULL",
				instructions,
				chat,
			)
		},
		/** The host wouldn't start its run. Its person can try again. */
		failChat,
		waitsOnHost,
		/**
		 * What waits for the agent service is begun again, by losing its failure: the one tried the
		 * longest ago, to see whether the service is back, or everything once it is. A conversation that
		 * waited too long, a task's sooner than words somebody wrote, fails for good.
		 */
		tryWaiting: (which: "oldest" | "all", now: number): void => {
			for (const { id } of rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				`SELECT id FROM code_sessions WHERE ${CHAT_WAITS_ON_HOST}
				AND created_at < ?1 - CASE WHEN task IS NULL THEN ${WORDS_WAIT_MOST} ELSE ${HOST_AWAY_MOST} END`,
				now,
			)) {
				failChat(id, NEVER_BEGAN, now)
			}
			const oldest = waitsOnHost()
			if (oldest === null) {
				return
			}
			const upTo = which === "all" ? now : oldest
			sql.atomically(() => {
				sql.run(
					`UPDATE hosted_bots SET failure = NULL WHERE ${WAITS_ON_HOST} AND away_at <= ? AND ${HERE("hosted_bots")}`,
					upTo,
				)
				sql.run(
					`UPDATE hosted_bot_keys SET failure = NULL WHERE key_digest IS NULL AND ${WAITS_ON_HOST} AND away_at <= ? AND ${HERE("hosted_bot_keys")}`,
					upTo,
				)
				sql.run(
					`UPDATE code_sessions SET failure = NULL WHERE ${CHAT_WAITS_ON_HOST} AND away_at <= ?`,
					upTo,
				)
			})
			beat()
		},
		retryChat: (id: string, actor: Actor) => {
			personOnly("ChatWithBot", actor)
			const found = chat(id)
			if (found === undefined || found.person !== emailOf(actor.by)) {
				throw refusal("NotFound")
			}
			sql.atomically(() => {
				sql.run(
					"UPDATE code_sessions SET failure = NULL, updated_at = ? WHERE id = ? AND bot IS NOT NULL",
					actor.at,
					id,
				)
				// a teammate's chat that waited on their key asks for it again
				sql.run(
					"UPDATE hosted_bot_keys SET failure = NULL WHERE bot = ? AND person = ? AND key_digest IS NULL",
					found.bot,
					found.person,
				)
			})
		},
		/**
		 * How its bot stands, as the feed last said: rows show it without opening the chat. Only of
		 * a chat that has its run: a standing with no run means nothing. One that was at work, or
		 * waited, and now rests has answered: unread until its person opens it.
		 */
		stood: (id: string, standing: ChatStanding, at: number) => {
			sql.run(
				`UPDATE code_sessions SET standing = ?1, updated_at = ?2,
				answered_at = CASE WHEN ?1 = 'idle' AND standing IN ('working', 'waiting')
					THEN MAX(COALESCE(answered_at, 0), ?2) ELSE answered_at END
				WHERE id = ?3 AND bot IS NOT NULL AND checkfu IS NOT NULL AND standing IS NOT ?1`,
				standing,
				at,
				id,
			)
			beat()
		},
		/** The host lost the run a chat waited on: it rests, where it was in the list, and nothing in it is new. */
		waitsForNothing: (id: string): void => {
			sql.run(
				"UPDATE code_sessions SET standing = 'idle' WHERE id = ? AND bot IS NOT NULL AND standing = 'waiting'",
				id,
			)
			beat()
		},
		/**
		 * Its person has the chat open, with the answer of `at` in it. Personal state: no history. This
		 * only moves it forward, and never past the newest answer: a tab that saw less undoes no read,
		 * and reads no answer it did not show.
		 */
		seen: (id: string, at: number, actor: Actor): void => {
			personOnly("ChatWithBot", actor)
			if (chat(id)?.person !== emailOf(actor.by)) {
				throw refusal("NotFound")
			}
			sql.run(
				`UPDATE code_sessions SET read_at = MAX(COALESCE(read_at, 0), MIN(?, answered_at))
				WHERE id = ? AND answered_at IS NOT NULL`,
				at,
				id,
			)
		},
		/**
		 * Its person marks a bot's conversation, or one with several bots, unread, to come back to: its
		 * newest answer is unread again until they open it. Personal state: no history.
		 */
		unread: (item: string, actor: Actor): void => {
			personOnly("ChatWithBot", actor)
			const [found] = rows(
				sql,
				Schema.Struct({ id: Schema.String, at: Schema.Int }),
				`SELECT id, COALESCE(answered_at, updated_at) AS at FROM code_sessions
				WHERE owner = ?1 AND archived = 0 AND checkfu IS NOT NULL AND (
					(bot = ?2 AND ${notALane("code_sessions.id")})
					OR id IN (SELECT m.chat FROM bot_group_members m JOIN bot_groups g ON g.id = m.grp
						WHERE g.id = ?2 AND g.person = ?1))
				ORDER BY bot = ?2 AND main IS 1 DESC, at DESC LIMIT 1`,
				emailOf(actor.by),
				item,
			)
			if (found === undefined) {
				throw refusal("NotFound", "There is nothing in it to read yet.")
			}
			sql.run(
				"UPDATE code_sessions SET answered_at = ?1, read_at = ?1 - 1 WHERE id = ?2",
				found.at,
				found.id,
			)
		},
		/**
		 * Mutes a bot for the person, or stops: muted, its answers go to no inbox of theirs. What
		 * needs their yes still does. Theirs or one shared with them. Personal state: no history.
		 */
		mute: (id: string, on: boolean, actor: Actor): void => {
			personOnly("ChangeBot", actor)
			const person = emailOf(actor.by)
			reached(id, person)
			if (on) {
				sql.run(
					"INSERT OR IGNORE INTO bot_mutes (person, bot, at) VALUES (?, ?, ?)",
					person,
					id,
					actor.at,
				)
			} else {
				sql.run("DELETE FROM bot_mutes WHERE person = ? AND bot = ?", person, id)
			}
		},
		/** The bots a person muted. */
		muted: (person: string): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ bot: BotId }),
				"SELECT bot FROM bot_mutes WHERE person = ? ORDER BY bot",
				emailOf(person),
			).map((row) => row.bot),
		/** Sets how the person hears a bot's answers: theirs, or one shared with them. No history. */
		setVoice: (set: BotVoice, actor: Actor): void => {
			personOnly("ChangeBot", actor)
			const person = emailOf(actor.by)
			reached(set.bot, person)
			sql.run(
				`INSERT INTO bot_voices (person, bot, voice, speed, aloud) VALUES (?, ?, ?, ?, ?)
				ON CONFLICT (person, bot) DO UPDATE SET voice = excluded.voice, speed = excluded.speed, aloud = excluded.aloud`,
				person,
				set.bot,
				set.voice,
				set.speed,
				set.aloud ? 1 : 0,
			)
		},
		/** The voices a person chose, one a bot. */
		voices: (person: string): ReadonlyArray<BotVoice> =>
			rows(
				sql,
				Schema.Struct({ ...BotVoice.fields, aloud: Flag }),
				"SELECT bot, voice, speed, aloud FROM bot_voices WHERE person = ? ORDER BY bot",
				emailOf(person),
			).map((row) => ({ ...row, aloud: row.aloud === 1 })),
		/** A bot that is removed, or a person who left, leaves no mute and no voice behind. */
		dropChoicesOf: (gone: { readonly bot: string } | { readonly person: string }): void => {
			if ("bot" in gone) {
				sql.run("DELETE FROM bot_mutes WHERE bot = ?", gone.bot)
				sql.run("DELETE FROM bot_voices WHERE bot = ?", gone.bot)
			} else {
				sql.run("DELETE FROM bot_mutes WHERE person = ?", emailOf(gone.person))
				sql.run("DELETE FROM bot_voices WHERE person = ?", emailOf(gone.person))
			}
		},
		/**
		 * What a chat has used so far, as its host counts it: a total, so it only grows, and a
		 * count that is not more than the one kept changes nothing (and wakes no screen).
		 */
		used: (id: string, tokens: number) => {
			if (!Number.isSafeInteger(tokens) || tokens <= 0) {
				return
			}
			const before = rows(
				sql,
				Schema.Struct({ tokens: Schema.Int }),
				"SELECT tokens FROM code_sessions WHERE id = ? AND bot IS NOT NULL",
				id,
			)[0]
			if (before === undefined || before.tokens >= tokens) {
				return
			}
			sql.run("UPDATE code_sessions SET tokens = ? WHERE id = ?", tokens, id)
			beat()
		},
		/**
		 * Chats left at work that nothing else looks after, oldest first: their run began, they
		 * last moved at or before `before`, and kira did not wake them (one it woke is asked after
		 * until its person is told). A chat's open page keeps its standing as it follows the run;
		 * with the page closed, only asking the host can say its turn is over. One whose turn is to
		 * be stopped is among them whenever it moved, and while it waits for a yes too.
		 */
		atWork: (before: number, take = 20): ReadonlyArray<ChatAtWork> =>
			rows(
				sql,
				Schema.Struct({
					chat: Schema.String,
					run: Schema.String,
					movedAt: Schema.Int,
					bot: Schema.String,
					person: Schema.String,
					paused: Flag,
					over: Flag,
					putAway: Flag,
				}),
				`SELECT s.id AS chat, s.checkfu AS run, s.updated_at AS movedAt, s.bot AS bot, s.owner AS person, (b.paused = 1 OR b.connected = 0) AS paused,
					${isOver("s.owner")} AS over, ${isPutAway("s")} AS putAway
				FROM code_sessions s JOIN bots b ON b.id = s.bot JOIN hosted_bots h ON h.bot = s.bot
				WHERE s.bot IS NOT NULL AND s.standing IN ('working', 'waiting') AND s.checkfu IS NOT NULL AND s.woken_at IS NULL
				AND ((s.standing = 'working' AND s.updated_at <= ?) OR ${isHalted("s")})
				ORDER BY s.updated_at, s.id LIMIT ?`,
				before,
				take,
			).map((row) => ({
				...row,
				paused: row.paused === 1,
				over: row.over === 1,
				putAway: row.putAway === 1,
			})),
		/**
		 * Chats that wait on their person for what only the host holds, the longest first. One on a
		 * machine of its person's is kept by the machine, and what is to be stopped by `atWork`.
		 */
		waitingThere: () =>
			rows(
				sql,
				Schema.Struct({ chat: Schema.String, run: Schema.String, movedAt: Schema.Int }),
				`SELECT s.id AS chat, s.checkfu AS run, s.updated_at AS movedAt
				FROM code_sessions s JOIN bots b ON b.id = s.bot JOIN hosted_bots h ON h.bot = s.bot
				WHERE s.bot IS NOT NULL AND s.standing = 'waiting' AND s.checkfu IS NOT NULL AND s.machine IS NULL
				AND b.connected = 1 AND NOT ${isHalted("s")}
				ORDER BY s.updated_at, s.id`,
			),
		/**
		 * The agent and vault on the host a bot runs as, once the host made it: what an automation of
		 * its runs its agent steps as, so they work in kira with its door key. Null for a bot that
		 * connects from outside, or one not made yet.
		 */
		onHost: (bot: string): { readonly agent: string; readonly vault: string } | null =>
			rows(
				sql,
				Schema.Struct({ agent: Schema.String, vault: Schema.String }),
				"SELECT agent, vault FROM hosted_bots WHERE bot = ? AND agent IS NOT NULL AND vault IS NOT NULL",
				bot,
			)[0] ?? null,
		/**
		 * The bot's chat a host session is, and whose it is: undefined for a session that is no bot's chat
		 * (a coding session, an automation step) or has not been kept yet.
		 */
		chatOnSession: (
			session: string,
		):
			| {
					readonly chat: string
					readonly bot: string
					readonly person: string
					readonly asideOf: string | null
					/** it works with its person's own things (`code_sessions.personal`) */
					readonly personal: boolean
			  }
			| undefined => {
			const [found] = rows(
				sql,
				Schema.Struct({
					chat: Schema.String,
					bot: Schema.String,
					person: Schema.String,
					asideOf: Schema.NullOr(Schema.String),
					personal: Flag,
				}),
				"SELECT id AS chat, bot, owner AS person, aside_of AS asideOf, personal FROM code_sessions WHERE checkfu = ? AND bot IS NOT NULL",
				session,
			)
			return found === undefined ? undefined : { ...found, personal: found.personal === 1 }
		},
		/**
		 * The host sessions of a bot's chats, its person's and its teammates', newest first, as far back as
		 * `since`: those a change to the bot's agent has still to reach. Archived ones too, for a link to one writes to it again.
		 * Never a side question's: it keeps the tools it was asked with, which only read.
		 */
		sessionsOf: (bot: string, since: number, take: number): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ run: Schema.String }),
				`SELECT checkfu AS run FROM code_sessions
				WHERE bot = ? AND checkfu IS NOT NULL AND machine IS NULL AND aside_of IS NULL AND updated_at >= ?
				ORDER BY updated_at DESC LIMIT ?`,
				bot,
				since,
				take,
			).map((row) => row.run),
		/**
		 * The vault a person's chats with a bot run under, with the bot's agent: the bot's own for its person,
		 * a teammate's own for a teammate, never the owner's. Null while there is none yet.
		 */
		vaultFor: (
			bot: string,
			person: string,
		): { readonly agent: string; readonly vault: string } | null => {
			const owner = row(bot)
			const agent = rows(
				sql,
				Schema.Struct({ agent: Schema.String }),
				"SELECT agent FROM hosted_bots WHERE bot = ? AND agent IS NOT NULL",
				bot,
			)[0]?.agent
			if (owner === undefined || agent === undefined) {
				return null
			}
			if (owner.owner === emailOf(person)) {
				return owner.vault === null ? null : { agent, vault: owner.vault }
			}
			const vault = rows(
				sql,
				Schema.Struct({ vault: Schema.String }),
				"SELECT vault FROM hosted_bot_keys WHERE bot = ? AND person = ? AND vault IS NOT NULL AND key_digest IS NOT NULL",
				bot,
				emailOf(person),
			)[0]?.vault
			return vault === undefined ? null : { agent, vault }
		},
		/**
		 * Where a run reaches the door: the address last seen, since a tunnel or a domain changes after
		 * a bot is made; before any was, the bot's own. Null where neither is known.
		 */
		doorOf: (bot: string): string | null => doorSeen() ?? live(bot)?.door ?? null,
		/**
		 * The workspace's door address, as any request through the door last said: what an automation
		 * with no bot of its own uses to reach kira. Null until a request has said.
		 */
		doorSeen: (): string | null => doorSeen(),
		/** That address, said again: kept in the workspace's settings, one row. */
		seenDoor: (url: string): void => {
			sql.run(
				"INSERT INTO settings (name, value) VALUES ('door_url', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
				url,
			)
		},
		/** When the next side question is put away; null with none kept. */
		asideEnds: (): number | null => {
			const [oldest] = rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				"SELECT MIN(updated_at) AS at FROM code_sessions WHERE aside_of IS NOT NULL AND archived = 0",
			)
			const at = oldest?.at ?? null
			return at === null ? null : at + ASIDE_KEPT_MS
		},
		/** Puts away the side questions nothing was said in for a week: a link still opens each. */
		endAsides: (at: number): void => {
			sql.run(
				"UPDATE code_sessions SET archived = 1 WHERE aside_of IS NOT NULL AND archived = 0 AND updated_at <= ?",
				at - ASIDE_KEPT_MS,
			)
		},
		/** Its person said something more: the chat moves to the top. */
		touched: (id: string, at: number) => {
			sql.run("UPDATE code_sessions SET updated_at = ? WHERE id = ? AND bot IS NOT NULL", at, id)
		},

		/** Its person's own words went to the conversation, and none since: the bot may work in their folders. */
		spoke,
		/**
		 * Words are on their way to a run, whoever's: they are not its person's until `spoke` says so. One
		 * its person had left for a new conversation goes on with them, as any other chat.
		 */
		wordGoes: (run: string): void => {
			sql.run(
				`UPDATE code_sessions SET person_spoke_at = NULL, main = CASE WHEN main = 0 THEN NULL ELSE main END
				WHERE checkfu = ? AND bot IS NOT NULL AND (person_spoke_at IS NOT NULL OR main = 0)`,
				run,
			)
		},
	}
}
export type HostedBots = ReturnType<typeof makeHostedBots>
