import type * as DateTime from "effect/DateTime"
import type { ProjectCreated } from "./ProjectCreate.command.ts"
import type {
	ProjectArchived,
	ProjectDescribed,
	ProjectLeadSet,
	ProjectPrioritySet,
	ProjectRenamed,
	ProjectRestored,
	ProjectStartSet,
	ProjectStatusSet,
	ProjectTargetSet,
} from "./ProjectEdit.command.ts"
import type { ProjectId } from "./Project.id.ts"
import type { ProjectCard } from "./ProjectCard.ts"

/** Every event that changes how a project shows in a list. */
export type ProjectCardEvent =
	| ProjectCreated
	| ProjectRenamed
	| ProjectDescribed
	| ProjectStatusSet
	| ProjectPrioritySet
	| ProjectStartSet
	| ProjectTargetSet
	| ProjectLeadSet
	| ProjectArchived
	| ProjectRestored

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
	if (event._tag === "ProjectCreated") {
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
		case "ProjectRenamed":
			return edited({ title: event.to })
		case "ProjectDescribed":
			return edited({})
		case "ProjectStatusSet":
			return edited({ status: event.to })
		case "ProjectPrioritySet":
			return edited({ priority: event.to })
		case "ProjectStartSet":
			return edited({ start: event.to })
		case "ProjectTargetSet":
			return edited({ target: event.to })
		case "ProjectLeadSet":
			return edited({ lead: event.to })
		case "ProjectArchived":
			return edited({ archived: true })
		case "ProjectRestored":
			return edited({ archived: false })
	}
}
