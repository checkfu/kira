// A deploy rehearsed against a workspace's own rows: a backup is restored into a fresh database
// under this code (every migration run), and then everything the Api and the door serve is read.
// A row this code can no longer read, or a record a list no longer holds, is found here and not
// by a person after the deploy. Nothing is written but to the database it is given.
import { Cause, Effect, Exit, Logger, Result, Schema } from "effect"
import type { RpcClient, RpcGroup } from "effect/rpc"
import { RpcTest } from "effect/rpc"
import { Api } from "./Api.ts"
import type { Backup } from "./Backup.ts"
import { restoringLines } from "./BackupLines.ts"
import { makeBoard } from "./Board.ts"
import { TIMELINE_MOST } from "./BotTimeline.ts"
import { answering, makeDoor } from "./Door.ts"
import type { DoorCall } from "./Door.ts"
import type { REACH, Rpc } from "./Gate.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "./Handlers.ts"
import type { Refused } from "./Refused.ts"
import { isRefused } from "./Refused.ts"
import { readKept } from "./SentWith.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { person } from "./Values.ts"

/** Something a rehearsal found: which read, of what (its table and id where it has one), and why. */
export interface Finding {
	readonly read: string
	readonly of: string
	readonly why: string
}

/** The reads the Api serves: every RPC that only reads. */
type ReadRpc = {
	readonly [Name in Rpc]: (typeof REACH)[Name] extends "read" ? Name : never
}[Rpc]

/** One read to make: what it is of, and the ids it answered with when it is a list that is checked. */
interface Read {
	readonly of: string
	readonly call: Effect.Effect<ReadonlyArray<string>, Refused>
	/** The ids the answer must hold: one that is missing was left out. */
	readonly holds?: { readonly table: string; readonly ids: ReadonlyArray<string> }
}

const Named = Schema.Struct({ id: Schema.String })
const Numbered = Schema.Struct({ id: Schema.String, number: Schema.Int })

/** The ids a table holds, by a column of it. */
const idsOf = (sql: Sql, table: string, column = "id", where = "") =>
	rows(sql, Named, `SELECT DISTINCT ${column} AS id FROM ${table} ${where}`).map((row) => row.id)

/** A read whose answer is only looked at for whether it can be read. */
const one = <A>(of: string, call: Effect.Effect<A, Refused>): Read => ({
	of,
	call: Effect.as(call, []),
})

interface Page<Entry> {
	readonly entries: ReadonlyArray<Entry>
	readonly next: string | null
}

/** A list read to its end, a page at a time: the ids of everything it held. */
const toTheEnd = <Entry>(
	page: (after: string | undefined) => Effect.Effect<Page<Entry>, Refused>,
	idOf: (entry: Entry) => string,
): Effect.Effect<ReadonlyArray<string>, Refused> =>
	Effect.gen(function* () {
		const seen: Array<string> = []
		let after: string | null | undefined = undefined
		// a workspace's lists end; this stops one that would not
		for (let pages = 0; pages < 10_000 && after !== null; pages += 1) {
			const got: Page<Entry> = yield* page(after)
			seen.push(...got.entries.map(idOf))
			after = got.next
		}
		return seen
	})

/** Everything a workspace holds that a read is named by. */
export const heldBy = (sql: Sql) => ({
	issues: rows(sql, Numbered, "SELECT id, number FROM issues"),
	projects: idsOf(sql, "projects"),
	cycles: idsOf(sql, "cycles", "id", "WHERE archived = 0"),
	docs: idsOf(sql, "docs", "id", "WHERE kind = 'doc' AND memory_of IS NULL"),
	// a bot's old memory is a doc nobody reads now: its words are notes, read below
	notes: rows(
		sql,
		Schema.Struct({ bot: Schema.String, person: Schema.String, path: Schema.String }),
		"SELECT bot, person, path FROM bot_notes",
	),
	botOwners: rows(
		sql,
		Schema.Struct({ id: Schema.String, owner: Schema.String, connected: Schema.Int }),
		"SELECT id, owner, connected FROM bots WHERE owner IN (SELECT email FROM people WHERE state = 'active')",
	),
	memories: idsOf(sql, "docs", "id", "WHERE memory_of IS NOT NULL"),
	// a row's docs are read with their row, and a list of docs leaves them out
	onRows: idsOf(
		sql,
		"docs",
		"id",
		`WHERE id IN (WITH RECURSIVE within(id) AS (
			SELECT id FROM docs WHERE home LIKE 'row:%'
			UNION SELECT d.id FROM docs AS d JOIN within ON d.home = 'doc:' || within.id
		) SELECT id FROM within)`,
	),
	designs: idsOf(sql, "docs", "id", "WHERE kind = 'design'"),
	comparisons: rows(
		sql,
		Schema.Struct({ id: Schema.String, shown: Schema.Int, mark: Schema.Int }),
		`SELECT d.id, d.canvas AS shown, MAX(v.mark) AS mark FROM docs d
		 JOIN design_versions v ON v.file = d.id AND v.mark <> d.canvas
		 WHERE d.kind = 'design' GROUP BY d.id, d.canvas`,
	),
	whiteboards: idsOf(sql, "docs", "id", "WHERE kind = 'whiteboard'"),
	versions: rows(
		sql,
		Schema.Struct({ id: Schema.String, digest: Schema.String }),
		"SELECT doc AS id, digest FROM doc_versions WHERE doc NOT IN (SELECT id FROM docs WHERE memory_of IS NOT NULL)",
	),
	channels: idsOf(sql, "channels"),
	// a message that still stands: one retracted reads as gone, by design (Handlers, standingMessage)
	messages: idsOf(sql, "messages", "id", "WHERE archived = 0"),
	threads: rows(
		sql,
		Schema.Struct({ homeType: Schema.String, home: Schema.String, message: Schema.String }),
		"SELECT home_type AS homeType, home, MAX(id) AS message FROM messages GROUP BY home_type, home",
	),
	// a row with a bot is a chat with it, read as a chat below: not a coding session
	sessions: idsOf(sql, "code_sessions", "id", "WHERE bot IS NULL"),
	pulls: idsOf(sql, "code_changes"),
	bots: idsOf(sql, "bots"),
	hosted: idsOf(sql, "hosted_bots", "bot"),
	skills: idsOf(sql, "skills"),
	skillFiles: rows(
		sql,
		Schema.Struct({ id: Schema.String, digest: Schema.String }),
		// a draft that was thrown away may have lost its files (Skills.ts)
		`SELECT skills.id AS id, json_extract(file.value, '$.digest') AS digest FROM skills, json_each(skills.files) AS file
		WHERE skills.saved IS NOT NULL OR EXISTS (SELECT 1 FROM skill_files WHERE digest = json_extract(file.value, '$.digest'))`,
	),
	sharedNotes: idsOf(sql, "shared_notes"),
	chats: rows(
		sql,
		Schema.Struct({ id: Schema.String, person: Schema.String }),
		"SELECT id, owner AS person FROM code_sessions WHERE bot IS NOT NULL",
	),
	tasks: rows(
		sql,
		Schema.Struct({ id: Schema.String, person: Schema.String }),
		"SELECT id, person FROM bot_tasks",
	),
	connections: idsOf(sql, "connections"),
	dashboards: idsOf(sql, "dashboards"),
	automations: idsOf(sql, "automations"),
	tables: idsOf(sql, "data_tables"),
	// the tables a list holds: those at the top, not those in a doc
	topTables: idsOf(sql, "data_tables", "id", "WHERE home IS NULL"),
	rows: rows(
		sql,
		Schema.Struct({ id: Schema.String, table: Schema.String }),
		"SELECT id, table_id AS 'table' FROM data_rows",
	),
})
type Held = ReturnType<typeof heldBy>

/** Who reads: the first person who is in the workspace. */
const readerOf = (sql: Sql) =>
	rows(
		sql,
		Schema.Struct({ email: Schema.String }),
		"SELECT email FROM people WHERE state = 'active' ORDER BY joined_at, email LIMIT 1",
	)[0]?.email

const HOMES = ["issue", "project", "channel", "doc", "row"] as const
const isHome = (type: string): type is (typeof HOMES)[number] => HOMES.some((home) => home === type)

/**
 * Every read the Api serves, and how it is made here: with its default arguments, and once for
 * each record it is named by. A new read RPC does not typecheck until it is given a line.
 */
export const readsOf = (
	api: RpcClient.RpcClient<RpcGroup.Rpcs<typeof Api>>,
	held: Held,
	reader: "owners" | { readonly headers: { readonly [ACTOR_HEADER]: string } },
	me: string,
) => {
	const as = (email: string) => ({ headers: { [ACTOR_HEADER]: email } })
	const who = reader === "owners" ? as(me) : reader
	const each = <Of>(
		items: ReadonlyArray<Of>,
		of: (item: Of) => string,
		call: (item: Of) => Effect.Effect<unknown, Refused>,
	): ReadonlyArray<Read> => items.map((item) => one(of(item), call(item)))
	const hosted = new Set(held.hosted)
	const owners = held.botOwners.filter((bot) => hosted.has(bot.id))
	const live = owners.filter((bot) => bot.connected === 1)
	const retiredBy = new Set([
		me,
		...owners.filter((bot) => bot.connected === 0).map((bot) => bot.owner),
	])
	const retiredReaders = reader === "owners" ? [...retiredBy].map(as) : [reader]
	// With a fixed caller, the privacy tests ask for every id, including ones that should be refused.
	const eachHosted = (
		bots: typeof owners,
		call: (id: string, actor: typeof who) => Effect.Effect<unknown, Refused>,
	) => {
		const read = (id: string, actor: typeof who) => one(`hosted_bots ${id}`, call(id, actor))
		return reader === "owners"
			? bots.map(({ id, owner }) => read(id, as(owner)))
			: held.hosted.map((id) => read(id, reader))
	}
	const everyDoc = [...held.docs, ...held.designs, ...held.whiteboards]
	return {
		Me: [one("", api.Me(undefined, who))],
		People: [one("", api.People(undefined, who))],
		WorkspaceSizeGet: [one("", api.WorkspaceSizeGet(undefined, who))],
		WorkspacePrefix: [one("", api.WorkspacePrefix(undefined, who))],
		Machines: [one("", api.Machines(undefined, who))],
		Bots: [one("", api.Bots(undefined, who))],
		BotNames: [one("", api.BotNames(undefined, who))],
		HostedBots: [one("", api.HostedBots(undefined, who))],
		HostedBotsShared: [one("", api.HostedBotsShared(undefined, who))],
		HostedBotVersions: eachHosted(live, (id, actor) => api.HostedBotVersions({ id }, actor)),
		HostedBotsRetired: retiredReaders.map((actor) =>
			one("", api.HostedBotsRetired(undefined, actor)),
		),
		BotReplyPins: [one("", api.BotReplyPins(undefined, who))],
		BotChatsMine: [one("", api.BotChatsMine(undefined, who))],
		BotPlacesGet: [one("", api.BotPlacesGet(undefined, who))],
		BotsMuted: [one("", api.BotsMuted(undefined, who))],
		BotVoices: [one("", api.BotVoices(undefined, who))],
		BotChats: each(
			held.hosted,
			(bot) => `hosted_bots ${bot}`,
			(bot) => api.BotChats({ bot }, who),
		),
		BotChatGet: each(
			held.chats.filter((chat) => chat.person === me),
			(chat) => `code_sessions ${chat.id}`,
			(chat) => api.BotChatGet({ id: chat.id }, who),
		),
		BotReplyReactions: each(
			held.chats.filter((chat) => chat.person === me),
			(chat) => `code_sessions ${chat.id}`,
			(chat) => api.BotReplyReactions({ chat: chat.id }, who),
		),
		BotChatMade: each(
			held.chats.filter((chat) => chat.person === me),
			(chat) => `code_sessions ${chat.id}`,
			(chat) =>
				api.BotChatMade(
					{ id: chat.id, asked: { receipts: [], automations: [], tasks: [], watches: [] } },
					who,
				),
		),
		BotChatHandoffs: each(
			held.chats.filter((chat) => chat.person === me),
			(chat) => `code_sessions ${chat.id}`,
			(chat) => api.BotChatHandoffs({ id: chat.id }, who),
		),
		BotChatHelpers: each(
			held.chats.filter((chat) => chat.person === me),
			(chat) => `code_sessions ${chat.id}`,
			(chat) => api.BotChatHelpers({ id: chat.id }, who),
		),
		BotChatCosts: each(
			held.chats.filter((chat) => chat.person === me),
			(chat) => `code_sessions ${chat.id}`,
			(chat) => api.BotChatCosts({ id: chat.id }, who),
		),
		BotSpend: eachHosted(live, (bot, actor) => api.BotSpend({ bot }, actor)),
		SecretAsks: each(
			held.hosted,
			(bot) => `hosted_bots ${bot}`,
			(bot) => api.SecretAsks({ bot }, who),
		),
		ConnectionOffers: each(
			held.hosted,
			(bot) => `hosted_bots ${bot}`,
			(bot) => api.ConnectionOffers({ bot }, who),
		),
		BotTemplates: [one("", api.BotTemplates(undefined, who))],
		BotWatches: each(
			held.hosted,
			(bot) => `hosted_bots ${bot}`,
			(bot) => api.BotWatches({ bot }, who),
		),
		SkillList: [
			{
				of: "every skill, those put away too",
				call: Effect.map(
					Effect.all([
						api.SkillList({ archived: false }, who),
						api.SkillList({ archived: true }, who),
					]),
					(sides) => sides.flat().map((skill) => skill.id),
				),
				holds: { table: "skills", ids: held.skills },
			},
		],
		SharedNotesGet: [
			{
				of: "every shared note, those put away too",
				call: Effect.map(api.SharedNotesGet(undefined, who), (page) =>
					page.notes.map((note) => note.id),
				),
				holds: { table: "shared_notes", ids: held.sharedNotes },
			},
		],
		SharedNoteGet: each(
			held.sharedNotes,
			(id) => `shared_notes ${id}`,
			(id) => api.SharedNoteGet({ id }, who),
		),
		SkillFileGet: each(
			held.skillFiles,
			({ id, digest }) => `skill_files ${digest} of ${id}`,
			(file) => api.SkillFileGet(file, who),
		),
		SkillGet: each(
			held.skills,
			(id) => `skills ${id}`,
			(id) => api.SkillGet({ id }, who),
		),
		BotNotes: each(
			held.botOwners.filter((bot) => bot.owner === me),
			(bot) => `bots ${bot.id}`,
			(bot) => api.BotNotes({ bot: bot.id }, who),
		),
		BotNoteSearch: each(
			held.botOwners.filter((bot) => bot.owner === me),
			(bot) => `bots ${bot.id}`,
			(bot) => api.BotNoteSearch({ bot: bot.id, query: "memory" }, who),
		),
		BotNoteGet: each(
			held.notes.filter((note) => note.person === me),
			(note) => `bot_notes ${note.bot} ${note.path}`,
			(note) => api.BotNoteGet({ bot: note.bot, path: note.path }, who),
		),
		BotNoteProposals: each(
			held.botOwners.filter((bot) => bot.owner === me),
			(bot) => `bots ${bot.id}`,
			(bot) => api.BotNoteProposals({ bot: bot.id }, who),
		),
		BotSuggestions: eachHosted(live, (bot, actor) => api.BotSuggestions({ bot }, actor)),
		BotCheckIn: eachHosted(live, (bot, actor) => api.BotCheckIn({ bot }, actor)),
		BotLearning: eachHosted(owners, (bot, actor) => api.BotLearning({ bot }, actor)),
		BotNoteHistory: each(
			held.botOwners.filter((bot) => bot.owner === me),
			(bot) => `bots ${bot.id}`,
			(bot) => api.BotNoteHistory({ bot: bot.id, path: null }, who),
		),
		Pulse: [one("", api.Pulse(undefined, who))],
		IssueList: [
			{
				of: "every issue, archived too",
				call: toTheEnd(
					(after) =>
						Effect.map(
							api.IssueList(
								{
									filter: { archived: true },
									take: 200,
									...(after === undefined ? {} : { after }),
								},
								who,
							),
							(page) => ({ entries: page.entries, next: page.cursor }),
						),
					(issue) => issue.id,
				),
				holds: { table: "issues", ids: held.issues.map((issue) => issue.id) },
			},
			one("as a list opens", api.IssueList({ filter: {}, take: 50 }, who)),
		],
		IssuePlace: each(
			held.issues,
			(issue) => `issues ${issue.id} (number ${issue.number})`,
			(issue) => api.IssuePlace({ number: issue.number, filter: {}, order: "board" }, who),
		),
		IssueCounts: [one("", api.IssueCounts({ filter: {} }, who))],
		IssueGet: each(
			held.issues,
			(issue) => `issues ${issue.id} (number ${issue.number})`,
			(issue) => api.IssueGet({ number: issue.number }, who),
		),
		ActivityPage: [
			...each(
				held.issues,
				(issue) => `issues ${issue.id} (what happened to it)`,
				(issue) => api.ActivityPage({ type: "issue", id: issue.id }, who),
			),
			...each(
				held.projects,
				(id) => `projects ${id} (what happened to it)`,
				(id) => api.ActivityPage({ type: "project", id }, who),
			),
		],
		IssueDelegation: each(
			held.issues,
			(issue) => `issues ${issue.id} (delegation)`,
			(issue) => api.IssueDelegation({ id: issue.id }, who),
		),
		ProjectList: [
			{
				of: "every project, archived too",
				call: toTheEnd(
					(after) =>
						Effect.map(
							api.ProjectList(
								{
									filter: { archived: true },
									take: 200,
									...(after === undefined ? {} : { after }),
								},
								who,
							),
							(page) => ({ entries: page.entries, next: page.cursor }),
						),
					(project) => project.id,
				),
				holds: { table: "projects", ids: held.projects },
			},
		],
		ProjectGet: each(
			held.projects,
			(id) => `projects ${id}`,
			(id) => api.ProjectGet({ id }, who),
		),
		DocList: (["doc", "design", "whiteboard"] as const).map((kind) => ({
			of: `every ${kind}, archived too`,
			call: Effect.map(api.DocList({ filter: { archived: true, kind } }, who), (docs) =>
				docs.map((doc) => doc.id),
			),
			holds: {
				table: "docs",
				ids: (kind === "doc"
					? held.docs
					: kind === "design"
						? held.designs
						: held.whiteboards
				).filter((id) => !held.memories.includes(id) && !held.onRows.includes(id)),
			},
		})),
		DocGet: each(
			everyDoc,
			(id) => `docs ${id}`,
			(id) => api.DocGet({ id }, who),
		),
		DocBodyGet: each(
			held.docs,
			(id) => `docs ${id}`,
			(id) => api.DocBodyGet({ id, since: 0 }, who),
		),
		DocVersionGet: each(
			held.versions,
			(version) => `doc_versions ${version.id} ${version.digest}`,
			(version) => api.DocVersionGet(version, who),
		),
		DocEdits: each(
			held.docs,
			(id) => `docs ${id}`,
			(id) => api.DocEdits({ id }, who),
		),
		DocMentionedIn: each(
			held.docs,
			(id) => `docs ${id}`,
			(id) => api.DocMentionedIn({ id }, who),
		),
		DocSuggestions: each(
			held.docs,
			(id) => `docs ${id}`,
			(doc) => api.DocSuggestions({ doc }, who),
		),
		DesignCompare: each(
			held.comparisons,
			({ id }) => `docs ${id}`,
			({ id, mark, shown }) =>
				api.DesignCompare({ id, target: { _tag: "Version", mark, shown } }, who),
		),
		DesignGet: each(
			held.designs,
			(id) => `docs ${id}`,
			(id) => api.DesignGet({ id, since: 0 }, who),
		),
		DesignVersions: each(
			held.designs,
			(id) => `docs ${id}`,
			(id) => api.DesignVersions({ id }, who),
		),
		DesignAgentEdits: each(
			held.designs,
			(id) => `docs ${id}`,
			(id) => api.DesignAgentEdits({ id }, who),
		),
		WhiteboardGet: each(
			held.whiteboards,
			(id) => `docs ${id}`,
			(id) => api.WhiteboardGet({ id }, who),
		),
		Channels: [
			{
				of: "every channel, archived too",
				call: Effect.map(api.Channels({ archived: true }, who), (channels) =>
					channels.map((channel) => channel.id),
				),
				holds: { table: "channels", ids: held.channels },
			},
			one("as the list opens", api.Channels({}, who)),
		],
		ProjectThreads: [one("", api.ProjectThreads(undefined, who))],
		Milestones: each(
			held.projects,
			(id) => `projects ${id}`,
			(project) => api.Milestones({ project }, who),
		),
		Cycles: [one("", api.Cycles(undefined, who))],
		CycleAdded: each(
			held.cycles,
			(id) => `cycles ${id}`,
			(id) => api.CycleAdded({ id, offset: 0 }, who),
		),
		Labels: [one("archived too", api.Labels({ archived: true }, who))],
		ChannelGet: each(
			held.channels,
			(id) => `channels ${id}`,
			(id) => api.ChannelGet({ id }, who),
		),
		ConversationsOpened: [
			{
				of: "where the caller last was",
				call: Effect.map(api.ConversationsOpened(undefined, who), (opened) => [
					opened.map((row) => `${row.conversation} at ${row.at}`).join(", "),
				]),
			},
		],
		Connections: [
			{
				of: "every connection",
				call: Effect.map(api.Connections({}, who), (connections) =>
					connections.map((connection) => connection.id),
				),
			},
		],
		ConnectionGet: each(
			held.connections,
			(id) => `connections ${id}`,
			(id) => api.ConnectionGet({ id }, who),
		),
		StandingList: each(
			held.connections,
			(id) => `connections ${id}`,
			(connection) => api.StandingList({ connection }, who),
		),
		ProjectChannels: each(
			held.projects,
			(id) => `projects ${id}`,
			(project) => api.ProjectChannels({ project }, who),
		),
		ThreadsMine: [one("", api.ThreadsMine(undefined, who))],
		CodePromptSearch: [one("original prompt", api.CodePromptSearch({ text: "login" }, who))],
		CodeList: [
			one(
				"every session the reader may list",
				toTheEnd(
					(after) =>
						Effect.map(
							api.CodeList(
								{ filter: {}, take: 200, ...(after === undefined ? {} : { after }) },
								who,
							),
							(page) => ({ entries: page.entries, next: page.cursor }),
						),
					(session) => session.id,
				),
			),
		],
		CodeGet: each(
			held.sessions,
			(id) => `code_sessions ${id}`,
			(id) => api.CodeGet({ id }, who),
		),
		SessionPulls: [one("", api.SessionPulls(undefined, who))],
		PullsOpen: [one("", api.PullsOpen(undefined, who))],
		PullGet: each(
			held.pulls,
			(id) => `code_changes ${id}`,
			(id) => api.PullGet({ id }, who),
		),
		PullsToStart: each(
			held.projects,
			(id) => `projects ${id}`,
			(project) => api.PullsToStart({ project }, who),
		),
		CodeNotes: each(
			held.sessions,
			(id) => `code_sessions ${id}`,
			(session) => api.CodeNotes({ session }, who),
		),
		CodePullComments: each(
			held.sessions,
			(id) => `code_sessions ${id}`,
			(session) => api.CodePullComments({ session }, who),
		),
		Search: [one("for a common letter", api.Search({ text: "a", take: 50 }, who))],
		Approvals: [one("", api.Approvals(undefined, who))],
		ApprovalsPast: [one("", api.ApprovalsPast({ take: 200 }, who))],
		Refusals: [one("", api.Refusals({ take: 200 }, who))],
		// everyone's, each as its person: what bots changed, with the place each line is on
		BotTimeline: each(
			held.botOwners,
			(bot) => `bots ${bot.id}`,
			(bot) => api.BotTimeline({ asked: { bot: bot.id, take: TIMELINE_MOST } }, as(bot.owner)),
		),
		Stars: [one("", api.Stars(undefined, who))],
		WhiteboardItems: [one("", api.WhiteboardItems(undefined, who))],
		Views: [one("", api.Views(undefined, who))],
		IssueTemplates: [one("", api.IssueTemplates(undefined, who))],
		DashboardList: [
			{
				of: "every dashboard, archived too",
				// the read answers one side at a time, as it does of automations
				call: Effect.map(
					Effect.all([
						api.DashboardList({ archived: false }, who),
						api.DashboardList({ archived: true }, who),
					]),
					(sides) => sides.flat().map((dashboard) => dashboard.id),
				),
				holds: { table: "dashboards", ids: held.dashboards },
			},
		],
		DashboardGet: each(
			held.dashboards,
			(id) => `dashboards ${id}`,
			(id) => api.DashboardGet({ id }, who),
		),
		AutomationSecretList: [
			one(
				"the secrets a person's automations sign in with",
				api.AutomationSecretList(undefined, who),
			),
		],
		ChannelFiles: each(
			held.channels,
			(id) => `the files of channel ${id}`,
			(id) => api.ChannelFiles({ id }, who),
		),
		ChannelPins: each(
			held.channels,
			(id) => `the pins of channel ${id}`,
			(id) => api.ChannelPins({ id }, who),
		),
		AutomationList: [
			{
				of: "every automation, archived too",
				// the read answers one side at a time: those not archived, or those archived
				call: Effect.map(
					Effect.all([
						api.AutomationList({ archived: false }, who),
						api.AutomationList({ archived: true }, who),
					]),
					(sides) => sides.flat().map((automation) => automation.id),
				),
				holds: { table: "automations", ids: held.automations },
			},
		],
		AutomationGlances: [one("", api.AutomationGlances({}, who))],
		AutomationsHere: each(
			held.projects,
			(id) => `projects ${id}`,
			(id) => api.AutomationsHere({ on: "project", record: id }, who),
		),
		AutomationGet: each(
			held.automations,
			(id) => `automations ${id}`,
			(id) => api.AutomationGet({ id }, who),
		),
		AutomationActionsOf: each(
			held.connections,
			(id) => `connections ${id}`,
			(id) => api.AutomationActionsOf({ connection: id }, who),
		),
		AutomationSamples: each(
			held.automations,
			(id) => `automations ${id}`,
			(id) => api.AutomationSamples({ id }, who),
		),
		AutomationsPaused: [one("", api.AutomationsPaused(undefined, who))],
		BuiltInRules: [one("", api.BuiltInRules(undefined, who))],
		TriageRules: [one("", api.TriageRules(undefined, who))],
		StaleRules: [one("", api.StaleRules(undefined, who))],
		StaleRuleCount: [],
		AutomationRunList: [
			one(
				"every run",
				toTheEnd(
					(after) =>
						Effect.map(
							api.AutomationRunList(
								{ filter: {}, take: 200, ...(after === undefined ? {} : { after }) },
								who,
							),
							(page) => ({ entries: page.entries, next: page.cursor }),
						),
					(run) => run.id,
				),
			),
		],
		AutomationRunsWaiting: [one("", api.AutomationRunsWaiting({}, who))],
		Slas: [one("", api.Slas(undefined, who))],
		AutomationRunsListed: [one("", api.AutomationRunsListed({}, who))],
		// a run's trace is read from the service that ran it, for the person it ran as alone: none of
		// it is kept in this workspace's rows, so a copy of them has nothing of it to read
		AutomationRunTrace: [],
		// the list above reads every run's row; one run's page reads the same row
		AutomationRunGet: [],
		// a try compiles the draft its writer sees: none is kept to try, and one with problems
		// refuses where the Builder says so, so there is nothing of a workspace to try here
		AutomationStepTest: [],
		// asking a question runs a query a person wrote: there is no default one, and none is kept
		QuestionAsk: [],
		Usage: [one("by bot, 90 days", api.Usage({ period: "90", by: "bot" }, who))],
		TableList: [
			one("the live tables", api.TableList({}, who)),
			{
				of: "every table at the top, archived too",
				call: Effect.map(api.TableList({ archived: true }, who), (tables) =>
					tables.map((table) => table.id),
				),
				holds: { table: "data_tables", ids: held.topTables },
			},
		],
		RowsOpen: [one("", api.RowsOpen({}, who))],
		RowCards: [
			one(
				"the first rows",
				api.RowCards({ ids: held.rows.slice(0, 50).map((row) => row.id) }, who),
			),
		],
		TableGet: each(
			held.tables,
			(id) => `data_tables ${id}`,
			(id) => api.TableGet({ id }, who),
		),
		RowsMovedSince: each(
			held.tables,
			(id) => `data_tables ${id}`,
			(id) => api.RowsMovedSince({ table: id, since: 0 }, who),
		),
		RowList: held.tables.map((table) => ({
			of: `data_tables ${table}: every row, archived too`,
			// the read answers one side at a time: the rows not archived, or those archived
			call: Effect.map(
				Effect.forEach([false, true], (archived) =>
					toTheEnd(
						(after) =>
							Effect.map(
								api.RowList(
									{ table, take: 200, archived, ...(after === undefined ? {} : { after }) },
									who,
								),
								(page) => ({ entries: page.rows, next: page.next }),
							),
						(row) => row.id,
					),
				),
				(sides) => sides.flat(),
			),
			holds: {
				table: "data_rows",
				ids: held.rows.flatMap((row) => (row.table === table ? [row.id] : [])),
			},
		})),
		RowGet: each(
			held.rows,
			(row) => `data_rows ${row.id}`,
			(row) => api.RowGet({ id: row.id }, who),
		),
		InboxRead: [one("", api.InboxRead(undefined, who))],
		NotificationsGet: [one("", api.NotificationsGet(undefined, who))],
		PreferencesGet: [one("", api.PreferencesGet(undefined, who))],
		Following: each(
			held.projects.slice(0, 1),
			(id) => `projects ${id}`,
			(id) => api.Following({ type: "project", id }, who),
		),
		Attachments: [
			...each(
				held.issues,
				(issue) => `issues ${issue.id}`,
				(issue) => api.Attachments({ homeType: "issue", home: issue.id }, who),
			),
			...each(
				held.projects,
				(id) => `projects ${id}`,
				(home) => api.Attachments({ homeType: "project", home }, who),
			),
		],
		Contacts: [one("", api.Contacts({ take: 500 }, who))],
		Files: [
			...each(
				held.issues,
				(issue) => `issues ${issue.id}`,
				(issue) => api.Files({ homeType: "issue", home: issue.id }, who),
			),
			...each(
				held.projects,
				(id) => `projects ${id}`,
				(home) => api.Files({ homeType: "project", home }, who),
			),
			...each(
				everyDoc,
				(id) => `docs ${id}`,
				(home) => api.Files({ homeType: "doc", home }, who),
			),
		],
		ThreadPage: held.threads.flatMap((thread) =>
			isHome(thread.homeType)
				? [
						one(
							`the newest messages on ${thread.homeType} ${thread.home}`,
							api.ThreadPage({ homeType: thread.homeType, home: thread.home }, who),
						),
					]
				: [],
		),
		Thread: held.threads.flatMap((thread) =>
			isHome(thread.homeType)
				? [
						one(
							`messages on ${thread.homeType} ${thread.home}`,
							api.Thread({ homeType: thread.homeType, home: thread.home }, who),
						),
					]
				: [
						{
							of: `messages on ${thread.homeType} ${thread.home}`,
							call: Effect.die(`a thread on a ${thread.homeType}: no screen reads one`),
						},
					],
		),
		ChannelPage: held.channels.flatMap((id) =>
			(["older", "newer"] as const).map((way) =>
				one(
					`the ${way} messages of channel ${id}`,
					api.ChannelPage(
						{ id, way, from: way === "older" ? { _tag: "Newest" } : { _tag: "Seen", at: 0 } },
						who,
					),
				),
			),
		),
		ChannelThread: held.threads.flatMap((thread) =>
			thread.homeType === "channel"
				? [
						one(
							`a thread of channel ${thread.home}`,
							api.ChannelThread({ id: thread.home, message: thread.message }, who),
						),
					]
				: [],
		),
		MessageGet: each(
			held.messages,
			(id) => `messages ${id}`,
			(id) => api.MessageGet({ id }, who),
		),
	} satisfies { readonly [Name in ReadRpc]: ReadonlyArray<Read> }
}

/** What a failed read says: the refusal's words, or the defect's. */
const said = (cause: Cause.Cause<Refused>): string => {
	const refused = Cause.findErrorOption(cause)
	return refused._tag === "Some"
		? `${refused.value.tag}: ${refused.value.message}`
		: String(Cause.squash(cause))
}

/** A read made outside the Api: nothing when it answered, and why when it did not. */
const tried = <A>(read: string, of: string, work: () => A): ReadonlyArray<Finding> => {
	try {
		const answer = answering(work)
		return Result.isFailure(answer)
			? [{ read, of, why: `${answer.failure.refused}: ${answer.failure.reason}` }]
			: []
	} catch (error) {
		return [{ read, of, why: isRefused(error) ? error.message : String(error) }]
	}
}

/** What goes with messages yet to be sent: a read takes one it cannot read for plain words, so each is read here. */
const sentWithFindings = (sql: Sql): ReadonlyArray<Finding> =>
	(["code_sessions", "code_waiting"] as const).flatMap((table) =>
		rows(
			sql,
			SentWithRow,
			`SELECT id, sent_with AS sentWith FROM ${table} WHERE sent_with IS NOT NULL`,
		).flatMap(({ id, sentWith }) => tried("sent with", `${table} ${id}`, () => readKept(sentWith))),
	)
const SentWithRow = Schema.Struct({ id: Schema.String, sentWith: Schema.String })

/** The door's reads: search to its end, and a get of every record the door names. */
const doorFindings = (sql: Sql, held: Held, me: string, at: number): ReadonlyArray<Finding> => {
	const board = makeBoard(sql)
	const door = makeDoor(board)
	const call: DoorCall = {
		actor: person(me, at, "mcp"),
		link: (path) => `https://rehearsal.invalid${path}`,
		newId: (type) => `${type}_rehearsal`,
	}
	const keys = new Map(held.issues.map((issue) => [issue.number, issue.id]))
	const prefix = board.settings.prefix()
	const seen = new Set<string>()
	const searched = tried("door search", "every issue, archived too", () => {
		let after: string | undefined = undefined
		for (let pages = 0; pages < 10_000; pages += 1) {
			const page = door.search(
				{ archived: true, limit: 200, ...(after === undefined ? {} : { after }) },
				call,
			)
			for (const issue of page.issues) {
				seen.add(issue.key)
			}
			if (page.cursor === null) {
				break
			}
			after = page.cursor
		}
	})
	return [
		...searched,
		...(searched.length > 0
			? []
			: [...keys].flatMap(([number, id]) =>
					seen.has(`${prefix}-${number}`)
						? []
						: [{ read: "door search", of: `issues ${id} (number ${number})`, why: "left out" }],
				)),
		...[...keys].flatMap(([number, id]) =>
			tried("door get", `issues ${id} (number ${number})`, () =>
				door.get({ key: `${prefix}-${number}` }, call),
			),
		),
		...[...held.docs, ...held.designs, ...held.whiteboards].flatMap((id) =>
			tried("door get", `docs ${id}`, () => door.get({ doc: id }, call)),
		),
		...held.projects.flatMap((id) =>
			tried("door get", `projects ${id}`, () => door.get({ project: id }, call)),
		),
		...held.sessions.flatMap((id) =>
			tried("door get", `code_sessions ${id}`, () => door.get({ code: id }, call)),
		),
		...held.automations.flatMap((id) =>
			tried("door get", `automations ${id}`, () => door.get({ automation: id }, call)),
		),
		...tried("door whoami", "", () => door.whoami(call)),
		...tried("door activity", "", () => door.activity({}, call)),
		...tried("door approvals", "", () => door.approvals(call)),
	]
}

/**
 * Restores the backup into the database given (a fresh one), under this code, and reads
 * everything: what could not be read, or was left out of a list that should hold it.
 */
export const rehearse = (
	sql: Sql,
	backup: Backup | Iterable<string>,
	at: number,
): Effect.Effect<{ readonly reads: number; readonly findings: ReadonlyArray<Finding> }> =>
	Effect.gen(function* () {
		const board = makeBoard(sql)
		const unrestored = tried("restore", "", () => {
			if ("version" in backup) {
				board.restore(backup)
				return
			}
			sql.atomically(() => {
				const into = restoringLines(sql)
				for (const line of backup) {
					into.take(line)
				}
				into.done()
			})
		})
		if (unrestored.length > 0) {
			return { reads: 0, findings: unrestored }
		}
		const me = readerOf(sql)
		if (me === undefined) {
			return { reads: 0, findings: [{ read: "restore", of: "people", why: "no one is in it" }] }
		}
		const held = heldBy(sql)
		const api = yield* RpcTest.makeClient(Api).pipe(
			Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS, { hosted: true })))),
		)
		const plan: { readonly [name: string]: ReadonlyArray<Read> } = readsOf(api, held, "owners", me)
		const findings: Array<Finding> = []
		let reads = 0
		for (const [read, each] of Object.entries(plan)) {
			for (const { of, call, holds } of each) {
				reads += 1
				// what a read logs as it fails is why: the handlers answer a defect as Unavailable
				const logged: Array<string> = []
				const exit = yield* Effect.exit(call).pipe(
					Effect.provide(
						Logger.layer([
							Logger.make(({ message, cause }) =>
								logged.push(
									[JSON.stringify(message), Cause.pretty(cause)]
										.filter((part) => part !== "")
										.join(" "),
								),
							),
						]),
					),
				)
				if (Exit.isFailure(exit)) {
					findings.push({ read, of, why: [said(exit.cause), ...logged].join(" | ") })
				} else if (holds !== undefined) {
					const got = new Set(exit.value)
					findings.push(
						...holds.ids.flatMap((id) =>
							got.has(id) ? [] : [{ read, of: `${holds.table} ${id}`, why: `left out of ${of}` }],
						),
					)
				}
			}
		}
		const door = doorFindings(sql, held, me, at)
		return { reads, findings: [...findings, ...door, ...sentWithFindings(sql)] }
	}).pipe(Effect.scoped)
