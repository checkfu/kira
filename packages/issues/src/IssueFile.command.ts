import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { CounterKey, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Session } from "@kira/core/Session.middleware"
import { Stamp } from "@kira/kit/Stamp"
import { IssueId } from "./Issue.id.ts"
import { IssueDescription, IssueTitle, Priority, Status } from "./Issue.values.ts"
import { IssueAlreadyFiled } from "./IssueRejections.ts"
import { IssueProjectSet } from "./IssueSetProject.command.ts"
import { ProjectId } from "./Project.id.ts"
import { IssueProjectIsArchived, IssueProjectNotCreated } from "./IssueProjectRejections.ts"

export class IssueFiled extends Domain.Event("IssueFiled", {
	counter: CounterKey,
	number: Schema.Int,
	title: IssueTitle,
	description: IssueDescription,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	stamp: Stamp,
}) {}

/** File an issue, in a project or none. It takes the next number from the workspace's counter. Sent again with the same id, it changes nothing. */
export class IssueFile extends Domain.Command("IssueFile", {
	middleware: [Session, Membership],
	input: {
		issueId: IssueId,
		title: IssueTitle,
		description: IssueDescription,
		status: Status,
		priority: Priority,
		assignee: Schema.NullOr(Email),
		project: Schema.NullOr(ProjectId),
	},
	events: [NumberTaken, IssueFiled, IssueProjectSet],
	reply: { number: Schema.Int },
	rejects: [IssueAlreadyFiled, NotActive, IssueProjectNotCreated, IssueProjectIsArchived],
}) {}
