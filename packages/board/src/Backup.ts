import { holdRestoredLinks } from "./PublicLinks.ts"
import { Schema } from "effect"
import { readBy } from "./BotReach.ts"
import { readable } from "./Channels.ts"
import { refusal } from "./Refused.ts"
import { SKILL_SEEN_BY } from "./Skills.ts"
import { mayReadConversation } from "./Said.ts"
import { keepOwner } from "./People.ts"
import { any, migrate, rows, stepsDone } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { MIGRATIONS } from "./Tables.ts"

/**
 * A workspace as one value: every row of every table. Taking one and
 * restoring it into an empty database gives the same workspace, so this is
 * the backup, the way to move a workspace, and how one made by an older
 * version of kira is brought in.
 *
 * No key, token or secret is in it: a connection's credential lives in its bot's vault on the
 * host, and an automation's secret in a vault of its own there, never in a table here
 * (Backup.test.ts names every column their tables have).
 *
 * The index a search reads is not in it: the database rebuilds it as rows go in, from each
 * doc's title, text and words.
 */
export const TABLES = [
	"settings",
	"workspace",
	"prefixes",
	"counters",
	"people",
	"bots",
	"projects",
	"milestones",
	"cycles",
	"labels",
	"issues",
	"machines",
	"code_sessions",
	"code_comments",
	"code_waiting",
	"code_turn_costs",
	"side_costs",
	"deleted_costs",
	"code_viewed",
	"session_events",
	"said",
	"channels",
	"channel_mutes",
	"bot_mutes",
	"bot_voices",
	"bot_sections",
	"bot_places",
	"channel_members",
	"messages",
	"links",
	"updates",
	"bot_reply_pins",
	"bot_reply_reactions",
	"stars",
	"views",
	"issue_templates",
	"files",
	"contacts",
	"emoji",
	"attachments",
	"follows",
	"person_settings",
	"session_reviews",
	"session_marks",
	"docs",
	"doc_versions",
	"suggestions",
	"suggestion_hunks",
	"design_pages",
	"design_layers",
	"design_tokens",
	"design_fonts",
	"design_text_styles",
	"design_motions",
	"design_heads",
	"design_versions",
	"whiteboard_shapes",
	"whiteboard_steps",
	"whiteboard_items",
	"data_tables",
	"data_rows",
	"hosted_bot_defaults",
	"dashboards",
	"automations",
	"automation_versions",
	"automation_triggers",
	"automation_runs",
	"automation_run_spends",
	"automation_step_outputs",
	"automation_totals",
	"automation_hooks",
	"automation_secrets",
	"secret_asks",
	"automation_notices",
	"imports",
	"read_marks",
	"channel_pins",
	"notices",
	"notice_causes",
	"bot_mentions",
	"hosted_bots",
	"hosted_bot_keys",
	"hosted_bot_people",
	"hosted_bot_readers",
	"bot_folders",
	"bot_kept_files",
	"model_keys",
	"bot_budgets",
	"bot_notes",
	"bot_groups",
	"bot_group_members",
	"bot_group_turns",
	"bot_note_history",
	"bot_tasks",
	"bot_watches",
	"bot_conversation_runs",
	"bot_chat_channels",
	"project_chat_channels",
	"connection_signins",
	"chat_app_sessions",
	"bot_handoffs",
	"bot_helper_sets",
	"bot_helpers",
	"bot_asks",
	"bot_pictures",
	"bot_machine_acts",
	"script_keys",
	"bot_programs",
	"bot_note_proposals",
	"bot_suggestions",
	"main_bots",
	"bot_learning",
	"bot_learned",
	"bot_note_tells",
	"bot_model_moves",
	"bot_reviews",
	"skills",
	"skill_files",
	"shared_notes",
	"shared_note_proposals",
	"about_people",
	"bot_watch_hits",
	"bot_watch_pages",
	"bot_code",
	"connections",
	"connection_tools",
	"connection_bots",
	"connection_offers",
	"standing_approvals",
	"standing_uses",
	"code_changes",
	"code_change_checks",
	"code_change_fixes",
	"code_change_comments",
	"code_change_tells",
	"public_links",
	"changes",
] as const
type Table = (typeof TABLES)[number]

/** The indexes a search reads: each a table of its own and the five the database keeps under it. */
const WORD_INDEXES = ["doc_words", "issue_words", "message_words", "project_words"].flatMap(
	(index) => ["", "_config", "_content", "_data", "_docsize", "_idx"].map((part) => index + part),
)
/** Indexes that read the words where they are kept, and keep none: what was said, and bots' notes. */
const READING_INDEXES = ["said_words", "bot_note_words", "shared_note_words"].flatMap((index) =>
	["", "_config", "_data", "_docsize", "_idx"].map((part) => index + part),
)

/** Tables kira no longer has: a backup from before still carries them, and they go in nowhere. */
const RETIRED_TABLES: ReadonlySet<string> = new Set([
	"error_groups",
	"error_counts",
	"error_samples",
	"deploys",
])

/**
 * The tables a backup leaves out, each with why: indexes, the database's own, and bookkeeping
 * that begins again. What people made or set up is never here. Every table the workspace has is in TABLES or
 * here (Backup.test.ts): a new one is put in the backup or named here, never forgotten.
 */
export const LEFT_OUT: ReadonlyArray<{ readonly table: string; readonly why: string }> = [
	{
		table: "webhook_samples",
		why: "deliveries of a webhook, kept a few only for a draft to take its fields from; they say nothing a backup should carry",
	},
	...[...WORD_INDEXES, ...READING_INDEXES].map((table) => ({
		table,
		why: "a search index: the database rebuilds it as the rows it reads go in",
	})),
	{ table: "migrations", why: "which changes to the tables have run: the database's own count" },
	{
		table: "conversation_opened",
		why: "where each person last was: it starts again, and no history is kept of it",
	},
	{
		table: "bot_recalled",
		why: "which notes each conversation was told lately: a note is only told once more",
	},
	{ table: "sqlite_sequence", why: "the database's own counters" },
	{
		table: "host_silences",
		why: "since when the agent service has said nothing of a conversation: it is seen again",
	},
	{
		table: "door_unchanged",
		why: "retry receipts for the original workspace and its agents, without content",
	},
	{ table: "group_undos", why: "undo receipts for the original workspace history" },
	{ table: "restores", why: "confirmation receipts for the original workspace history" },
	{ table: "amended", why: "retry bookkeeping for a field's current run of saves, not content" },
	{ table: "approvals", why: "a held command waiting for a yes: not history" },
	{ table: "refusals", why: "the gate's log of refused commands: not history" },
	{
		table: "read_sources",
		why: "what each read was seen to ask, for open pages: it is learned again",
	},
	{ table: "beats", why: "a count of readings that moved, for open pages: it starts again" },
	{
		table: "blob_copies",
		why: "whether files are in both buckets: a restored workspace looks at each again",
	},
	{ table: "blobs_gone", why: "bytes the server has still to delete: a chore, not content" },
	{ table: "restore_files", why: "the files being checked after a restore into this workspace" },
	{ table: "backup_files_waiting", why: "pending copies for backups in this workspace's buckets" },
	{
		table: "hosted_vaults_gone",
		why: "vaults the server has still to drop on the host: a chore, not content",
	},
	{
		table: "host_keys_gone",
		why: "keys the server has still to remove on the host: a chore, not content",
	},
	{
		table: "connections_gone",
		why: "disconnected connections whose keys the server has still to find on the host: a chore, not content",
	},
	{
		table: "host_folders_gone",
		why: "kept files of deleted bots the server has still to drop on the host: a chore, not content",
	},
	{
		table: "hosted_agents_gone",
		why: "agents of deleted bots the server has still to archive on the host: a chore, not content",
	},
	{
		table: "bot_watch_copies_gone",
		why: "copies of watches that are gone the server has still to archive on the host: a chore, not content",
	},
	{
		table: "host_runs_to_stop",
		why: "runs the server has still to stop on the host: a chore, not content",
	},
	{
		table: "design_thumbs",
		why: "small pictures of designs: each is drawn again from its design",
	},
	{
		table: "code_script_runs",
		why: "what runs now on people's machines, and how the last run there went: not history",
	},
	{ table: "code_says", why: "words waiting to be sent to a host: gone once sent" },
	{
		table: "bot_chat_files",
		why: "files waiting for a chat to start: they are on the host, and in its session once it has",
	},
	{
		table: "code_start_files",
		why: "files given to a session before it began: they live on the agent service or in the bucket for a day at most once it began or never did, and a restored row would point at nothing",
	},
	{
		table: "host_hook",
		why: "the agent service's webhook and its signing secret: a secret is never in a backup, and a restored workspace registers its own",
	},
	{
		table: "workspace_secrets",
		why: "secrets sealed with this deployment's own key: a secret is never in a backup, and no other deployment could open them",
	},
	{
		table: "github_app",
		why: "the workspace's app on GitHub, whose key is a sealed secret: a restored workspace makes its own",
	},
	{ table: "github_repos", why: "the repositories that app is on: gone with it" },
	{ table: "github_lent", why: "tokens of that app the agent service holds, each for an hour" },
	{ table: "github_errands", why: "who is on GitHub's pages to make it, for an hour" },
	{
		table: "push_devices",
		why: "the address and keys each person's devices are reached by: whoever holds them could reach the device, and each turns its notices on again",
	},
	{ table: "push_shown", why: "what each device was told: gone with the devices" },
	{
		table: "webhook_verify_secrets",
		why: "the signing secrets webhook addresses check deliveries by: a secret is never in a backup, and the person gives each again where it is used",
	},
	{
		table: "code_hook_events",
		why: "what each repository's webhook was heard to send: a restored workspace has its own",
	},
	{
		table: "webhook_samples",
		why: "what the automations' webhooks have delivered while nobody watched: a restored workspace has its own, and what its sender sent is theirs",
	},
	{
		table: "deliveries_seen",
		why: "which deliveries were taken, so a replay does nothing: thirty days of bookkeeping",
	},
	{
		table: "code_forgets",
		why: "deleted sessions a machine is still to be told of, or said it could not remove all of: a chore, not content",
	},
	{ table: "design_ops", why: "the ids of ops a canvas applied, so one sent again does nothing" },
	{ table: "doc_heads", why: "a doc's open sitting: its counters begin again from the text" },
	{ table: "doc_items", why: "a doc's blocks, made again from its text when it is next edited" },
	{ table: "doc_ops", why: "the ops of a doc's open sitting: they go when the next begins" },
]

const Cell = Schema.Union([Schema.String, Schema.Finite, Schema.Null])
const Row = Schema.Record(Schema.String, Cell)
export const Backup = Schema.Struct({
	version: Schema.Literal(1),
	/**
	 * How many migrations the workspace had run when it was taken, so a later version can bring its
	 * rows on from there. Absent from one taken before this was kept: that is not known.
	 */
	step: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100_000 }))),
	tables: Schema.Record(Schema.String, Schema.Array(Row)),
})
export type Backup = typeof Backup.Type

const Column = Schema.Struct({ name: Schema.String })
/** A table's own columns: not the ones the database works out. */
const columnsOf = (sql: Sql, table: string) =>
	rows(sql, Column, "SELECT name FROM pragma_table_xinfo(?) WHERE hidden = 0", table).map(
		(column) => column.name,
	)

/**
 * The columns a backup leaves out, of tables it holds. How an agent on a person's machine stands
 * just now is a reading its machine sends again, and what it asks is for that person alone. So is
 * what a setup script wrote there, and what they said of it, which was for one start. `carry` and
 * `agent_lost` are columns nothing reads any more.
 */
export const LEFT_OUT_COLUMNS: Partial<Record<(typeof TABLES)[number], ReadonlyArray<string>>> = {
	// and the digest of the key a session holds on its machine, which opens kira for that run alone, and
	// what its agent there takes, whose commands name skills on that person's computer
	code_sessions: [
		"standing_detail",
		"setup",
		"setup_answer",
		"carry",
		"agent_lost",
		"key_digest",
		"agent_options",
	],
	// what an ask says to its person alone, until it is over
	session_events: ["whole"],
	// a script's key opens the door for whoever holds it: its app comes back, and a new key is made for it
	script_keys: ["digest"],
	// the text of files on a person's own computer, which kira holds a day at most
	bot_machine_acts: ["act", "said"],
	// the proof of a sign-in that is not finished: nothing to take back out of a backup
	connection_signins: ["verifier", "redirect"],
	// what the agent service holds of a watched app is this workspace's: one restored has its own made
	bot_watch_pages: ["copy", "sent", "run", "run_at"],
}

/** The columns of a table that a backup holds. */
export const columnsKept = (sql: Sql, table: (typeof TABLES)[number]): ReadonlyArray<string> =>
	columnsOf(sql, table).filter((column) => LEFT_OUT_COLUMNS[table]?.includes(column) !== true)

/** The channels ?1 may not read: direct conversations they are not in (the rule). */
const HIDDEN_CHANNELS = `(SELECT id FROM channels WHERE NOT ${readable.channel("channels", "?1")})`
/** The messages ?1 may not read: said in one of those, or on a bot's old memory doc. */
const HIDDEN_MESSAGES = `(SELECT id FROM messages WHERE NOT ${readable.message("messages", "?1")})`

/** The notices of ?1, but for those of a direct conversation they are no longer in. */
const OWN_NOTICES = `person = ?1 AND NOT (subject_type = 'channel' AND subject IN ${HIDDEN_CHANNELS})`

/** The bots in kira that ?1 may open: theirs, and those shared with them. */
const OPEN_BOTS = `(SELECT h.bot FROM hosted_bots AS h JOIN bots AS b ON b.id = h.bot WHERE ${readBy("?1")})`

/** The conversations ?1 may read: a coding session's is everyone's, a chat with a bot its person's alone. */
const READ_CONVERSATIONS = `(SELECT s.id FROM code_sessions AS s WHERE ${mayReadConversation("s", "?1")})`

/**
 * The tables every member reads every row of, as kira shows each of them to all: what the work is,
 * how the workspace is set up, and which bots, apps, automations and runs it has.
 */
export const EVERYONES = [
	"settings",
	"workspace",
	"prefixes",
	"counters",
	"people",
	"bots",
	"projects",
	"milestones",
	"cycles",
	"labels",
	"issues",
	"machines",
	// sums by person and by bot, of what is gone: no conversation is named in one
	"deleted_costs",
	"updates",
	"issue_templates",
	"contacts",
	"attachments",
	"session_reviews",
	"session_marks",
	"design_pages",
	"design_layers",
	"design_tokens",
	"design_fonts",
	"design_text_styles",
	"design_motions",
	"design_heads",
	"design_versions",
	"whiteboard_shapes",
	"whiteboard_steps",
	"whiteboard_items",
	"data_tables",
	"data_rows",
	"dashboards",
	// an automation, whoever it runs as, and each run with what its steps took in and gave back
	"automations",
	"automation_versions",
	"automation_triggers",
	"automation_runs",
	"automation_run_spends",
	"automation_step_outputs",
	"automation_totals",
	"automation_hooks",
	"imports",
	// a bot named in a channel or on a record, never in a direct conversation
	"bot_mentions",
	"model_keys",
	"shared_notes",
	"connections",
	"connection_tools",
	"standing_approvals",
	"standing_uses",
	"code_changes",
	"code_change_checks",
	"code_change_fixes",
	"code_change_comments",
	"code_change_tells",
	"public_links",
] as const satisfies ReadonlyArray<Table>

/**
 * What a person's own backup holds of every other table: the rows this is true of, for the reader
 * ?1. The whole workspace is the deployer's dump, and the database's.
 *
 * A new table does not typecheck until it is in one of the two. Which one is what kira's pages say:
 * a row that a teammate is shown nowhere is its person's. WhoseRows.test.ts puts a row that is one
 * person's own in each table here, and asks as somebody else.
 */
const OWN = {
	channels: `id NOT IN ${HIDDEN_CHANNELS}`,
	channel_members: `channel NOT IN ${HIDDEN_CHANNELS}`,
	channel_mutes: `person = ?1 AND channel NOT IN ${HIDDEN_CHANNELS}`,
	messages: `id NOT IN ${HIDDEN_MESSAGES}`,
	channel_pins: `channel NOT IN ${HIDDEN_CHANNELS}`,
	files: `NOT (home_type = 'message' AND home IN ${HIDDEN_MESSAGES})`,
	emoji: `message NOT IN ${HIDDEN_MESSAGES}`,
	links: `NOT (source_type = 'message' AND source IN ${HIDDEN_MESSAGES}) AND NOT (target_type = 'message' AND target IN ${HIDDEN_MESSAGES})`,
	bot_reply_pins: "person = ?1",
	// a chat with a bot, all that was said and asked for in it and what waits to be said, is its person's
	code_sessions: `id IN ${READ_CONVERSATIONS}`,
	session_events: `session IN ${READ_CONVERSATIONS}`,
	code_waiting: `session IN ${READ_CONVERSATIONS}`,
	said: `session IN ${READ_CONVERSATIONS}`,
	// what each turn of one cost: a teammate is told of sums alone
	code_turn_costs: `session IN ${READ_CONVERSATIONS}`,
	side_costs: `session IN ${READ_CONVERSATIONS}`,
	// a coding session a bot was asked for in one
	bot_code: `chat IN ${READ_CONVERSATIONS}`,
	// and so is what they told a bot to do or to look for, and what it asked them for
	bot_tasks: "person = ?1",
	bot_watches: "person = ?1",
	secret_asks: "person = ?1",
	// the names and sites of a person's secrets, and the key a bot opens the door with for each person
	automation_secrets: "owner = ?1",
	hosted_bot_keys: "person = ?1",
	bot_reply_reactions: "person = ?1",
	bot_sections: "person = ?1",
	bot_voices: "person = ?1",
	bot_places: "person = ?1",
	// what someone starred, follows and has read is their own, but in a conversation they have left
	stars: `person = ?1 AND NOT (record_type = 'channel' AND record IN ${HIDDEN_CHANNELS})`,
	follows: `person = ?1 AND NOT (subject_type = 'channel' AND subject IN ${HIDDEN_CHANNELS}) AND NOT (subject_type = 'message' AND subject IN ${HIDDEN_MESSAGES})`,
	read_marks: `person = ?1 AND NOT (subject_type = 'channel' AND subject IN ${HIDDEN_CHANNELS}) AND NOT (subject_type = 'message' AND subject IN ${HIDDEN_MESSAGES})`,
	// and so is how they set kira up for themselves
	person_settings: "person = ?1",
	bot_mutes: "person = ?1",
	hosted_bot_defaults: "person = ?1",
	// a view is everyone's once its person shares it
	views: "owner = ?1 OR shared = 1",
	// what waits in an inbox is its person's alone: a line of it may hold what their bot answered
	notices: OWN_NOTICES,
	automation_notices: "person = ?1",
	notice_causes: `notice IN (SELECT id FROM notices WHERE ${OWN_NOTICES}) AND NOT (source_type = 'message' AND source IN ${HIDDEN_MESSAGES})`,
	// a skill is the workspace's once a person saved it; a draft is its person's alone
	skills: SKILL_SEEN_BY("?1"),
	skill_files: `digest IN (SELECT json_extract(file.value, '$.digest') FROM skills, json_each(skills.files) AS file WHERE ${SKILL_SEEN_BY("?1")})`,
	// a bot's notes are its person's alone, and so is the old memory doc they came from
	bot_notes: "person = ?1",
	// what a bot is told, and its limit: only for who may open it. Everyone reads its name in `bots`
	hosted_bots: `bot IN ${OPEN_BOTS}`,
	bot_budgets: `bot IN ${OPEN_BOTS}`,
	// whom a person shares a bot of theirs with: theirs alone, and not told to the people chosen
	hosted_bot_people: "bot IN (SELECT id FROM bots WHERE owner = ?1)",
	// which bots that are gone they still read their chats with: theirs alone
	hosted_bot_readers: "person = ?1",
	// which files a bot keeps for whom: theirs alone
	bot_folders: "person = ?1",
	bot_kept_files: "person = ?1",
	// a run in a conversation holds what a watch heard in channels: its person's alone, as the conversation is
	bot_conversation_runs: "person = ?1",
	// a member's link of a chat app to a bot: theirs alone
	bot_chat_channels: "person = ?1",
	project_chat_channels: "person = ?1",
	chat_app_sessions: "channel IN (SELECT id FROM project_chat_channels WHERE person = ?1)",
	// an attempt to sign in is its person's alone
	connection_signins: "person = ?1",
	// which of a person's bots handed work to which: theirs alone
	bot_handoffs: "person = ?1",
	// what a person's bot split among helpers, and what each said: theirs alone
	bot_helper_sets: "person = ?1",
	bot_helpers: "helper_set IN (SELECT id FROM bot_helper_sets WHERE person = ?1)",
	// what a person's connected apps asked bots: theirs alone
	bot_asks: "person = ?1",
	// the pictures a bot made in a conversation, and the words they were asked for in: its person's alone
	bot_pictures: "person = ?1",
	// what a bot did in its person's folders on their own computer: theirs alone
	bot_machine_acts: "person = ?1",
	// which of a person's connected apps are keys for their scripts: theirs alone
	script_keys: "bot IN (SELECT id FROM bots WHERE owner = ?1)",
	// the programs of a person's own machine they gave their bots: theirs alone
	bot_programs: "bot IN (SELECT id FROM bots WHERE owner = ?1)",
	// which of a person's bots take a workspace connection's tools: theirs alone
	connection_bots: "bot IN (SELECT id FROM bots WHERE owner = ?1)",
	// which apps a bot offered its person to use: theirs alone
	connection_offers: "person = ?1",
	// a note proposed from a teammate's conversation: its text is theirs and the bot's person's alone
	bot_note_proposals: "from_person = ?1 OR bot IN (SELECT id FROM bots WHERE owner = ?1)",
	// a shared note proposed and not sent on yet is its person's alone, as is what they say of themselves
	shared_note_proposals: "sent = 1 OR person = ?1",
	about_people: "person = ?1",
	// what a bot suggested to its person, and which bot is their main one: theirs alone
	bot_suggestions: "person = ?1",
	main_bots: "person = ?1",
	bot_learning: "bot IN (SELECT id FROM bots WHERE owner = ?1)",
	bot_learned: "session IN (SELECT id FROM code_sessions WHERE owner = ?1)",
	bot_note_tells: "session IN (SELECT id FROM code_sessions WHERE owner = ?1)",
	bot_model_moves: "session IN (SELECT id FROM code_sessions WHERE owner = ?1)",
	// what a second model said of a bot's calls: its person's alone, as the conversation is
	bot_reviews: "session IN (SELECT id FROM code_sessions WHERE owner = ?1)",
	// what a watch is waiting to start on, which may hold what was delivered to it: its person's alone
	bot_watch_hits: "watch IN (SELECT id FROM bot_watches WHERE person = ?1)",
	// what a page said when a watch last read it: its person's alone, as the watch is
	bot_watch_pages: "watch IN (SELECT id FROM bot_watches WHERE person = ?1)",
	bot_note_history: "person = ?1",
	// a group of bots, and what was said in it, are its person's alone
	bot_groups: "person = ?1",
	bot_group_members: "grp IN (SELECT id FROM bot_groups WHERE person = ?1)",
	bot_group_turns: "grp IN (SELECT id FROM bot_groups WHERE person = ?1)",
	docs: readable.memoryDoc("docs.id", "?1"),
	doc_versions: readable.memoryDoc("doc_versions.doc", "?1"),
	suggestions: readable.memoryDoc("suggestions.doc", "?1"),
	suggestion_hunks: `suggestion IN (SELECT id FROM suggestions WHERE ${readable.memoryDoc("suggestions.doc", "?1")})`,
	changes: readable.change("changes", "?1"),
	// comments on what is on a person's machine are theirs
	code_comments: readable.comment("code_comments", "?1"),
	// which files someone looked at is their own
	code_viewed: "person = ?1",
} satisfies Readonly<Record<Exclude<Table, (typeof EVERYONES)[number]>, string>>

/** The rule of each table that has one; a table without one is everyone's. */
export const HELD_BACK: Partial<Record<Table, string>> = OWN

/**
 * Everything the workspace holds; for a person, what they may read of it (see HELD_BACK). It is held
 * whole in memory: a workspace's own is read as lines (BackupLines.ts), which say the same.
 */
export const backup = (sql: Sql, reader?: string): Backup =>
	sql.atomically(() => ({
		version: 1,
		step: stepsDone(sql),
		tables: Object.fromEntries(
			TABLES.map((table) => {
				const held = reader === undefined ? undefined : HELD_BACK[table]
				return [
					table,
					rows(
						sql,
						Row,
						`SELECT ${columnsKept(sql, table)
							.map((column) => `"${column}"`)
							.join(", ")} FROM ${table}${held === undefined ? "" : ` WHERE ${held}`}`,
						...(held === undefined ? [] : [reader ?? ""]),
					),
				]
			}),
		),
	}))

/** Tables a backup taken before a rename calls by their old names, and columns likewise. */
const RENAMED_TABLES = new Map([
	["agents", "bots"],
	["agent_mentions", "bot_mentions"],
])
const RENAMED_COLUMNS = new Map([
	["bot_mentions", new Map([["agent", "bot"]])],
	["session_reviews", new Map([["agent", "bot"]])],
	["session_marks", new Map([["agent", "bot"]])],
])

/** A backup's rows under today's names, whichever version of kira took it. */
const renamed = (from: Backup): Backup["tables"] =>
	Object.fromEntries(
		Object.entries(from.tables).map(([name, held]) => {
			const table = RENAMED_TABLES.get(name) ?? name
			const columns = RENAMED_COLUMNS.get(table)
			return [
				table,
				columns === undefined
					? held
					: held.map((row) =>
							Object.fromEntries(
								Object.entries(row).map(([column, cell]) => [columns.get(column) ?? column, cell]),
							),
						),
			]
		}),
	)

/** Refuses when the workspace holds anything at all: a backup goes only into an empty one. */
export const mustBeEmpty = (sql: Sql): void => {
	for (const table of TABLES) {
		if (any(sql, `SELECT 1 FROM ${table} LIMIT 1`)) {
			throw refusal("IdTaken", "This workspace already holds something. Restore into an empty one.")
		}
	}
}

/** Every table the workspace has of its own, whatever else its object keeps beside them. */
const OWN_TABLES = [...LEFT_OUT.map(({ table }) => table), ...TABLES].filter(
	// the database's own, which it makes and clears itself
	(table) => table !== "sqlite_sequence",
)

/**
 * Takes an empty workspace back to how its tables were after `step` migrations, so rows from then
 * go into the tables they came out of. `migrate` brings it on again, moving what later versions
 * moved. Only within a restore, which checks that it is empty and takes all of this back if it fails.
 */
export const tablesAsOf = (sql: Sql, step: number): void => {
	if (step > MIGRATIONS.length) {
		throw refusal(
			"BadInput",
			"A newer version of kira took this backup. Upgrade this workspace first, then restore it.",
		)
	}
	if (step === MIGRATIONS.length) {
		return
	}
	for (const { name } of rows(
		sql,
		Column,
		"SELECT name FROM sqlite_master WHERE type = 'view' AND name GLOB 'lake_*'",
	)) {
		sql.run(`DROP VIEW "${name}"`)
	}
	// an index's own table takes the five under it along
	for (const table of OWN_TABLES) {
		sql.run(`DROP TABLE IF EXISTS ${table}`)
	}
	migrate(sql, MIGRATIONS.slice(0, step))
}

/** The tables a backup may put rows into, as the database stands: never its own, nor what is left out. */
const taking = (sql: Sql): ReadonlySet<string> => {
	const leftOut = new Set(LEFT_OUT.map(({ table }) => table))
	return new Set(
		rows(
			sql,
			Column,
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'",
		)
			.map(({ name }) => name)
			.filter((name) => !leftOut.has(name)),
	)
}

/** Puts rows into tables, refusing a table or a column the database doesn't have. */
export const placing = (sql: Sql) => {
	const known = taking(sql)
	const mustTake = (table: string) => {
		if (!known.has(table)) {
			throw refusal(
				"BadInput",
				`The backup has a table this version doesn't, ${table.slice(0, 60)}, so what it holds would be lost. Restore it into the version that took it, then upgrade.`,
			)
		}
	}
	const place = (table: string, held: Backup["tables"][string]) => {
		mustTake(table)
		const columns = columnsOf(sql, table)
		for (const row of held) {
			const given = Object.keys(row)
			if (given.some((column) => !columns.includes(column))) {
				throw refusal("BadInput", `The backup's ${table} has a column this version doesn't.`)
			}
			sql.run(
				`INSERT INTO ${table} (${given.map((column) => `"${column}"`).join(", ")}) VALUES (${given.map(() => "?").join(", ")})`,
				...given.map((column) => row[column] ?? null),
			)
		}
	}
	return { mustTake, place }
}

/** Puts each table's rows in. */
const putIn = (sql: Sql, tables: Backup["tables"]) => {
	const { mustTake, place } = placing(sql)
	const filled = Object.entries(tables).filter(([, held]) => held.length > 0)
	// a table it can't take at all is said before any column of one it can: that is what is lost
	for (const [table] of filled) {
		mustTake(table)
	}
	for (const [table, held] of filled) {
		place(table, held)
	}
}

/**
 * Puts a backup into a workspace that holds nothing yet. All of it goes in, or none. One taken by
 * an older version goes into the tables as they were then, and is brought on as a workspace of
 * that age is when it is upgraded.
 */
export const restore = (sql: Sql, from: Backup): void =>
	sql.atomically(() => {
		mustBeEmpty(sql)
		// the errors and deploys of before stay in the backup only: what they held is read by no
		// screen now, and their rows go in nowhere. Any other table this version doesn't take is refused.
		const { step, tables: allTables } = from
		const tables = Object.fromEntries(
			Object.entries(allTables).filter(([table]) => !RETIRED_TABLES.has(table)),
		)
		if (step === undefined) {
			// its age isn't known: today's names, in the order their rows may go in
			const renamedTables = renamed({ ...from, tables })
			const order = new Map<string, number>(TABLES.map((table, at) => [table, at]))
			putIn(
				sql,
				Object.fromEntries(
					Object.entries(renamedTables).sort(
						([one], [other]) =>
							(order.get(one) ?? TABLES.length) - (order.get(other) ?? TABLES.length),
					),
				),
			)
			keepOwner(sql)
			holdRestoredLinks(sql)
			return
		}
		tablesAsOf(sql, step)
		putIn(sql, tables)
		migrate(sql, MIGRATIONS)
		holdRestoredLinks(sql)
	})
