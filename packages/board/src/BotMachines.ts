import { Schema } from "effect"
import { engineOf, machineRun } from "./BotEngine.ts"
import type { BotEngine } from "./BotEngine.ts"
import { USED_BY_OTHERS } from "./BotReach.ts"
import { BotId } from "./Bots.ts"
import { NEVER_BEGUN } from "./CodeFeed.ts"
import type { AskOnMachine } from "./CodeFeed.ts"
import { AskWhole, CodeEvent } from "./CodeFeed.ts"
import { appliedOf } from "./HostedBotTypes.ts"
import { noBotOn } from "./MachineArranging.ts"
import { SessionState } from "./MachineWords.ts"
import { DOES_WORK } from "./People.ts"
import { refusal } from "./Refused.ts"
import { keepEvents } from "./SessionEvents.ts"
import { Flag, any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Email } from "./Values.ts"

// A bot whose person runs it on a computer of theirs (BotEngine.ts). Its conversation is a bot's chat
// like any other, private to that person, whose row also names the machine and the tool there. Every
// read of a coding session leaves out a bot's chats, so what a machine may ask and say of one is here,
// and holds only while `OPEN` does.

/**
 * What a machine may run and a key may open: a conversation of a bot with its own person, on that
 * person's own machine, while the bot is still set to run there. `s` is the conversation, `m` its
 * machine, `h` and `b` its bot. Every way of ending it ends this at once: the machine revoked, the bot
 * retired or paused or moved, the conversation put away, its person removed.
 */
const HERE = `s.bot IS NOT NULL AND s.machine IS NOT NULL AND s.failure IS NULL
	AND s.state IS NOT 'ended' AND m.revoked_at IS NULL AND m.owner = s.owner
	AND b.connected = 1 AND b.paused = 0 AND b.owner = s.owner AND NOT ${USED_BY_OTHERS}
	AND json_extract(h.engine, '$.machine') = s.machine AND json_extract(h.engine, '$.tool') = s.agent
	AND ${DOES_WORK("s.owner")}`
const OPEN = `${HERE} AND s.archived = 0`
const FROM = `code_sessions s JOIN machines m ON m.id = s.machine
	JOIN hosted_bots h ON h.bot = s.bot JOIN bots b ON b.id = s.bot`

/** The coding tools a machine says can run a bot, by their ids; null until it has said. */
const ForBots = Schema.NullOr(Schema.fromJsonString(Schema.Array(Schema.String)))

/** How long a task's conversation waits for its machine before that time is skipped. */
export const MACHINE_AWAY_MOST = 60 * 60_000
/** What a conversation says that was over before its agent began. */
const CLOSED = "Its bot no longer runs there. Try again to start it where the bot runs now."
/** Why such a time did not run, as its run says it. */
export const MACHINE_AWAY = "its machine was away"
/** Why a time whose conversation never began did not run, when its bot was moved or its machine disconnected first. */
const NO_LONGER_THERE = "its bot no longer ran on that machine"
/** Whether a turn is over with this: one that rests on its person's yes is not. */
const restsAt = ({ type, text }: CodeEvent): boolean =>
	type === "session.status_terminated" ||
	(type === "session.status_idle" && text !== "requires_action")

/** Why a turn ended short of its answer, where the agent said nothing of it. */
const CUT_OFF = "The connector on its machine was started again in the middle of it."
const STOPPED_THERE = "It ended on that machine before it was done."
const NOT_SAID = "Its agent stopped on that machine, and did not say why."
/** What one says when its machine was asked to take it, and never said whether it did. */
export const MACHINE_NOT_KNOWN = "its machine did not say whether it took it"

const MachineChat = Schema.Struct({
	id: Schema.String,
	bot: BotId,
	person: Email,
	title: Schema.String,
	agent: Schema.String,
	agentName: Schema.NullOr(Schema.String),
	/** its own id once its agent began; until then `prompt` is what to ask first */
	terminal: Schema.NullOr(Schema.String),
	state: Schema.NullOr(SessionState),
	prompt: Schema.String,
	/** the place of the last event kept of it */
	lastSeq: Schema.Int,
})
type MachineChat = typeof MachineChat.Type
const COLUMNS = `s.id, s.bot, s.owner AS person, s.title, s.agent, s.agent_name AS agentName, s.terminal, s.state, s.prompt,
	(SELECT COALESCE(MAX(seq), 0) FROM session_events WHERE session = s.id) AS lastSeq`

/** What a conversation's agent stopped to ask its person, and the ways it can be answered. */
export interface MachineAsk {
	/** the call it is about */
	readonly call: string
	/** the ask, as its machine names it */
	readonly ask: string
	/** its title with what may be a secret taken out: it is told in tasks and notices, which stay */
	readonly tool: string
	/** all that a yes would run */
	readonly input: string
	/** where a yes would do it */
	readonly on: AskOnMachine
	/** the way that says yes to this once, and the one that says no; null where its agent has none */
	readonly yes: string | null
	readonly no: string | null
}

/** Whose a folder on a person's machine is: their bot's name, and whether it is still set to run there. */
interface FolderOwner {
	readonly name?: string
	readonly here?: true
}

/** How a conversation's turn stands, by what its machine last said. */
interface MachineTurn {
	readonly state: SessionState | null
	readonly at: number | null
	readonly said: string | null
	/** what it said since it was last spoken to */
	readonly answer: string | null
	/** why the turn ended short of its answer; null for one at work, or that came to its end */
	readonly cut: string | null
	/** the place of the end of its last turn */
	readonly ended: number | null
}

/** What files sent to a bot on a machine are refused with: what a person uploads is on the agent service. */
export const NO_FILES_THERE =
	"Files can't be sent to a bot that runs on your own machine yet. Say it in words, or run the bot on the agent service."

/** How many of the newest events are read for what an agent asks. */
const ASKS_READ = 200

const NEVER_BEGAN = ["user.message", "session.error", "session.status_idle"]
/** Whether these say only words that waited and were never read, each with an end of its own. */
const neverBegun = (events: ReadonlyArray<CodeEvent>): boolean =>
	events.length > 0 &&
	events.length % NEVER_BEGAN.length === 0 &&
	events.every(
		({ type, kind }, at) =>
			type === NEVER_BEGAN[at % NEVER_BEGAN.length] &&
			(type !== "session.error" || kind === NEVER_BEGUN),
	)

export const makeBotMachines = (sql: Sql, beat: () => void) => {
	const engine = (bot: string): BotEngine | null =>
		engineOf(
			rows(
				sql,
				Schema.Struct({ engine: Schema.NullOr(Schema.String) }),
				"SELECT engine FROM hosted_bots WHERE bot = ?",
				bot,
			)[0]?.engine ?? null,
		)

	/** Why this person can't have a bot of theirs run there, as a run says it and in full; null when they can. */
	const refused = (
		{ machine, tool, name }: BotEngine,
		person: string,
	): { readonly why: string; readonly words: string } | null => {
		const [found] = rows(
			sql,
			Schema.Struct({ name: Schema.String, revoked: Flag, runs: Flag, tools: ForBots }),
			`SELECT name, revoked_at IS NOT NULL AS revoked, runs_bots AS runs, for_bots AS tools FROM machines
			WHERE id = ? AND owner = ?`,
			machine,
			person,
		)
		if (found === undefined) {
			return {
				why: "its machine is not its person's",
				words: "A bot runs on a machine of its own person's, and on no one else's.",
			}
		}
		if (found.revoked === 1) {
			return {
				why: "its machine is no longer connected to kira",
				words: `${found.name} is no longer connected to kira. Pick where this bot runs on its page.`,
			}
		}
		if (found.runs === 0) {
			return {
				why: "the connector on its machine is too old to run a bot",
				words: `The connector on ${found.name} can't run a bot yet. Update it there, then try again.`,
			}
		}
		return found.tools === null || found.tools.includes(tool)
			? null
			: { why: "its coding tool isn't known to ask first", words: noBotOn(name) }
	}

	/**
	 * Ends the conversations on machines these are: nothing they held opens anything after. One kira woke
	 * its bot in is still to be told of: what was cut off (`turn`), or the time that never began (`overdue`).
	 */
	const close = (where: "bot" | "machine", id: string): void => {
		sql.run(
			`UPDATE code_sessions SET state = 'ended', standing = CASE WHEN standing IS NULL THEN NULL ELSE 'idle' END,
				failure = CASE WHEN checkfu IS NULL AND woken_at IS NULL THEN COALESCE(failure, ?1) ELSE failure END,
				key_digest = NULL, main = NULL
			WHERE bot IS NOT NULL AND machine IS NOT NULL AND state IS NOT 'ended' AND ${where} = ?2`,
			CLOSED,
			id,
		)
		beat()
	}

	const open = (chat: string, machine: string): MachineChat | undefined =>
		rows(
			sql,
			MachineChat,
			`SELECT ${COLUMNS} FROM ${FROM} WHERE s.id = ? AND s.machine = ? AND ${OPEN}`,
			chat,
			machine,
		)[0]

	/**
	 * Whether a machine may still say this of a conversation put away: the end of the turn that was at
	 * work then, or the words that waited and that its agent never read. No turn begins in one.
	 */
	const lastSaid = (chat: string, machine: string, events: ReadonlyArray<CodeEvent>): boolean => {
		const [stands] = rows(
			sql,
			Schema.Struct({ payload: Schema.fromJsonString(CodeEvent) }),
			`SELECT e.payload FROM session_events e WHERE e.session = ?1
				AND e.type IN ('user.message', 'session.status_running', 'session.status_idle', 'session.status_terminated')
				AND EXISTS (SELECT 1 FROM ${FROM} WHERE s.id = ?1 AND s.machine = ?2 AND s.archived = 1 AND ${HERE})
			ORDER BY e.seq DESC LIMIT 1`,
			chat,
			machine,
		)
		return stands !== undefined && (!restsAt(stands.payload) || neverBegun(events))
	}

	return {
		engine,

		/** Which of its coding tools a machine says can run a bot, each time it says how it is set up. */
		saidForBots: (machine: string, tools: ReadonlyArray<string>): void => {
			sql.run(
				"UPDATE machines SET for_bots = ?1 WHERE id = ?2 AND for_bots IS NOT ?1",
				JSON.stringify(tools),
				machine,
			)
		},

		/** Whose folder on a person's machine this is: their bot's name, and whether it is still set to run there. */
		folderOf: (bot: string, machine: string, person: string): FolderOwner => {
			const [found] = rows(
				sql,
				Schema.Struct({
					name: Schema.String,
					live: Flag,
					engine: Schema.NullOr(Schema.String),
				}),
				`SELECT h.name, b.connected AS live, h.engine FROM hosted_bots h JOIN bots b ON b.id = h.bot
				WHERE h.bot = ? AND b.owner = ?`,
				bot,
				person,
			)
			if (found === undefined) {
				return {}
			}
			return found.live === 1 && engineOf(found.engine)?.machine === machine
				? { name: found.name, here: true }
				: { name: found.name }
		},

		/**
		 * A bot is moved, to a machine of its person's or back to the service: refused where it can't
		 * run, and what it began on a machine before is over, its keys with it.
		 */
		moved: (bot: string, to: string | null): void => {
			const on = engineOf(to)
			if (on !== null) {
				const [found] = rows(
					sql,
					Schema.Struct({ owner: Email, shared: Flag }),
					`SELECT b.owner, ${USED_BY_OTHERS} AS shared FROM hosted_bots h JOIN bots b ON b.id = h.bot WHERE h.bot = ?`,
					bot,
				)
				if (found === undefined) {
					throw refusal("NotFound")
				}
				if (found.shared === 1) {
					throw refusal(
						"BadInput",
						"It is shared, and no teammate's words go to your machine. Stop sharing it first.",
					)
				}
				const no = refused(on, found.owner)
				if (no !== null) {
					throw refusal("BadInput", no.words)
				}
			}
			close("bot", bot)
		},

		/** Why its person's tasks can't go to a bot on a machine now, as a run says it; null when they can. */
		cannot: (bot: string, person: string): string | null => {
			const on = engine(bot)
			return on === null ? null : (refused(on, person)?.why ?? null)
		},

		/**
		 * Puts a conversation just made on the machine its bot runs on, if it runs on one. Only for one
		 * its person began, or a task of theirs: every other is left as it is, and runs on the service.
		 */
		begin: (chat: string, bot: string, person: string): void => {
			const on = engine(bot)
			if (on === null) {
				return
			}
			const no = refused(on, person)
			if (no !== null) {
				throw refusal("BadInput", no.words)
			}
			sql.run(
				`UPDATE code_sessions SET machine = ?, harness = 'acp', agent = ?, agent_name = ?, tools = 1
				WHERE id = ? AND bot = ? AND owner = ? AND checkfu IS NULL AND starting IS NULL AND aside_of IS NULL`,
				on.machine,
				on.tool,
				on.name,
				chat,
				bot,
				person,
			)
		},

		/**
		 * One that never began is to be tried again: it is taken off the machine it waited for, and
		 * begins where its bot runs now. Answers whether it was one.
		 */
		unplaced: (chat: string): boolean => {
			const found = any(
				sql,
				"SELECT 1 FROM code_sessions WHERE id = ? AND bot IS NOT NULL AND machine IS NOT NULL AND checkfu IS NULL",
				chat,
			)
			if (found) {
				sql.run("DELETE FROM session_events WHERE session = ?", chat)
				sql.run(
					`UPDATE code_sessions SET machine = NULL, harness = 'pi', agent = NULL, agent_name = NULL, tools = 0,
						state = NULL, key_digest = NULL WHERE id = ?`,
					chat,
				)
			}
			return found
		},

		/** Its person had the keys of a bot on their machine forgotten: what it began there is over. */
		closeOf: (bot: string): void => close("bot", bot),
		/** A machine was revoked. */
		closeOn: (machine: string): void => close("machine", machine),

		/** The conversations a machine is to run now, the oldest first. */
		onMachine: (machine: string): ReadonlyArray<MachineChat> =>
			rows(
				sql,
				MachineChat,
				`SELECT ${COLUMNS} FROM ${FROM} WHERE s.machine = ? AND m.runs_bots = 1 AND ${OPEN}
				ORDER BY s.created_at, s.id`,
				machine,
			),

		/** Those of every machine, and whether each has begun: what the server keeps the machines level with. */
		live: (): ReadonlyArray<{
			readonly session: string
			readonly machine: string
			readonly terminal: string | null
		}> =>
			rows(
				sql,
				Schema.Struct({
					session: Schema.String,
					machine: Schema.String,
					terminal: Schema.NullOr(Schema.String),
				}),
				`SELECT s.id AS session, s.machine, s.terminal FROM ${FROM} WHERE ${OPEN} ORDER BY s.created_at, s.id`,
			),

		/** A bot's conversation on this machine, while it may run there. */
		open,
		/** Whether a session of a machine's is a bot's conversation, open or over: none of it is a coding session's. */
		is: (chat: string, machine: string): boolean =>
			any(
				sql,
				"SELECT 1 FROM code_sessions WHERE id = ? AND machine = ? AND bot IS NOT NULL",
				chat,
				machine,
			),

		/** The machine a conversation is on and its bot, for its person's words to go there; undefined when it is over. */
		where: (chat: string): { readonly machine: string; readonly bot: string } | undefined =>
			rows(
				sql,
				Schema.Struct({ machine: Schema.String, bot: BotId }),
				`SELECT s.machine, s.bot FROM ${FROM} WHERE s.id = ? AND s.terminal IS NOT NULL AND ${OPEN}`,
				chat,
			)[0],

		/** The key its machine was given for a conversation, by its digest: the one before it opens nothing. */
		keyed: (chat: string, machine: string, digest: string): void => {
			if (open(chat, machine) === undefined) {
				throw refusal("NotFound", "This bot does not run on this machine now.")
			}
			sql.run("UPDATE code_sessions SET key_digest = ? WHERE id = ?", digest, chat)
		},

		/** The bot and person such a key opens the door for: the bot itself, as its key on the service does. */
		byKey: (keyDigest: string): { readonly bot: string; readonly person: string } | undefined =>
			rows(
				sql,
				Schema.Struct({ bot: BotId, person: Email }),
				`SELECT s.bot, s.owner AS person FROM ${FROM} WHERE s.key_digest = ? AND ${OPEN}`,
				keyDigest,
			)[0],

		/** Its agent began there: the conversation has its run, and what it was told of its bot is kept with it. */
		placed: (chat: string, machine: string, at: number): void => {
			const found = open(chat, machine)
			if (found === undefined) {
				throw refusal("NotFound", "This bot does not run on this machine now.")
			}
			if (found.terminal !== null) {
				return
			}
			const [bot] = rows(
				sql,
				Schema.Struct({ name: Schema.String, instructions: Schema.String }),
				"SELECT name, instructions FROM hosted_bots WHERE bot = ?",
				found.bot,
			)
			sql.run(
				`UPDATE code_sessions SET terminal = id, checkfu = ?, standing = 'working', stood_at = ?, updated_at = ?, made_with = ?
				WHERE id = ?`,
				machineRun(chat),
				at,
				at,
				appliedOf([], null, bot?.instructions ?? "", null, bot?.name),
				chat,
			)
			beat()
		},

		/** What its agent said, as its machine says it. */
		said: (chat: string, machine: string, events: ReadonlyArray<CodeEvent>): void => {
			// whole or not at all: the connector counts what is taken as kept, so what was cut from it would
			// be lost, and a turn its person had left waiting may have begun there while it was away
			if (open(chat, machine) === undefined && !lastSaid(chat, machine, events)) {
				throw refusal("NotFound", "This bot does not run on this machine now.")
			}
			keepEvents(sql, chat, events)
		},

		/** How the agent of a conversation that began stands, as its machine says. Ended, its key opens nothing. */
		stood: (chat: string, state: SessionState, at: number): void => {
			sql.run(
				`UPDATE code_sessions SET state = ?1, stood_at = ?2,
					key_digest = CASE WHEN ?1 = 'ended' THEN NULL ELSE key_digest END
				WHERE id = ?3 AND bot IS NOT NULL AND machine IS NOT NULL AND terminal IS NOT NULL AND state IS NOT 'ended'`,
				state,
				at,
				chat,
			)
			beat()
		},

		/** Why the agent of a conversation that never began could not start, as its machine said it. */
		whyNotStarted: (chat: string): string =>
			rows(
				sql,
				Schema.Struct({ payload: Schema.fromJsonString(CodeEvent) }),
				`SELECT payload FROM session_events WHERE session = ? AND type = 'session.status_terminated'
				ORDER BY seq DESC LIMIT 1`,
				chat,
			)[0]?.payload.text ?? "Its agent could not be started on that machine.",

		/** How a conversation's turn stands, by what its machine last said. */
		turn: (chat: string): MachineTurn => {
			const [found] = rows(
				sql,
				Schema.Struct({
					state: Schema.NullOr(SessionState),
					at: Schema.NullOr(Schema.Int),
					said: Schema.NullOr(Schema.String),
					answer: Schema.NullOr(Schema.String),
					ended: Schema.NullOr(Schema.Int),
					wrong: Schema.NullOr(Schema.String),
					rested: Schema.NullOr(Schema.String),
				}),
				`WITH spoken AS (SELECT COALESCE(MAX(seq), 0) AS seq FROM session_events
					WHERE session = ?1 AND type = 'user.message')
				SELECT state, stood_at AS at,
					(SELECT json_extract(payload, '$.text') FROM session_events
						WHERE session = ?1 AND type = 'agent.message' ORDER BY seq DESC LIMIT 1) AS said,
					(SELECT json_extract(payload, '$.text') FROM session_events
						WHERE session = ?1 AND type = 'agent.message' AND json_extract(payload, '$.text') <> ''
							AND seq > (SELECT seq FROM spoken) ORDER BY seq DESC LIMIT 1) AS answer,
					(SELECT json_extract(payload, '$.text') FROM session_events
						WHERE session = ?1 AND type IN ('session.error', 'session.status_terminated')
							AND seq > (SELECT seq FROM spoken) ORDER BY seq DESC LIMIT 1) AS wrong,
					(SELECT json_extract(payload, '$.text') FROM session_events
						WHERE session = ?1 AND type = 'session.status_idle'
							AND seq > (SELECT seq FROM spoken) ORDER BY seq DESC LIMIT 1) AS rested,
					(SELECT MAX(seq) FROM session_events WHERE session = ?1 AND type = 'session.status_idle') AS ended
				FROM code_sessions WHERE id = ?1 AND bot IS NOT NULL AND machine IS NOT NULL`,
				chat,
			)
			if (found === undefined) {
				return { state: "ended", at: null, said: null, answer: null, cut: null, ended: null }
			}
			const { wrong, rested, ...stands } = found
			const state = any(sql, `SELECT 1 FROM ${FROM} WHERE s.id = ? AND ${OPEN}`, chat)
				? found.state
				: "ended"
			const cut =
				wrong !== null
					? wrong.trim() || NOT_SAID
					: rested === "interrupted"
						? CUT_OFF
						: state === "ended" && rested === null
							? STOPPED_THERE
							: null
			return { ...stands, state, cut }
		},

		/** The calls its agent waits on its person for, the oldest first; none while it does not wait. */
		asks: (chat: string): ReadonlyArray<MachineAsk> => {
			const machine = rows(
				sql,
				Schema.Struct({ name: Schema.String }),
				`SELECT m.name FROM code_sessions s JOIN machines m ON m.id = s.machine
				WHERE s.id = ? AND s.bot IS NOT NULL AND s.state = 'waiting'`,
				chat,
			)[0]?.name
			if (machine === undefined) {
				return []
			}
			const answered = new Set<string>()
			const found: Array<MachineAsk> = []
			for (const { payload, whole } of rows(
				sql,
				Schema.Struct({
					payload: Schema.fromJsonString(CodeEvent),
					whole: Schema.NullOr(Schema.fromJsonString(AskWhole)),
				}),
				`SELECT payload, whole FROM session_events WHERE session = ?
					AND type IN ('user.message', 'user.tool_confirmation', 'agent.tool_use', 'session.status_terminated')
				ORDER BY seq DESC LIMIT ?`,
				chat,
				ASKS_READ,
			)) {
				if (payload.type === "user.message" || payload.type === "session.status_terminated") {
					break
				}
				if (payload.toolId === null) {
					continue
				}
				if (payload.type === "user.tool_confirmation") {
					answered.add(payload.toolId)
				} else if (payload.gate === "asked" && payload.ask && !answered.has(payload.toolId)) {
					const { id, choices, folder } = payload.ask
					found.push({
						call: payload.toolId,
						ask: id,
						tool: payload.tool ?? "a tool",
						input: whole?.input ?? payload.text,
						on: { machine, kind: payload.kind ?? "other", folder: folder ?? null },
						yes: choices.find(({ kind }) => kind === "allow_once")?.id ?? null,
						no: choices.find(({ kind }) => kind.startsWith("reject"))?.id ?? null,
					})
				}
			}
			return found.toReversed()
		},

		/** The tokens it has used, on its person's own plan. */
		used: (chat: string): number =>
			rows(
				sql,
				Schema.Struct({ tokens: Schema.Int }),
				`SELECT COALESCE(SUM(json_extract(payload, '$.spent.input') + json_extract(payload, '$.spent.output')
					+ json_extract(payload, '$.spent.cached')), 0) AS tokens FROM session_events WHERE session = ?`,
				chat,
			)[0]?.tokens ?? 0,

		/** Conversations of tasks that never began and won't: each is to be skipped, and why. */
		overdue: (now: number): ReadonlyArray<{ readonly chat: string; readonly why: string }> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String, closed: Flag }),
				`SELECT id, state IS 'ended' AS closed FROM code_sessions WHERE bot IS NOT NULL AND machine IS NOT NULL
					AND checkfu IS NULL AND failure IS NULL AND woken_at IS NOT NULL
					AND (state IS 'ended' OR created_at <= ?) LIMIT 50`,
				now - MACHINE_AWAY_MOST,
			).map(({ id, closed }) => ({
				chat: id,
				why: closed === 1 ? NO_LONGER_THERE : MACHINE_AWAY,
			})),
		/** When the next of them is; null with none waiting. */
		overdueAt: (): number | null =>
			rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				`SELECT MIN(created_at + CASE WHEN state IS 'ended' THEN 0 ELSE ? END) AS at FROM code_sessions
				WHERE bot IS NOT NULL AND machine IS NOT NULL AND checkfu IS NULL AND failure IS NULL
					AND woken_at IS NOT NULL`,
				MACHINE_AWAY_MOST,
			)[0]?.at ?? null,
	}
}
export type BotMachines = ReturnType<typeof makeBotMachines>
