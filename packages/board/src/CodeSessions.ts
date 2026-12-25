import { leftOutIn, leftOutText } from "./ToolServers.ts"
import {
	SessionPlace,
	SessionWork,
	SHOWN_MOST,
	TerminalAddress,
	saidBeside,
	StandingDetail,
	AgentBegins,
} from "./MachineWords.ts"
import { CodeEvent } from "./CodeFeed.ts"
import { after, soFar } from "./SoFar.ts"
import { FILES_BACK, writeFilesBack } from "./FilesBack.ts"
import { SETTING, writeSetting } from "./SettingChanged.ts"
import type { SettingChanged } from "./SettingChanged.ts"
import { MachineId } from "./Machines.ts"
import type { FilesBack } from "./FilesBack.ts"
import type { Lead } from "./CodeHelpers.ts"
import type { AgentOptions, SessionShown } from "./MachineWords.ts"
import { Option, Schema } from "effect"
import type { Machines } from "./Machines.ts"
import { personOnly } from "./People.ts"
import { reposGiven, writeRepos } from "./ProjectRepos.ts"
import type { Records } from "./Records.ts"
import type { SessionBase } from "./SessionBase.ts"
import { refusal } from "./Refused.ts"
import type { LimitStop } from "./SpendLimits.ts"
import { CodeEffort, limitStopAfter, LIMIT_STOPPED, SpendLimit } from "./SpendLimits.ts"
import { trustOf } from "./SessionBase.ts"
import { startFrom } from "./StartFrom.ts"
import { isBefore } from "./Versions.ts"
import type { StartFrom } from "./StartFrom.ts"
import { keepWith, withAttached } from "./SentWith.ts"
import type { AttachedItem } from "./Attached.ts"
import { allOf, any, Flag, rows } from "./Sql.ts"
import type { Bind, Sql, Value } from "./Sql.ts"
import { personFor } from "./Values.ts"
import type { Actor, Page } from "./Values.ts"
import {
	CodeState,
	FileKept,
	HARNESS_LABELS,
	whereRuns,
	HELD_OVER,
	HOSTED_HARNESS,
	NewCodeSession,
	NewFork,
	NewHostedSession,
	START_FILES_KEPT,
	START_FILES_MOST,
	isAtRest,
	isLive,
	branchOf,
	heldTo,
	isGoing,
	isOver,
	startFailedWords,
	runIn,
	standingIn,
	titleOfPrompt,
} from "./CodeSessionTypes.ts"
import type {
	PatchOf,
	Steered,
	CodeSession,
	CodeSessionField,
	CodeSessionFilter,
	CodeSessionListed,
	CodeStanding,
	CodeStartFailed,
	EndedWhy,
	HostedStartFailed,
	LeewayWhileGoing,
} from "./CodeSessionTypes.ts"
import {
	ASLEEP_AFTER,
	COLUMNS,
	DUE_SQL,
	HOSTED_SLOTS,
	ListedRow,
	RUNS_ON_THE_HOST,
	Row,
	STILL_THERE,
	Unsaid,
	WAITING_LOOKED_AT,
	WAITS_TO_START,
	codeSessionType,
	detailIn,
	optionsIn,
	ownedBy,
	readShown,
	readWork,
	seatOf,
	sessionOf,
	shownKey,
	writeBase,
	writeDetail,
	writeBeginsAs,
	writeOptions,
	writePlace,
	writeShown,
	writeWork,
} from "./CodeSessionRows.ts"

export * from "./CodeSessionTypes.ts"
export * from "./CodeSessionRows.ts"

/** The longest text one stored event keeps: a row stays well under a Durable Object's 2 MB value limit. */
export const EVENT_TEXT_MOST = 200_000
/** The most events one session keeps; the oldest go as newer ones come. */
export const SESSION_EVENTS_MOST = 20_000
/** The most events one read of a session's feed gives: the next read goes on from the last. */
export const EVENTS_PAGE = 500
/** The first connector that gives a session a worktree of each of several repositories. */
const REPOS_CONNECTOR = "0.2.2"
/** Why a session of several repositories can't run on a machine, in words; null where it can. */
export const severalRefusedOn = (
	machine: { readonly name: string; readonly connector: string | null } | undefined,
): string | null =>
	isBefore(machine?.connector ?? "0.0.0", REPOS_CONNECTOR)
		? `kira's connector on ${machine?.name ?? "that machine"} is too old to work on several repositories. Update it there, or leave the project's other repositories out of this session.`
		: null

/** The most events a conversation is told again from: the newest, far past what its words have room for. */
const SO_FAR_EVENTS = 2000
/** What a session leaves behind that goes with it when it is purged, each keyed by its session. */
const PURGED_WITH = [
	"said",
	"session_events",
	"code_says",
	"code_comments",
	"code_viewed",
	"code_waiting",
	"code_change_tells",
	"code_turn_costs",
	"side_costs",
	"bot_learned",
	"bot_model_moves",
	"bot_reviews",
	"bot_helpers",
	"code_script_runs",
	"chat_app_sessions",
] as const

/** Puts what a session (?1) cost in `deleted_costs`: each turn, as its run's where a run worked in it, and what kira asked a model for it. */
const KEEP_COSTS = `INSERT INTO deleted_costs (kind, purpose, project, automation, person, model, billed, micros, unpriced, input, output, cached, at, host)
	SELECT CASE WHEN run.automation IS NULL THEN 'session' ELSE 'automation' END, NULL, session.project, run.automation,
		COALESCE(run.for_person, session.owner), turn.model, turn.billed, turn.micros, turn.unpriced,
		turn.input, turn.output, turn.cached, turn.at, session.checkfu
	FROM code_turn_costs AS turn JOIN code_sessions AS session ON session.id = turn.session
		LEFT JOIN automation_runs AS run ON run.id = (
			SELECT spend.run FROM automation_run_spends AS spend WHERE spend.session = session.checkfu
			ORDER BY spend.run LIMIT 1
		)
	WHERE turn.session = ?1
	UNION ALL
	SELECT 'kira', side.purpose, session.project, NULL, session.owner, NULL, 'workspace', side.micros, side.unpriced,
		NULL, NULL, NULL, side.at, session.checkfu
	FROM side_costs AS side JOIN code_sessions AS session ON session.id = side.session
	WHERE side.session = ?1`

/** Who chose the title a session starts with: nobody yet, where it is its prompt's first line. */
const titledBy = (title: string, prompt: string | null): "prompt" | "person" =>
	prompt !== null && title === titleOfPrompt(prompt) ? "prompt" : "person"

/** The most a machine may say stayed of one deleted session. */
export const LEFT_BEHIND_MOST = 8

/**
 * What a deleted session's machine could not remove, for its person to let go: the session's
 * folder, which something else holds open; its branch, checked out in the person's own checkout at
 * `at`; or what was saved of it, under a name of kira's own in its repository.
 */
export const LeftBehind = Schema.Union([
	Schema.TaggedStruct("Folder", { path: Schema.String.check(Schema.isMaxLength(1024)) }),
	Schema.TaggedStruct("Branch", {
		name: Schema.String.check(Schema.isMaxLength(200)),
		at: Schema.String.check(Schema.isMaxLength(1024)),
	}),
	Schema.TaggedStruct("Saved", { name: Schema.String.check(Schema.isMaxLength(200)) }),
])
export type LeftBehind = typeof LeftBehind.Type

/** A deleted session whose machine said something of it stayed, as its workspace's page says so. */
export const SessionLeft = Schema.Struct({
	machine: MachineId,
	session: Schema.String.check(Schema.isMaxLength(200)),
	title: Schema.String,
	left: Schema.Array(LeftBehind).check(Schema.isMaxLength(LEFT_BEHIND_MOST)),
})
export type SessionLeft = typeof SessionLeft.Type

/**
 * How long kira waits before it asks a machine again that answered a forget and did not say all
 * was gone: its person has to let go of what stayed first.
 */
export const FORGET_AGAIN = 10 * 60_000

/** What a machine said stayed, as the column keeps it. */
const KeptLeft = Schema.fromJsonString(Schema.Array(LeftBehind))
const SessionOfForget = Schema.Struct({ session: Schema.String.check(Schema.isMaxLength(200)) })
const LeftRow = Schema.Struct({
	machine: MachineId,
	session: Schema.String.check(Schema.isMaxLength(200)),
	title: Schema.String,
	said: KeptLeft,
})

export const PromptWords = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(2),
	Schema.isMaxLength(80),
)
const PromptHit = Schema.Struct({ id: Schema.String, title: Schema.String, excerpt: Schema.String })
export const PromptMatches = Schema.Struct({ text: Schema.String, hits: Schema.Array(PromptHit) })

export const makeCodeSessions = (
	sql: Sql,
	records: Records,
	machines: Machines,
	said: (line: string) => void = () => {},
) => {
	const type = codeSessionType(sql)
	const read = (id: string): CodeSession | undefined => {
		const [row] = rows(
			sql,
			Row,
			`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions WHERE id = ? AND bot IS NULL`,
			id,
		)
		return row === undefined ? undefined : sessionOf(row)[0]
	}
	/** How a session's agent stands as its row keeps it, with what it asks. */
	const detailKept = (id: string): string | null =>
		rows(
			sql,
			Schema.Struct({ detail: Schema.NullOr(Schema.String) }),
			"SELECT standing_detail AS detail FROM code_sessions WHERE id = ? AND bot IS NULL",
			id,
		)[0]?.detail ?? null
	const existing = (id: string): CodeSession => {
		const session = read(id)
		if (session === undefined) {
			throw refusal("NotFound")
		}
		return session
	}
	/**
	 * The hosted sessions waiting to start, oldest first, shared out by free slots: a person
	 * has HOSTED_SLOTS runs going at most, and theirs past that are queued until one ends.
	 * Tending starts the ready ones; screens say which are queued. One walk, so both agree.
	 */
	const allot = (now?: number) => {
		const free = new Map<string, number>()
		const ready: Array<typeof Row.Type> = []
		const queued = new Set<string>()
		for (const row of rows(
			sql,
			Row,
			`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions WHERE ${WAITS_TO_START}
			ORDER BY created_at, id LIMIT ?`,
			WAITING_LOOKED_AT,
		)) {
			const left = free.get(row.owner) ?? HOSTED_SLOTS - slotsTaken(row.owner, now)
			free.set(row.owner, left - 1)
			if (left > 0) {
				ready.push(row)
			} else {
				queued.add(row.id)
			}
		}
		return { ready, queued }
	}

	/**
	 * How many of a person's runs are going on the host: ended or not yet started ones are not,
	 * and, given the time, nor is one asleep (idle for ASLEEP_AFTER). Without it none sleeps.
	 */
	const slotsTaken = (owner: string, now?: number): number =>
		rows(
			sql,
			Schema.Struct({ taken: Schema.Int }),
			`SELECT COUNT(*) AS taken FROM code_sessions WHERE owner = ? AND ${RUNS_ON_THE_HOST}
			AND (state IS NOT 'idle' OR updated_at > ?)`,
			owner,
			// no time given: nothing is old enough to be asleep
			now === undefined ? -1 : now - ASLEEP_AFTER,
		)[0]?.taken ?? 0
	const leftOutOf = (id: string): ReadonlyArray<string> =>
		leftOutIn(
			rows(
				sql,
				Schema.Struct({ off: Schema.NullOr(Schema.String) }),
				"SELECT servers_off AS off FROM code_sessions WHERE id = ?",
				id,
			)[0]?.off,
		)
	/**
	 * The session holding a seat now: not archived, not ended, not refused its start. A seat holds
	 * one session at a time (OneSessionPerSeat): asked again there, the bot reaches that one.
	 */
	const seated = (actor: Actor, askedIn: string | null): CodeSession | undefined => {
		const seat = seatOf(sql, actor, askedIn)
		if (seat === null) {
			return undefined
		}
		const [found] = rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			`SELECT id FROM code_sessions
			WHERE thread = ? AND asked_by = ? AND owner = ? AND bot IS NULL AND archived = 0
				AND state IS NOT 'ended' AND failure IS NULL AND start_failed IS NULL
			ORDER BY created_at DESC, id DESC LIMIT 1`,
			seat.thread,
			seat.askedBy,
			personFor(actor),
		)
		return found === undefined ? undefined : read(found.id)
	}
	/**
	 * The repositories a new session is given where its project has several and they were not all left
	 * out, as its row keeps them: a change of the project's moves no session. Someone else's code gets
	 * no other repository of the project's to read.
	 */
	const severalFor = (
		project: string | null,
		base: SessionBase | undefined,
		without: ReadonlyArray<string>,
	): string | null => {
		const [held] = rows(
			sql,
			Schema.Struct({
				repo: Schema.NullOr(Schema.String),
				base_branch: Schema.NullOr(Schema.String),
				more_repos: Schema.NullOr(Schema.String),
			}),
			"SELECT repo, base_branch, more_repos FROM projects WHERE id = ?",
			project,
		)
		const given = reposGiven(held ?? { repo: null }, without)
		if (given._tag === "Refused") {
			throw refusal("BadInput", given.why)
		}
		return given.repos.length < 2 || trustOf(base ?? null) === "foreign"
			? null
			: writeRepos(given.repos)
	}
	/** What a project gives its new sessions: a limit on what each spends, and how hard its agent thinks. */
	const givenBy = (project: string | null) =>
		rows(
			sql,
			Schema.Struct({ limit: Schema.NullOr(SpendLimit), effort: Schema.NullOr(CodeEffort) }),
			'SELECT spend_limit AS "limit", effort FROM projects WHERE id = ?',
			project,
		)[0] ?? { limit: null, effort: null }
	/**
	 * Whether something may be said to a session now, refused in words if not:
	 * only by its owner or their bot, only to one that has started and not ended.
	 */
	const sayable = (id: string, actor: Actor): void => {
		const found = existing(id)
		if (found.owner !== personFor(actor)) {
			throw refusal(
				"NotYours",
				"Only the person who started this session, or their bots, say anything to it.",
			)
		}
		if (found.archived) {
			throw refusal("Archived")
		}
		if (found.machine !== null) {
			if (whereRuns(found) !== "agent") {
				throw refusal("BadInput", "This session is a terminal: only its person types in it.")
			}
			if (!machines.of(found.owner).some((machine) => machine.id === found.machine)) {
				throw refusal("BadInput", "This session's machine is no longer connected.")
			}
			if (isOver(found.life) || found.endAskedAt !== null) {
				throw refusal("BadInput", "This session has ended.")
			}
			if (found.life._tag !== "Terminal") {
				throw refusal("BadInput", "This session has not started. Say it once it has.")
			}
			return
		}
		if (runIn(found.life) === null) {
			throw refusal("BadInput", "This session has no run yet. Say it once it has started.")
		}
		if (found.life._tag === "Ended") {
			throw refusal("BadInput", "This session has ended.")
		}
		if (found.limitStop !== null) {
			throw refusal("NotAllowedHere", LIMIT_STOPPED[found.limitStop])
		}
	}
	/** The session an agent may stop: one it started itself, for its person, that has begun and not ended. */
	const stoppable = (id: string, actor: Actor): CodeSession => {
		const found = existing(id)
		const made = records.history("code_session", id).find((line) => line.field === "created")
		if (found.owner !== personFor(actor) || made?.by !== actor.by) {
			throw refusal(
				"NotYours",
				"You stop only a session you started yourself. Its person stops any other on its page.",
			)
		}
		if (found.archived) {
			throw refusal("Archived")
		}
		if (isOver(found.life) || found.endAskedAt !== null) {
			throw refusal("BadInput", "This session has ended.")
		}
		if (!isGoing(found.life)) {
			throw refusal("BadInput", "This session has not started, so there is nothing to stop.")
		}
		return found
	}
	const keptOptions = (id: string): AgentOptions | null =>
		optionsIn(
			rows(
				sql,
				Schema.Struct({ options: Schema.NullOr(Schema.String) }),
				"SELECT agent_options AS options FROM code_sessions WHERE id = ?",
				id,
			)[0]?.options ?? null,
		)
	/** A line of its history: its model, or something else its agent lets be set, is another now. */
	const setOtherwise = (id: string, set: SettingChanged, actor: Actor) => {
		records.noted(
			"code_session",
			id,
			SETTING,
			null,
			writeSetting(set),
			actor,
			`setting:${id}:${records.history("code_session", id).length}`,
		)
	}
	/** A fact about a hosted session's run, recorded once: what the host said. */
	const learned = (
		id: string,
		field: "checkfu" | "failure",
		to: string,
		actor: Actor,
		key: string,
	) =>
		existing(
			records.once(key, () => {
				const session = existing(id)
				ownedBy(session.owner, actor)
				if (session.archived) {
					throw refusal("Archived")
				}
				if (session.machine !== null) {
					throw refusal("BadInput")
				}
				const run = runIn(session.life)
				if (run !== null) {
					if (field === "checkfu" && run === to) {
						return id
					}
					throw refusal("IdTaken", "This session's run has already started.")
				}
				// Every failed start is recorded, the same reason again too: each is an attempt.
				records.set("code_session", id, field, to, actor, key)
				if (field === "checkfu" && session.life._tag === "NotStarted") {
					records.set("code_session", id, "failure", null, actor, `${key}:cleared`)
				}
				return id
			}),
		)

	const lastSeq = (id: string) => {
		const [row] = rows(
			sql,
			Schema.Struct({ seq: Schema.Finite }),
			"SELECT COALESCE(MAX(seq), 0) AS seq FROM session_events WHERE session = ?",
			id,
		)
		return row?.seq ?? 0
	}

	/** What a session was told, as it began, of the one it goes on from; null for any other. */
	const toldOf = (id: string): string | null =>
		rows(
			sql,
			Schema.Struct({ told: Schema.NullOr(Schema.String) }),
			"SELECT so_far AS told FROM code_sessions WHERE id = ?",
			id,
		)[0]?.told ?? null
	/** What was said and done in a session on a machine up to a place, told in words (SoFar.ts). */
	const saidUntil = (id: string, at: number): string =>
		soFar(
			rows(
				sql,
				Schema.Struct({ payload: Schema.fromJsonString(CodeEvent) }),
				`SELECT payload FROM (
					SELECT seq, payload FROM session_events
					WHERE session = ? AND seq <= ? AND type IN ('user.message', 'agent.message', 'agent.tool_use')
					ORDER BY seq DESC LIMIT ?
				) ORDER BY seq`,
				id,
				at,
				SO_FAR_EVENTS,
			).map(({ payload }) => payload),
		)
	/**
	 * The session that has a session's branch now: the last that went on from it where it was, or itself.
	 * One deleted since is still who the branch is named for, so the one that went on from it is found.
	 */
	const branchHeldBy = (id: string): string | null =>
		rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			`WITH RECURSIVE held (id, step) AS (
				SELECT ?, 0
				UNION ALL
				SELECT next.id, held.step + 1 FROM code_sessions AS next
				JOIN held ON next.continues = held.id AND next.continues_here = 1
			) SELECT held.id AS id FROM held
			CROSS JOIN code_sessions AS kept ON kept.id = held.id AND kept.bot IS NULL
			ORDER BY held.step DESC LIMIT 1`,
			id,
		)[0]?.id ?? null
	const askEnd = (id: string, at: number): void => {
		records.beat()
		sql.run(
			"UPDATE code_sessions SET end_asked_at = ? WHERE id = ? AND machine IS NOT NULL AND end_asked_at IS NULL AND state IS NOT 'ended'",
			at,
			id,
		)
	}
	/**
	 * What a new session keeps of the one it goes on from: its conversation in words and where its work
	 * is, whether it takes over that one's folder, and where it begins otherwise. Refused where it can't
	 * go on from it. Null for a session that goes on from none.
	 */
	const goingOn = (
		session: { readonly after?: string; readonly project?: string | null | undefined },
		machine: string | null,
		/** what was said in it, when the agent service holds that: the server's to say, never a caller's word */
		hostWords: string | null,
		actor: Actor,
	) => {
		if (session.after === undefined) {
			return null
		}
		if (actor.kind !== "person") {
			throw refusal("PeopleOnly", "Only its person has another session go on from one.")
		}
		const first = existing(session.after)
		ownedBy(first.owner, actor)
		if (first.archived) {
			throw refusal("Archived")
		}
		if (!isAtRest(first.life)) {
			throw refusal(
				"BadInput",
				"That session is still at work. Stop it, or wait until it rests, and go on from it then.",
			)
		}
		if (branchHeldBy(first.id) !== first.id) {
			throw refusal(
				"BadInput",
				"Another session went on from that one already, in its folder. Go on from the newer one.",
			)
		}
		if ((session.project ?? null) !== first.project) {
			throw refusal("BadInput", "It goes on in the workspace that session is in.")
		}
		const here = machine !== null && first.machine === machine
		const said = hostWords ?? saidUntil(first.id, lastSeq(first.id))
		const [{ repo } = { repo: null }] = rows(
			sql,
			Schema.Struct({ repo: Schema.NullOr(Schema.String) }),
			"SELECT repo FROM projects WHERE id = ?",
			first.project,
		)
		const branch =
			first.place?._tag === "Worktree"
				? first.place.branch
				: first.machine === null && repo !== null
					? branchOf(first.id)
					: null
		return {
			first,
			here,
			told: [
				`The earlier session is ${JSON.stringify(first.title)} (${first.id}).${
					here || branch === null
						? ""
						: ` Its work was on the branch ${branch}. If that branch is on the repository and yours doesn't begin from it, begin from it. What was never pushed there is not with you.`
				}`,
				after(
					toldOf(first.id),
					// one that never got to work was still asked something
					said === "" && first.prompt !== null ? `Person: ${first.prompt}` : said,
				),
			]
				.filter((part) => part !== "")
				.join("\n\n"),
		}
	}
	/** The conversation from before kira that a session opened, and whether it works in its project's own folder. */
	const openedIn = (id: string) => {
		const [row] = rows(
			sql,
			Schema.Struct({ conversation: Schema.NullOr(Schema.String), inPlace: Flag }),
			"SELECT conversation, in_place AS inPlace FROM code_sessions WHERE id = ?",
			id,
		)
		return { conversation: row?.conversation ?? null, inPlace: row?.inPlace === 1 }
	}
	/**
	 * The session that has a conversation from before kira open already, which is the one to go to: two
	 * agents in one conversation would each lose what the other says. Null while none has. Refused where
	 * it can't be opened as asked.
	 */
	const holding = (session: NewCodeSession, actor: Actor): string | null => {
		if (session.conversation === undefined) {
			return null
		}
		if (actor.kind !== "person") {
			throw refusal("PeopleOnly", "Only its person brings a conversation of theirs into kira.")
		}
		if (
			session.agent === undefined ||
			(session.project ?? null) === null ||
			session.after !== undefined ||
			session.base !== undefined
		) {
			throw refusal(
				"BadInput",
				"A conversation goes on with the agent it was had with, in its workspace's folder as that is.",
			)
		}
		const [held] = rows(
			sql,
			Schema.Struct({ id: Schema.String, title: Schema.String, archived: Flag, ending: Flag }),
			`SELECT id, title, archived, end_asked_at IS NOT NULL AS ending FROM code_sessions
			WHERE machine = ? AND conversation = ? AND agent = ? AND state IS NOT 'ended'
			ORDER BY created_at DESC, id DESC LIMIT 1`,
			session.machine,
			session.conversation,
			session.agent,
		)
		if (held?.ending === 1) {
			throw refusal(
				"BadInput",
				"The session that has this conversation open is still ending. Try again once its machine has ended it.",
			)
		}
		// archived before its machine began it: there is nothing for the machine to end, so it stays as it is
		if (held?.archived === 1) {
			throw refusal(
				"BadInput",
				`This conversation is open in "${held.title}", which is archived. Restore that session to go on with it.`,
			)
		}
		return held?.id ?? null
	}
	/** Where a session begins that goes on from another: what was picked, else where that one began. */
	const baseAfter = (
		going: ReturnType<typeof goingOn>,
		project: string | null,
		picked: StartFrom | undefined,
	) =>
		// in its folder that is where it began; and with someone else's code in that conversation, none of
		// the project's access is given for it
		going !== null &&
		(going.here || picked === undefined || trustOf(going.first.base) === "foreign")
			? (going.first.base ?? undefined)
			: startFrom(sql, project, picked)
	/** Keeps on a new session which one it goes on from. In its folder, that one ends, and its pull requests are the new one's. */
	const keepGoing = (id: string, going: ReturnType<typeof goingOn>, actor: Actor) => {
		if (going === null) {
			return
		}
		sql.run(
			"UPDATE code_sessions SET continues = ?, continues_here = ?, so_far = ? WHERE id = ?",
			going.first.id,
			going.here ? 1 : 0,
			going.told,
			id,
		)
		if (going.here) {
			// one that worked in its project's own folder has no other to hand on
			sql.run(
				"UPDATE code_sessions SET in_place = (SELECT in_place FROM code_sessions WHERE id = ?) WHERE id = ?",
				going.first.id,
				id,
			)
			sql.run("UPDATE code_changes SET session = ? WHERE session = ?", id, going.first.id)
			askEnd(going.first.id, actor.at)
		}
	}

	const worktreeOf = (id: string, actor: Actor) => {
		personOnly("Machine", actor)
		const session = read(id)
		if (session === undefined || session.machine === null || session.archived) {
			throw refusal("NotFound")
		}
		const { machine, steer } = machines.open(session.machine, actor)
		if (!steer || session.owner !== actor.by) {
			throw refusal(
				"NotYours",
				"Only the person whose session and machine this is reads a file from that machine.",
			)
		}
		if (session.place?._tag !== "Worktree") {
			throw refusal("NotAllowedHere", "This session has no worktree of its own to read from.")
		}
		return machine.id
	}
	return {
		worktreeOf,
		lastSeq,
		/** The session a bot asked in this message's thread for its person already holds, if any. */
		seated,
		/** Where a start would begin, read as the start itself reads it; refused where it can't. */
		startsFrom: (project: string | null, picked: StartFrom | undefined) =>
			startFrom(sql, project, picked),
		/**
		 * Starts a session on one of the person's own machines, by one of its agents.
		 * Only a person, and only on a machine that is theirs and still stands.
		 * The machine then starts the agent and says so (see `placed`).
		 */
		start: (
			session: NewCodeSession,
			actor: Actor,
			key: string,
			/** The message that asked for it: the door's to say, having checked it; never a caller's word. */
			askedIn: string | null = null,
			/** What was said in the session it goes on from, when the agent service holds that (see `goingOn`). */
			hostWords: string | null = null,
			/** The session that starts it, which the board's rules let (CodeHelpers.ts); never a caller's word. */
			lead: Lead | null = null,
		): CodeSession =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewCodeSession)(session)) {
						throw refusal("BadInput")
					}
					// a person's own machine; or, for an agent, a standing machine of the person it acts for
					const mine =
						actor.kind === "agent"
							? machines.of(personFor(actor)).some((machine) => machine.id === session.machine)
							: machines.open(session.machine, actor).steer
					if (!mine) {
						throw refusal("NotYours", "A session runs on your own machine, not someone else's.")
					}
					// it runs on a machine that has said it can
					if (!machines.saidAcpOf(session.machine)) {
						// said in words its person can act on, as a start the machine reports is: the machine, and what to do
						throw refusal(
							"BadInput",
							startFailedWords("machine_too_old", {
								tool: HARNESS_LABELS[session.harness],
								machine:
									machines.of(personFor(actor)).find((each) => each.id === session.machine)?.name ??
									"its machine",
							}),
						)
					}
					if (session.agentName !== undefined && session.agent === undefined) {
						throw refusal("BadInput", "An agent's name is given only with the agent it names.")
					}
					if (session.after !== undefined && session.prompt === undefined) {
						throw refusal("BadInput", "Say what to do next.")
					}
					if (session.tools === true && actor.kind !== "person") {
						throw refusal("PeopleOnly", "Only its person gives a session kira's tools.")
					}
					if (session.mayStart === true && (session.tools !== true || actor.kind !== "person")) {
						throw refusal(
							"BadInput",
							"A session starts others only with kira's tools, and only its person lets it.",
						)
					}
					if (session.browser === true && actor.kind !== "person") {
						throw refusal("PeopleOnly", "Only its person gives a session a browser.")
					}
					const before = read(session.id)
					if (before !== undefined) {
						ownedBy(before.owner, actor)
						return before.id
					}
					// asked again in a seat that holds a session: that one, not a second
					const sitting = seated(actor, askedIn)
					if (sitting !== undefined) {
						return sitting.id
					}
					const seat = seatOf(sql, actor, askedIn)
					const held = holding(session, actor)
					if (held !== null) {
						return held
					}
					const project = session.project ?? null
					const prompt = session.prompt ?? null
					type.check?.("project", project)
					const going = goingOn(session, session.machine, hostWords, actor)
					const conversation = session.conversation ?? null
					// one in its project's own folder begins from whatever stands there
					const base = conversation === null ? baseAfter(going, project, session.base) : undefined
					// what it works on stays so, unless it is given another
					const issue = session.issue ?? going?.first.issue ?? null
					// in another's folder it has that one's, and one that another started has what its starter has
					const like = going?.here === true ? going.first : (lead?.session ?? null)
					const repos =
						conversation !== null
							? null
							: like === null
								? severalFor(project, base, session.withoutRepos ?? [])
								: like.repos === undefined
									? null
									: writeRepos(like.repos)
					const tooOld =
						repos === null
							? null
							: severalRefusedOn(
									machines.of(personFor(actor)).find((each) => each.id === session.machine),
								)
					if (tooOld !== null) {
						throw refusal("BadInput", tooOld)
					}
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, machine, asked_in, asked_by, thread, issue, base, repos, agent, agent_name, tools, may_start, browser, started_by, begins, servers_off, title_by, created_at, updated_at, conversation, in_place)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						session.id,
						// an agent's session is its person's: it runs on their machine, with their tools
						personFor(actor),
						session.title,
						prompt,
						project,
						session.harness,
						session.machine,
						askedIn,
						seat?.askedBy ?? null,
						seat?.thread ?? null,
						issue,
						base === undefined ? null : writeBase(base),
						repos,
						session.agent ?? null,
						session.agentName ?? null,
						session.tools === true ? 1 : 0,
						session.mayStart === true ? 1 : 0,
						session.browser === true ? 1 : 0,
						lead?.session.id ?? null,
						lead === null ? null : writeBeginsAs(lead.options),
						leftOutText(session.without),
						titledBy(session.title, prompt),
						actor.at,
						actor.at,
						conversation,
						conversation === null ? 0 : 1,
					)
					keepGoing(session.id, going, actor)
					records.created(
						"code_session",
						session.id,
						{
							title: session.title,
							project,
							harness: session.harness,
							machine: session.machine,
							...(base === undefined ? {} : { base: writeBase(base) }),
							...(session.tools === true ? { tools: 1 } : {}),
							...(issue === null ? {} : { issue }),
							...(session.mayStart === true ? { may_start: 1 } : {}),
							...(session.browser === true ? { browser: 1 } : {}),
							...(lead === null ? {} : { started_by: lead.session.id }),
						},
						actor,
						key,
					)
					return session.id
				}),
			),

		/**
		 * Starts a session on the agents' host, for the caller's person. Started
		 * again with the same id, it answers with the session; someone else's id
		 * is refused. The server then asks the host for a run and records what it
		 * answered (see `attach` and `fail`).
		 */
		host: (
			session: NewHostedSession,
			actor: Actor,
			key: string,
			/** The message that asked for it: the door's to say, having checked it; never a caller's word. */
			askedIn: string | null = null,
			/** What was said in the session it goes on from, when the agent service holds that (see `goingOn`). */
			hostWords: string | null = null,
		): CodeSession =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewHostedSession)(session)) {
						throw refusal("BadInput")
					}
					// asking is no work to plan, and a plan is never to be approved in a session that only reads
					if (session.askOnly === true && session.planFirst === true) {
						throw refusal("BadInput", "A session that only answers has no plan to approve.")
					}
					const before = read(session.id)
					if (before !== undefined) {
						ownedBy(before.owner, actor)
						return before.id
					}
					// asked again in a seat that holds a session: that one, not a second
					const sitting = seated(actor, askedIn)
					if (sitting !== undefined) {
						return sitting.id
					}
					const seat = seatOf(sql, actor, askedIn)
					const project = session.project ?? null
					type.check?.("project", project)
					const asks = session.asks ?? "never"
					if (
						actor.kind !== "person" &&
						(session.spendLimit !== undefined || session.effort !== undefined)
					) {
						throw refusal("PeopleOnly", "Only a person sets how much a session may spend.")
					}
					// what its person said, else what its project gives every session
					const given = givenBy(project)
					const limit = session.spendLimit === undefined ? given.limit : session.spendLimit
					const effort = session.effort === undefined ? given.effort : session.effort
					const going = goingOn(session, null, hostWords, actor)
					const base = baseAfter(going, project, session.base)
					// what it works on stays so, unless it is given another
					const issue = session.issue ?? going?.first.issue ?? null
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, model, asked_in, asked_by, thread, issue, asks, base, repos, planning, ask_only, spend_limit, effort, servers_off, title_by, created_at, updated_at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						session.id,
						personFor(actor),
						session.title,
						session.prompt,
						project,
						HOSTED_HARNESS,
						session.model ?? null,
						askedIn,
						seat?.askedBy ?? null,
						seat?.thread ?? null,
						issue,
						asks,
						base === undefined ? null : writeBase(base),
						severalFor(project, base, session.withoutRepos ?? []),
						session.planFirst === true ? 1 : 0,
						session.askOnly === true ? 1 : 0,
						limit,
						effort,
						leftOutText(session.without),
						titledBy(session.title, session.prompt),
						actor.at,
						actor.at,
					)
					keepGoing(session.id, going, actor)
					if (session.attached !== undefined && session.attached.length > 0) {
						keepWith(sql, session.id, { files: session.attached })
					}
					records.created(
						"code_session",
						session.id,
						{
							title: session.title,
							project,
							harness: HOSTED_HARNESS,
							model: session.model ?? null,
							...(issue === null ? {} : { issue }),
							...(asks === "never" ? {} : { asks }),
							...(base === undefined ? {} : { base: writeBase(base) }),
							...(limit === null ? {} : { spend_limit: limit }),
							...(effort === null ? {} : { effort }),
						},
						actor,
						key,
					)
					return session.id
				}),
			),

		/**
		 * Makes a session from a turn of one of the caller's own, to try another way: the first is left
		 * as it is. Its project, issue, agent, model, base and limits (what it asks, plan first, Ask) are
		 * the first session's as they stand, never the caller's to choose. It starts where the first
		 * runs: on the host, where it waits for a free slot as every session does, or on its person's
		 * machine, by the same agent. A person's alone.
		 */
		fork: (fork: NewFork, actor: Actor, key: string): CodeSession =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewFork)(fork)) {
						throw refusal("BadInput")
					}
					if (actor.kind !== "person") {
						throw refusal("PeopleOnly", "Only its person forks a session.")
					}
					const before = read(fork.id)
					if (before !== undefined) {
						ownedBy(before.owner, actor)
						return before.id
					}
					const first = existing(fork.from.session)
					ownedBy(first.owner, actor)
					if (first.archived) {
						throw refusal("Archived")
					}
					if (first.machine !== null) {
						// refused where it is not connected any more
						machines.open(first.machine, actor)
						if (first.harness !== "acp") {
							throw refusal("BadInput", "A session in a terminal can't be forked.")
						}
						if (openedIn(first.id).inPlace) {
							throw refusal(
								"BadInput",
								"This session works in your own folder, whose files kira doesn't keep, so it can't be forked.",
							)
						}
					}
					if (first.machine === null ? runIn(first.life) === null : lastSeq(first.id) === 0) {
						throw refusal("BadInput", "This session has no run yet. Fork it once a turn has ended.")
					}
					type.check?.("project", first.project)
					// what its person chose while a turn runs holds here from the first word
					const { mode, asks } = first.nextLeeway === null ? first : heldTo(first.nextLeeway)
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, machine, model, issue, asks, base, planning, ask_only, forked_from, forked_at, spend_limit, spend_limit_sent, effort, servers_off, title_by, created_at, updated_at, agent, agent_name, tools, may_start, browser, repos)
						SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, agent, agent_name, tools, may_start, browser, repos FROM code_sessions WHERE id = ?`,
						fork.id,
						first.owner,
						fork.title,
						fork.prompt,
						first.project,
						first.harness,
						first.machine,
						first.model,
						first.issue,
						asks,
						first.base === null ? null : writeBase(first.base),
						mode === "plans_first" ? 1 : 0,
						mode === "only_asks" ? 1 : 0,
						first.id,
						fork.from.at,
						// the service copies the limit it holds: one changed since it was told is sent again
						first.spend_limit,
						first.limitSent,
						first.effort,
						leftOutText(leftOutOf(first.id)),
						titledBy(fork.title, fork.prompt),
						actor.at,
						actor.at,
						first.id,
					)
					records.created(
						"code_session",
						fork.id,
						{
							title: fork.title,
							project: first.project,
							harness: first.harness,
							...(first.machine === null ? {} : { machine: first.machine }),
							model: first.model,
							forked_from: first.id,
							...(first.issue === null ? {} : { issue: first.issue }),
							...(asks === "never" ? {} : { asks }),
							...(first.base === null ? {} : { base: writeBase(first.base) }),
							...(first.spend_limit === null ? {} : { spend_limit: first.spend_limit }),
							...(first.effort === null ? {} : { effort: first.effort }),
						},
						actor,
						key,
					)
					return fork.id
				}),
			),

		/**
		 * A session a chat app started on the host, taken up for the member whose channel it came by: with
		 * its run already named (the host made it), no prompt of kira's, and nothing for kira to start.
		 * Taken up again, it answers with the session it made. The server has checked whose channel it is.
		 * It may spend what its project gives each session: the service is told, as when a limit is changed.
		 */
		adopted: (
			session: {
				readonly id: string
				readonly title: string
				readonly project: string | null
				readonly run: string
				readonly model: string | null
			},
			actor: Actor,
			key: string,
		): CodeSession =>
			existing(
				records.once(key, () => {
					const before = rows(
						sql,
						Schema.Struct({ id: Schema.String }),
						"SELECT id FROM code_sessions WHERE checkfu = ?",
						session.run,
					)[0]
					if (before !== undefined) {
						return before.id
					}
					type.check?.("project", session.project)
					const { limit } = givenBy(session.project)
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, model, checkfu, spend_limit, created_at, updated_at)
						VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
						session.id,
						personFor(actor),
						session.title,
						session.project,
						HOSTED_HARNESS,
						session.model,
						session.run,
						limit,
						actor.at,
						actor.at,
					)
					records.created(
						"code_session",
						session.id,
						{
							title: session.title,
							project: session.project,
							harness: HOSTED_HARNESS,
							model: session.model,
							checkfu: session.run,
							...(limit === null ? {} : { spend_limit: limit }),
						},
						actor,
						key,
					)
					return session.id
				}),
			),

		/**
		 * Keeps what kira read of what a session's first words name beside what is kept for them (the
		 * files), to go with them when it starts. Asked only for the session its owner has just started;
		 * none read keeps nothing.
		 */
		keepAttached: (id: string, items: ReadonlyArray<AttachedItem>): void =>
			sql.atomically(() => {
				const session = read(id)
				if (items.length === 0 || session === undefined) {
					return
				}
				keepWith(sql, id, { ...session.sentWith, ...withAttached({}, items) })
			}),

		/**
		 * Keeps a file a person gave a session that has not begun: already where it waits, to be placed
		 * with it when it starts. Only a person, only for an id that belongs to no session yet, a
		 * file held once, and not too many.
		 */
		holdFile: (
			input: {
				readonly session: string
				readonly file: string
				readonly path: string
				readonly name: string
				readonly kept: FileKept
			},
			actor: Actor,
		): void =>
			sql.atomically(() => {
				if (actor.kind !== "person") {
					throw refusal("PeopleOnly")
				}
				if (read(input.session) !== undefined) {
					throw refusal("BadInput", "That session has begun: send the file in it.")
				}
				const person = personFor(actor)
				const [{ held = 0 } = {}] = rows(
					sql,
					Schema.Struct({ held: Schema.Int }),
					"SELECT count(*) AS held FROM code_start_files WHERE session = ? AND person = ?",
					input.session,
					person,
				)
				if (held >= START_FILES_MOST) {
					throw refusal("BadInput", `A session starts with ${START_FILES_MOST} files at most.`)
				}
				if (any(sql, "SELECT 1 FROM code_start_files WHERE file = ?", input.file)) {
					throw refusal("BadInput", "That file is already held.")
				}
				sql.run(
					"INSERT INTO code_start_files (session, person, file, path, name, kept, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
					input.session,
					person,
					input.file,
					input.path,
					input.name,
					input.kept,
					actor.at,
				)
			}),

		/** The files held in one place for a session by the person who starts it, in the order they came: nobody else's. */
		heldFiles: (
			session: string,
			person: string,
			kept: FileKept,
		): ReadonlyArray<{ readonly file: string; readonly path: string; readonly name: string }> =>
			rows(
				sql,
				Schema.Struct({ file: Schema.String, path: Schema.String, name: Schema.String }),
				"SELECT file, path, name FROM code_start_files WHERE session = ? AND person = ? AND kept = ? ORDER BY created_at, rowid",
				session,
				person,
				kept,
			),

		/**
		 * When files no session will take any more are next to go: a day after the oldest was given;
		 * null with none.
		 */
		nextHeldDue: (): number | null => {
			const [oldest] = rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				`SELECT MIN(created_at) AS at FROM code_start_files WHERE ${HELD_OVER}`,
			)
			return oldest === undefined || oldest.at === null ? null : oldest.at + START_FILES_KEPT
		},

		/** The held files no session will take any more that are a day old: to be removed from where they are. */
		staleHeldFiles: (
			now: number,
		): ReadonlyArray<{ readonly file: string; readonly kept: FileKept }> =>
			rows(
				sql,
				Schema.Struct({ file: Schema.String, kept: FileKept }),
				`SELECT file, kept FROM code_start_files WHERE created_at <= ? AND ${HELD_OVER} ORDER BY created_at LIMIT 100`,
				now - START_FILES_KEPT,
			),

		/** A held file is gone from where it was kept: it is forgotten here. */
		forgetHeld: (file: string): void => {
			sql.run("DELETE FROM code_start_files WHERE file = ?", file)
		},

		/**
		 * Its person approved the plan its agent proposed: it is no longer to plan first. The only way
		 * the flag clears (a message, a wake, a carry-on, a restart leave it as it is), once, for a session
		 * that has not yet been approved; a reading kept on the session, no line of history.
		 */
		planApproved: (id: string, at: number): CodeSession => {
			const session = existing(id)
			if (session.mode === "plans_first") {
				records.beat()
				sql.run("UPDATE code_sessions SET planning = 0, updated_at = ? WHERE id = ?", at, id)
			}
			return existing(id)
		},

		/**
		 * Its plan was turned down after it had been given its tools (an approval whose answer did not
		 * go): it is planning again, with the reading tools alone. Once more only a Approve ends it.
		 */
		planTurnedDown: (id: string, at: number): CodeSession => {
			const session = existing(id)
			// only a session that works can be set to plan again, and never one that only asks
			if (session.mode === "works") {
				records.beat()
				sql.run("UPDATE code_sessions SET planning = 1, updated_at = ? WHERE id = ?", at, id)
			}
			return existing(id)
		},

		/** Its person moved it, and the host has it so: from its next turn it may do this much. */
		moved: (id: string, leeway: LeewayWhileGoing, at: number): void => {
			records.beat()
			sql.run(
				`UPDATE code_sessions SET planning = ?, asks = ?, leeway_next = NULL, updated_at = ?
				WHERE id = ? AND ask_only = 0`,
				heldTo(leeway).mode === "plans_first" ? 1 : 0,
				heldTo(leeway).asks,
				at,
				id,
			)
		},

		/** Its person moved it while a turn runs: kept until that turn is over, and null takes it back. */
		moveNext: (id: string, leeway: LeewayWhileGoing | null): void => {
			records.beat()
			sql.run("UPDATE code_sessions SET leeway_next = ? WHERE id = ? AND ask_only = 0", leeway, id)
		},

		/** Its person moved it to another model: kept until the host has it so, and null takes it back. */
		modelNext: (id: string, model: string | null): void => {
			records.beat()
			sql.run("UPDATE code_sessions SET model_next = ? WHERE id = ? AND machine IS NULL", model, id)
		},

		/** The host answered for the model it was moved to: it runs on it from its next turn, or was refused it. */
		modelMoved: (id: string, model: string, taken: boolean, actor: Actor): void =>
			sql.atomically(() => {
				const from = existing(id).model
				sql.run("UPDATE code_sessions SET model_next = NULL WHERE id = ?", id)
				if (taken) {
					sql.run(
						"UPDATE code_sessions SET model = ?, updated_at = ? WHERE id = ?",
						model,
						actor.at,
						id,
					)
				}
				setOtherwise(
					id,
					taken ? { _tag: "Model", model, from } : { _tag: "ModelRefused", model },
					actor,
				)
			}),

		/** The host made its older messages shorter, as its owner asked: said where it was done. */
		compacted: (id: string, actor: Actor): void => {
			ownedBy(existing(id).owner, actor)
			sql.atomically(() => {
				records.beat()
				setOtherwise(id, { _tag: "Compacted" }, actor)
			})
		},

		/** Its run started on the host: one run, never another. */
		attach: (id: string, run: string, actor: Actor, key: string): CodeSession =>
			learned(id, "checkfu", run, actor, key),

		/** Its run did not start. Each failed attempt is a line of history; the session may be started again. */
		fail: (
			id: string,
			failure: HostedStartFailed,
			actor: Actor,
			key: string,
			/** the agent service's own words for a refusal, as `hostWordsOf` left them */
			words: string | null = null,
		): CodeSession => {
			const failed = learned(id, "failure", failure, actor, key)
			sql.run("UPDATE code_sessions SET failure_words = ? WHERE id = ?", words, id)
			return { ...failed, startWords: words }
		},

		/**
		 * The host said a session's run is over. A reading, as a machine's word
		 * on its terminal is: kept on the session, no line of history. Said
		 * again it changes nothing. Only of a hosted session that has its run.
		 */
		finished: (id: string, at: number, why: EndedWhy): CodeSession => {
			const session = existing(id)
			if (runIn(session.life) === null) {
				throw refusal(
					"BadInput",
					"Only a session with a run on the host can be said to have ended.",
				)
			}
			if (session.life._tag !== "Ended") {
				records.beat()
				// why it ended is said this once: ended, it stays ended for the reason it first gave
				sql.run(
					"UPDATE code_sessions SET state = 'ended', ended_why = ?, updated_at = ? WHERE id = ?",
					why,
					at,
					id,
				)
			}
			return existing(id)
		},

		/**
		 * How a hosted session's agent stands, as the server saw it on the host:
		 * a reading, as `finished` is. Kept on the session with its time, no
		 * line of history; said again it changes nothing. Only the server says
		 * it, and only of a hosted session whose run has not ended.
		 */
		/**
		 * The soonest a run on the host may be past its deadline, by when its row last moved; null
		 * with none running. The host then says how its run truly stands (see `overdue`).
		 */
		nextDeadline: (): number | null =>
			rows(
				sql,
				Schema.Struct({ due: Schema.NullOr(Schema.Int) }),
				`SELECT MIN(${DUE_SQL}) AS due FROM code_sessions WHERE ${RUNS_ON_THE_HOST}`,
			)[0]?.due ?? null,

		/** Runs on the host whose deadline has come by `now`, as far as the board knows: the oldest first. */
		overdue: (now: number, take: number): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions
				WHERE ${RUNS_ON_THE_HOST} AND ${DUE_SQL} <= ?
				ORDER BY updated_at, id LIMIT ?`,
				now,
				take,
			).flatMap(sessionOf),

		/**
		 * The host said its run last moved at `at`: its deadline counts from then. A reading, as
		 * `stood` is; never earlier than the row already says.
		 */
		heard: (id: string, at: number): void => {
			sql.run(
				`UPDATE code_sessions SET updated_at = ? WHERE id = ? AND ${RUNS_ON_THE_HOST} AND updated_at < ?`,
				at,
				id,
				at,
			)
		},

		/**
		 * How far the agent's plan is: written only when the numbers change, and without moving the
		 * row's time, which counts from when its run last moved.
		 */
		planned: (id: string, done: number, all: number): void => {
			const changed = sql.all(
				"SELECT 1 AS yes FROM code_sessions WHERE id = ? AND (plan_done IS NOT ? OR plan_all IS NOT ?)",
				id,
				done,
				all,
			)
			if (changed.length > 0) {
				records.beat()
				sql.run("UPDATE code_sessions SET plan_done = ?, plan_all = ? WHERE id = ?", done, all, id)
			}
		},

		stood: (
			id: string,
			standing: CodeStanding,
			at: number,
			/** at rest: what the host said its turn ended for, and when it said so */
			ended?: { readonly stop: LimitStop | null; readonly at: number },
		): CodeSession => {
			const session = existing(id)
			if (!isLive(session.life)) {
				throw refusal(
					"BadInput",
					"Only a session with a run on the host that has not ended stands some way.",
				)
			}
			const stop = limitStopAfter(session, {
				standing,
				hasLimit: session.spend_limit !== null,
				ended:
					ended === undefined
						? undefined
						: { stop: ended.stop, since: ended.at > session.updatedAt },
			})
			if (standingIn(session.life) !== standing || stop !== session.limitStop) {
				records.beat()
				sql.run(
					"UPDATE code_sessions SET state = ?, limit_stop = ?, updated_at = ? WHERE id = ?",
					standing,
					stop,
					at,
					id,
				)
			}
			return existing(id)
		},

		/**
		 * The hosted sessions at rest after a turn that are still called by their prompt's first line,
		 * the oldest first: what whoever holds the board asks a model to name.
		 */
		unnamed: (take: number): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions
				WHERE title_by = 'prompt' AND ${RUNS_ON_THE_HOST} AND state = 'idle' AND archived = 0
				ORDER BY updated_at, id LIMIT ?`,
				take,
			).flatMap(sessionOf),

		/** A model is about to be asked for a session's name: that is done once, whatever comes of it. */
		naming: (id: string): void => {
			sql.run(
				"UPDATE code_sessions SET title_by = 'asked' WHERE id = ? AND title_by = 'prompt'",
				id,
			)
		},

		/**
		 * The name a model gave a session, unless somebody named it since. It is no change of anyone's:
		 * it has no line for Undo to take back, and the session has not moved.
		 */
		named: (id: string, title: string): void => {
			sql.run(
				"UPDATE code_sessions SET title = ?, title_by = 'model' WHERE id = ? AND title_by = 'asked'",
				title,
				id,
			)
			records.beat()
		},

		/**
		 * The hosted sessions that wait for a run: started, with no run and no
		 * failed start, the oldest first. Whoever holds the board asks the host
		 * for each one's run; one whose start failed waits for `retry` instead.
		 */
		unstarted: (take: number, now?: number): ReadonlyArray<CodeSession> =>
			allot(now).ready.slice(0, take).flatMap(sessionOf),

		/**
		 * The sessions whose run is going on the host, the longest unmoved first: what whoever
		 * holds the board asks the host about, to keep how each stands.
		 */
		live: (take: number): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions
				WHERE ${RUNS_ON_THE_HOST} ORDER BY updated_at, id LIMIT ?`,
				take,
			).flatMap(sessionOf),

		/**
		 * The hosted sessions whose start the host never answered, archived or not, since a moment: the
		 * longest ago first. A run may be going there that nothing here knows of.
		 */
		unreached: (since: number): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions
				WHERE failure = 'unreachable' AND checkfu IS NULL AND bot IS NULL AND updated_at >= ?
				ORDER BY updated_at, id`,
				since,
			).flatMap(sessionOf),

		/** The session whose run on the host is this one, while that run is going on: what a call from the host names. */
		onRun: (run: string): CodeSession | undefined =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions WHERE ${RUNS_ON_THE_HOST} AND checkfu = ?`,
				run,
			).flatMap(sessionOf)[0],

		/** Whether kira holds a session for this run on the host, live or over: a run it has no row for is not its own. */
		heldRun: (run: string): boolean =>
			rows(
				sql,
				Schema.Struct({ one: Schema.Int }),
				"SELECT 1 AS one FROM code_sessions WHERE checkfu = ?",
				run,
			).length > 0,

		/** Whether a session waits to start because its person already has all their runs going. */
		waitsForSlot: (id: string, now?: number): boolean => allot(now).queued.has(id),

		/** How many of a person's runs are going on the host now: of HOSTED_SLOTS. */
		slotsTaken: (owner: string, now?: number): number => slotsTaken(owner, now),

		/**
		 * Something said to a session's agent after it started, by its owner's bot: kept only until
		 * it is sent. For one on the host that is whoever holds the board; one on a machine reads it
		 * as its agent rests, with what its person wrote (`wait`), so it never answers what the agent
		 * asks. Its history says who said something and when, never what.
		 */
		say: (
			session: string,
			say: { readonly id: string; readonly text: string },
			actor: Actor,
			key: string,
			wait: (say: { readonly id: string; readonly text: string }) => void,
		): CodeSession =>
			existing(
				records.once(key, () => {
					sayable(session, actor)
					if (existing(session).machine === null) {
						sql.run(
							"INSERT INTO code_says (id, session, text, at) VALUES (?, ?, ?, ?)",
							say.id,
							session,
							say.text,
							actor.at,
						)
					} else {
						wait(say)
					}
					records.set("code_session", session, "said", actor.at, actor, key)
					return session
				}),
			),

		sayable,

		stoppable,

		/** An agent stopped what it was doing: a line of its history, as its standing is its machine's or its host's word. */
		stopped: (id: string, actor: Actor, key: string): void => {
			records.once(key, () => {
				stoppable(id, actor)
				records.noted("code_session", id, "stopped", null, null, actor, key)
				return id
			})
		},

		/**
		 * Its files were put back to before a turn, or that was undone: kept in its
		 * history alone. Its person's own doing, never an agent's.
		 */
		filesPutBack: (session: string, done: FilesBack, actor: Actor, key: string): CodeSession =>
			existing(
				records.once(key, () => {
					if (actor.kind !== "person") {
						throw refusal("PeopleOnly", "Only its person puts a session's files back.")
					}
					ownedBy(existing(session).owner, actor)
					records.noted("code_session", session, FILES_BACK, null, writeFilesBack(done), actor, key)
					return session
				}),
			),

		/** What waits to be sent to the host, the oldest first, with when it was said. */
		unsaid: (take: number): ReadonlyArray<Unsaid> =>
			rows(
				sql,
				Unsaid,
				"SELECT id, session, text, at FROM code_says ORDER BY at, id LIMIT ?",
				take,
			),

		/** Whether something said to a session still waits to be sent to the host. */
		isUnsaid: (session: string): boolean =>
			any(sql, "SELECT 1 FROM code_says WHERE session = ?", session),

		/** The host took it: it is gone from the board. */
		sent: (say: string): void => {
			sql.run("DELETE FROM code_says WHERE id = ?", say)
		},

		/**
		 * It will not be sent: it waited too long for the host, or its session
		 * ended or went. Gone from the board, with a line in the session's
		 * history that something said was not sent, if the session is still there.
		 */
		dropped: (say: string, actor: Actor): void => {
			const [row] = rows(
				sql,
				Unsaid,
				"SELECT id, session, text, at FROM code_says WHERE id = ?",
				say,
			)
			if (row === undefined) {
				return
			}
			records.once(`unsent:${say}`, () => {
				sql.run("DELETE FROM code_says WHERE id = ?", say)
				if (read(row.session) !== undefined) {
					records.set("code_session", row.session, "unsent", actor.at, actor, `unsent:${say}`)
				}
				return say
			})
		},

		/**
		 * Its owner starts its run again after a failed start: the failure is
		 * put away, so the session waits for a run as a new one does.
		 */
		retry: (id: string, actor: Actor, key: string): CodeSession => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			if (session.archived) {
				throw refusal("Archived")
			}
			if (session.machine !== null) {
				throw refusal("BadInput", "A session on a machine is started by its machine.")
			}
			if (runIn(session.life) !== null) {
				throw refusal("IdTaken", "This session's run has already started.")
			}
			if (session.life._tag !== "NotStarted" || session.prompt === null) {
				throw refusal("BadInput", "This session is still starting.")
			}
			records.once(key, () => {
				records.set("code_session", id, "failure", null, actor, key)
				sql.run("UPDATE code_sessions SET failure_words = NULL WHERE id = ?", id)
				return id
			})
			return existing(id)
		},

		/** Its machine started it, in this terminal: one terminal, never another. */
		placed: (id: string, address: string, actor: Actor, key: string): CodeSession =>
			existing(
				records.once(key, () => {
					const session = existing(id)
					ownedBy(session.owner, actor)
					// a session on the host has no machine to give it a terminal
					if (session.machine === null || !Schema.is(TerminalAddress)(address)) {
						throw refusal("BadInput")
					}
					// an agent session has no terminal, and its machine says one word for them all: a machine's
					// addresses are each one session's, so it is kept as started under its own id
					const agent = whereRuns(session) === "agent"
					const terminal = agent ? id : address
					switch (session.life._tag) {
						case "Starting":
							records.set("code_session", id, "terminal", terminal, actor, key)
							return id
						// said not to have started: there is no terminal to give it now. One on the
						// host was refused above, having no machine.
						case "NotStarted":
						case "Started":
						case "Working":
						case "Waiting":
						case "Idle":
						case "Ended":
							throw refusal("BadInput")
						case "Terminal":
						case "Closed":
							if (!agent && session.life.terminal !== terminal) {
								throw refusal("IdTaken", "This session already has its terminal.")
							}
							return id
					}
				}),
			),

		/**
		 * Its machine says how its coding agent stands. A reading, not a change
		 * anyone made: it is kept on the session and writes no history. Once a
		 * session has ended it stays ended.
		 */
		told: (
			id: string,
			state: CodeState,
			actor: Actor,
			at: number,
			/** Why it could not start, said with "ended" before there is a terminal; a machine that says none means "other". */
			why?: CodeStartFailed,
			/** What the standing alone does not say; a machine that says none leaves none. */
			detail?: StandingDetail,
		): CodeSession => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			// a session on the host has no machine to say how it stands
			if (session.machine === null || !Schema.is(CodeState)(state)) {
				throw refusal("BadInput")
			}
			if (
				detail !== undefined &&
				(!Schema.is(StandingDetail)(detail) || !saidBeside(state, detail))
			) {
				throw refusal("BadInput")
			}
			const kept = detail === undefined ? null : writeDetail(detail)
			// only a state that differs is written, and only then do pages read again
			const say = (startFailed: CodeStartFailed | null) => {
				records.beat()
				sql.run(
					"UPDATE code_sessions SET state = ?, standing_detail = ?, start_failed = ?, ended_why = ?, updated_at = ? WHERE id = ?",
					state,
					kept,
					startFailed,
					// its machine says only that its terminal is over: that its owner asked for it is known here
					state === "ended" && session.endAskedAt !== null ? "stopped" : session.endedWhy,
					at,
					id,
				)
			}
			switch (session.life._tag) {
				// before its terminal, the one thing a machine can say is that it could not start it
				case "Starting":
					if (state !== "ended") {
						throw refusal("BadInput")
					}
					say(why ?? "other")
					break
				case "NotStarted":
					if (state !== "ended") {
						throw refusal("BadInput")
					}
					break
				case "Terminal":
					if (state !== session.life.standing || kept !== detailKept(id)) {
						say(null)
					}
					break
				// once closed it stays closed; one on the host was refused above, having no machine
				case "Closed":
				case "Started":
				case "Working":
				case "Waiting":
				case "Idle":
				case "Ended":
					break
			}
			return existing(id)
		},

		/**
		 * Sessions as one reader is answered them: what the agent of each one that is theirs asks is
		 * put with it. It may quote a command or a path from its person's computer, so nobody else
		 * is answered it, and never an agent: the rule of `patchOf`.
		 */
		asksTo: <S extends Pick<CodeSession, "id" | "owner" | "doing">>(session: S, actor: Actor): S =>
			session.doing === null || actor.kind !== "person" || actor.by !== session.owner
				? session
				: { ...session, doing: detailIn(detailKept(session.id)) },

		/**
		 * Its machine says where on its disk it works: the folder, a worktree of its own, or
		 * that its empty worktree was removed. A reading, as `told` is: kept on the session,
		 * no history. Said at any time in its life, since what is kept is known only at its end.
		 */
		housed: (id: string, place: SessionPlace, actor: Actor): CodeSession => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			// a session on the host has no machine to say where it works
			if (session.machine === null || !Schema.is(SessionPlace)(place)) {
				throw refusal("BadInput")
			}
			const kept = writePlace(place)
			if (session.place === null || writePlace(session.place) !== kept) {
				records.beat()
				sql.run("UPDATE code_sessions SET place = ? WHERE id = ?", kept, id)
			}
			// it took over the folder of the session it goes on from, which has none now
			if (session.goesOn?.here === true && place._tag === "Worktree") {
				const before = read(session.goesOn.session)
				if (before?.place?._tag === "Worktree" && before.place.path === place.path) {
					sql.run("UPDATE code_sessions SET place = NULL WHERE id = ?", before.id)
				}
			}
			return existing(id)
		},

		/**
		 * How a session is to work from its first word: as the one that started it did then, whatever
		 * became of that one since. Null for one a person started.
		 */
		beginsAs: (id: string): AgentBegins | null =>
			rows(
				sql,
				Schema.Struct({ begins: Schema.NullOr(Schema.fromJsonString(AgentBegins)) }),
				"SELECT begins FROM code_sessions WHERE id = ?",
				id,
			)[0]?.begins ?? null,

		/** Its machine says what its agent lets its person choose. A reading, as `housed` is. */
		offers: (id: string, options: AgentOptions, actor: Actor): void => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			if (session.machine === null) {
				throw refusal("BadInput")
			}
			const before = keptOptions(id)
			sql.atomically(() => {
				records.beat()
				sql.run(
					"UPDATE code_sessions SET agent_options = ? WHERE id = ?",
					writeOptions(options),
					id,
				)
				for (const { id: option, name, current, choices } of options.options) {
					const was = before?.options.find((each) => each.id === option)
					if (was !== undefined && was.current !== current) {
						const to = choices.find((each) => each.id === current)?.name ?? current
						setOtherwise(id, { _tag: "Option", name, to }, actor)
					}
				}
			})
		},

		/**
		 * What its agent on a machine lets its person choose; null until its machine has said. The
		 * commands it takes name skills on its person's own computer: nobody else is answered them.
		 */
		agentOptions: (id: string, reader: string): AgentOptions | null => {
			const kept = keptOptions(id)
			return kept === null || existing(id).owner === reader ? kept : { ...kept, commands: [] }
		},

		/**
		 * Its machine says what its work changed in its worktree: files and line counts, never
		 * what a file holds. A reading, as `housed` is: the latest is kept, no history. Kept
		 * apart from the session itself, so a list of sessions never carries two hundred files.
		 */
		worked: (id: string, work: SessionWork, actor: Actor): SessionWork => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			// a session on the host has no machine to say what it changed: its feed does
			if (session.machine === null || !Schema.is(SessionWork)(work)) {
				throw refusal("BadInput")
			}
			const kept = writeWork(work)
			const [row] = rows(
				sql,
				Schema.Struct({ work: Schema.NullOr(Schema.String) }),
				"SELECT work FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			if (row?.work !== kept) {
				records.beat()
				sql.run("UPDATE code_sessions SET work = ? WHERE id = ? AND bot IS NULL", kept, id)
			}
			return work
		},

		/**
		 * Its machine sent what its terminal showed: the board says under which key the bytes
		 * are kept, and keeps how many and when. Never the text. A reading, as `worked` is: the
		 * latest replaces the one before. Nothing more is kept of a session put away.
		 */
		showed: (id: string, size: number, at: number, actor: Actor) => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			if (session.archived) {
				throw refusal("NotFound")
			}
			// a session on the host has no terminal: its feed is what it showed
			if (session.machine === null || !Number.isInteger(size) || size < 1 || size > SHOWN_MOST) {
				throw refusal("BadInput")
			}
			const [row] = rows(
				sql,
				Schema.Struct({ shown: Schema.NullOr(Schema.String) }),
				"SELECT shown FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			const before =
				row === undefined || row.shown === null ? null : Option.getOrNull(readShown(row.shown))
			// pages hear of it when there is something where there was nothing, or more of it
			if (before?.size !== size) {
				records.beat()
			}
			sql.run(
				"UPDATE code_sessions SET shown = ? WHERE id = ? AND bot IS NULL",
				writeShown({ size, at }),
				id,
			)
			return { key: shownKey(id), size, at }
		},

		/**
		 * What an agent that is not in a terminal said, as feed events, oldest first: said by the
		 * machine that runs it, in the machine's own words. Each takes the next place; a repeat is
		 * read as nothing, so the machine may say a batch twice without doubling it.
		 */
		said: (id: string, events: ReadonlyArray<CodeEvent>, actor: Actor): void => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			if (session.archived) {
				throw refusal("NotFound")
			}
			sql.atomically(() => {
				let seq = lastSeq(id)
				for (const event of events) {
					const said = Schema.is(CodeEvent)(event) ? event : null
					if (said === null || said.seq <= seq) {
						continue
					}
					seq = said.seq
					// one row stays under the object's limit: a longer text is cut, not refused, or a
					// batch would half go in and its feed would never move again
					const kept =
						said.text.length > EVENT_TEXT_MOST
							? { ...said, text: `${said.text.slice(0, EVENT_TEXT_MOST)} [cut]` }
							: said
					sql.run(
						"INSERT OR IGNORE INTO session_events (session, seq, type, payload) VALUES (?, ?, ?, ?)",
						id,
						seq,
						kept.type,
						JSON.stringify(kept),
					)
				}
				// its words are read again for search, though its row may not have moved (Said.ts)
				sql.run("UPDATE code_sessions SET said_at = 0 WHERE id = ? AND said_at <> 0", id)
				// the oldest go past the most one session keeps: a feed that resumes from before them
				// gets what is left
				sql.run(
					"DELETE FROM session_events WHERE session = ? AND seq <= ?",
					id,
					seq - SESSION_EVENTS_MOST,
				)
			})
			// no beat: pages follow a session's feed through its own stream, and what changes the
			// session's state beats where it changes it
		},

		/**
		 * What an agent that is not in a terminal said, after a place: the feed reads it. Each event is
		 * named by its place here: its machine names them from the first again whenever it starts again.
		 */
		eventsOf: (id: string, after: number): ReadonlyArray<CodeEvent> =>
			rows(
				sql,
				Schema.Struct({ seq: Schema.Finite, payload: Schema.String }),
				"SELECT seq, payload FROM session_events WHERE session = ? AND seq > ? ORDER BY seq LIMIT ?",
				id,
				after,
				EVENTS_PAGE,
			).flatMap((each) => {
				const parsed: unknown = JSON.parse(each.payload)
				return Schema.is(CodeEvent)(parsed) ? [{ ...parsed, id: `${id}-${each.seq}` }] : []
			}),

		/** What the agent of a session on a machine last said, whole; null before it has. */
		lastReply: (id: string): string | null =>
			rows(
				sql,
				Schema.Struct({ text: Schema.String }),
				`SELECT json_extract(payload, '$.text') AS text FROM session_events
				WHERE session = ? AND type = 'agent.message' ORDER BY seq DESC LIMIT 1`,
				id,
			)[0]?.text ?? null,

		/** Where the turn that a place is in began, by its message, and where the events stand now. */
		turnAt: (id: string, at: number) => {
			const [row] = rows(
				sql,
				Schema.Struct({ said: Schema.NullOr(Schema.Int) }),
				"SELECT MAX(seq) AS said FROM session_events WHERE session = ? AND type = 'user.message' AND seq <= ?",
				id,
				at,
			)
			return { said: row?.said ?? null, last: lastSeq(id) }
		},

		/**
		 * The message that began the turn after a place, by its own place: a machine keeps the files as
		 * they were before each. Null where nothing was said since.
		 */
		turnAfter: (id: string, at: number): number | null =>
			rows(
				sql,
				Schema.Struct({ said: Schema.NullOr(Schema.Int) }),
				"SELECT MIN(seq) AS said FROM session_events WHERE session = ? AND type = 'user.message' AND seq > ?",
				id,
				at,
			)[0]?.said ?? null,

		/** A session on a machine up to a place, told in words, after what it was told itself as it began. */
		soFar: (id: string, at: number): string => after(toldOf(id), saidUntil(id, at)),

		/** What a session is told as it begins of the one it goes on from; null for any other. */
		toldOf,
		openedIn,
		branchHeldBy,

		/** The session that went on from this one last, for its page; null while none did. */
		wentOnIn: (id: string) => {
			const [next] = rows(
				sql,
				Schema.Struct({ id: Schema.String, title: Schema.String, here: Flag }),
				`SELECT id, title, continues_here AS here FROM code_sessions
				WHERE continues = ? AND bot IS NULL
				ORDER BY continues_here DESC, created_at DESC, id DESC LIMIT 1`,
				id,
			)
			return next === undefined ? null : { ...next, here: next.here === 1 }
		},

		/** The sessions on a machine that are not over, archived ones too. */
		unendedOn: (machine: string): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM code_sessions WHERE machine = ? AND state IS NOT 'ended' ORDER BY id",
				machine,
			).map(({ id }) => id),

		/** What is kept of what a session's terminal showed; null when nothing is, and on the host. */
		shown: (id: string): SessionShown | null => {
			const [row] = rows(
				sql,
				Schema.Struct({ shown: Schema.NullOr(Schema.String) }),
				"SELECT shown FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			return row === undefined || row.shown === null ? null : Option.getOrNull(readShown(row.shown))
		},

		/**
		 * Where to read what a session's terminal showed, for whoever may watch its terminal:
		 * anyone in the workspace, never an agent, and nobody once the session is put away or
		 * its machine was revoked.
		 */
		shownOf: (id: string, actor: Actor) => {
			personOnly("Machine", actor)
			const session = read(id)
			if (session === undefined || session.machine === null || session.archived) {
				throw refusal("NotFound")
			}
			// kept until its session is archived, whatever became of its machine: one since
			// disconnected has no terminal to open, and what its sessions showed is still read
			const [row] = rows(
				sql,
				Schema.Struct({ shown: Schema.NullOr(Schema.String) }),
				"SELECT shown FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			const kept =
				row === undefined || row.shown === null ? null : Option.getOrNull(readShown(row.shown))
			if (kept === null) {
				throw refusal("NotFound", "Nothing this session's terminal showed was kept.")
			}
			return { key: shownKey(id), size: kept.size }
		},

		/**
		 * The sessions put away that still have bytes in the bucket: what a terminal showed is
		 * kept until its session is archived. The server deletes the bytes, then says so.
		 */
		shownGone: (): ReadonlyArray<{ readonly id: string; readonly key: string }> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM code_sessions WHERE archived = 1 AND shown IS NOT NULL AND bot IS NULL ORDER BY id",
			).map(({ id }) => ({ id, key: shownKey(id) })),

		/** Their bytes are deleted: the board forgets it kept any. */
		shownSwept: (ids: ReadonlyArray<string>): void => {
			for (const id of ids) {
				sql.run(
					"UPDATE code_sessions SET shown = NULL WHERE id = ? AND archived = 1 AND bot IS NULL",
					id,
				)
			}
		},

		/** What a session on a machine changed, as its machine last said; null before it has, and on the host. */
		work: (id: string): SessionWork | null => {
			const [row] = rows(
				sql,
				Schema.Struct({ work: Schema.NullOr(Schema.String) }),
				"SELECT work FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			return row === undefined || row.work === null ? null : Option.getOrNull(readWork(row.work))
		},

		/**
		 * Whether this person may read one changed file of a session from its machine, and
		 * which machine to ask: only the person who owns both the session and the machine,
		 * since it reads a file off a person's own computer. Never an agent, never once the
		 * session is put away or its machine revoked, and only a file its machine itself said
		 * the session's work changed: a path is no way to read anything else there.
		 */
		patchOf: (id: string, path: string, actor: Actor): PatchOf => {
			const machine = worktreeOf(id, actor)
			const [row] = rows(
				sql,
				Schema.Struct({ work: Schema.NullOr(Schema.String) }),
				"SELECT work FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			const work =
				row === undefined || row.work === null ? null : Option.getOrNull(readWork(row.work))
			const file = work?.files.find((each) => each.path === path)
			if (file === undefined) {
				throw refusal("NotFound", "That file is not among what this session's work changed.")
			}
			return { machine, file }
		},

		/**
		 * A session on the caller's own machine, to speak to, stop or end: only the person who owns
		 * both. Its terminal is running, or over; one still waiting for it has nothing to stop.
		 */
		steered: (
			id: string,
			actor: Actor,
			/** what is said of one that has no terminal yet */
			unplaced = "This session has no terminal yet. Archive it instead.",
		): Steered => {
			personOnly("Machine", actor)
			const session = read(id)
			if (session === undefined || session.machine === null || session.archived) {
				throw refusal("NotFound")
			}
			if (session.owner !== actor.by || !machines.open(session.machine, actor).steer) {
				throw refusal(
					"NotYours",
					"Only the person whose session and machine this is speaks to it, stops it or ends it.",
				)
			}
			if (session.life._tag !== "Terminal" && session.life._tag !== "Closed") {
				throw refusal("Unavailable", unplaced)
			}
			return { machine: session.machine, over: isOver(session.life) }
		},

		/**
		 * A session is gone for good: its row, its feed events, its leftovers. Only an archived
		 * one, and only its person's to purge — a going one is archived first. The branch on the
		 * code host is not touched: what was pushed stays pushed.
		 */
		purge: (id: string, actor: Actor, key: string): void => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			if (!session.archived) {
				throw refusal(
					"BadInput",
					"Archive it first: a going session is not deleted, it is archived.",
				)
			}
			records.once(key, () => {
				// what it cost stays counted, as `lake_spend` counted it, with none of its words
				sql.run(KEEP_COSTS, id)
				for (const table of PURGED_WITH) {
					sql.run(`DELETE FROM ${table} WHERE session = ?`, id)
				}
				// what its pictures cost stays counted; they, and the words they were asked for in, go
				sql.run(
					"UPDATE bot_pictures SET session = NULL, name = '', prompt = '', why = NULL, blob = NULL WHERE session = ?",
					id,
				)
				// a pull request it opened is the code host's and stays, no longer its session's
				sql.run("UPDATE code_changes SET session = NULL WHERE session = ?", id)
				sql.run("UPDATE code_sessions SET started_by = NULL WHERE started_by = ?", id)
				// one that went on from it in the folder it had itself taken over goes on from the one before
				sql.run(
					`UPDATE code_sessions SET continues = gone.continues
					FROM (SELECT continues FROM code_sessions WHERE id = ?1 AND continues_here = 1) AS gone
					WHERE code_sessions.continues = ?1 AND code_sessions.continues_here = 1`,
					id,
				)
				sql.run("DELETE FROM code_sessions WHERE id = ?", id)
				// its machine removes what it holds of the session when it hears: a row kept for it
				// here, in this same write, so one that is away then hears of it when it is next in touch
				if (session.machine !== null) {
					sql.run(
						"INSERT INTO code_forgets (machine, session, title, project) VALUES (?, ?, ?, ?)",
						session.machine,
						id,
						session.title,
						session.project,
					)
				}
				records.beat()
				return id
			})
		},
		/** The machine said all of a deleted session is gone: nothing is kept for it. */
		forgot: (machine: string, session: string): void => {
			sql.run("DELETE FROM code_forgets WHERE machine = ? AND session = ?", machine, session)
		},

		/**
		 * The machine was reached about a deleted session and did not say all of it is gone: what it
		 * said stayed is kept for its person (`left`; null when it said nothing of what stayed), and it
		 * is not asked again before FORGET_AGAIN has passed.
		 */
		couldNotForget: (
			machine: string,
			session: string,
			left: ReadonlyArray<LeftBehind> | null,
			at: number,
		): void => {
			sql.run(
				"UPDATE code_forgets SET tried_at = ?, said = COALESCE(?, said) WHERE machine = ? AND session = ?",
				at,
				left === null ? null : Schema.encodeSync(KeptLeft)(left),
				machine,
				session,
			)
		},

		/**
		 * The deleted sessions a machine is still to forget. One it was never reached about is asked
		 * at its next look; one that answered, and did not say all was gone, after FORGET_AGAIN.
		 */
		forgetsOn: (machine: string, now: number): ReadonlyArray<string> =>
			rows(
				sql,
				SessionOfForget,
				"SELECT session FROM code_forgets WHERE machine = ? AND (tried_at IS NULL OR tried_at <= ?) ORDER BY session",
				machine,
				now - FORGET_AGAIN,
			).map(({ session }) => session),

		/**
		 * What machines said stayed of a workspace's deleted sessions, for its page. Nothing of a
		 * machine disconnected since: it can never be asked again.
		 */
		leftOn: (project: string): ReadonlyArray<SessionLeft> =>
			rows(
				sql,
				LeftRow,
				`SELECT f.machine, f.session, f.title, f.said FROM code_forgets f
				JOIN machines m ON m.id = f.machine AND m.revoked_at IS NULL
				WHERE f.project = ? AND f.said IS NOT NULL ORDER BY f.session`,
				project,
			).map(({ said, ...rest }) => ({ ...rest, left: said })),

		/**
		 * Its owner asks for it to end. Kept on the session until its machine says it is over, so a
		 * machine that is away hears it when it is back; asked again it changes nothing.
		 */
		askEnd,

		/**
		 * The live sessions on a machine, oldest first, for the machine's own line:
		 * the terminals it is to start, and the ones it may show. One archived while its
		 * terminals were open, or its setup script ran, is among them until its machine has closed them all.
		 */
		onMachine: (machine: string): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions WHERE machine = ? AND bot IS NULL
					AND (archived = 0 OR ${STILL_THERE})
				ORDER BY created_at, id`,
				machine,
			).flatMap((row) =>
				sessionOf(
					// A setup can first report Running after Archive has committed.
					row.archived === 1 &&
						row.endAskedAt === null &&
						row.terminal === null &&
						row.state === null
						? { ...row, endAskedAt: row.updatedAt }
						: row,
				),
			),

		/**
		 * The archived sessions with a worktree still on this machine, and nothing running there: for
		 * it to save and remove. One it has put away is said so in its place, and leaves this list.
		 */
		archivedOn: (machine: string): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				`SELECT id FROM code_sessions WHERE machine = ? AND archived = 1 AND bot IS NULL
					AND (terminal IS NULL OR state = 'ended')
					AND NOT ${STILL_THERE}
					AND CASE WHEN json_valid(place) THEN json_extract(place, '$._tag') END = 'Worktree'
				ORDER BY id`,
				machine,
			).map(({ id }) => id),

		/**
		 * The sessions asked for in these messages, oldest first, each with
		 * the message it was asked in: what a thread shows under that message.
		 * Archived sessions are left out, as they are from every list.
		 */
		askedIn: (
			messages: ReadonlyArray<string>,
		): ReadonlyArray<{ readonly message: string; readonly session: string }> =>
			rows(
				sql,
				Schema.Struct({ message: Schema.String, session: Schema.String }),
				`SELECT asked_in AS message, id AS session FROM code_sessions
				WHERE archived = 0 AND bot IS NULL
					AND asked_in IN (SELECT value FROM json_each(?))
				ORDER BY created_at, id`,
				JSON.stringify(messages),
			),

		/**
		 * Every live session on a machine that still stands, with its terminal
		 * once it has one. What the server reads after each change: a session with
		 * no terminal is owed one, and a line to a session no longer here is closed.
		 */
		liveOnMachines: (): ReadonlyArray<{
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
				`SELECT s.id AS session, s.machine, s.terminal FROM machines m
				CROSS JOIN code_sessions s ON s.machine = m.id AND m.revoked_at IS NULL
				WHERE s.archived = 0 AND s.bot IS NULL ORDER BY s.created_at, s.id`,
			),

		/** Renames, moves, archives or restores; see `Records.edit`. Only its owner. */
		edit: (
			id: string,
			field: CodeSessionField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): CodeSession =>
			existing(
				records.once(key, () => {
					records.edit("code_session", id, field, was, to, actor, key)
					return id
				}),
			),

		get: (id: string) => read(id),
		/** The project's tool servers its person left out of it, by `serverKey`. */
		leftOutOf,
		/** Whether its person gave its agent a browser on its machine. */
		givenBrowser: (id: string): boolean =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM code_sessions WHERE id = ? AND browser = 1",
				id,
			).length > 0,
		/** Which of its machine's agents runs a session that is not in a terminal; none for any other. */
		agentOf: (id: string): string | null =>
			rows(
				sql,
				Schema.Struct({ agent: Schema.NullOr(Schema.String) }),
				"SELECT agent FROM code_sessions WHERE id = ?",
				id,
			)[0]?.agent ?? null,

		/** Only the original prompts from the person's most recent active sessions. The
		 * owner/archived/created_at index bounds the candidate page before opening any prompts. */
		findPrompts: (text: string, actor: Actor): typeof PromptMatches.Type => {
			if (actor.kind !== "person") {
				throw refusal("NotYours", "Only a person can search their own prompts.")
			}
			const hits = rows(
				sql,
				PromptHit,
				`WITH recent AS MATERIALIZED (
				SELECT id, created_at FROM code_sessions
				WHERE owner = ? AND archived = 0 AND bot IS NULL AND prompt IS NOT NULL
					AND (project IS NULL OR EXISTS (SELECT 1 FROM projects WHERE id = code_sessions.project AND archived = 0))
				ORDER BY created_at DESC, id LIMIT 500
			), matches AS (
				SELECT s.id, r.created_at, instr(lower(s.prompt), lower(?)) AS position
				FROM recent AS r JOIN code_sessions AS s ON s.id = r.id
				WHERE position > 0 ORDER BY r.created_at DESC, r.id LIMIT 6
			)
			SELECT m.id, s.title, substr(s.prompt, max(1, m.position - 24), 128) AS excerpt
			FROM matches AS m JOIN code_sessions AS s ON s.id = m.id
			ORDER BY m.created_at DESC, m.id`,
				actor.by,
				text,
			)
			return { text, hits }
		},

		/** A page of sessions, newest first: one person's, or everyone's when `owner` is null. */
		list: (
			owner: string | null,
			filter: CodeSessionFilter,
			page: { readonly after?: string; readonly take: number },
			/** the time, to tell which runs are asleep: those do not hold a slot */
			now?: number,
		): Page<CodeSessionListed> => {
			// a chat with a bot is a session too, shown with its bot rather than among Code's
			const where: Array<string> = ["bot IS NULL"]
			const binds: Array<Bind> = []
			if (owner !== null) {
				where.push("owner = ?")
				binds.push(owner)
			}
			if (filter.archived !== true) {
				where.push("archived = 0")
			}
			if (filter.project === null) {
				where.push("project IS NULL")
			} else if (filter.project !== undefined) {
				where.push("project = ?")
				binds.push(filter.project)
			}
			if (filter.issue !== undefined) {
				where.push("issue = ?")
				binds.push(filter.issue)
			}
			if (page.after !== undefined) {
				const [at, ...id] = page.after.split(":")
				where.push("(created_at, id) < (?, ?)")
				binds.push(Number(at), id.join(":"))
			}
			const listed = rows(
				sql,
				ListedRow,
				`SELECT ${COLUMNS} FROM code_sessions WHERE ${allOf(where)}
				ORDER BY created_at DESC, id DESC LIMIT ?`,
				...binds,
				page.take + 1,
			)
			const held = listed.slice(0, page.take)
			const last = held.at(-1)
			const { queued } = allot(now)
			const sessions: ReadonlyArray<Omit<CodeSessionListed, "waitsForSlot">> =
				held.flatMap(sessionOf)
			return {
				entries: sessions.map((session) => ({ ...session, waitsForSlot: queued.has(session.id) })),
				cursor:
					listed.length > page.take && last !== undefined ? `${last.createdAt}:${last.id}` : null,
			}
		},
	}
}
export type CodeSessions = ReturnType<typeof makeCodeSessions>
