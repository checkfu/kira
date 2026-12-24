import type { Schema } from "effect"
import { actorOf } from "@kira/board/Bots"
import { makeDoor } from "@kira/board/Door"
import type { Command } from "@kira/board/DoorSchemas"
import { person } from "@kira/board/Values"
import { bea, BEA } from "./scene.ts"
import type { Scene } from "./scene.ts"

/** Issues in a project: some under way, one late, one of someone's. */
export const issues: Scene = {
	ready: "text=Write the announcement",
	path: "/issues",
	seed: (board) => {
		board.projects.create({ id: "look_launch", title: "Launch" }, bea(1), "look-project")
		const file = (
			n: number,
			title: string,
			status: "todo" | "in_progress" | "in_review" | "done",
			priority: "none" | "low" | "medium" | "high" | "urgent",
			assignee: string | null = null,
		) => {
			board.issues.file(
				{ id: `look_issue_${n}`, title, status, priority, assignee, project: "look_launch" },
				bea(1 + n),
				`look-issue-${n}`,
			)
		}
		file(1, "Write the announcement", "in_progress", "high", BEA)
		file(2, "Check the page on a phone", "todo", "medium")
		file(3, "Answer the first questions", "todo", "none")
		file(4, "Turn the old page off", "in_review", "urgent")
		file(5, "Book the room", "done", "low")
	},
}

/** Issues as a busy team has them: labels of several, one or none, projects of long and short names. */
export const issuesChips: Scene = {
	ready: "text=Fix save",
	path: "/issues",
	seed: (board) => {
		board.projects.create({ id: "chips_a", title: "kira v0.0.1" }, bea(1), "chips-project-a")
		board.projects.create({ id: "chips_b", title: "Checkfu v0.0.8" }, bea(1), "chips-project-b")
		board.projects.create({ id: "chips_c", title: "UiContext v0.0.1" }, bea(1), "chips-project-c")
		const labels = [
			["chips_code", "Code", "blue"],
			["chips_checkfu", "Checkfu", "green"],
			["chips_bots", "Bots", "purple"],
			["chips_launch", "Launch", "orange"],
			["chips_ui", "UiContext", "red"],
		] as const
		for (const [id, name, hue] of labels) {
			board.labels.create({ id, name, color: hue }, bea(1), `chips-${id}`)
		}
		const rows: ReadonlyArray<
			readonly [
				string,
				"todo" | "in_progress" | "done",
				string | null,
				ReadonlyArray<string>,
				string | null,
			]
		> = [
			[
				"Write the announcement for the first public launch of the app",
				"in_progress",
				"chips_a",
				["chips_launch"],
				BEA,
			],
			["Fix save", "todo", "chips_b", ["chips_code", "chips_checkfu", "chips_bots"], null],
			["Answer the first questions", "todo", null, [], null],
			[
				"Turn the old page off, and tell everyone who used it",
				"todo",
				"chips_c",
				["chips_ui", "chips_code"],
				BEA,
			],
			["Book the room", "done", "chips_a", [], null],
			[
				"A title that runs on and on and on, far past where any row could hold it",
				"todo",
				"chips_b",
				["chips_bots"],
				null,
			],
		]
		for (const [n, [title, status, project, labelIds, assignee]] of rows.entries()) {
			board.issues.file(
				{ id: `chips_issue_${n}`, title, status, project, assignee, labels: labelIds },
				bea(2 + n),
				`chips-issue-${n}`,
			)
		}
	},
}

const BOT = `agent_${"a".repeat(32)}`

const ISSUE_BOT = `agent_${"c".repeat(32)}`

/** An issue a bot of Bea's (one that read outside words) filed, linked, moved and commented on: its activity as a person reads it. */
export const issueActivity: Scene = {
	ready: '[aria-label="Title"]',
	path: "/issue/KIR-1",
	seed: (board) => {
		board.hosted.make({ id: ISSUE_BOT, name: "Max", emoji: "🦊", instructions: "" }, bea(1), null)
		board.hosted.made(
			ISSUE_BOT,
			{ agent: "look-agent-issues", vault: "look-vault-issues", keyDigest: "look-issues" },
			2,
		)
		const bot = (minute: number) => ({
			...actorOf(BEA, ISSUE_BOT, "mcp", bea(minute).at),
			outside: true,
		})
		board.issues.file({ id: "look_a", title: "Fix the crash on save" }, bot(3), "look-a")
		board.issues.file({ id: "look_b", title: "Check the page on a phone" }, bea(4), "look-b")
		board.links.link(
			{
				sourceType: "issue",
				source: "look_a",
				kind: "refs",
				targetType: "issue",
				target: "look_b",
			},
			bot(5),
			"look-link",
		)
		board.messages.post(
			{
				id: "look_comment",
				homeType: "issue",
				home: "look_a",
				body: "On it: the save drops the last edit.",
			},
			bot(6),
			"look-comment",
		)
		board.issues.edit("look_a", "status", "backlog", "in_progress", bot(7), "look-status")
	},
}

/** An automation with a step, saved as a draft. */
export const automation: Scene = {
	ready: 'button:has-text("Test to here")',
	path: "/automation/look_automation",
	seed: (board) => {
		board.bots.connect(BOT, "Helper", bea(0))
		board.automations.create(
			{ id: "look_automation", title: "File the weekly review" },
			bea(1),
			"look-automation",
		)
		board.automations.saveDraft(
			"look_automation",
			0,
			{
				trigger: { kind: "manual" },
				start: "file",
				steps: {
					file: {
						kind: "act",
						command: "IssueFile",
						input: { title: "Weekly review" },
						next: null,
					},
				},
				bot: BOT,
				budget: 100,
			},
			bea(2),
			"look-draft",
		)
	},
}

/** A table of three rows. */
export const table: Scene = {
	ready: "text=Grace",
	path: "/table/look_table",
	seed: (board) => {
		board.tables.create({ id: "look_table", title: "Guests" }, bea(1), "look-table")
		const fields = [
			["look_name", "Name"],
			["look_city", "City"],
		] as const
		for (const [id, name] of fields) {
			board.tables.addField("look_table", { id, name, kind: "text" }, bea(2), `look-${id}`)
		}
		const guests = [
			["Ada", "London"],
			["Grace", "New York"],
			["Katherine", "Hampton"],
		] as const
		for (const [n, [name, city]] of guests.entries()) {
			board.tables.addRow(
				{ id: `look_row_${n}`, table: "look_table", cells: { look_name: name, look_city: city } },
				bea(4 + n),
				`look-row-${n}`,
			)
		}
	},
}

const COSTLY = `agent_${"7".repeat(32)}`
const COSTLY_CHAT = `chat_${"7".repeat(32)}`

/** Two weeks of what the models cost: sessions in a project, a bot at its limit, one on a plan. */
export const usage: Scene = {
	ready: "text=Coding sessions",
	path: "/usage?period=90",
	seed: (board) => {
		const day = 24 * 60
		board.projects.create({ id: "look_paid", title: "Website" }, bea(0), "look-paid")
		board.projects.edit("look_paid", "spend_limit", null, 5_000_000, bea(0), "look-paid-limit")
		for (const id of ["look_paid_1", "look_paid_2"]) {
			board.code.host(
				{ id, title: "Fix login", project: "look_paid", prompt: "Go" },
				bea(1),
				id,
				null,
			)
		}
		board.hosted.make({ id: COSTLY, name: "Max", emoji: "🦊", instructions: "" }, bea(1), null)
		board.hosted.made(COSTLY, { agent: "look-paid", vault: "look-paid", keyDigest: "look-paid" }, 2)
		board.hosted.edit(COSTLY, { limit: 10_000_000 }, bea(2))
		board.hosted.startChat({ id: COSTLY_CHAT, bot: COSTLY, text: "Morning." }, bea(2))
		const spent = { input: 42_000, output: 3100, cached: 180_000, model: "openai/gpt-5" }
		for (const turn of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
			const { at } = bea(turn * day)
			board.costs.keep("look_paid_1", [
				{ turn, micros: 310_000 + ((turn * 7) % 5) * 240_000, unpriced: 0, at, spent },
			])
			board.costs.keep(COSTLY_CHAT, [
				{
					turn,
					micros: turn === 4 ? null : 120_000,
					unpriced: turn === 4 ? 1 : 0,
					at,
					spent: { ...spent, model: "anthropic/claude-sonnet-5" },
				},
			])
		}
		board.costs.keepSide("look_paid_1", "title", { micros: 900, unpriced: 0, at: bea(3).at })
		board.costs.ownPlan("look_paid_2", 1, bea(3 * day).at, { ...spent, model: "own-model" })
	},
}

/** A channel with a few messages. */
export const chat: Scene = {
	ready: "text=Morning. The page is ready to read.",
	path: "/chat/look_channel",
	seed: (board) => {
		board.channels.create({ id: "look_channel", title: "launch" }, bea(1), "look-channel")
		for (const [n, body] of [
			"Morning. The page is ready to read.",
			"Two things are left:\n\n- the announcement\n- the **phone** check",
			"I'll take the first.",
		].entries()) {
			board.messages.post(
				{ id: `look_message_${n}`, homeType: "channel", home: "look_channel", body },
				bea(2 + n),
				`look-message-${n}`,
			)
		}
	},
}

const MAX = `agent_${"b".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

/** A person's conversation with a bot that suggested a task and offered to take an issue. */
export const suggestions: Scene = {
	ready: "text=Morning, Max.",
	path: `/bots/chats/${CHAT}`,
	seed: (board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, bea(1), null)
		board.hosted.made(MAX, { agent: "look-agent", vault: "look-vault", keyDigest: "look" }, 2)
		const { number } = board.issues.file(
			{ id: "look_crash", title: "Fix the crash on save" },
			bea(2),
			"look-crash",
		)
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Morning, Max.", main: true }, bea(3))
		const door = makeDoor(board, true)
		const suggest = (command: Command, input: Schema.Json, minute: number) => {
			door.act(
				{ command, input, key: `look-${command}` },
				{
					actor: actorOf(BEA, MAX, "mcp", bea(minute).at),
					link: (path) => path,
					newId: (type) => `${type}_${minute}`,
				},
			)
		}
		suggest(
			"TaskSuggest",
			{
				what: "List what is due this week, and who has it.",
				cron: "0 9 * * 1",
				timezone: "Europe/London",
				why: "You asked me that the last three Mondays.",
			},
			4,
		)
		suggest(
			"WorkOffer",
			{
				issue: `KIR-${number}`,
				plan: "Find the save that fails, write a test for it, then fix it.",
			},
			5,
		)
	},
}

/** A Code workspace with sessions of its own and of a teammate's, and one archived. */
export const workspace: Scene = {
	ready: "text=Fix login",
	path: "/code/w/look_web",
	seed: (board) => {
		const bea2 = bea(2)
		board.projects.create(
			{ id: "look_web", title: "Web", code: true, repo: "https://github.com/acme/web" },
			bea2,
			"look-web",
		)
		board.code.host(
			{ id: "look_code_1", title: "Fix login", project: "look_web", prompt: "Fix it" },
			bea(3),
			"look-code-1",
			null,
		)
		board.code.host(
			{ id: "look_code_2", title: "CSV export", project: "look_web", prompt: "Add it" },
			bea(4),
			"look-code-2",
			null,
		)
		board.code.host(
			{ id: "look_code_3", title: "Last quarter", project: "look_web", prompt: "Go" },
			bea(3),
			"look-code-3",
			null,
		)
		board.code.attach("look_code_3", "look_run_3", bea(3), "look-att-3")
		board.code.finished("look_code_3", 4, "finished")
		board.code.edit("look_code_3", "reviewed", false, true, bea(3), "look-rev-3")
		board.code.edit("look_code_3", "archived", false, true, bea(3), "look-arch-3")
	},
}

/** Code's home with the sidebar: two workspaces, one with sessions, one new and empty. */
export const code: Scene = {
	ready: "text=Web",
	path: "/code",
	seed: (board) => {
		board.projects.create(
			{ id: "look_web", title: "Web", code: true, repo: "https://github.com/acme/web" },
			bea(2),
			"look-web",
		)
		board.projects.create(
			{ id: "look_api", title: "Api", code: true, repo: "https://github.com/acme/api" },
			bea(2),
			"look-api",
		)
		board.code.host(
			{ id: "look_code_1", title: "Fix login", project: "look_web", prompt: "Fix it" },
			bea(3),
			"look-code-1",
			null,
		)
	},
}

/** Settings → AI models, as the stand-in holds a workspace's keys: run `look` with `--standin`. */
export const models: Scene = {
	path: "/settings/models",
	seed: () => {},
}

/** A tool step on a workspace connection, its fields said by the action's schema. */
export const automationTool: Scene = {
	ready: 'button:has-text("Test to here")',
	path: "/automation/look_tool",
	seed: (board) => {
		const server = "https://tools.example.com/mcp"
		board.connections.start(
			{ id: "look_connection", owner: "workspace", server, bringsOutside: true },
			bea(0),
			"look-connection",
		)
		board.automations.create({ id: "look_tool", title: "Triage the inbox" }, bea(1), "look-tool")
		board.automations.saveDraft(
			"look_tool",
			0,
			{
				trigger: { kind: "manual" },
				start: "call",
				steps: {
					call: {
						kind: "tool",
						connection: "look_connection",
						tool: "search",
						action: {
							_tag: "Mcp",
							tool: "search",
							inputSchema: {
								type: "object",
								properties: {
									query: { type: "string", description: "What to look for" },
									limit: { type: "integer", description: "How many" },
									urgent: { type: "boolean" },
									label: { type: "string", enum: ["red", "green", "blue"] },
									note: { type: "string", maxLength: 400 },
									address: {
										type: "object",
										properties: { city: { type: "string" } },
										required: ["city"],
									},
								},
								required: ["query"],
							},
						},
						input: { query: "invoices" },
						next: null,
					},
				},
				bot: "",
				budget: 100,
			},
			bea(2),
			"look-tool-draft",
		)
	},
}

/** A webhook trigger with its address, and a delivery kept as a sample. */
export const automationListen: Scene = {
	ready: 'button:has-text("Test to here")',
	path: "/automation/look_listen",
	seed: (board) => {
		board.automations.create(
			{ id: "look_listen", title: "File what the page sends" },
			bea(1),
			"look-listen",
		)
		board.automations.saveDraft(
			"look_listen",
			0,
			{
				trigger: { kind: "webhook" },
				start: "file",
				steps: {
					file: {
						kind: "act",
						command: "IssueFile",
						input: { title: "From the page", description: "{{trigger.body}}" },
						next: null,
					},
				},
				bot: "",
				budget: 100,
			},
			bea(2),
			"look-listen-draft",
		)
		board.webhookSamples.kept(
			"look_listen",
			Date.UTC(2026, 11, 1, 9, 7),
			'{"content-type":"application/json"}',
			'{"title":"The page was down"}',
			null,
		)
	},
}

/** A chat step: the run asks the workspace's bot and waits for what it says. */
export const automationChat: Scene = {
	ready: 'button:has-text("Test to here")',
	path: "/automation/look_chat",
	seed: (board) => {
		board.bots.connect(BOT, "Helper", bea(0))
		board.automations.create({ id: "look_chat", title: "Ask about the week" }, bea(1), "look-chat")
		board.automations.saveDraft(
			"look_chat",
			0,
			{
				trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "Europe/London" },
				start: "ask",
				steps: {
					ask: {
						kind: "chat",
						prompt: "Look over the week's issues and say what is stuck.",
						bot: BOT,
						next: null,
					},
				},
				bot: BOT,
				budget: 100,
			},
			bea(2),
			"look-chat-draft",
		)
	},
}

/** An automation a bot made from its chat, on the list that filters it. */
export const automationMade: Scene = {
	ready: "text=every morning at 9",
	path: "/automations",
	seed: (board) => {
		board.bots.connect(BOT, "Helper", bea(0))
		board.automations.create(
			{
				id: "look_made",
				title: "every morning at 9, look over the inbox and file what needs filing",
				madeByBot: BOT,
			},
			bea(3),
			"look-made-create",
		)
		board.automations.saveDraft(
			"look_made",
			0,
			{
				trigger: { kind: "schedule", cron: "0 9 * * *", timezone: "Europe/London" },
				start: "chat",
				steps: {
					chat: {
						kind: "chat",
						prompt: "Look over the inbox and file what needs filing",
						bot: BOT,
						next: null,
					},
				},
				bot: "",
				budget: 100,
			},
			bea(4),
			"look-made-draft",
		)
		board.automations.turnOnMadeByBot("look_made", BEA, bea(5), "look-made-on")

		board.automations.create(
			{ id: "look_plain", title: "File the weekly review" },
			bea(1),
			"look-plain",
		)
	},
}

const PIP = `agent_${"c".repeat(32)}`
const OWL = `agent_${"d".repeat(32)}`
const REX = `agent_${"e".repeat(32)}`
const SAM = `agent_${"f".repeat(32)}`
const KEPT = `chat_${"4".repeat(32)}`
const WITH_REX = `chat_${"5".repeat(32)}`
const PLANNING = `group_${"2".repeat(24)}`
const ADA = "ada@example.com"

/**
 * Bots as a messaging app: three of Bea's own bots and a teammate's shared one, two conversations
 * each with a turn behind it, and a conversation of two bots whose lead's lane is the first of
 * those chats. The landing opens the one Bea was last in, the list shows the rest, the picker
 * offers Sam alone, and taking Owl out of Planning puts it away and sends Bea to Pip's chat.
 */
export const bots: Scene = {
	ready: "text=Pip",
	path: "/bots",
	seed: (board) => {
		for (const [id, name, emoji] of [
			[PIP, "Pip", "🦊"],
			[OWL, "Owl", "🦉"],
			[REX, "Rex", "🐕"],
		] as const) {
			board.hosted.make({ id, name, emoji, instructions: "" }, bea(1), null)
			board.hosted.made(
				id,
				{
					agent: `look-agent-${name.toLowerCase()}`,
					vault: "look-vault",
					keyDigest: `look-${name}`,
				},
				2,
			)
		}
		// a teammate's bot, shared with everyone: theirs to talk to, not to put beside others
		board.people.invite(ADA, bea(3))
		board.people.join(ADA, "Ada", person(ADA, 3))
		board.hosted.make({ id: SAM, name: "Sam", emoji: "🦉", instructions: "" }, person(ADA, 3), null)
		board.hosted.made(
			SAM,
			{ agent: "look-agent-sam", vault: "look-vault", keyDigest: "look-sam" },
			3,
		)
		board.hosted.edit(SAM, { shared: true }, person(ADA, 3))
		// two conversations, each begun and answered once; the first becomes the group's lane
		board.hosted.startChat({ id: KEPT, bot: PIP, text: "Morning, Pip.", main: true }, bea(4))
		board.hosted.attach(KEPT, "look-run-kept", 4)
		board.hosted.stood(KEPT, "idle", 5)
		board.hosted.startChat(
			{ id: WITH_REX, bot: REX, text: "What's on this week?", main: true },
			bea(6),
		)
		board.hosted.attach(WITH_REX, "look-run-rex", 6)
		board.hosted.stood(WITH_REX, "idle", 7)
		board.botGroups.create(
			{ id: PLANNING, title: "Planning", bots: [PIP, OWL], lead: PIP, chats: [KEPT] },
			bea(8),
			"look-planning",
		)
		// where Bea last was: with Rex, though the group is the newer by its clock
		board.opened.mark(BEA, WITH_REX, bea(9).at)
	},
}
