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
