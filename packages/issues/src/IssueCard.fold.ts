import type * as DateTime from "effect/DateTime"
import type { IssueArchived, IssueRestored } from "./IssueArchive.command.ts"
import type { IssueAssigned } from "./IssueAssign.command.ts"
import type { IssueCard } from "./IssueCard.ts"
import type { IssueDescribed } from "./IssueDescribe.command.ts"
import type { IssueFiled } from "./IssueFile.command.ts"
import type { IssueId } from "./Issue.id.ts"
import type { IssueRenamed } from "./IssueRename.command.ts"
import type { IssueProjectSet } from "./IssueSetProject.command.ts"
import type { IssuePrioritySet } from "./IssueSetPriority.command.ts"
import type { IssueStatusSet } from "./IssueSetStatus.command.ts"

/** Every event that changes how an issue shows in a list. */
export type IssueCardEvent =
	| IssueFiled
	| IssueRenamed
	| IssueDescribed
	| IssueStatusSet
	| IssuePrioritySet
	| IssueAssigned
	| IssueProjectSet
	| IssueArchived
	| IssueRestored

/**
 * An issue's card after one of its events. The board view and the card
 * projection both fold with it, so a list reads the same wherever it comes
 * from. An event for an issue with no card yet changes nothing.
 */
export const foldCard = (
	card: IssueCard | undefined,
	id: IssueId,
	event: IssueCardEvent,
	at: DateTime.Utc,
): IssueCard | undefined => {
	if (event._tag === "IssueFiled") {
		return {
			id,
			counter: event.counter,
			number: event.number,
			title: event.title,
			status: event.status,
			priority: event.priority,
			assignee: event.assignee,
			project: null,
			archived: false,
			filedAt: at,
			updatedAt: at,
		}
	}
	if (card === undefined) {
		return undefined
	}
	const edited = (change: Partial<IssueCard>): IssueCard => ({ ...card, ...change, updatedAt: at })
	switch (event._tag) {
		case "IssueRenamed":
			return edited({ title: event.to })
		case "IssueDescribed":
			return edited({})
		case "IssueStatusSet":
			return edited({ status: event.to })
		case "IssuePrioritySet":
			return edited({ priority: event.to })
		case "IssueAssigned":
			return edited({ assignee: event.to })
		case "IssueProjectSet":
			return edited({ project: event.to })
		case "IssueArchived":
			return edited({ archived: true })
		case "IssueRestored":
			return edited({ archived: false })
	}
}
