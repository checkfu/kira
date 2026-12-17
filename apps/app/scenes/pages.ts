import type { Schema } from "effect"
import { actorOf } from "@kira/board/Bots"
import { makeDoor } from "@kira/board/Door"
import type { Command } from "@kira/board/DoorSchemas"
import { person } from "@kira/board/Values"
import { bea, BEA } from "./scene.ts"
import type { Scene } from "./scene.ts"

/** Issues in a project: some under way, one late, one of someone's. */
export const issues: Scene = {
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

const BOT = `agent_${"a".repeat(32)}`

/** An automation with a step, saved as a draft. */
export const automation: Scene = {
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

/** A channel with a few messages. */
export const chat: Scene = {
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
