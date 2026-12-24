import type { Definition, Step } from "@kira/board/Automations"

// The rules a team usually wants, ready to start from: each a whole definition but for the bot it
// runs as, and for the blanks only a person can fill (which channel, which label, who). Where one
// of kira's own actions does it, no bot is asked; a rule that has to read and judge asks the bot,
// and says so. Each starts in a way that delivers today.

/** What a recipe leaves to the person: filled with a channel's, a label's, a table's or a column's id, an email or a priority. */
export interface RecipeBlank {
	readonly key: string
	readonly of: "channel" | "label" | "person" | "priority" | "table" | "column"
	/** as its field is called: "Channel to post in" */
	readonly label: string
	/** for a column: the blank its table is picked in */
	readonly in?: string
}

/** Its blanks as filled, by their keys. */
export type Filled = Readonly<Record<string, string>>

export interface Recipe {
	readonly id: string
	/** what the choice says, and the name it fills in */
	readonly name: string
	readonly group: RecipeGroup
	/** what happens, and what has to be there for it, in a sentence or two */
	readonly says: string
	readonly blanks: ReadonlyArray<RecipeBlank>
	/** the definition once every blank is filled; `filled` answers each blank by its key */
	readonly write: (filled: (key: string) => string) => Omit<Definition, "bot">
}

/** Where each is listed, in order. */
export const RECIPE_GROUPS = {
	issues: "Issues",
	projects: "Projects",
	docs: "Docs",
	code: "Code",
	schedule: "On a schedule",
	outside: "From outside",
} as const
export type RecipeGroup = keyof typeof RECIPE_GROUPS

const CHANNEL: RecipeBlank = { key: "channel", of: "channel", label: "Channel to post in" }

const TABLE: RecipeBlank = { key: "table", of: "table", label: "Table to add to" }

/** An action in kira, then what follows it. */
const act = (
	command: string,
	input: Extract<Step, { kind: "act" }>["input"],
	next: string | null,
) => ({ kind: "act", command, input, next }) as const

const ask = (prompt: string, next: string | null = null) =>
	({ kind: "agent", prompt, next }) as const

/** Goes on only where the event is for an issue: a session or a pull request need not be. */
const ifForIssue = (next: string) => {
	const value = "{{trigger.body.issue_key}}"
	return {
		kind: "if",
		rules: [{ when: `${value} is not empty`, test: { all: [{ value, op: "isNotEmpty" }] }, next }],
		otherwise: null,
	} as const
}

/** What a run of kira's own actions may spend: nothing in it uses a model. */
const NO_MODEL = 25

export const RECIPES: ReadonlyArray<Recipe> = [
	{
		id: "assigned-in-progress",
		name: "Start an issue when it is assigned",
		group: "issues",
		says: "When someone is given an issue that isn't started, its status becomes In Progress.",
		blanks: [],
		write: () => ({
			trigger: {
				kind: "event",
				on: "issue",
				when: { kind: "changed", field: "assignee" },
				conditions: [
					{ field: "assignee", isNotEmpty: true },
					{ field: "status", in: ["triage", "backlog", "todo"] },
				],
			},
			start: "start_it",
			steps: {
				start_it: act(
					"IssueSetStatus",
					{ issue: "{{trigger.body.key}}", status: "in_progress" },
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "sla-soon",
		name: "Tell the assignee before an SLA is missed",
		group: "issues",
		says: "When three quarters of the time an issue's SLA gives it has gone, its assignee is mentioned in its thread. SLAs are made on the Built in page.",
		blanks: [],
		write: () => ({
			trigger: {
				kind: "event",
				on: "issue",
				when: { kind: "happens", event: "sla_soon" },
				conditions: [{ field: "assignee", isNotEmpty: true }],
			},
			start: "tell_assignee",
			steps: {
				tell_assignee: act(
					"MessagePost",
					{
						issue: "{{trigger.body.key}}",
						body: "@{{trigger.body.assignee}} three quarters of the time this issue's SLA gives it has gone.",
					},
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "sla-breached",
		name: "Tell a channel when an SLA is missed",
		group: "issues",
		says: "When an issue is past its SLA, its key and title are posted in a channel. SLAs are made on the Built in page.",
		blanks: [CHANNEL],
		write: (filled) => ({
			trigger: { kind: "event", on: "issue", when: { kind: "happens", event: "sla_breached" } },
			start: "tell_channel",
			steps: {
				tell_channel: act(
					"MessagePost",
					{
						channel: filled("channel"),
						body: "{{trigger.body.key}} is past its SLA ({{trigger.body.sla}}): {{trigger.body.title}}",
					},
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "done-in-channel",
		name: "Tell a channel when an issue is done",
		group: "issues",
		says: "When an issue's status becomes Done, its key and title are posted in a channel.",
		blanks: [CHANNEL],
		write: (filled) => ({
			trigger: {
				kind: "event",
				on: "issue",
				when: { kind: "changed", field: "status" },
				conditions: [{ field: "status", is: "done" }],
			},
			start: "tell_channel",
			steps: {
				tell_channel: act(
					"MessagePost",
					{
						channel: filled("channel"),
						body: "{{trigger.body.key}} is done: {{trigger.body.title}}",
					},
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "done-in-table",
		name: "Log finished issues in a table",
		group: "issues",
		says: "When an issue's status becomes Done, a row is added to a table with its key and title. Fill in the other columns in the step.",
		blanks: [TABLE, { key: "column", of: "column", in: "table", label: "Column for the issue" }],
		write: (filled) => ({
			trigger: {
				kind: "event",
				on: "issue",
				when: { kind: "changed", field: "status" },
				conditions: [{ field: "status", is: "done" }],
			},
			start: "add_row",
			steps: {
				add_row: act(
					"RowAdd",
					{
						table: filled("table"),
						rows: [{ [filled("column")]: "{{trigger.body.key}} {{trigger.body.title}}" }],
					},
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "label-assigns",
		name: "Assign an issue by its label",
		group: "issues",
		says: "When an issue is filed with a label, it is given to a person and its priority is set.",
		blanks: [
			{ key: "label", of: "label", label: "Label it is filed with" },
			{ key: "person", of: "person", label: "Who gets it" },
			{ key: "priority", of: "priority", label: "Priority it gets" },
		],
		write: (filled) => ({
			trigger: {
				kind: "event",
				on: "issue",
				when: { kind: "created" },
				conditions: [{ field: "labels", has: filled("label") }],
			},
			start: "assign_it",
			steps: {
				assign_it: act(
					"IssueAssign",
					{ issue: "{{trigger.body.key}}", assignee: filled("person") },
					"set_priority",
				),
				set_priority: act(
					"IssueSetPriority",
					{ issue: "{{trigger.body.key}}", priority: filled("priority") },
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "urgent-in-channel",
		name: "Tell someone about an urgent issue",
		group: "issues",
		says: "When an urgent issue is filed, it is posted in a channel and one person is mentioned there.",
		blanks: [CHANNEL, { key: "person", of: "person", label: "Who is mentioned" }],
		write: (filled) => ({
			trigger: {
				kind: "event",
				on: "issue",
				when: { kind: "created" },
				conditions: [{ field: "priority", is: "urgent" }],
			},
			start: "tell_channel",
			steps: {
				tell_channel: act(
					"MessagePost",
					{
						channel: filled("channel"),
						body: `@${filled("person")} An urgent issue was filed: {{trigger.body.key}} {{trigger.body.title}}`,
					},
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "parent-done",
		name: "Finish an issue when its sub-issues are done",
		group: "issues",
		says: "When a sub-issue is done, the bot reads the others, and marks the parent Done if none is left. Each sub-issue done uses the bot once.",
		blanks: [],
		write: () => ({
			trigger: {
				kind: "event",
				on: "issue",
				when: { kind: "changed", field: "status" },
				conditions: [
					{ field: "status", is: "done" },
					{ field: "parent", isNotEmpty: true },
				],
			},
			start: "finish_parent",
			steps: {
				finish_parent: ask(
					"{{trigger.body.key}} is done. Read the issue it is a sub-issue of. If every sub-issue of that one is done, canceled or a duplicate, set its status to Done. Otherwise change nothing.",
				),
			},
			budget: 50,
		}),
	},
	{
		id: "sub-issues-done",
		name: "Finish sub-issues when their issue is done",
		group: "issues",
		says: "When an issue is done, the bot marks its open sub-issues Done. Each issue done uses the bot once, with sub-issues or not.",
		blanks: [],
		write: () => ({
			trigger: {
				kind: "event",
				on: "issue",
				when: { kind: "changed", field: "status" },
				conditions: [
					{ field: "status", is: "done" },
					{ field: "parent", isEmpty: true },
				],
			},
			start: "finish_sub_issues",
			steps: {
				finish_sub_issues: ask(
					"{{trigger.body.key}} is done. Read it, and set each of its sub-issues that is still open to Done. If it has none, change nothing.",
				),
			},
			budget: 50,
		}),
	},
	{
		id: "unblocked",
		name: "Tell people when their issue is unblocked",
		group: "issues",
		says: "When an issue is done, the bot comments on each issue it was blocking and mentions who has it. Each issue done uses the bot once, blocking or not.",
		blanks: [],
		write: () => ({
			trigger: {
				kind: "event",
				on: "issue",
				when: { kind: "changed", field: "status" },
				conditions: [{ field: "status", is: "done" }],
			},
			start: "tell_blocked",
			steps: {
				tell_blocked: ask(
					"{{trigger.body.key}} is done. Read it. On each open issue it was blocking, post one comment that mentions its assignee by email (@name@example.com) and says {{trigger.body.key}} is done. If it blocks nothing, do nothing.",
				),
			},
			budget: 50,
		}),
	},
	{
		id: "project-update",
		name: "Ask why when a project's status changes",
		group: "projects",
		says: "When a project that has a lead changes status, its lead is asked in the project to say why.",
		blanks: [],
		write: () => ({
			trigger: {
				kind: "event",
				on: "project",
				when: { kind: "changed", field: "status" },
				conditions: [{ field: "lead", isNotEmpty: true }],
			},
			start: "ask_lead",
			steps: {
				ask_lead: act(
					"MessagePost",
					{
						project: "{{trigger.body.id}}",
						body: "@{{trigger.body.lead}} This project's status changed. Say why here.",
					},
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "doc-in-channel",
		name: "Share new docs in a channel",
		group: "docs",
		says: "When a doc is made, a link to it is posted in a channel. Pick a project below to share only that project's.",
		blanks: [CHANNEL],
		write: (filled) => ({
			trigger: {
				kind: "event",
				on: "doc",
				when: { kind: "created" },
				conditions: [{ field: "kind", is: "doc" }],
			},
			start: "share_it",
			steps: {
				// a doc is made before it is named, so its title would read "Untitled"
				share_it: act(
					"MessagePost",
					{
						channel: filled("channel"),
						body: "{{trigger.body.by_name}} made [a new doc]({{trigger.body.link}}).",
					},
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "session-in-review",
		name: "Move an issue to review when its session ends",
		group: "code",
		says: "When a coding session started for an issue ends, an issue In Progress goes to In Review, with a link to the session.",
		blanks: [],
		write: () => ({
			trigger: {
				kind: "event",
				on: "code_session",
				when: { kind: "happens", event: "ended" },
			},
			start: "for_an_issue",
			steps: {
				for_an_issue: ifForIssue("to_review"),
				// one already in review, or done, stays as it is: refused, the run ends there
				to_review: {
					...act(
						"IssueSetStatus",
						{ issue: "{{trigger.body.issue_key}}", status: "in_review", was: "in_progress" },
						"say_so",
					),
					failed: "leave_it",
				},
				leave_it: { kind: "end", result: "The issue wasn't In Progress, so it was left." },
				say_so: act(
					"MessagePost",
					{
						issue: "{{trigger.body.issue_key}}",
						body: "Its coding session ended: [{{trigger.body.title}}]({{trigger.body.link}})",
					},
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "check-failed",
		name: "Comment on an issue when a check fails",
		group: "code",
		says: "When a check fails on a pull request that says it fixes an issue, the issue gets a comment. Needs the code host connected.",
		blanks: [],
		write: () => ({
			trigger: {
				kind: "event",
				on: "pull_request",
				when: { kind: "happens", event: "check_failed" },
			},
			start: "for_an_issue",
			steps: {
				for_an_issue: ifForIssue("say_so"),
				say_so: act(
					"MessagePost",
					{
						issue: "{{trigger.body.issue_key}}",
						body: "{{trigger.body.check}} failed on [{{trigger.body.title}}]({{trigger.body.url}}).",
					},
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "daily-summary",
		name: "Daily summary",
		group: "schedule",
		says: "Every day at 9:00 the bot writes what was filed, finished and stuck, and posts it in a channel.",
		blanks: [CHANNEL],
		write: (filled) => ({
			trigger: { kind: "schedule", cron: "0 9 * * *", timezone: "UTC" },
			start: "write_summary",
			steps: {
				write_summary: ask(
					"Read the issues made or changed in kira in the last day, and write a short summary: what was filed, what was finished, and what is stuck.",
					"post_summary",
				),
				post_summary: ask(
					`Post this summary as a message in the channel ${filled("channel")}: {{nodes.write_summary.output}}`,
				),
			},
			budget: 100,
		}),
	},
	{
		id: "weekly-digest",
		name: "Weekly digest",
		group: "schedule",
		says: "Every Monday at 9:00 the bot writes up the week and posts it in a channel.",
		blanks: [CHANNEL],
		write: (filled) => ({
			trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "UTC" },
			start: "digest",
			steps: {
				digest: ask(
					`Write a digest of the past week in kira: the issues finished, the ones filed, and any that were stuck all week. Post it as a message in the channel ${filled("channel")}.`,
				),
			},
			budget: 100,
		}),
	},
	{
		id: "webhook-row",
		name: "Add a row from a webhook",
		group: "outside",
		says: "When its webhook is called, a row is added to a table with what was sent. Give each column its own part of it in the step.",
		blanks: [
			TABLE,
			{ key: "column", of: "column", in: "table", label: "Column for what was sent" },
		],
		write: (filled) => ({
			trigger: { kind: "webhook" },
			start: "add_row",
			steps: {
				add_row: act(
					"RowAdd",
					{ table: filled("table"), rows: [{ [filled("column")]: "{{trigger.body}}" }] },
					null,
				),
			},
			budget: NO_MODEL,
		}),
	},
	{
		id: "webhook-issue",
		name: "Issue from a webhook",
		group: "outside",
		says: "When its webhook is called, the bot files an issue from what was sent.",
		blanks: [],
		write: () => ({
			trigger: { kind: "webhook" },
			start: "file_issue",
			steps: {
				file_issue: ask(
					"File an issue in kira from what this webhook was sent: a short title, and the rest as its description. {{trigger.body}}",
				),
			},
			budget: 50,
		}),
	},
]

export const recipeOf = (id: string): Recipe | undefined => RECIPES.find((each) => each.id === id)

/** The blanks not filled yet. */
export const blanksLeft = (recipe: Recipe, filled: Filled): ReadonlyArray<RecipeBlank> =>
	recipe.blanks.filter(({ key }) => (filled[key] ?? "") === "")

/** The blanks with one filled: another table takes back the column picked in the one before. */
export const withBlank = (
	recipe: Recipe | undefined,
	filled: Filled,
	key: string,
	value: string,
): Filled => ({
	...Object.fromEntries(
		Object.entries(filled).filter(
			([each]) => !recipe?.blanks.some((blank) => blank.key === each && blank.in === key),
		),
	),
	[key]: value,
})

/** A recipe as a definition the person's bot runs, its blanks filled and its schedule on their clock. */
export const recipeDefinition = (
	recipe: Recipe,
	bot: string,
	zone: string,
	filled: Filled = {},
): Definition => {
	const written = recipe.write((key) => filled[key] ?? "")
	const { trigger } = written
	return {
		...written,
		trigger: trigger.kind === "schedule" ? { ...trigger, timezone: zone } : trigger,
		bot,
	}
}
