import type { Definition } from "@kira/board/Automations"

// The drafts a new automation can start from, instead of a blank one: each a name and a definition
// but for the bot it runs as, which is the person's own, picked as the blank one's is. Each starts in
// a way that delivers today and has only bot steps, which act in Kira; a schedule runs on the clock
// of the person who picks it.

export interface StartingDraft {
	/** what the choice says, and the name it fills in */
	readonly name: string
	readonly definition: Omit<Definition, "bot">
}

export const STARTING_DRAFTS: ReadonlyArray<StartingDraft> = [
	{
		name: "Daily summary",
		definition: {
			trigger: { kind: "schedule", cron: "0 9 * * *", timezone: "UTC" },
			start: "write_summary",
			steps: {
				write_summary: {
					kind: "agent",
					prompt:
						"Read the issues made or changed in Kira in the last day, and write a short summary: what was filed, what was finished, and what is stuck.",
					next: "post_summary",
				},
				post_summary: {
					kind: "agent",
					prompt: "Post this summary as a message in #general: {{nodes.write_summary.output}}",
					next: null,
				},
			},
			budget: 100,
		},
	},
	{
		name: "Issue from a webhook",
		definition: {
			trigger: { kind: "webhook" },
			start: "file_issue",
			steps: {
				file_issue: {
					kind: "agent",
					prompt:
						"File an issue in Kira from what this webhook was sent: a short title, and the rest as its description. {{trigger.body}}",
					next: null,
				},
			},
			budget: 50,
		},
	},
	{
		name: "Weekly digest",
		definition: {
			trigger: { kind: "schedule", cron: "0 9 * * 1", timezone: "UTC" },
			start: "digest",
			steps: {
				digest: {
					kind: "agent",
					prompt:
						"Write a digest of the past week in Kira: the issues finished, the ones filed, and any that were stuck all week. Post it as a message in #general.",
					next: null,
				},
			},
			budget: 100,
		},
	},
]

/** A starting draft as a definition the person's bot runs, its schedule on their clock. */
export const startingDefinition = (draft: StartingDraft, bot: string, zone: string): Definition => {
	const { trigger } = draft.definition
	return {
		...draft.definition,
		trigger: trigger.kind === "schedule" ? { ...trigger, timezone: zone } : trigger,
		bot,
	}
}
