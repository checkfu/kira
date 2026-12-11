import { undoneBy } from "@kira/kit/Opposite"
import type { Opposites } from "@kira/kit/Opposite"
import { IssueId } from "./Issue.id.ts"
import { IssueArchive, IssueRestore } from "./IssueArchive.command.ts"
import type { IssueArchived, IssueRestored } from "./IssueArchive.command.ts"
import { IssueAssign } from "./IssueAssign.command.ts"
import type { IssueAssigned } from "./IssueAssign.command.ts"
import { IssueDescribe } from "./IssueDescribe.command.ts"
import type { IssueDescribed } from "./IssueDescribe.command.ts"
import type { IssueFiled } from "./IssueFile.command.ts"
import { IssueRename } from "./IssueRename.command.ts"
import type { IssueRenamed } from "./IssueRename.command.ts"
import { IssueSetPriority } from "./IssueSetPriority.command.ts"
import type { IssuePrioritySet } from "./IssueSetPriority.command.ts"
import { IssueSetStatus } from "./IssueSetStatus.command.ts"
import type { IssueStatusSet } from "./IssueSetStatus.command.ts"
import { IssueSetProject } from "./IssueSetProject.command.ts"
import type { IssueProjectSet } from "./IssueSetProject.command.ts"

/** Each issue event and what undoes it. A value goes back by the same command, from what it became to what was there. */
export const IssueOpposites = {
	IssueFiled: undoneBy(
		(_: IssueFiled, issue) => new IssueArchive({ issueId: IssueId.make(issue) }),
	),
	IssueArchived: undoneBy(
		(_: IssueArchived, issue) => new IssueRestore({ issueId: IssueId.make(issue) }),
	),
	IssueRestored: undoneBy(
		(_: IssueRestored, issue) => new IssueArchive({ issueId: IssueId.make(issue) }),
	),
	IssueRenamed: undoneBy(
		(event: IssueRenamed, issue) =>
			new IssueRename({ issueId: IssueId.make(issue), was: event.to.box, title: event.from }),
	),
	IssueDescribed: undoneBy(
		(event: IssueDescribed, issue) =>
			new IssueDescribe({
				issueId: IssueId.make(issue),
				was: event.to.box,
				description: event.from,
			}),
	),
	IssueStatusSet: undoneBy(
		(event: IssueStatusSet, issue) =>
			new IssueSetStatus({ issueId: IssueId.make(issue), was: event.to, status: event.from }),
	),
	IssuePrioritySet: undoneBy(
		(event: IssuePrioritySet, issue) =>
			new IssueSetPriority({ issueId: IssueId.make(issue), was: event.to, priority: event.from }),
	),
	IssueAssigned: undoneBy(
		(event: IssueAssigned, issue) =>
			new IssueAssign({ issueId: IssueId.make(issue), was: event.to, assignee: event.from }),
	),
	IssueProjectSet: undoneBy(
		(event: IssueProjectSet, issue) =>
			new IssueSetProject({ issueId: IssueId.make(issue), was: event.to, project: event.from }),
	),
} satisfies Opposites<
	| IssueFiled
	| IssueArchived
	| IssueRestored
	| IssueRenamed
	| IssueDescribed
	| IssueStatusSet
	| IssuePrioritySet
	| IssueAssigned
	| IssueProjectSet
>
