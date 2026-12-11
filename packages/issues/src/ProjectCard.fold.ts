import type * as DateTime from "effect/DateTime"
import type { IssueProjectCreated } from "./IssueProjectCreate.command.ts"
import type {
	IssueProjectArchived,
	IssueProjectDescribed,
	IssueProjectLeadSet,
	IssueProjectPrioritySet,
	IssueProjectRenamed,
	IssueProjectRestored,
	IssueProjectStartSet,
	IssueProjectStatusSet,
	IssueProjectTargetSet,
} from "./IssueProjectEdit.command.ts"
import type { ProjectId } from "./Project.id.ts"
import type { ProjectCard } from "./ProjectCard.ts"

/** Every event that changes how a project shows in a list. */
export type ProjectCardEvent =
	| IssueProjectCreated
	| IssueProjectRenamed
	| IssueProjectDescribed
	| IssueProjectStatusSet
	| IssueProjectPrioritySet
	| IssueProjectStartSet
	| IssueProjectTargetSet
	| IssueProjectLeadSet
	| IssueProjectArchived
	| IssueProjectRestored

/**
 * A project's card after one of its events. The projects view and the card
 * projection both fold with it. An event for a project with no card yet
 * changes nothing.
 */
export const foldProjectCard = (
	card: ProjectCard | undefined,
	id: ProjectId,
	event: ProjectCardEvent,
	at: DateTime.Utc,
): ProjectCard | undefined => {
	if (event._tag === "IssueProjectCreated") {
		return {
			id,
			title: event.title,
			status: event.status,
			priority: event.priority,
			lead: event.lead,
			start: event.start,
			target: event.target,
			archived: false,
			createdAt: at,
			updatedAt: at,
		}
	}
	if (card === undefined) {
		return undefined
	}
	const edited = (change: Partial<ProjectCard>): ProjectCard => ({
		...card,
		...change,
		updatedAt: at,
	})
	switch (event._tag) {
		case "IssueProjectRenamed":
			return edited({ title: event.to })
		case "IssueProjectDescribed":
			return edited({})
		case "IssueProjectStatusSet":
			return edited({ status: event.to })
		case "IssueProjectPrioritySet":
			return edited({ priority: event.to })
		case "IssueProjectStartSet":
			return edited({ start: event.to })
		case "IssueProjectTargetSet":
			return edited({ target: event.to })
		case "IssueProjectLeadSet":
			return edited({ lead: event.to })
		case "IssueProjectArchived":
			return edited({ archived: true })
		case "IssueProjectRestored":
			return edited({ archived: false })
	}
}
