import type { IsoDate } from "./ui/uicontext/components/dates/DateMath.ts"
import { PROJECT_STATUS_WORDS } from "@kira/board/FieldWords"
import { ProjectStatus } from "@kira/board/Projects"
import type { MergeMethod } from "@kira/board/PullMerge"
import type { Project as BoardProject, ProjectListed } from "@kira/board/Projects"
import type { CodeEffort } from "@kira/board/SpendLimits"
import type { Day, Priority } from "@kira/board/Values"
import { color, status as statusColor } from "./ui/uicontext/components/tokens.stylex.ts"

export { ProjectStatus } from "@kira/board/Projects"

/** A project as lists show it, with how far along its issues are. */
export type Project = ProjectListed

/** A project with its description. */
export type DetailedProject = BoardProject

export interface ProjectChange {
	readonly title?: string
	readonly description?: string
	readonly status?: ProjectStatus
	readonly priority?: Priority
	readonly lead?: string | null
	readonly members?: string | null
	readonly start?: Day | null
	readonly target?: Day | null
	readonly repo?: string | null
	readonly environment?: string | null
	readonly vaults?: string | null
	readonly session_hours?: number | null
	readonly review_tells?: "agent" | null
	readonly review_bots?: string | null
	readonly merge_method?: MergeMethod | null
	readonly review_looks?: string | null
	readonly spend_limit?: number | null
	readonly effort?: CodeEffort | null
}

export const PROJECT_STATUSES: ReadonlyArray<ProjectStatus> = ProjectStatus.literals

export const projectStatusLabel: Record<ProjectStatus, string> = PROJECT_STATUS_WORDS

export const projectRing = (status: ProjectStatus) => {
	const label = projectStatusLabel[status]
	switch (status) {
		case "backlog":
			return { _tag: "Ring" as const, color: statusColor.backlog, progress: 0, dashed: true, label }
		case "planned":
			return { _tag: "Ring" as const, color: statusColor.todo, progress: 0, label }
		case "started":
			return { _tag: "Ring" as const, color: statusColor.progress, progress: 0.5, label }
		case "paused":
			return { _tag: "Ring" as const, color: statusColor.backlog, progress: 0.5, label }
		case "completed":
			return {
				_tag: "Ring" as const,
				color: color.accent,
				progress: 1,
				mark: "check" as const,
				label,
			}
		case "canceled":
			return {
				_tag: "Ring" as const,
				color: statusColor.canceled,
				progress: 1,
				mark: "cross" as const,
				label,
			}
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
 * How far along a project is, worked out from how many of its issues have each status: done
 * issues out of every live one, leaving out canceled issues and duplicates.
 */
export const progressOf = (byStatus: Readonly<Record<string, number>>): Progress => ({
	done: byStatus["done"] ?? 0,
	total: Object.entries(byStatus).reduce(
		(sum, [status, count]) => (status === "canceled" || status === "duplicate" ? sum : sum + count),
		0,
	),
})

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
