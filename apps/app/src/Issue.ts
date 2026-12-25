import type { Role } from "@kira/board/People"
import type { ChangeListed } from "@kira/board/Activity"
import type { Change, Day, Priority } from "@kira/board/Values"
import { Id } from "@kira/board/Values"
import { PRIORITY_WORDS, STATUS_WORDS } from "@kira/board/FieldWords"
import { OPEN, Status } from "@kira/board/Issues"
import type { Estimate, Issue as BoardIssue, IssueListed } from "@kira/board/Issues"

export { Status } from "@kira/board/Issues"
export { Priority } from "@kira/board/Values"
export { Day, Email } from "@kira/board/Values"
export type { Day as DayType } from "@kira/board/Values"

/** Ids as the screens hold them: plain strings the board checks. */
export const ProjectId = Id
export type ProjectId = string
export const CodeSessionId = Id
export type CodeSessionId = string

/** What starts a coding session on an issue, wherever it is offered. */
export const START_SESSION = { value: "session", label: "Start coding session" } as const

const CLOSED: ReadonlySet<string> = new Set(["done", "canceled", "duplicate"])
/** Whether an issue of this status is over: done, canceled, or another one's duplicate. */
export const isClosed = (status: string): boolean => CLOSED.has(status)

/** How people name an issue: the workspace's prefix and its number, such as KIR-12. */
export const issueKey = (prefix: string, issue: { readonly number: number }) =>
	`${prefix}-${issue.number}`

/** The number a key names: "KIR-12", or "12" alone. Any prefix is read, so an old link still finds its issue. */
export const numberOfKey = (key: string) => {
	const digits = /^(?:[A-Za-z]+-)?(\d+)$/u.exec(key.trim())?.[1]
	return digits === undefined ? undefined : Number(digits)
}

/** The letters a key starts with: "KIR" of "KIR-12"; none of "12". */
export const prefixOfKey = (key: string) =>
	/^([A-Za-z]+)-\d+$/u.exec(key.trim())?.[1]?.toUpperCase()

/** Someone the workspace knows: a member, or someone invited or removed, named in history all the same. */
export interface Person {
	readonly email: string
	readonly name: string
	readonly state?: "active" | "invited" | "removed"
	/** who invited them and when, while they are invited */
	readonly invitedBy?: string | null
	readonly invitedAt?: number | null
	/** what they may do here; not said of someone known only by a name */
	readonly role?: Role
	/** of somebody removed whose bots' sign-ins are still kept: when those are deleted */
	readonly signInsUntil?: number
}

/** Whoever appears in history: a person (by email), or a bot (by id) as its person via it. */
export interface Actor {
	readonly email: string
	readonly name: string
	readonly via?: string
}

/**
 * One line of a record's history. A record's page also reads what its milestone was called then, and
 * whether the board offers an undo of it.
 */
export type ActivityLine = Change & Partial<Pick<ChangeListed, "called" | "undo">>

/** An issue as lists show it. */
export type Issue = IssueListed

/** An issue with its description. */
export type DetailedIssue = BoardIssue

/** The board's statuses in the order pickers offer them: triage last, since little is moved back into it. */
export const STATUSES: ReadonlyArray<Status> = [
	...Status.literals.filter((status) => status !== "triage"),
	"triage",
]
export const statusLabel: Record<Status, string> = STATUS_WORDS

export const PRIORITIES: ReadonlyArray<Priority> = ["urgent", "high", "medium", "low", "none"]
export const priorityLabel: Record<Priority, string> = PRIORITY_WORDS

export interface IssueChange {
	readonly title?: string
	readonly description?: string
	readonly status?: Status
	readonly priority?: Priority
	readonly assignee?: string | null
	readonly project?: string | null
	/** the issue this one duplicates; null unmarks it */
	readonly original?: string | null
	/** the issue this one is a sub-issue of; null makes it a top issue */
	readonly parent?: string | null
	/** the bot doing the issue for its assignee; null takes the bot off */
	readonly delegate?: string | null
	/** the day it is due; null for none */
	readonly due?: Day | null
	/** its points; null for none */
	readonly estimate?: Estimate | null
	/** the milestone of its project it belongs to; null for none */
	readonly milestone?: string | null
	/** the cycle it is planned in; null for none */
	readonly cycle?: string | null
}

/**
 * Where an issue stands by its due day: none set ("none"), not past ("ahead"), past and still
 * owed ("overdue"), or no longer owed, done or closed ("closed").
 */
export type DueStanding = "none" | "ahead" | "overdue" | "closed"

/** Where an issue stands by its due day, on `today`. */
export const dueStanding = (
	issue: { readonly status: Status; readonly due: Day | null },
	today: Day,
): DueStanding =>
	issue.due === null
		? "none"
		: !OPEN.includes(issue.status)
			? "closed"
			: issue.due < today
				? "overdue"
				: "ahead"
