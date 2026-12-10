import { cannotBeUndone, undoneBy } from "@kira/kit/Opposite"
import type { Opposites } from "@kira/kit/Opposite"
import { AssignIssue } from "./AssignIssue.command.ts"
import type { IssueAssigned } from "./AssignIssue.command.ts"
import { DescribeIssue } from "./DescribeIssue.command.ts"
import type { IssueDescribed } from "./DescribeIssue.command.ts"
import type { IssueFiled } from "./FileIssue.command.ts"
import { IssueId } from "./Issue.id.ts"
import { MoveIssue } from "./MoveIssue.command.ts"
import type { IssueMoved } from "./MoveIssue.command.ts"
import { PrioritizeIssue } from "./PrioritizeIssue.command.ts"
import type { IssuePrioritized } from "./PrioritizeIssue.command.ts"
import { RenameIssue } from "./RenameIssue.command.ts"
import type { IssueRenamed } from "./RenameIssue.command.ts"

/** Each issue event and what undoes it: the same command, sent from what it changed to back to what was there. */
export const IssueOpposites = {
	IssueFiled: cannotBeUndone("Archive puts an issue away, and it is not built yet"),
	IssueRenamed: undoneBy(
		(event: IssueRenamed, issue) =>
			new RenameIssue({ issueId: IssueId.make(issue), was: event.to.box, title: event.from }),
	),
	IssueDescribed: undoneBy(
		(event: IssueDescribed, issue) =>
			new DescribeIssue({
				issueId: IssueId.make(issue),
				was: event.to.box,
				description: event.from,
			}),
	),
	IssueMoved: undoneBy(
		(event: IssueMoved, issue) =>
			new MoveIssue({ issueId: IssueId.make(issue), was: event.to, status: event.from }),
	),
	IssuePrioritized: undoneBy(
		(event: IssuePrioritized, issue) =>
			new PrioritizeIssue({ issueId: IssueId.make(issue), was: event.to, priority: event.from }),
	),
	IssueAssigned: undoneBy(
		(event: IssueAssigned, issue) =>
			new AssignIssue({ issueId: IssueId.make(issue), was: event.to, assignee: event.from }),
	),
} satisfies Opposites<
	IssueFiled | IssueRenamed | IssueDescribed | IssueMoved | IssuePrioritized | IssueAssigned
>
