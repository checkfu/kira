import { Schema } from "effect"
import { repoName } from "./Projects.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// Which of the events kira reads a repository's webhook sends. The code host lists them once, in the
// ping it sends as the webhook is made, and says nothing when one is ticked later: that one is known
// once it comes. One unticked later can't be known.

/** The events kira reads, each by the words beside its box on the code host's page for a webhook. */
export const HOOK_EVENTS = {
	pull_request: "Pull requests",
	pull_request_review: "Pull request reviews",
	pull_request_review_comment: "Pull request review comments",
	issue_comment: "Issue comments",
	check_run: "Check runs",
} as const
export const HookEvent = Schema.Literals([
	"pull_request",
	"pull_request_review",
	"pull_request_review_comment",
	"issue_comment",
	"check_run",
])
export type HookEvent = typeof HookEvent.Type
const ALL = HookEvent.literals
const isRead = Schema.is(HookEvent)
/** Kept beside them: the list itself came, so what is not in it, and never came, is not sent. */
const LISTED = "ping"

/**
 * What a repository's webhook is known to send: every event kira reads; not these, by its own list;
 * or no list came, and these have not been heard yet.
 */
export const HookHeard = Schema.Union([
	Schema.TaggedStruct("All", {}),
	Schema.TaggedStruct("Missing", { events: Schema.Array(HookEvent) }),
	Schema.TaggedStruct("NotHeard", { events: Schema.Array(HookEvent) }),
])
export type HookHeard = typeof HookHeard.Type

export const makeHookEvents = (sql: Sql) => {
	const keep = (repo: string, event: string) =>
		sql.run(
			"INSERT INTO code_hook_events (repo, event) VALUES (?, ?) ON CONFLICT (repo, event) DO NOTHING",
			repo.toLowerCase(),
			event,
		)
	return {
		/** A webhook was made: it sends these, whatever one before it sent. "*" is every event. */
		listed: (repo: string, events: ReadonlyArray<string>): void =>
			sql.atomically(() => {
				sql.run("DELETE FROM code_hook_events WHERE repo = ?", repo.toLowerCase())
				keep(repo, LISTED)
				for (const event of events.includes("*") ? ALL : events.filter((each) => isRead(each))) {
					keep(repo, event)
				}
			}),
		/** One of them came. */
		came: (repo: string, event: HookEvent): void => keep(repo, event),
		/** What the webhook of a project's repository is known to send, by that repository's address. */
		of: (address: string): HookHeard => {
			const kept = new Set(
				rows(
					sql,
					Schema.Struct({ event: Schema.String }),
					"SELECT event FROM code_hook_events WHERE repo = ?",
					repoName(address).toLowerCase(),
				).map(({ event }) => event),
			)
			const events = ALL.filter((event) => !kept.has(event))
			return events.length === 0
				? { _tag: "All" }
				: { _tag: kept.has(LISTED) ? "Missing" : "NotHeard", events }
		},
	}
}
