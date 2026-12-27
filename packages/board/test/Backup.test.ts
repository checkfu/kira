import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { backup, LEFT_OUT, restore, TABLES } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { FIRST_PAGE } from "../src/Designs.ts"
import { person } from "../src/Values.ts"
import { migrate, rows } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { memory } from "./sqlite.ts"

/** One row of each table a backup carries beyond a workspace's records, as the board writes them. */
it("restores only the reader's private reply references from a personal backup", () => {
	const sql = memory()
	makeBoard(sql)
	for (const who of ["ada", "ben"]) {
		sql.run(
			"INSERT INTO bot_reply_pins VALUES (?,?,?)",
			who + "@example.com",
			"chat_" + who,
			"turn",
		)
	}
	const copy = memory()
	makeBoard(copy)
	restore(copy, backup(sql, "ada@example.com"))
	assert.deepStrictEqual(
		rows(copy, Schema.Struct({ chat: Schema.String }), "SELECT chat FROM bot_reply_pins"),
		[{ chat: "chat_ada" }],
	)
})

const ROWS: ReadonlyArray<readonly [string, Readonly<Record<string, string | number | null>>]> = [
	[
		"bot_reply_reactions",
		{
			person: "ada@example.com",
			chat: "chat_1",
			turn: "t1",
			emoji: "👍",
			said: "Done",
			at: 1,
			told: 0,
		},
	],
	["bot_sections", { person: "ada@example.com", id: "s1", name: "Work", place: 1, folded: 0 }],
	["bot_places", { person: "ada@example.com", item: "agent_1", section: "s1" }],
	["design_versions", { file: "f", mark: 3, canvas: "{}" }],
	[
		"connections",
		{
			id: "c1",
			owner: "agent_1",
			server: "https://tools.example/mcp",
			brings_outside: 1,
			own_account: null,
			state: "on",
			attempt: 2,
			created_by: "ada@example.com",
			created_at: 1,
			updated_at: 2,
		},
	],
	[
		"connection_tools",
		{
			id: "t1",
			connection: "c1",
			name: "search",
			description: "Finds things",
			read_only: 1,
			policy: "allow",
			// what the tool takes, as the server listed it: no secret, and what a step's fields are drawn from
			input_schema: '{"type":"object","properties":{"query":{"type":"string"}}}',
			created_at: 1,
			updated_at: 2,
		},
	],
	[
		"standing_approvals",
		{
			id: "s1",
			bot: "agent_1",
			connection: "c1",
			tool: "search",
			fixed: "{}",
			uses: 5,
			remaining: 4,
			expires_at: 9,
			state: "on",
			granted_by: "ada@example.com",
			created_at: 1,
			updated_at: 2,
		},
	],
	["standing_uses", { standing: "s1", at: 3, digest: "abc", summary: "query" }],
	// a member's private conversation in a chat app, linked to a project (ProjectChatApp.ts), and the sessions it started
	[
		"project_chat_channels",
		{
			id: "inc_000000000000000000000002",
			project: "proj_1",
			person: "ada@example.com",
			type: "chatapp",
			sender: "U0ADA",
			path: "/v1/incoming/inc_000000000000000000000002",
			agent: "agent_host_1",
			application: "A0APP",
			team: "T0TEAM",
			created_at: 1,
			revoked_at: null,
		},
	],
	["chat_app_sessions", { session: "sess_1", channel: "inc_000000000000000000000002", at: 1 }],
	// a person's sign-in to an app, for a connection (ConnectionSignIns.ts)
	[
		"connection_signins",
		{
			id: "signin_0000000000000001",
			connection: "conn_1",
			person: "ada@example.com",
			state: "waiting",
			why: null,
			return_to: "/bots/agent_1",
			client_id: "client_1",
			token_endpoint: "https://auth.example.com/token",
			resource: null,
			scope: null,
			started_at: 1,
			ended_at: null,
		},
	],
	// and to a bot (BotChatChannels.ts)
	[
		"bot_chat_channels",
		{
			id: "inc_000000000000000000000001",
			bot: "agent_1",
			person: "ada@example.com",
			type: "chatapp",
			sender: "U0ADA",
			path: "/v1/incoming/inc_000000000000000000000001",
			application: "A0APP",
			team: "T0TEAM",
			created_at: 1,
			revoked_at: null,
			held: 0,
		},
	],
	// a run of a task or a watch in its person's conversation with the bot (ConversationRuns.ts)
	[
		"bot_conversation_runs",
		{
			id: "kira-run-task-task_1-abc",
			source: "task",
			source_id: "task_1",
			bot: "agent_1",
			person: "ada@example.com",
			slot: 1,
			patience: 60_000,
			title: "Morning summary",
			text: "Kira run: Task: Morning summary, 9:00",
			state: "sent",
			why: null,
			chat: "chat_1",
			outside: 1,
			kind: "due",
			created_at: 1,
			sent_at: 2,
			ended_at: null,
		},
	],
	// a bot handed work to another of its person's (BotHandoffs.ts)
	[
		"bot_handoffs",
		{
			id: "chat_1h",
			from_bot: "agent_1",
			to_bot: "agent_2",
			person: "ada@example.com",
			from_chat: "chat_0",
			depth: 1,
			at: 5,
		},
	],
	// a bot split work among helpers, one of which has ended (BotHelpers.ts)
	[
		"bot_helper_sets",
		{
			id: "helpers_1",
			bot: "agent_1",
			person: "ada@example.com",
			chat: "chat_0",
			asked_at: 5,
			stop_at: null,
			told_at: 9,
		},
	],
	[
		"bot_helpers",
		{ session: "chat_1h", helper_set: "helpers_1", place: 0, state: "done", said: "Read it." },
	],
	// an app outside kira asked one of its person's bots something (BotAsks.ts)
	[
		"bot_asks",
		{
			id: "chat_1q",
			chat: "chat_1q",
			app: "agent_3",
			person: "ada@example.com",
			digest: "d",
			outside: 0,
			at: 1,
		},
	],
	// what a deleted session cost
	[
		"deleted_costs",
		{
			kind: "session",
			purpose: null,
			project: "p1",
			automation: null,
			person: "ada@example.com",
			model: "big",
			billed: "workspace",
			micros: 1200,
			unpriced: 0,
			input: 70,
			output: 30,
			cached: 900,
			at: 1,
			host: "session_1",
		},
	],
	// a picture a bot made in a conversation of its person's (BotPictures.ts)
	[
		"bot_pictures",
		{
			id: "picture_1",
			session: "chat_1q",
			bot: "agent_3",
			person: "ada@example.com",
			name: "Harbour.png",
			prompt: "A harbour",
			shape: "square",
			quality: "medium",
			model: "a-model",
			state: "made",
			micros: 43_000,
			blob: "pictures/1",
			size: 9,
			at: 1,
		},
	],
	// a key a person made for their scripts, whose digest stays out (ScriptKeys.ts)
	["script_keys", { bot: "agent_3" }],
	// a program of their machine a person gave a bot that runs there (BotPrograms.ts)
	[
		"bot_programs",
		{
			id: "program_1",
			bot: "agent_3",
			machine: "machine_1",
			program: "{}",
			tools: "[]",
			created_at: 1,
		},
	],
	// what a bot suggested to its person, and the bot that checks in with them (BotSuggestions.ts)
	[
		"bot_suggestions",
		{
			id: "sugg_1",
			bot: "agent_1",
			person: "ada@example.com",
			kind: "task",
			words: "List what is due.",
			cron: "0 9 * * 1-5",
			timezone: "UTC",
			why: "You ask for it each morning.",
			at: 5,
			state: "dismissed",
			ended_at: 6,
		},
	],
	["main_bots", { person: "ada@example.com", bot: "agent_1", task: "task_checkin_1", at: 5 }],
	// a second model looked at a bot's call before its person was asked (BotReviews.ts)
	[
		"bot_reviews",
		{
			session: "chat_1",
			call: "call_1",
			address: "https://notes.example/mcp",
			tool: "send",
			state: "referred",
			why: "You named nobody to send it to.",
			at: 5,
		},
	],
	// a bot offered its person to use an app (ConnectionOffers.ts)
	[
		"connection_offers",
		{
			id: "offer_0001",
			bot: "agent_1",
			person: "ada@example.com",
			chat: "chat_1",
			app: "notes",
			name: "Notes",
			address: "notes.example",
			why: "To read your notes",
			asked_at: 5,
			outside: 0,
			ended: "declined",
			ended_at: 6,
		},
	],
	// a note a shared bot proposed from a teammate's conversation (BotNoteProposals.ts)
	[
		"bot_note_proposals",
		{
			id: "prop_1",
			bot: "agent_1",
			path: "review.md",
			text: "Two people look at every change.",
			from_person: "ben@example.com",
			at: 3,
			state: "open",
			ended_at: null,
		},
	],
	// what every bot reads, what is proposed for it, and what a person says of themselves (SharedNotes.ts)
	[
		"shared_notes",
		{ id: "n1", path: "rules.md", text: "Be brief", archived: 0, created_at: 1, updated_at: 2 },
	],
	[
		"shared_note_proposals",
		{
			id: "p1",
			path: "rules.md",
			text: "Be kind",
			was: "Be brief",
			by: "agent_1",
			person: "ada@example.com",
			outside: 0,
			sent: 1,
			at: 3,
			state: "open",
			ended_at: null,
		},
	],
	["about_people", { seq: 1, person: "ada@example.com", text: "Short answers", at: 1 }],
	// how a job is done, for any bot (Skills.ts)
	[
		"skills",
		{
			id: "skill_1",
			name: "weekly-report",
			use_when: "When someone asks for the weekly report",
			text: "Read what closed.",
			saved: "ada@example.com",
			source: null,
			artifact: "artifact_1",
			version: 2,
			held: "d1",
			archived: 0,
			created_at: 1,
			updated_at: 2,
			files: '[{"path":"run.sh","size":2,"digest":"d9"}]',
			origin: null,
		},
	],
	["skill_files", { digest: "d9", size: 2, encoding: "utf8", content: "ls" }],
	// what a bot's watch is to start on: an event, or what was delivered to it (BotWatches.ts)
	[
		"bot_watch_hits",
		{
			id: "watch_1:line:issue:i1:created:5",
			watch: "watch_1",
			at: 5,
			words: "An issue was filed",
			outside: 0,
		},
	],
	// what a page a bot watches said when it was last read (WatchedPages.ts)
	[
		"bot_watch_pages",
		{ watch: "watch_1", url: "https://example.com/", every: 60, check_at: 5, text: "Hello" },
	],
	// where the agent service keeps a bot's files for one person, who alone is told of it
	["bot_folders", { bot: "agent_1", person: "ada@example.com", store: "memstore_1", made_at: 1 }],
	[
		"bot_kept_files",
		{
			bot: "agent_1",
			person: "ada@example.com",
			path: "budget.xlsx",
			file: "file_1",
			size: 9,
			at: 1,
		},
	],
	// a bot's notes and what changed in them, for its person alone (BotNotes.ts)
	[
		"bot_notes",
		{
			bot: "agent_1",
			person: "ada@example.com",
			path: "people/ada.md",
			text: "Short PRs.",
			by: "agent_1",
			created_at: 1,
			updated_at: 2,
		},
	],
	[
		"bot_note_history",
		{
			seq: 1,
			bot: "agent_1",
			person: "ada@example.com",
			path: "people/ada.md",
			was: null,
			now: "Short PRs.",
			by: "agent_1",
			kind: "bot",
			at: 2,
			undoes: null,
		},
	],
	[
		"code_changes",
		{
			id: "pr1",
			repo: "acme/app",
			number: 7,
			title: "Fix it",
			url: "https://code.example/acme/app/pull/7",
			state: "open",
			opened_at: 1,
			at: 2,
		},
	],
	[
		"code_change_checks",
		{ change: "pr1", name: "ci", sha: "abc", status: "completed", conclusion: "success", at: 3 },
	],
	["code_change_fixes", { change: "pr1", issue: "i1" }],
]

const ada = (at: number) => person("ada@example.com", at)

describe("a backup", () => {
	it("holds every table the workspace has, but the ones it says it leaves out", () => {
		const sql = memory()
		migrate(sql, MIGRATIONS)
		const here = rows(
			sql,
			Schema.Struct({ name: Schema.String }),
			"SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
		).map((table) => table.name)
		const kept: ReadonlyArray<string> = TABLES
		const left = LEFT_OUT.map((each) => each.table)
		// a new table is put in the backup, or said to be left out and why: never forgotten
		assert.deepStrictEqual(
			here.filter((table) => !kept.includes(table) && !left.includes(table)),
			[],
		)
		// and neither list names a table that is gone, or the same table twice
		assert.deepStrictEqual(
			[...kept, ...left].filter((table) => !here.includes(table)),
			[],
		)
		assert.deepStrictEqual(
			kept.filter((table) => left.includes(table)),
			[],
		)
	})

	it("carries what people set up and what a host told of: each row comes back as it was", () => {
		const sql = memory()
		migrate(sql, MIGRATIONS)
		for (const [table, row] of ROWS) {
			const columns = Object.keys(row)
			sql.run(
				`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
				...Object.values(row),
			)
		}
		const taken = backup(sql)
		const copy = memory()
		migrate(copy, MIGRATIONS)
		restore(copy, taken)
		for (const [table, row] of ROWS) {
			const held = taken.tables[table] ?? []
			assert.strictEqual(held.length, 1, table)
			assert.deepInclude(held[0], row, table)
			assert.deepStrictEqual(backup(copy).tables[table], held, table)
		}
	})

	it("names every column of a connection's tables: a new one is looked at before it rides in a dump", () => {
		const sql = memory()
		migrate(sql, MIGRATIONS)
		// none of these holds a key, a token or a secret: the credential is in the bot's vault on
		// the host (a connection's credential_id names one in the agent service's vault, no more).
		// A column added to one of these tables fails here until it is read and listed.
		const LOOKED_AT = {
			connections:
				"id, owner, server, signed_in_by, brings_outside, own_account, tools_digest, attempt, checked, checking_since, state, why, archived, created_by, created_at, updated_at, kind, catalog_id, credential_id, attached, label",
			connection_tools:
				"id, connection, name, description, read_only, policy, archived, created_at, updated_at, input_schema",
			standing_approvals:
				"id, bot, connection, tool, fixed, uses, remaining, expires_at, state, granted_by, archived, created_at, updated_at",
			standing_uses: "standing, at, digest, summary",
			// a bot's door keys are in vaults on the host: here only their digests
			hosted_bots:
				"bot, name, emoji, instructions, model, door, agent, vault, key_digest, failure, behind, created_at, updated_at, offered, shared, remade_at, purpose, draft, retired_at, spend_limit, skills, applied, effort, mode, tools_off, backups, secrets, pictures, may_manage, made_by, sites, engine, machine_folders, away_at",
			hosted_bot_keys: "bot, person, vault, key_digest, failure, created_at, away_at",
			// whom a bot is shared with: told to its own person and not to the people chosen
			hosted_bot_people: "bot, person, added_at",
			hosted_bot_readers: "bot, person",
			bot_folders: "bot, person, store, made_at",
			// what a bot did on its person's computer: `act` and `said`, which hold the text of files, stay out
			bot_machine_acts:
				"id, bot, person, machine, project, folder, kind, what, act, undoes, state, said, at, begun_at, done_at",
			bot_kept_files: "bot, person, path, file, size, at",
			bot_conversation_runs:
				"id, source, source_id, bot, person, slot, patience, title, text, state, why, chat, created_at, sent_at, ended_at, outside, kind, answer, automation_visit, reply_seq",
			bot_chat_channels:
				"id, bot, person, type, sender, path, application, team, created_at, revoked_at, held",
			project_chat_channels:
				"id, project, person, type, sender, path, agent, application, team, created_at, revoked_at",
			chat_app_sessions: "session, channel, at",
			connection_signins:
				"id, connection, person, state, why, return_to, client_id, token_endpoint, resource, scope, started_at, ended_at, verifier, redirect",
			// a bot's notes: their words are its person's alone, and a backup of anyone else's leaves them out
			bot_notes: "bot, person, path, text, by, created_at, updated_at, until",
			bot_note_history: "seq, bot, person, path, was, now, by, kind, at, undoes, was_until",
			// an automation's secret: where the agent service keeps it, and not even a digest of it
			automation_secrets:
				"owner, name, site, header, before, vault, credential, made_at, replaced_at",
			// a workspace's model keys: the agent service keeps the key, and this names it alone
			model_keys: "id, provider, by, created_at, updated_at",
			// a second model's look at a bot's call: the app and the tool, never what the call held
			bot_reviews: "session, call, address, tool, state, why, at",
			// a bot's offer to use an app: its words, and which connection
			connection_offers:
				"id, bot, person, chat, app, name, address, why, asked_at, outside, connection, ended_at, ended",
			// a bot's ask for one: its words, never a value
			secret_asks:
				"id, bot, person, name, site, header, before, why, asked_at, outside, ended_at, ended, connection, own, chat",
		}
		for (const [table, columns] of Object.entries(LOOKED_AT)) {
			assert.strictEqual(
				rows(
					sql,
					Schema.Struct({ name: Schema.String }),
					"SELECT name FROM pragma_table_xinfo(?) WHERE hidden = 0",
					table,
				)
					.map((column) => column.name)
					.join(", "),
				columns,
				table,
			)
		}
	})

	it("keeps a design's versions, so an edit made before the backup is undone on the copy as on the original", () => {
		const made = makeBoard(memory())
		made.people.join("ada@example.com", "Ada", ada(1))
		made.docs.create({ id: "f", kind: "design", title: "Home" }, ada(10), "create")
		made.designs.paste(
			"f",
			{ page: FIRST_PAGE },
			`<div style="width: 100px"><p>One</p></div>`,
			ada(20),
			"draw",
		)
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.include(copy.designs.html("f")[0]?.html ?? "", "One")
		const last =
			copy
				.history("doc", "f")
				.filter((line) => line.field === "canvas")
				.at(-1)?.seq ?? 0
		// the version the line goes back to is one the copy holds: without it, this is refused
		copy.undo(last, ada(40), "undo")
		made.undo(last, ada(40), "undo")
		assert.deepStrictEqual(copy.designs.html("f"), made.designs.html("f"))
		assert.notInclude(copy.designs.html("f")[0]?.html ?? "", "One")
	})

	it("leaves a bot's notes, and the doc they came from, out of a backup of anyone but their person", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join("ada@example.com", "Ada", person("ada@example.com", 1))
		made.people.invite("ben@example.com", person("ada@example.com", 1))
		made.people.join("ben@example.com", "Ben", person("ben@example.com", 1))
		const bot = `agent_${"c".repeat(32)}`
		made.bots.connect(bot, "Claude", person("ada@example.com", 2))
		const actor = {
			by: bot,
			kind: "agent" as const,
			for: "ada@example.com",
			door: "mcp" as const,
			at: 5,
		}
		made.docs.remember(bot, "Claude", 4)
		made.botNotes.remember("a.md", "Ada's dentist is Dr Quill", actor)
		const own = JSON.stringify(backup(sql, "ada@example.com"))
		const others = JSON.stringify(backup(sql, "ben@example.com"))
		assert.include(own, "Quill")
		assert.include(own, `memory_${"c".repeat(32)}`)
		assert.notInclude(others, "Quill")
		assert.notInclude(others, `memory_${"c".repeat(32)}`)
	})

	it("restores one of before that still carries the errors and the deploys", () => {
		const sql = memory()
		migrate(sql, MIGRATIONS)
		const made = backup(sql)
		const withErrorsAndDeploys = {
			...made,
			tables: {
				...made.tables,
				error_groups: [{ id: "e1", source: "api", title: "TypeError", state: "open", opened: 2 }],
				deploys: [{ id: "d1", worker: "api", version: "v1", number: 1, current: 1 }],
			},
		}
		const fresh = memory()
		migrate(fresh, MIGRATIONS)
		restore(fresh, withErrorsAndDeploys)
		assert.deepStrictEqual(backup(fresh).tables, made.tables)
		// and one that says how old it is, from when those tables stood
		const older = memory()
		migrate(older, MIGRATIONS)
		restore(older, { ...withErrorsAndDeploys, step: MIGRATIONS.length - 1 })
		assert.deepStrictEqual(backup(older).tables, made.tables)
	})
})
