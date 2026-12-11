import type { Email } from "@kira/core/Email"
import type { IsoDate } from "./ui/uicontext/components/dates/DateMath.ts"
import type { ProjectCard } from "@kira/issues/ProjectCard"
import type { ProjectId } from "@kira/issues/Project.id"
import type { Day, ProjectDescription, ProjectStatus } from "@kira/issues/Project.values"
import type { IssueCard } from "@kira/issues/IssueCard"
import type { Priority, Title } from "@kira/issues/Issue.values"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

export { ProjectStatus } from "@kira/issues/Project.values"

/** A project with its name opened. */
export interface Project extends Omit<ProjectCard, "title"> {
	readonly title: string
	readonly card: ProjectCard
}

export interface DetailedProject extends Project {
	readonly description: string
	readonly described: ProjectDescription
}

export interface ProjectChange {
	readonly title?: Title
	readonly description?: string
	readonly status?: ProjectStatus
	readonly priority?: Priority
	readonly lead?: Email | null
	readonly start?: Day | null
	readonly target?: Day | null
}

export const PROJECT_STATUSES: ReadonlyArray<ProjectStatus> = [
	"backlog",
	"planned",
	"started",
	"paused",
	"completed",
	"canceled",
]

export const projectStatusLabel: Record<ProjectStatus, string> = {
	backlog: "Backlog",
	planned: "Planned",
	started: "In Progress",
	paused: "Paused",
	completed: "Completed",
	canceled: "Canceled",
}

export const projectRing = (status: ProjectStatus) => {
	const label = projectStatusLabel[status]
	switch (status) {
		case "backlog":
			return { _tag: "Ring" as const, color: "#a1a1aa", progress: 0, dashed: true, label }
		case "planned":
			return { _tag: "Ring" as const, color: "#a1a1aa", progress: 0, label }
		case "started":
			return { _tag: "Ring" as const, color: "#eab308", progress: 0.5, label }
		case "paused":
			return { _tag: "Ring" as const, color: "#a1a1aa", progress: 0.5, label }
		case "completed":
			return {
				_tag: "Ring" as const,
				color: color.accent,
				progress: 1,
				mark: "check" as const,
				label,
			}
		case "canceled":
			return { _tag: "Ring" as const, color: "#a1a1aa", progress: 1, mark: "cross" as const, label }
	}
}

/** Which tab a project's status falls under. */
export const projectGroup = (status: ProjectStatus) =>
	status === "backlog"
		? "backlog"
		: status === "completed" || status === "canceled"
			? "closed"
			: "active"

export interface Progress {
	readonly done: number
	readonly total: number
}

/**
 * How far along a project is, worked out from the issues that point at it: done issues out of
 * every live one, leaving out canceled issues and duplicates.
 */
export const progressOf = (project: ProjectId, cards: ReadonlyArray<IssueCard>): Progress => {
	const counted = cards.filter(
		(card) =>
			card.project === project &&
			!card.archived &&
			card.status !== "canceled" &&
			card.status !== "duplicate",
	)
	return { done: counted.filter((card) => card.status === "done").length, total: counted.length }
}

export const percentOf = ({ done, total }: Progress) =>
	total === 0 ? 0 : Math.round((done / total) * 100)

/** 20270331 as "2027-03-31", the day a date picker takes. */
export const dayToIso = (day: Day | null): IsoDate | null => {
	if (day === null) {
		return null
	}
	const digits = String(day)
	return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
}

/** A date picker's "2027-03-31" as 20270331. */
export const dayFromIso = (iso: IsoDate | null): Day | null =>
	iso === null ? null : Number(iso.replaceAll("-", ""))

/** Today in the reader's time zone, as "2026-12-10". */
export const todayIso = (now = new Date()): IsoDate =>
	`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`

/** 20270331 as "Mar 31", with the year when it isn't this one. */
export const dayLabel = (day: Day | null, now = new Date()) => {
	if (day === null) {
		return null
	}
	const date = new Date(Math.floor(day / 10_000), Math.floor((day % 10_000) / 100) - 1, day % 100)
	return date.getFullYear() === now.getFullYear()
		? date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
		: date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}
