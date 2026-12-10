import { IssueNumbered } from "@kira/kernel/Team/Team.aggregate"
import { Stamp } from "@kira/kit/Stamp"
import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "@kira/kernel/Email"
import { NotAMember } from "@kira/kernel/Member/NotAMember.rejection"
import { Membership } from "@kira/kernel/Member/Membership.middleware"
import { Session } from "@kira/kernel/Session.middleware"
import { TeamKey } from "@kira/kernel/Team/Team.id"
import { IssueId } from "./Issue.id.ts"
import { IssueDescription, IssueTitle, Priority, Status } from "./Issue.values.ts"

export { IssueNumbered }

export class AlreadyFiled extends Domain.Rejection("AlreadyFiled", {}, { httpApiStatus: 409 }) {}

export class IssueFiled extends Domain.Event("IssueFiled", {
	team: TeamKey,
	number: Schema.Int,
	title: IssueTitle,
	description: IssueDescription,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	stamp: Stamp,
}) {}

export class FileIssue extends Domain.Command("FileIssue", {
	middleware: [Session, Membership],
	input: {
		issueId: IssueId,
		team: TeamKey,
		title: IssueTitle,
		description: IssueDescription,
		status: Status,
		priority: Priority,
		assignee: Schema.NullOr(Email),
	},
	events: [IssueNumbered, IssueFiled],
	reply: { number: Schema.Int },
	rejects: [AlreadyFiled, NotAMember],
}) {}
