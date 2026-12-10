import { Stamp } from "@kira/kit/Stamp"
import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { NotAMember } from "../Member/NotAMember.rejection.ts"
import { Membership } from "../Member/Membership.middleware.ts"
import { Session } from "../Session.middleware.ts"
import { TeamKey } from "../Team/Team.id.ts"
import { IssueId } from "./Issue.id.ts"
import { IssueDescription, IssueTitle, Priority, Status } from "./Issue.values.ts"

export class AlreadyFiled extends Domain.Rejection("AlreadyFiled", {}, { httpApiStatus: 409 }) {}

export class IssueNumbered extends Domain.Event("IssueNumbered", {
	number: Schema.Int,
	stamp: Stamp,
}) {}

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
